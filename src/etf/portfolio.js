// Portefeuille: risico, historie, kosten en herbalancering.
import { addMonths, monthNo, today } from '../core/dates.js';
import { roundCents } from '../core/money.js';
import { common, correlation, covariance, no, stats, yes } from './metrics.js';
import { combined, lookThrough, overlap } from './spread.js';

export const weightSum = (p) => p.items.reduce((a, i) => a + i.w, 0);
export const partsOf = (etf, p) => p.items.map((i) => ({ fund: etf.funds.find((f) => f.id === i.fundId), w: i.w / 10000 }));
export const REBALANCE = { nooit: 'Nooit', maand: 'Elke maand', kwartaal: 'Elk kwartaal', jaar: 'Elk jaar' };
const due = (mode, m) => mode === 'maand' || (mode === 'kwartaal' && m % 3 === 0) || (mode === 'jaar' && m === 12);

/**
 * Historische simulatie. Per maand: rendement → herbalanceren → inleg volgens de doelverdeling.
 * start en monthly in centen; txCost in basispunten over elk aan- of verkoopbedrag.
 * Fondskoersen zijn al ná TER: die wordt hier dus niet nogmaals afgetrokken.
 */
export function backtest(returns, w, from, { start, monthly, rebalance, txCost }) {
  const c = txCost / 10000, n = returns[0].length; let v = w.map((x) => start * x * (1 - c)), costs = start * c, paid = start;
  const rows = [{ ym: from, value: v.reduce((a, b) => a + b, 0), paid }];
  for (let t = 0; t < n; t++) {
    const ym = addMonths(from, t + 1);
    v = v.map((x, i) => x * (1 + returns[i][t]));
    if (due(rebalance, monthNo(ym))) { const T = v.reduce((a, b) => a + b, 0), cost = c * v.reduce((a, x, i) => a + Math.abs(x - T * w[i]), 0); costs += cost; v = w.map((x) => (T - cost) * x); }
    if (monthly) { v = v.map((x, i) => x + monthly * w[i] * (1 - c)); costs += monthly * c; paid += monthly; }
    rows.push({ ym, value: v.reduce((a, b) => a + b, 0), paid });
  }
  const T = v.reduce((a, b) => a + b, 0);
  return { rows: rows.map((r) => ({ ...r, value: roundCents(r.value) })), end: roundCents(T), paid, costs: roundCents(costs), drift: v.map((x) => (T > 0 ? x / T : 0)) };
}
/** Volledige analyse. Elk onderdeel kan afzonderlijk 'onvoldoende gegevens' zijn. */
export function analyze(etf, p, riskFree = 0, now = today()) {
  const total = weightSum(p), parts = partsOf(etf, p).filter((x) => x.w > 0);
  if (!parts.length) return { valid: false, total, why: 'Voeg ETF’s toe en geef ze een gewicht.' };
  if (total !== 10000) return { valid: false, total, why: `De verdeling is ${(total / 100).toLocaleString('nl-NL')}% in plaats van 100%.` };
  const w = parts.map((x) => x.w), funds = parts.map((x) => x.fund), noTer = funds.filter((f) => !f.ter);
  const ter = noTer.length ? no(`TER ontbreekt van ${noTer.map((f) => f.name).join(', ')}`) : yes({ v: parts.reduce((a, x) => a + x.w * x.fund.ter.v, 0) / 10000 });
  const c = common(funds, now); let risk = c, history = c, corr = c;
  if (c.ok) {
    const R = c.returns, S = R.map((a) => R.map((b) => covariance(a, b))), Sw = S.map((r) => r.reduce((a, x, j) => a + x * w[j], 0)), varP = w.reduce((a, x, i) => a + x * Sw[i], 0), vol = Math.sqrt(Math.max(0, varP) * 12);
    risk = yes({ vol, months: c.months, from: c.from, to: c.to, contrib: w.map((x, i) => (varP > 0 ? (x * Sw[i]) / varP : 0)), single: S.map((r, i) => Math.sqrt(r[i] * 12)), undiversified: w.reduce((a, x, i) => a + x * Math.sqrt(S[i][i] * 12), 0) });
    corr = yes({ m: R.map((a) => R.map((b) => correlation(a, b))), months: c.months });
    const base = { start: 1e9, monthly: 0, txCost: p.txCost }, unit = backtest(R, w, c.from, { ...base, rebalance: p.rebalance }), rs = unit.rows.slice(1).map((r, i) => r.value / unit.rows[i].value - 1);
    const money = { start: p.start, monthly: p.monthly, txCost: p.txCost };
    history = yes({ ...stats(rs, riskFree), from: c.from, to: c.to, money: backtest(R, w, c.from, { ...money, rebalance: p.rebalance }),
      compare: Object.keys(REBALANCE).map((k) => { const u = backtest(R, w, c.from, { ...base, rebalance: k }), q = u.rows.slice(1).map((r, i) => r.value / u.rows[i].value - 1), s = stats(q, riskFree); return { mode: k, cagr: s.cagr, vol: s.vol, drawdown: s.drawdown, drift: u.drift, end: backtest(R, w, c.from, { ...money, rebalance: k }).end }; }) });
  }
  const ov = funds.map((a, i) => funds.map((b, j) => (i === j ? null : overlap(a, b))));
  return { valid: true, total, parts, ter, risk, history, corr, geo: combined(parts, 'country'), sector: combined(parts, 'sector'), overlap: ov, look: lookThrough(parts) };
}
