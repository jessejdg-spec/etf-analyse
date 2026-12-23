// Datamodel van de losstaande ETF-analyse.
import { isCents, MAX_CENTS } from './money.js';
import { isISODate, isMonth } from './dates.js';

export const SCHEMA = 1;
export const uid = () => crypto.randomUUID();

// Weegfactoren 0–10 van het ETF-scoremodel. Beginwaarden zijn een vertrekpunt, geen advies.
export const defaultWeights = () => ({ rendement: 4, volatiliteit: 4, risicorendement: 3, kosten: 5, geografie: 4, sector: 2, omvang: 1, concentratie: 3, tracking: 2, liquiditeit: 1 });
export const emptyEtf = () => ({
  funds: [], portfolios: [], activeId: null,
  profile: { horizon: null, maxDrop: null, maxTer: null, maxCountry: null, amount: null, buffer: null, debt: null },
  scoring: { weights: defaultWeights(), period: 60, riskFree: 0 },
  projection: { start: 0, monthly: 0, years: 20, returnMode: 'eigen', ret: null, vol: null, ter: null, inflation: null, stepUp: 0, goal: null, goalReal: false, sims: 5000, seed: 1 },
});

export const emptyState = () => ({ schema: SCHEMA, settings: { lastBackupAt: null }, etf: emptyEtf() });

// ---------------------------------------------------------------- validatie
export class ValidationError extends Error {}
const fail = (path, msg) => { throw new ValidationError(`${path}: ${msg}`); };
const str = (max, { empty = true } = {}) => (v, p) => {
  if (typeof v !== 'string') fail(p, 'geen tekst');
  if (v.length > max) fail(p, `langer dan ${max} tekens`);
  if (!empty && !v.trim()) fail(p, 'mag niet leeg zijn');
  return v;
};
const ID = /^[A-Za-z0-9-]{1,64}$/;
const id = (v, p) => (typeof v === 'string' && ID.test(v) ? v : fail(p, 'ongeldig id'));
const bool = (v, p) => (typeof v === 'boolean' ? v : fail(p, 'geen ja/nee-waarde'));
const cents = (v, p) => (isCents(v) ? v : fail(p, `geen geldig bedrag in hele centen (max ${MAX_CENTS / 100})`));
const posCents = (v, p) => (cents(v, p) >= 0 ? v : fail(p, 'mag niet negatief zijn'));
const int = (lo, hi) => (v, p) => (Number.isInteger(v) && v >= lo && v <= hi ? v : fail(p, `moet een geheel getal tussen ${lo} en ${hi} zijn`));
const date = (v, p) => (isISODate(v) ? v : fail(p, 'ongeldige datum'));
const month = (v, p) => (isMonth(v) ? v : fail(p, 'ongeldige maand'));
const oneOf = (...xs) => (v, p) => (xs.includes(v) ? v : fail(p, 'onbekende waarde'));
const nul = (f) => (v, p) => (v === null || v === undefined ? null : f(v, p));
const list = (f, max) => (v, p) => {
  if (!Array.isArray(v)) fail(p, 'geen lijst');
  if (v.length > max) fail(p, `meer dan ${max} regels`);
  return v.map((x, i) => f(x, `${p}[${i}]`));
};
/** Bouwt een schoon object met alléén bekende velden; onbekende velden vervallen. */
const obj = (shape) => (v, p) => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) fail(p, 'geen object');
  const out = {};
  for (const k of Object.keys(shape)) out[k] = shape[k](Object.hasOwn(v, k) ? v[k] : undefined, `${p}.${k}`);
  return out;
};
const rate = int(-5000, 5000);

