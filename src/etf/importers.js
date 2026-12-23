// Inlezen van koersen en positielijsten. Alles wordt gecontroleerd; twijfel wordt geweigerd, niet opgevuld.
import { isoDate, monthOf, parseDate } from '../core/dates.js';
import { ImportError, decodeText, detectDelimiter, parseCSV } from '../core/csv.js';

const tidy = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
const low = (s) => tidy(s).toLowerCase().replace(/^\uFEFF/, '');
const M = { jan: 1, feb: 2, mar: 3, mrt: 3, apr: 4, may: 5, mei: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, okt: 10, nov: 11, dec: 12 };
/** Extra notaties uit fondsbestanden: 30/Nov/2026, Nov 30, 2026 en 30 Nov 2026. */
export function fundDate(t) {
  const s = tidy(t); let m;
  if ((m = /(\d{1,2})[ /-]([a-z]{3})[a-z]*\.?[ /-](\d{4})/i.exec(s)) && M[m[2].toLowerCase()]) return isoDate(+m[3], M[m[2].toLowerCase()], +m[1]);
  if ((m = /([a-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})/i.exec(s)) && M[m[1].toLowerCase()]) return isoDate(+m[3], M[m[1].toLowerCase()], +m[2]);
  return parseDate(s);
}
/** Koers → geheel getal in 1/10.000 euro. */
export function price(t) { const s = tidy(t).replace(/\s/g, ''), m = /^(\d{1,9})(?:[.,](\d{1,8}))?$/.exec(s); if (!m) return null; const v = Math.round(Number(`${m[1]}.${m[2] ?? 0}`) * 10000); return v > 0 ? v : null; }

/** [{date, v}] → laatste koers per maand, oplopend. */
export function monthly(raw) {
  const m = new Map(); for (const r of raw) { const k = monthOf(r.date), o = m.get(k); if (!o || r.date >= o.date) m.set(k, r); }
  const pts = [...m].sort((a, b) => a[0].localeCompare(b[0])).map(([k, r]) => [k, r.v]), jumps = [];
  for (let i = 1; i < pts.length; i++) { const q = pts[i][1] / pts[i - 1][1] - 1; if (q > 0.6 || q < -0.45) jumps.push({ ym: pts[i][0], q }); }
  return { points: pts, asOf: raw.reduce((a, r) => (r.date > a ? r.date : a), '0000-00-00'), jumps };
}
const PRICE = ['adjusted close', 'adj close', 'adj. close', 'close', 'slotkoers', 'slot', 'koers', 'price', 'prijs', 'nav', 'last'];
export function readPriceCSV(buf) {
  const text = decodeText(buf), d = detectDelimiter(text); if (!d) throw new ImportError('Geen kolommen gevonden. Verwacht: datum en koers.');
  const rows = parseCSV(text, d), hi = rows.slice(0, 15).findIndex((r) => r.cells.some((c) => ['date', 'datum', 'timestamp'].includes(low(c))));
  if (hi < 0) throw new ImportError('Geen kolom "date", "datum" of "timestamp" gevonden.');
  const h = rows[hi].cells.map(low), di = h.findIndex((c) => ['date', 'datum', 'timestamp'].includes(c)), name = PRICE.find((p) => h.includes(p));
  if (!name) throw new ImportError('Geen koerskolom gevonden (zoals "close", "adjusted close" of "slotkoers").');
  const pi = h.indexOf(name), out = []; let bad = 0;
  for (const r of rows.slice(hi + 1)) { const date = fundDate(r.cells[di]), v = price(r.cells[pi]); if (date && v) out.push({ date, v }); else bad++; }
  if (out.length < 2) throw new ImportError('Geen bruikbare koersen gevonden.');
  if (bad > out.length * 0.05) throw new ImportError(`${bad} regels zijn onleesbaar. Controleer het bestand; er is niets overgenomen.`);
  return { ...monthly(out), column: name, adjusted: name.startsWith('adj'), bad };
}

