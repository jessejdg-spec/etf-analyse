// Rendement en risico uit maandkoersen. Alles geeft { ok:false, why } terug als de basis ontbreekt.
import { addMonths, monthOf, monthsBetween, today } from '../core/dates.js';

export const MIN_MONTHS = 36;
export const no = (why) => ({ ok: false, why });
export const yes = (o) => ({ ok: true, ...o });
export const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
export const sd = (a) => { const m = mean(a); return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)); };
export function maxDrawdown(idx) { let peak = -Infinity, dd = 0; for (const v of idx) { peak = Math.max(peak, v); dd = Math.min(dd, v / peak - 1); } return dd; }

/** Waarom deze koersreeks niet bruikbaar is om fondsen eerlijk te vergelijken, of null. */
export function priceProblem(f) {
  if (!f.prices || f.prices.points.length < 2) return 'geen koershistorie';
  if (f.prices.currency !== 'EUR') return `koersen in ${f.prices.currency}, niet in euro`;
  if (!f.prices.adjusted && f.distribution !== 'acc') return f.distribution === 'dist' ? 'koersen zonder uitgekeerd dividend' : 'onbekend of dividend in de koers zit';
  return null;
}
/** Laatste aaneengesloten reeks van afgeronde maanden: [[maand, koers]]. */
export function series(f, now = today()) {
  const cur = monthOf(now), pts = (f.prices?.points ?? []).filter(([m]) => m < cur);
  let i = pts.length - 1;
  while (i > 0 && monthsBetween(pts[i - 1][0], pts[i][0]) === 1) i--;
  return pts.slice(Math.max(0, i));
}
export const returnsOf = (pts) => pts.slice(1).map(([, p], i) => p / pts[i][1] - 1);

/** Kengetallen uit een reeks maandrendementen. riskFree in basispunten. */
export function stats(rs, riskFree = 0) {
  const idx = [1]; for (const r of rs) idx.push(idx.at(-1) * (1 + r));
  const cagr = idx.at(-1) ** (12 / rs.length) - 1, vol = sd(rs) * Math.sqrt(12), logs = rs.map((r) => Math.log(1 + r));
  // Verwacht jaarrendement (rekenkundig) dat bij deze lognormale verdeling hoort: nodig voor Monte Carlo.
  const expected = Math.exp(12 * mean(logs) + 6 * sd(logs) ** 2) - 1;
  let worst = null; for (let i = 0; i + 12 <= rs.length; i++) { const y = idx[i + 12] / idx[i] - 1; if (worst === null || y < worst) worst = y; }
  return { months: rs.length, total: idx.at(-1) - 1, cagr, vol, expected, ratio: vol > 0 ? (cagr - riskFree / 10000) / vol : null, drawdown: maxDrawdown(idx), worst12: worst, index: idx };
}
/** Rendement over exact de gekozen periode; alle fondsen worden over hetzelfde aantal maanden vergeleken. */
export function fundStats(f, period, riskFree = 0, now = today()) {
  const bad = priceProblem(f); if (bad) return no(bad);
  const s = series(f, now), need = period + 1;
  if (s.length < need) return no(`${Math.max(0, s.length - 1)} van ${period} maanden koershistorie`);
  const pts = s.slice(-need);
  if (monthsBetween(pts.at(-1)[0], monthOf(now)) > 3) return no(`koersen lopen maar tot ${pts.at(-1)[0]}`);
  return yes({ ...stats(returnsOf(pts), riskFree), from: pts[0][0], to: pts.at(-1)[0], points: pts });
}
/** Gezamenlijke periode van meerdere fondsen: rendementsmatrix [fonds][maand]. */
export function common(funds, now = today(), max = 600) {
  for (const f of funds) { const b = priceProblem(f); if (b) return no(`${f.name}: ${b}`); }
  const ss = funds.map((f) => series(f, now));
  const from = ss.map((s) => s[0]?.[0] ?? '9999-12').reduce((a, b) => (a > b ? a : b)), to = ss.map((s) => s.at(-1)?.[0] ?? '0000-01').reduce((a, b) => (a < b ? a : b));
  const n = from <= to ? monthsBetween(from, to) : 0;
  if (n < MIN_MONTHS) return no(`gezamenlijke koershistorie is ${n} maanden; minstens ${MIN_MONTHS} nodig`);
  if (monthsBetween(to, monthOf(now)) > 3) return no(`koersen lopen maar tot ${to}`);
  const start = n > max ? addMonths(to, -max) : from;
  return yes({ from: start, to, months: Math.min(n, max), returns: ss.map((s) => returnsOf(s.filter(([m]) => m >= start && m <= to))) });
}
export function covariance(a, b) { const x = mean(a), y = mean(b); return a.reduce((s, v, i) => s + (v - x) * (b[i] - y), 0) / (a.length - 1); }
export function correlation(a, b) { const d = sd(a) * sd(b); return d > 0 ? covariance(a, b) / d : null; }