// --- ETF-gegevens. Elk feit draagt zijn bron en peildatum; ontbrekend blijft null en wordt nooit ingevuld.
const fact = (v) => nul(obj({ v, src: str(300, { empty: false }), asOf: date }));
const alloc = nul(obj({ items: list(obj({ name: str(80, { empty: false }), w: int(0, 10000) }), 300), scheme: str(40), src: str(300, { empty: false }), asOf: date }));
const fund = obj({
  id, isin: str(12), name: str(120, { empty: false }), symbol: str(24), symbolCurrency: str(3), index: str(120), replication: nul(oneOf('fysiek', 'synthetisch')), distribution: nul(oneOf('acc', 'dist')),
  ter: fact(int(0, 1000)), size: nul(obj({ v: int(0, 1e7), cur: str(3, { empty: false }), src: str(300, { empty: false }), asOf: date })), td: nul(obj({ v: int(-2000, 2000), period: str(40), src: str(300, { empty: false }), asOf: date })), spread: fact(int(0, 1000)), top10: fact(int(0, 10000)),
  geo: alloc, sector: alloc,
  prices: nul(obj({ src: str(300, { empty: false }), asOf: date, currency: str(3, { empty: false }), adjusted: bool, delay: str(120), points: list((v, p) => (Array.isArray(v) && v.length === 2 && isMonth(v[0]) && Number.isInteger(v[1]) && v[1] > 0 && v[1] < 1e12 ? [v[0], v[1]] : fail(p, 'ongeldige koers')), 1200) })),
  holdings: nul(obj({ src: str(300, { empty: false }), asOf: date, items: list(obj({ name: str(160), ticker: str(30), isin: str(12), country: str(80), sector: str(80), w: int(0, 1000000) }), 12000) })),
});
const etf = obj({
  funds: list(fund, 200), profile: obj({ horizon: nul(int(1, 40)), maxDrop: nul(int(0, 10000)), maxTer: nul(int(0, 1000)), maxCountry: nul(int(0, 10000)), amount: nul(posCents), buffer: nul(oneOf('ja', 'nee')), debt: nul(oneOf('ja', 'nee')) }),
  portfolios: list(obj({ id, name: str(60, { empty: false }), start: posCents, monthly: posCents, rebalance: oneOf('nooit', 'maand', 'kwartaal', 'jaar'), txCost: int(0, 500), items: list(obj({ fundId: id, w: int(0, 10000) }), 50) }), 50),
  activeId: nul(id),
  scoring: obj({ weights: obj(Object.fromEntries(Object.keys(defaultWeights()).map((k) => [k, int(0, 10)]))), period: oneOf(36, 60, 120), riskFree: int(-1000, 2000) }),
  projection: obj({ start: posCents, monthly: posCents, years: int(1, 40), returnMode: oneOf('eigen', 'historisch'), ret: nul(rate), vol: nul(int(0, 10000)), ter: nul(int(0, 1000)), inflation: nul(rate), stepUp: int(-5000, 5000), goal: nul(posCents), goalReal: bool, sims: oneOf(1000, 2000, 5000, 10000, 20000), seed: int(1, 2147483647) }),
});
const shape = obj({ schema: oneOf(SCHEMA), settings: obj({ lastBackupAt: nul(date) }), etf });

/** Controleert structuur, grenzen en verwijzingen. Geeft een schone kopie of gooit ValidationError. */
export function validateState(input) {
  const s = shape(input, 'gegevens');
  const uniq = (xs, p) => { const seen = new Set(); for (const x of xs) { if (seen.has(x.id)) fail(p, `dubbel id ${x.id}`); seen.add(x.id); } return seen; };
  const funds = uniq(s.etf.funds, 'ETF'), pf = uniq(s.etf.portfolios, 'portefeuilles');
  for (const p of s.etf.portfolios) { const seen = new Set(); for (const i of p.items) { if (!funds.has(i.fundId)) fail('portefeuilles', `${p.name} verwijst naar een onbekende ETF`); if (seen.has(i.fundId)) fail('portefeuilles', 'ETF komt dubbel voor'); seen.add(i.fundId); } }
  if (s.etf.activeId && !pf.has(s.etf.activeId)) fail('portefeuilles', 'actieve portefeuille bestaat niet');
  for (const f of s.etf.funds) if (f.prices) f.prices.points.forEach((q, i, a) => { if (i && a[i - 1][0] >= q[0]) fail('ETF', `koersen van ${f.name} staan niet op volgorde`); });
  return s;
}
