// Fictieve ETF's voor demo en tests. Namen, koersen en posities zijn verzonnen en hebben geen enkel bestaand fonds als bron.
import { addMonths, monthEnd, monthOf } from '../core/dates.js';
import { emptyEtf, emptyState, validateState } from '../core/model.js';
import { normals, rng } from './montecarlo.js';

const LAND = ['Fictief-Noord', 'Fictief-Zuid', 'Fictief-Oost', 'Fictief-West', 'Fictief-Midden', 'Eilandrijk'], SECT = ['Technologie', 'Financieel', 'Industrie', 'Zorg', 'Consumptie', 'Energie', 'Nut'];
export function demoEtf(now) {
  const z = normals(77), u = rng(99), cur = monthOf(now), first = addMonths(cur, -133), src = 'Verzonnen demogegevens', asOf = monthEnd(addMonths(cur, -1));
  const market = Array.from({ length: 132 }, () => z()), growth = Array.from({ length: 132 }, () => z());
  const co = Array.from({ length: 160 }, (_, i) => ({ name: `Fictief Bedrijf ${String(i + 1).padStart(3, '0')}`, country: LAND[Math.min(5, Math.floor(u() ** 1.6 * 6))], sector: SECT[Math.floor(u() * 7)] }));
  const mk = (id, name, o) => {
    const pts = [[first, 500000]]; let p = 500000;
    for (let t = 0; t < 132; t++) { p *= Math.exp(o.mu / 12 + (o.vol / Math.sqrt(12)) * (o.b * market[t] + o.g * growth[t] + Math.sqrt(Math.max(0, 1 - o.b ** 2 - o.g ** 2)) * z())); pts.push([addMonths(first, t + 1), Math.round(p)]); }
    const pick = co.filter(o.pick), raw = pick.map((_, i) => 1 / (i + o.flat)), t = raw.reduce((a, b) => a + b, 0), w = raw.map((x) => Math.floor((x / t) * 1e6)); w[0] += 1e6 - w.reduce((a, b) => a + b, 0);
    const F = (v) => ({ v, src, asOf });
    return { id, isin: '', name, symbol: o.sym, symbolCurrency: 'EUR', index: 'Fictieve index', replication: o.rep ?? 'fysiek', distribution: o.dist ?? 'acc', ter: o.ter === null ? null : F(o.ter), size: { v: o.size, cur: 'EUR', src, asOf }, td: { v: o.td, period: '5 jaar', src, asOf }, spread: F(o.spread), top10: null, geo: null, sector: null,
      prices: o.short ? { src, asOf, currency: 'EUR', adjusted: true, delay: 'fictief', points: pts.slice(-o.short) } : { src, asOf, currency: 'EUR', adjusted: true, delay: 'fictief', points: pts },
      holdings: o.noHold ? null : { src, asOf, items: pick.map((c, i) => ({ ...c, ticker: `F${i}`, isin: '', w: w[i] })) } };
  };
  const e = emptyEtf();
  e.funds = [
    mk('demo-e1', 'Fictief Wereld ETF', { sym: 'FICT1', mu: 0.075, vol: 0.14, b: 0.95, g: 0.1, ter: 15, size: 8200, td: -8, spread: 4, flat: 9, pick: () => true }),
    mk('demo-e2', 'Fictief Opkomend ETF', { sym: 'FICT2', mu: 0.05, vol: 0.19, b: 0.7, g: 0, ter: 22, size: 1500, td: -31, spread: 12, flat: 6, pick: (c) => ['Fictief-Oost', 'Fictief-Zuid', 'Eilandrijk'].includes(c.country) }),
    mk('demo-e3', 'Fictief Technologie ETF', { sym: 'FICT3', mu: 0.13, vol: 0.24, b: 0.75, g: 0.55, ter: 35, size: 640, td: -20, spread: 9, flat: 1.5, pick: (c) => c.sector === 'Technologie' }),
    mk('demo-e4', 'Fictief Dividend ETF', { sym: 'FICT4', mu: 0.055, vol: 0.12, b: 0.85, g: -0.3, ter: 38, size: 310, td: -45, spread: 18, flat: 8, dist: 'dist', pick: (c) => ['Financieel', 'Nut', 'Energie', 'Consumptie'].includes(c.sector) }),
    mk('demo-e5', 'Fictief Klein Fonds ETF', { sym: 'FICT5', mu: 0.06, vol: 0.2, b: 0.8, g: 0.2, ter: 65, size: 38, td: -90, spread: 42, flat: 5, rep: 'synthetisch', pick: (c, i) => i % 3 === 0 }),
    mk('demo-e6', 'Fictief Nieuw Thema ETF', { sym: 'FICT6', mu: 0.2, vol: 0.28, b: 0.6, g: 0.6, ter: null, size: 120, td: 0, spread: 25, flat: 1, short: 15, noHold: true, pick: () => true }),
  ];
  e.portfolios = [
    { id: 'demo-p1', name: 'Wereld en opkomend', start: 1078047, monthly: 25000, rebalance: 'jaar', txCost: 10, items: [{ fundId: 'demo-e1', w: 8500 }, { fundId: 'demo-e2', w: 1500 }] },
    { id: 'demo-p2', name: 'Met extra technologie', start: 1078047, monthly: 25000, rebalance: 'jaar', txCost: 10, items: [{ fundId: 'demo-e1', w: 6000 }, { fundId: 'demo-e2', w: 1000 }, { fundId: 'demo-e3', w: 3000 }] },
  ];
  e.activeId = 'demo-p1'; Object.assign(e.profile, { horizon: 7, maxDrop: 3000, maxTer: 40, maxCountry: 6000, amount: 500000, buffer: 'ja', debt: 'nee' }); Object.assign(e.projection, { goal: 15000000, ret: 500, inflation: 220 });
  return e;
}
export const demoState = (now) => validateState({ ...emptyState(), etf: demoEtf(now) });
