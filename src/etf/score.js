// Transparant scoremodel. Vaste schalen (geen onderlinge rangorde), zodat een score niet verandert door andere fondsen.
import { dayNumber, today } from '../core/dates.js';
import { fundStats } from './metrics.js';
import { allocation, coverage, FULL, largest, top10 } from './spread.js';

const p1 = (x) => (x * 100).toLocaleString('nl-NL', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%';
const p2 = (x) => (x * 100).toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%';
/** bad → 0 punten, good → 100 punten, daartussen recht evenredig. */
export const scale = (v, bad, good) => Math.max(0, Math.min(100, ((v - bad) / (good - bad)) * 100));

export const CRITERIA = [
  { id: 'rendement', name: 'Historisch rendement', essential: true, rule: '0% per jaar = 0 punten, 10% of meer = 100', get: (x) => (x.stats.ok ? { v: x.stats.cagr, s: scale(x.stats.cagr, 0, 0.1), t: `${p1(x.stats.cagr)} per jaar` } : { why: x.stats.why }) },
  { id: 'volatiliteit', name: 'Lage volatiliteit', essential: true, rule: '25% of meer = 0 punten, 5% of minder = 100', get: (x) => (x.stats.ok ? { v: x.stats.vol, s: scale(x.stats.vol, 0.25, 0.05), t: `schommelt ${p1(x.stats.vol)} per jaar` } : { why: x.stats.why }) },
  { id: 'risicorendement', name: 'Rendement per eenheid risico', essential: false, rule: '0 = 0 punten, 1 of meer = 100', get: (x) => (x.stats.ok && x.stats.ratio !== null ? { v: x.stats.ratio, s: scale(x.stats.ratio, 0, 1), t: `verhouding ${x.stats.ratio.toLocaleString('nl-NL', { maximumFractionDigits: 2 })}` } : { why: x.stats.why ?? 'geen schommeling' }) },
  { id: 'kosten', name: 'Lage fondskosten (TER)', essential: true, rule: '0,80% of meer = 0 punten, 0,05% of minder = 100', get: ({ f }) => (f.ter ? { v: f.ter.v / 10000, s: scale(f.ter.v, 80, 5), t: `kosten ${p2(f.ter.v / 10000)} per jaar` } : { why: 'TER onbekend' }) },
  { id: 'geografie', name: 'Geografische spreiding', essential: true, rule: 'Grootste land 100% = 0 punten, 30% of minder = 100', get: (x) => { if (!x.geo.ok) return { why: x.geo.why }; const l = largest(x.geo); return { v: l.w, s: scale(l.w, 1, 0.3), t: `${l.name} is ${p1(l.w)}` }; } },
  { id: 'sector', name: 'Sectorspreiding', essential: false, rule: 'Grootste sector 60% of meer = 0 punten, 15% = 100', get: (x) => { if (!x.sector.ok) return { why: x.sector.why }; const l = largest(x.sector); return { v: l.w, s: scale(l.w, 0.6, 0.15), t: `${l.name} is ${p1(l.w)}` }; } },
  { id: 'omvang', name: 'Fondsomvang', essential: false, rule: '50 miljoen = 0 punten, 1 miljard of meer = 100 (logaritmisch, in de munt van het fonds)', get: ({ f }) => (f.size ? { v: f.size.v, s: f.size.v <= 0 ? 0 : scale(Math.log(f.size.v), Math.log(50), Math.log(1000)), t: `${f.size.v.toLocaleString('nl-NL')} miljoen ${f.size.cur}` } : { why: 'fondsomvang onbekend' }) },
  { id: 'concentratie', name: 'Lage concentratie', essential: false, rule: 'Top 10 is 60% of meer = 0 punten, 10% of minder = 100', get: (x) => (x.top.ok ? { v: x.top.w, s: scale(x.top.w, 0.6, 0.1), t: `top 10 is ${p1(x.top.w)}` } : { why: x.top.why }) },
  { id: 'tracking', name: 'Volgt de index nauwkeurig', essential: false, rule: '1 procentpunt achter = 0 punten, gelijk of beter = 100', get: ({ f }) => (f.td ? { v: f.td.v / 10000, s: scale(f.td.v, -100, 0), t: `${f.td.v < 0 ? 'blijft' : 'ligt'} ${p2(Math.abs(f.td.v) / 10000)} ${f.td.v < 0 ? 'achter op' : 'voor op'} de index (${f.td.period})` } : { why: 'tracking difference onbekend' }) },
  { id: 'liquiditeit', name: 'Goed verhandelbaar', essential: false, rule: 'Verschil bied/laat 0,50% of meer = 0 punten, 0,02% = 100', get: ({ f }) => (f.spread ? { v: f.spread.v / 10000, s: scale(f.spread.v, 50, 2), t: `verschil bied/laat ${p2(f.spread.v / 10000)}` } : { why: 'verhandelbaarheid onbekend' }) },
];
export const RETURN_CAP = 0.4;
/** Rendement telt voor hooguit 40% mee, hoe de schuiven ook staan. */
export function effectiveWeights(w) {
  const others = CRITERIA.filter((c) => c.id !== 'rendement').reduce((a, c) => a + w[c.id], 0), cap = (others * RETURN_CAP) / (1 - RETURN_CAP), out = { ...w, rendement: Math.min(w.rendement, cap) };
  return { w: out, total: others + out.rendement, capped: out.rendement < w.rendement };
}
const STALE = 120;
/** Beoordeelt één fonds. Ontbreekt een essentieel gegeven, dan is er géén score. Ander gemis telt als nul punten. */
export function evaluate(f, scoring, now = today()) {
  const x = { f, stats: fundStats(f, scoring.period, scoring.riskFree, now), geo: allocation(f, 'country'), sector: allocation(f, 'sector'), top: top10(f) };
  const parts = CRITERIA.map((c) => ({ ...c, ...c.get(x) })), missing = parts.filter((p) => p.why), essential = missing.filter((p) => p.essential);
  const e = effectiveWeights(scoring.weights), known = parts.filter((p) => !p.why).reduce((a, p) => a + e.w[p.id], 0);
  const score = essential.length || e.total === 0 ? null : parts.reduce((a, p) => a + (p.why ? 0 : p.s * e.w[p.id]), 0) / e.total;
  const old = [f.ter, f.size, f.top10, f.geo, f.sector, f.holdings, f.prices].filter(Boolean).map((q) => q.asOf).filter((d) => dayNumber(now) - dayNumber(d) > STALE);
  const risks = [];
  if (x.stats.ok) { risks.push(`Grootste daling in deze periode: ${p1(-x.stats.drawdown)}. Een grotere daling blijft mogelijk.`); if (x.stats.vol > 0.18) risks.push(`Hoge schommelingen: ${p1(x.stats.vol)} per jaar.`); }
  if (x.geo.ok) { const l = largest(x.geo); if (l.w > 0.5) risks.push(`Sterk afhankelijk van ${l.name} (${p1(l.w)}).`); }
  if (x.sector.ok) { const l = largest(x.sector); if (l.w > 0.3) risks.push(`Zwaar gewicht in ${l.name} (${p1(l.w)}).`); }
  if (x.top.ok && x.top.w > 0.3) risks.push(`De tien grootste posities zijn samen ${p1(x.top.w)}.`);
  if (f.replication === 'synthetisch') risks.push('Synthetisch: er is een tegenpartijrisico op de swap.');
  if (f.size && f.size.v < 100) risks.push('Klein fonds: grotere kans op samenvoeging of opheffing.');
  if (missing.length) risks.push(`Niet te beoordelen: ${missing.map((m) => m.name.toLowerCase()).join(', ')}.`);
  return { ...x, id: f.id, parts, missing, essential, score, completeness: e.total ? known / e.total : 0, capped: e.capped, strong: parts.filter((p) => !p.why && p.s >= 70).sort((a, b) => b.s - a.s), weak: parts.filter((p) => !p.why && p.s <= 40).sort((a, b) => a.s - b.s), risks, stale: old.length > 0, fullHoldings: !!f.holdings && coverage(f) >= FULL };
}
export const rank = (list) => [...list].sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.f.name.localeCompare(b.f.name));

