// Spreiding, concentratie en overlap. Uitsluitend uit werkelijk ingelezen posities of een factsheet met bron.
import { normalize } from '../core/text.js';
import { no, yes } from './metrics.js';

const NL = { 'UNITED STATES': 'Verenigde Staten', 'UNITED STATES OF AMERICA': 'Verenigde Staten', USA: 'Verenigde Staten', US: 'Verenigde Staten', JAPAN: 'Japan', 'UNITED KINGDOM': 'Verenigd Koninkrijk', UK: 'Verenigd Koninkrijk', TAIWAN: 'Taiwan', CANADA: 'Canada', CHINA: 'China', SWITZERLAND: 'Zwitserland', KOREA: 'Zuid-Korea', 'KOREA SOUTH': 'Zuid-Korea', 'SOUTH KOREA': 'Zuid-Korea', 'KOREA REPUBLIC OF': 'Zuid-Korea', FRANCE: 'Frankrijk', INDIA: 'India', GERMANY: 'Duitsland', NETHERLANDS: 'Nederland', AUSTRALIA: 'Australië', SPAIN: 'Spanje', ITALY: 'Italië', SWEDEN: 'Zweden', DENMARK: 'Denemarken', BRAZIL: 'Brazilië', 'SOUTH AFRICA': 'Zuid-Afrika', 'SAUDI ARABIA': 'Saoedi-Arabië', MEXICO: 'Mexico', 'HONG KONG': 'Hongkong', SINGAPORE: 'Singapore', IRELAND: 'Ierland', BELGIUM: 'België', NORWAY: 'Noorwegen', FINLAND: 'Finland', INDONESIA: 'Indonesië', THAILAND: 'Thailand', MALAYSIA: 'Maleisië', POLAND: 'Polen', TURKEY: 'Turkije', TURKIYE: 'Turkije', GREECE: 'Griekenland', ISRAEL: 'Israël', AUSTRIA: 'Oostenrijk', PORTUGAL: 'Portugal', 'NEW ZEALAND': 'Nieuw-Zeeland', 'UNITED ARAB EMIRATES': 'Verenigde Arabische Emiraten',
  'INFORMATION TECHNOLOGY': 'Informatietechnologie', TECHNOLOGY: 'Technologie', FINANCIALS: 'Financiële dienstverlening', INDUSTRIALS: 'Industrie', 'HEALTH CARE': 'Gezondheidszorg', 'CONSUMER DISCRETIONARY': 'Duurzame consumptie', 'CONSUMER STAPLES': 'Dagelijkse consumptie', COMMUNICATION: 'Communicatie', 'COMMUNICATION SERVICES': 'Communicatie', TELECOMMUNICATIONS: 'Telecommunicatie', ENERGY: 'Energie', MATERIALS: 'Materialen', 'BASIC MATERIALS': 'Basismaterialen', UTILITIES: 'Nutsbedrijven', 'REAL ESTATE': 'Vastgoed', 'CASH AND OR DERIVATIVES': 'Kasgeld en derivaten' };
export const label = (s) => NL[normalize(s)] ?? String(s ?? '').trim();
export const REST = 'Overig / niet gespecificeerd';
export const FULL = 0.95; // vanaf deze dekking noemen we een positielijst volledig genoeg

export const coverage = (f) => (f.holdings ? f.holdings.items.reduce((a, h) => a + h.w, 0) / 1e6 : 0);
const group = (items, key) => { const m = new Map(); for (const h of items) { const k = label(h[key]); if (k && k !== '-') m.set(k, (m.get(k) ?? 0) + h.w / 1e6); } return m; };

/** Verdeling als breuken. type: 'country' of 'sector'. Eerst uit posities, anders uit factsheet. */
export function allocation(f, type) {
  if (f.holdings) { const m = group(f.holdings.items, type), t = [...m.values()].reduce((a, b) => a + b, 0); if (t >= 0.9) return yes({ map: m, known: t, src: f.holdings.src, asOf: f.holdings.asOf, scheme: type === 'sector' ? 'volgens positielijst' : '' }); }
  const a = type === 'country' ? f.geo : f.sector;
  if (!a) return no(type === 'country' ? 'geen landenverdeling' : 'geen sectorverdeling');
  const m = new Map(); for (const i of a.items) { const k = label(i.name); m.set(k, (m.get(k) ?? 0) + i.w / 10000); }
  return yes({ map: m, known: [...m.values()].reduce((x, y) => x + y, 0), src: a.src, asOf: a.asOf, scheme: a.scheme });
}
export function largest(al) { let best = null; for (const [name, w] of al.map) if (name !== REST && (!best || w > best.w)) best = { name, w }; return best; }
export function top10(f) {
  if (f.holdings && coverage(f) >= 0.9) return yes({ w: [...mergeKeys(f).values()].map((h) => h.w).sort((a, b) => b - a).slice(0, 10).reduce((a, b) => a + b, 0) / 1e6, src: f.holdings.src, asOf: f.holdings.asOf });
  return f.top10 ? yes({ w: f.top10.v / 10000, src: f.top10.src, asOf: f.top10.asOf }) : no('geen gegevens over de grootste posities');
}