const COLS = { w: ['weight (%)', 'weight', 'weighting', '% of net assets', '% of fund', 'gewicht', 'gewicht (%)', 'weging (%)', 'weging', '% of assets'], name: ['name', 'holding name', 'security name', 'holdings', 'issuer', 'naam', 'security'], ticker: ['ticker', 'issuer ticker', 'symbol'], isin: ['isin', 'security isin'], country: ['location', 'country', 'land', 'locatie', 'country/region', 'market'], sector: ['sector', 'gics sector'] };
export function readHoldingsCSV(buf) {
  const text = decodeText(buf), rows0 = text.split(/\r?\n/), probe = rows0.slice(0, 40).find((l) => COLS.w.some((c) => l.toLowerCase().includes(c)) && COLS.name.some((c) => l.toLowerCase().includes(c)));
  if (!probe) throw new ImportError('Geen positielijst herkend. Nodig zijn minstens een kolom met de naam ("Name") en het gewicht ("Weight (%)").');
  const d = detectDelimiter(probe), rows = parseCSV(text, d), hi = rows.findIndex((r) => r.cells.some((c) => COLS.w.includes(low(c))) && r.cells.some((c) => COLS.name.includes(low(c))));
  if (hi < 0) throw new ImportError('De kolomnamen van deze positielijst zijn niet herkend.');
  const h = rows[hi].cells.map(low), ix = Object.fromEntries(Object.entries(COLS).map(([k, ns]) => [k, ns.map((n) => h.indexOf(n)).find((i) => i >= 0) ?? -1]));
  let asOf = null; for (const r of rows.slice(0, hi)) { const s = r.cells.join(' '); if (/as of|per |datum|date/i.test(s)) asOf ??= fundDate(s); }
  const items = []; let neg = 0, bad = 0;
  for (const r of rows.slice(hi + 1)) {
    if (r.cells.length < Math.max(ix.w, ix.name) + 1) continue; // toelichting onder de tabel
    const g = (k) => (ix[k] >= 0 ? tidy(r.cells[ix[k]]) : ''), raw = g('w').replace('%', '').trim(), name = g('name'); if (!name && !raw) continue;
    const s = raw.replace(',', '.'); if (!/^-?\d+(\.\d+)?$/.test(s)) { if (raw && raw !== '-') bad++; continue; }
    const w = Math.round(Number(s) * 10000); if (w <= 0) { if (w < 0) neg++; continue; }
    if (w > 1e6) throw new ImportError(`Gewicht van ${name} is hoger dan 100%.`);
    items.push({ name: name.slice(0, 160), ticker: g('ticker').slice(0, 30), isin: /^[A-Z]{2}[A-Z0-9]{9}\d$/.test(g('isin')) ? g('isin') : '', country: g('country').slice(0, 80), sector: g('sector').slice(0, 80), w });
  }
  if (!items.length) throw new ImportError('Geen posities met een gewicht gevonden.');
  const total = items.reduce((a, i) => a + i.w, 0) / 1e6;
  if (total > 1.02) throw new ImportError(`De gewichten tellen op tot ${(total * 100).toFixed(1)}%. Dat kan niet kloppen; er is niets overgenomen.`);
  if (items.length > 12000) throw new ImportError('Meer dan 12.000 posities.');
  return { items, asOf, total, neg, bad };
}
/** "Verenigde Staten 62,9" per regel → [{name,w}] */
export function parseAllocation(text) {
  const items = [];
  for (const l of text.split(/\n|;/).map((x) => x.trim()).filter(Boolean)) { const m = /^(.+?)[\s:]+(\d{1,3}(?:[.,]\d{1,2})?)\s*%?$/.exec(l); if (!m) throw new Error(`Niet begrepen: "${l.slice(0, 40)}". Gebruik per regel een naam en een percentage.`); items.push({ name: m[1].trim().slice(0, 80), w: Math.round(Number(m[2].replace(',', '.')) * 100) }); }
  const t = items.reduce((a, i) => a + i.w, 0); if (t > 10100) throw new Error(`De percentages tellen op tot ${t / 100}%.`);
  return items;
}

// ------------------------------------------------------------ Alpha Vantage
export const AV_SOURCE = 'Alpha Vantage, TIME_SERIES_MONTHLY_ADJUSTED';
/** Controleert een antwoord van Alpha Vantage volledig voordat er iets van gebruikt wordt. */
export function parseAlphaVantage(json, symbol) {
  if (!json || typeof json !== 'object') throw new ImportError('Leeg of onleesbaar antwoord.');
  for (const k of ['Error Message', 'Information', 'Note']) if (typeof json[k] === 'string') throw new ImportError(k === 'Error Message' ? 'Alpha Vantage kent deze code niet.' : 'Alpha Vantage weigert het verzoek (daglimiet, sleutel of abonnement).');
  const meta = json['Meta Data'], ts = json['Monthly Adjusted Time Series'];
  if (!meta || !ts || typeof ts !== 'object') throw new ImportError('Onverwacht antwoord van Alpha Vantage.');
  if (String(meta['2. Symbol']).toUpperCase() !== symbol.toUpperCase()) throw new ImportError('Het antwoord hoort bij een andere code.');
  const out = [];
  for (const [d, r] of Object.entries(ts)) { const date = parseDate(d), v = price(r?.['5. adjusted close']); if (date && v) out.push({ date, v }); }
  if (out.length < 2) throw new ImportError('Geen bruikbare koersen in het antwoord.');
  return monthly(out);
}
/** Dagkoersen: [[datum, koers in 1/10.000]], oplopend. */
export function parseDaily(json, symbol) {
  if (typeof json?.['Error Message'] === 'string') throw new ImportError('Alpha Vantage kent deze code niet.');
  const meta = json?.['Meta Data'], ts = json?.['Time Series (Daily)']; if (!meta || !ts || typeof ts !== 'object') throw new ImportError('Onverwacht antwoord van Alpha Vantage.');
  if (String(meta['2. Symbol']).toUpperCase() !== symbol.toUpperCase()) throw new ImportError('Het antwoord hoort bij een andere code.');
  const out = Object.entries(ts).map(([d, r]) => [parseDate(d), price(r?.['4. close'])]).filter(([d, v]) => d && v).sort((a, b) => a[0].localeCompare(b[0])).slice(-130); if (out.length < 2) throw new ImportError('Geen bruikbare dagkoersen in het antwoord.'); return out;
}
/** Munteenheid uit SYMBOL_SEARCH, alleen bij een exacte code. */
export function parseSearch(json, symbol) {
  for (const k of ['Information', 'Note']) if (typeof json?.[k] === 'string') throw new ImportError('Alpha Vantage weigert het verzoek (daglimiet, sleutel of abonnement).');
  const m = (Array.isArray(json?.bestMatches) ? json.bestMatches : []).find((x) => String(x['1. symbol']).toUpperCase() === symbol.toUpperCase());
  if (!m) return null;
  const cur = String(m['8. currency']).toUpperCase(); return /^[A-Z]{3}$/.test(cur) ? { currency: cur, name: tidy(m['2. name']).slice(0, 120), region: tidy(m['4. region']).slice(0, 60) } : null;
}