export const FILTERS = [
  { id: 'minReturn', label: 'Rendement per jaar minstens', unit: '%', crit: 'rendement', test: (v, q) => v >= q / 10000 },
  { id: 'maxVol', label: 'Volatiliteit hooguit', unit: '%', crit: 'volatiliteit', test: (v, q) => v <= q / 10000 },
  { id: 'minRatio', label: 'Rendement per risico minstens', unit: '', crit: 'risicorendement', test: (v, q) => v >= q / 100 },
  { id: 'maxTer', label: 'Kosten (TER) hooguit', unit: '%', crit: 'kosten', test: (v, q) => v <= q / 10000 },
  { id: 'maxCountry', label: 'Grootste land hooguit', unit: '%', crit: 'geografie', test: (v, q) => v <= q / 10000 },
  { id: 'maxSector', label: 'Grootste sector hooguit', unit: '%', crit: 'sector', test: (v, q) => v <= q / 10000 },
  { id: 'minSize', label: 'Fondsomvang minstens', unit: 'mln', crit: 'omvang', test: (v, q) => v >= q / 100 },
  { id: 'maxTop10', label: 'Top 10 hooguit', unit: '%', crit: 'concentratie', test: (v, q) => v <= q / 10000 },
  { id: 'minTd', label: 'Verschil met index minstens', unit: '%', crit: 'tracking', test: (v, q) => v >= q / 10000 },
  { id: 'maxSpread', label: 'Bied/laat hooguit', unit: '%', crit: 'liquiditeit', test: (v, q) => v <= q / 10000 },
];
/** Filtert. Een onbekende waarde voldoet nooit stilzwijgend: zulke fondsen worden apart geteld. */
export function applyFilters(list, q) {
  const pass = [], unknown = [];
  for (const e of list) {
    const text = `${e.f.name} ${e.f.isin} ${e.f.symbol} ${e.f.index}`.toLowerCase();
    if (q.text && !text.includes(q.text.toLowerCase())) continue;
    let ok = true, unk = false;
    if (q.dist) { if (e.f.distribution === null) unk = true; else if (e.f.distribution !== q.dist) ok = false; }
    for (const [name, al] of [[q.country, e.geo], [q.sectorName, e.sector]]) if (name) { if (!al.ok) unk = true; else if (!al.map.has(name)) ok = false; }
    for (const f of FILTERS) { const v = q[f.id]; if (v === null || v === undefined) continue; const p = e.parts.find((c) => c.id === f.crit); if (p.why) unk = true; else if (!f.test(p.v, v)) ok = false; }
    if (ok) (unk ? unknown : pass).push(e);
  }
  return { pass, unknown };
}