/** Naam zonder rechtsvorm, zodat "ASML HOLDING NV" en "ASML Holding" hetzelfde bedrijf zijn. */
const LEGAL = new Set(['INC', 'CORP', 'CORPORATION', 'CO', 'COMPANY', 'LTD', 'LIMITED', 'PLC', 'NV', 'N', 'V', 'SA', 'S', 'A', 'AG', 'SE', 'AB', 'ASA', 'OYJ', 'SPA', 'HOLDING', 'HOLDINGS', 'GROUP', 'THE', 'COM']);
export const nameKey = (n) => { const w = normalize(n).split(' ').filter(Boolean), k = w.filter((x) => !LEGAL.has(x)); return (k.length ? k : w).join(' '); };
const isCash = (h) => /CASH|DERIVATIVE|FUTURE|MONEY MARKET/.test(normalize(`${h.sector} ${h.name}`));
function mergeKeys(f, by = 'name') {
  const m = new Map();
  for (const h of f.holdings.items) { if (isCash(h)) continue; const k = by === 'isin' ? h.isin : nameKey(h.name); if (!k) continue; const o = m.get(k); if (o) o.w += h.w; else m.set(k, { ...h }); }
  return m;
}
const allIsin = (f) => f.holdings.items.filter((h) => !isCash(h)).every((h) => h.isin);
/** Overlap = som van het kleinste gewicht per gedeelde positie. Alleen met twee (vrijwel) volledige positielijsten. */
export function overlap(a, b) {
  for (const f of [a, b]) { if (!f.holdings) return no(`geen positielijst van ${f.name}`); const c = coverage(f); if (c < FULL) return no(`positielijst van ${f.name} dekt maar ${Math.round(c * 100)}%`); }
  const by = allIsin(a) && allIsin(b) ? 'isin' : 'name', x = mergeKeys(a, by), y = mergeKeys(b, by); let w = 0; const shared = [];
  for (const [k, h] of x) { const o = y.get(k); if (o) { const m = Math.min(h.w, o.w) / 1e6; w += m; shared.push({ name: h.name, a: h.w / 1e6, b: o.w / 1e6, min: m }); } }
  return yes({ w, count: shared.length, by, shared: shared.sort((p, q) => q.min - p.min) });
}
/** Doorkijk: grootste bedrijven in de hele portefeuille. */
export function lookThrough(parts) {
  const act = parts.filter((p) => p.w > 0), miss = act.filter(({ fund }) => !fund.holdings || coverage(fund) < FULL);
  if (miss.length) return no(`volledige positielijst ontbreekt van ${miss.map((p) => p.fund.name).join(', ')}`);
  const by = act.every((p) => allIsin(p.fund)) ? 'isin' : 'name', m = new Map();
  for (const { fund, w } of act) for (const [k, h] of mergeKeys(fund, by)) { const o = m.get(k) ?? { name: h.name, w: 0, funds: 0 }; o.w += (h.w / 1e6) * w; o.funds++; m.set(k, o); }
  return yes({ items: [...m.values()].sort((a, b) => b.w - a.w), by });
}
/** Gewogen verdeling van een portefeuille. Wat onbekend is, blijft zichtbaar als onbekend. */
export function combined(parts, type) {
  const m = new Map(), missing = [], schemes = new Set(); let known = 0;
  for (const { fund, w } of parts) { if (!w) continue; const a = allocation(fund, type); if (!a.ok) { missing.push(fund.name); continue; } schemes.add(a.scheme); for (const [k, v] of a.map) { if (k === REST) continue; m.set(k, (m.get(k) ?? 0) + v * w); known += v * w; } }
  if (known < 0.5) return no(missing.length ? `${type === 'country' ? 'landenverdeling' : 'sectorverdeling'} ontbreekt van ${missing.join(', ')}` : 'te weinig bekend');
  return yes({ map: new Map([...m].sort((a, b) => b[1] - a[1])), known, missing, mixed: type === 'sector' && schemes.size > 1 });
}
