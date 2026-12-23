// Marktanalyse. Draait in de back-end; zuivere functies, dus ook los te testen.
import { addDays, dayNumber, fmtDate, fmtMonth } from '../core/dates.js';
import { correlation, common, maxDrawdown, returnsOf, sd, series, priceProblem } from './metrics.js';

const pc = (x, d = 1) => (x * 100).toLocaleString('nl-NL', { minimumFractionDigits: d, maximumFractionDigits: d }) + '%';
/** Laatste slotkoers op of vóór een datum. */
const at = (daily, date) => { let r = null; for (const q of daily) if (q[0] <= date) r = q; else break; return r; };
/** Koersverandering over kalenderperioden, uit dagkoersen [[datum, koers]]. Alleen als de reeks ver genoeg teruggaat. */
export function changes(daily) {
  if (!daily || daily.length < 2) return { last: null, date: null, day: null, week: null, month: null, quarter: null };
  const [date, last] = daily.at(-1), f = (days) => { const from = addDays(date, -days), q = at(daily, from); return q && dayNumber(from) - dayNumber(q[0]) <= 10 ? last / q[1] - 1 : null; };
  return { last, date, day: last / daily.at(-2)[1] - 1, week: f(7), month: f(30), quarter: f(91) };
}
/** Hoe vaak eindigde een belegging na `months` maanden lager? Over alle overlappende startmaanden. */
export function holding(points, months) {
  const n = points.length - months; if (n < 24) return null; const r = []; for (let i = 0; i < n; i++) r.push(points[i + months][1] / points[i][1] - 1); const s = [...r].sort((a, b) => a - b);
  return { months, periods: n, loss: r.filter((x) => x < 0).length / n, worst: s[0], median: s[Math.floor((n - 1) / 2)], best: s.at(-1) };
}
export function analyzeMarket(f, daily, now) {
  const ch = changes(daily), bad = priceProblem(f), pts = bad ? [] : series(f, now), out = { changes: ch, holding: [], notes: [] };
  if (ch.date) { const d = dayNumber(now) - dayNumber(ch.date); if (d > 6) out.notes.push({ kind: 'let op', text: `De laatste dagkoers is van ${fmtDate(ch.date)}.` }); }
  if (pts.length < 13) { out.notes.push({ kind: 'onvoldoende', text: `Te weinig koershistorie voor een analyse${bad ? `: ${bad}` : ''}.` }); return out; }
  const p = pts.map((q) => q[1]), last = p.at(-1), y = last / p.at(-13) - 1, peak = Math.max(...p), from = last / peak - 1, avg = p.slice(-10).reduce((a, b) => a + b, 0) / Math.min(10, p.length), rs = returnsOf(pts), dd = maxDrawdown(p), long = sd(rs) * Math.sqrt(12);
  out.year = y; out.fromPeak = from; out.drawdown = dd; out.vol = long; out.months = rs.length; out.holding = [12, 36, 60, 120].map((m) => holding(pts, m)).filter(Boolean);
  out.notes.push({ kind: 'feit', text: `In twaalf maanden ${y >= 0 ? 'steeg' : 'daalde'} de koers ${pc(Math.abs(y))} (t/m ${fmtMonth(pts.at(-1)[0])}).` });
  out.notes.push({ kind: 'feit', text: from > -0.005 ? 'De koers staat op of vlak bij de hoogste maandstand in deze reeks.' : `De koers staat ${pc(-from)} onder de hoogste maandstand in deze reeks.` });
  out.notes.push({ kind: 'feit', text: `De koers ligt ${last >= avg ? 'boven' : 'onder'} het gemiddelde van tien maanden.` });
  if (daily?.length >= 60) { const dr = daily.slice(-61).map((q) => q[1]), v = sd(dr.slice(1).map((x, i) => x / dr[i] - 1)) * Math.sqrt(252); out.recentVol = v; if (v > long * 1.4) out.notes.push({ kind: 'let op', text: `De schommelingen zijn de laatste maanden groter dan normaal: ${pc(v)} tegenover ${pc(long)} per jaar.` }); else if (v < long * 0.6) out.notes.push({ kind: 'feit', text: `Het is rustiger dan normaal: schommelingen van ${pc(v)} tegenover ${pc(long)} per jaar.` }); }
  out.notes.push({ kind: 'risico', text: `Grootste daling in ${Math.floor(rs.length / 12)} jaar historie: ${pc(-dd)}.` });
  const h = out.holding.at(-1); if (h) out.notes.push({ kind: 'risico', text: `Van alle perioden van ${h.months / 12} jaar eindigde ${pc(h.loss, 0)} met verlies (${h.periods} overlappende perioden).` });
  return out;
}
export function correlations(funds, now) { const ok = funds.filter((f) => !priceProblem(f)); if (ok.length < 2) return null; const c = common(ok, now); if (!c.ok) return null; return { ids: ok.map((f) => f.id), months: c.months, m: c.returns.map((a) => c.returns.map((b) => correlation(a, b))) }; }
