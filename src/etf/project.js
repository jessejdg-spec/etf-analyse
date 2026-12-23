// Koppelt portefeuille en aannames aan de simulatie. Verzint niets: ontbreekt invoer, dan is er geen uitkomst.
import { analyze } from './portfolio.js';
import { chance, simulate } from './montecarlo.js';

export const activeOf = (etf) => etf.portfolios.find((p) => p.id === etf.activeId) ?? null;
export function projectionInputs(state, now) {
  const e = state.etf, q = e.projection, p = activeOf(e), a = p ? analyze(e, p, e.scoring.riskFree, now) : null, missing = [];
  const pick = (own, auto, label, why) => { if (own !== null) return { v: own, src: 'eigen invoer' }; if (auto) return auto; missing.push(why ? `${label} (${why})` : label); return { v: null, src: 'ontbreekt' }; };
  if (p && !a.valid) missing.push(a.why);
  const hist = q.returnMode === 'historisch';
  const ret = hist ? (a?.valid && a.history.ok ? { v: Math.round(a.history.expected * 10000), src: `historie ${a.history.from} t/m ${a.history.to}` } : (missing.push(`historisch rendement (${a?.valid ? a.history.why : 'geen geldige portefeuille'})`), { v: null, src: 'ontbreekt' })) : pick(q.ret, null, 'verwacht rendement');
  const vol = pick(q.vol, a?.valid && a.risk.ok ? { v: Math.round(a.risk.vol * 10000), src: `portefeuille, ${a.risk.months} maanden` } : null, 'volatiliteit', a?.valid ? a.risk.why : null);
  const ter = pick(q.ter, a?.valid && a.ter.ok ? { v: a.ter.v * 10000, src: 'gewogen kosten van je portefeuille' } : null, 'fondskosten', a?.valid ? a.ter.why : null);
  const infl = pick(q.inflation, null, 'inflatie');
  return { portfolio: p, analysis: a, start: p ? p.start : q.start, monthly: p ? p.monthly : q.monthly, ret, vol, ter, infl, hist, missing, q };
}
const cache = new Map();
export function project(state, now) {
  const i = projectionInputs(state, now), q = i.q;
  if (i.missing.length) return { ok: false, inputs: i, why: i.missing };
  if (i.start === 0 && i.monthly === 0) return { ok: false, inputs: i, why: ['startkapitaal of maandelijkse inleg'] };
  const r = i.ret.v / 10000, vol = i.vol.v / 10000, c = i.ter.v / 10000, infl = i.infl.v / 10000;
  // Historisch rendement is al ná kosten: dan niet nogmaals aftrekken. Zonder kosten = teruggerekend.
  const fee = i.hist ? 0 : c, gross = i.hist ? (1 + r) / (1 - c) - 1 : r, V = (o) => ({ r, vol, fee, ...o });
  const variants = [V({}), V({ contrib: 0.75 }), V({ contrib: 1.25 }), V({ r: r - 0.02 }), V({ r: r - 0.01 }), V({ r: r + 0.01 }), V({ r: r + 0.02 }), V({ r: gross, fee: 0 }), V({ r: gross, fee: Math.min(0.99, c + 0.005) })];
  const goal = q.goal ? (q.goalReal ? q.goal * Math.pow(1 + infl, q.years) : q.goal) : null;
  const key = JSON.stringify([i.start, i.monthly, q.stepUp, q.years, infl, q.sims, q.seed, variants, goal]);
  let res = cache.get(key);
  if (!res) {
    const s = simulate({ start: i.start, monthly: i.monthly, stepUp: q.stepUp / 10000, years: q.years, inflation: infl, sims: q.sims, seed: q.seed, variants });
    const names = ['Zoals ingevuld', 'Inleg 25% lager', 'Inleg 25% hoger', 'Rendement 2 procentpunt lager', 'Rendement 1 procentpunt lager', 'Rendement 1 procentpunt hoger', 'Rendement 2 procentpunt hoger', 'Zonder fondskosten', 'Fondskosten 0,50 procentpunt hoger'];
    const effects = s.end.map((e, k) => ({ name: names[k], median: e.median, p10: e.p10, p90: e.p90, paid: e.paid, goal: goal === null ? null : chance(e.sorted, (v) => v >= goal).p }));
    res = { rows: s.rows, paid: s.paid, median: s.end[0].median, mean: s.end[0].mean, effects, goalChance: goal === null ? null : chance(s.end[0].sorted, (v) => v >= goal), loss: chance(s.end[0].sorted, (v) => v < s.paid), costEffect: s.end[7].median - s.end[0].median };
    if (cache.size > 8) cache.clear(); cache.set(key, res);
  }
  return { ok: true, inputs: i, goal, ...res };
}
