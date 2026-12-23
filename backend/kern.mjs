// Back-end: haalt koersen op, analyseert ze en levert één gegevenspakket. Draait in GitHub Actions.
import { AV_SOURCE, parseAlphaVantage, parseDaily, parseSearch } from '../src/etf/importers.js';
import { analyzeMarket, correlations } from '../src/etf/market.js';
import { evaluate } from '../src/etf/score.js';
import { emptyState, validateState } from '../src/core/model.js';
import { dayNumber, monthOf } from '../src/core/dates.js';

const blank = { symbolCurrency: '', prices: null, holdings: null };
class Stop extends Error {}
/** Controleert fondsen.json met dezelfde strenge validatie als de app. */
export function readFunds(list) { const s = emptyState(); s.etf.funds = list.map((f) => ({ ...blank, ...f })); const fs = validateState(s).etf.funds; for (const f of fs) if (!f.symbol) throw new Error(`${f.name}: koerscode ontbreekt`); if (fs.length > 20) throw new Error('Maximaal 20 fondsen: anders is de gratis daglimiet te krap.'); return fs; }

/**
 * prev = vorig pakket (of null). Per fonds elke keer dagkoersen; maandhistorie hooguit eens per week.
 * Mislukt een fonds, dan blijven de vorige koersen staan met hun oude peildatum.
 */
export async function collect({ funds, prev, now, get, budget = 22, pause = async () => {} }) {
  let used = 0; const today = now.slice(0, 10), log = [], daily = {}, meta = {}, before = new Map((prev?.funds ?? []).map((f) => [f.id, f])); let stopped = null;
  const call = async (p) => { if (used >= budget) throw new Stop('dagbudget van verzoeken bereikt'); if (used) await pause(); used++; const j = await get(p); if (typeof j?.Information === 'string' || typeof j?.Note === 'string') throw new Stop('geweigerd: daglimiet, sleutel of abonnement'); return j; };
  // Wie het langst niet is bijgewerkt, gaat voor.
  const order = [...funds].sort((a, b) => (prev?.meta?.[a.id]?.daily ?? '').localeCompare(prev?.meta?.[b.id]?.daily ?? '')), out = new Map();
  for (const cfg of order) {
    const old = before.get(cfg.id), same = old && old.symbol === cfg.symbol, f = { ...cfg, symbolCurrency: same ? old.symbolCurrency : '', prices: same ? old.prices : null, holdings: cfg.holdings ?? null }, m = { ...(same ? prev.meta?.[cfg.id] : {}) }; daily[cfg.id] = same ? prev.daily?.[cfg.id] ?? [] : []; const did = [];
    try {
      if (stopped) throw new Stop(stopped);
      if (!f.symbolCurrency) { const q = parseSearch(await call({ function: 'SYMBOL_SEARCH', keywords: f.symbol }), f.symbol); if (!q) throw new Error('code niet gevonden bij Alpha Vantage'); f.symbolCurrency = q.currency; }
      const d = parseDaily(await call({ function: 'TIME_SERIES_DAILY', symbol: f.symbol, outputsize: 'compact' }), f.symbol); daily[cfg.id] = d; m.daily = today; did.push(`dagkoers ${d.at(-1)[0]}`);
      if (!f.prices || !m.monthly || dayNumber(today) - dayNumber(m.monthly) >= 7 || monthOf(m.monthly) !== monthOf(today)) {
        const p = parseAlphaVantage(await call({ function: 'TIME_SERIES_MONTHLY_ADJUSTED', symbol: f.symbol }), f.symbol); if (p.jumps.length) throw new Error(`onwaarschijnlijke koerssprong in ${p.jumps[0].ym}; maandkoersen niet overgenomen`);
        f.prices = { src: `${AV_SOURCE} (${f.symbol})`, asOf: p.asOf, currency: f.symbolCurrency, adjusted: true, delay: 'Slotkoersen, geen realtime', points: p.points }; m.monthly = today; did.push(`${p.points.length} maanden`);
      }
      log.push({ id: f.id, symbol: f.symbol, ok: true, text: did.join(', ') });
    } catch (e) { if (e instanceof Stop) stopped = e.message; log.push({ id: f.id, symbol: f.symbol, ok: false, text: [did.join(', '), e.message].filter(Boolean).join('; ') }); }
    meta[cfg.id] = m; out.set(cfg.id, f);
  }
  const s = emptyState(); s.etf.funds = funds.map((f) => out.get(f.id)); const fs = validateState(s).etf.funds, sc = s.etf.scoring;
  const analysis = Object.fromEntries(fs.map((f) => [f.id, analyzeMarket(f, daily[f.id], today)]));
  return { schema: 1, generatedAt: now, used, log, meta, daily, funds: fs, analysis, correlations: correlations(fs, today), scores: Object.fromEntries(fs.map((f) => [f.id, evaluate(f, sc, today).score])) };
}
