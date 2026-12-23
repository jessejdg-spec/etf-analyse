// Afweging: toetst een ETF of portefeuille aan criteria die de gebruiker zelf invult.
// Geen koop- of verkoopadvies: de uitkomst zegt of iets past bij de ingevulde grenzen, met de redenen erbij.
import { today } from '../core/dates.js';
import { analyze, backtest, partsOf } from './portfolio.js';
import { common, maxDrawdown, MIN_MONTHS, priceProblem, returnsOf, series } from './metrics.js';
import { allocation, combined, largest } from './spread.js';
import { holding } from './market.js';

const pc = (x, d = 1) => (x * 100).toLocaleString('nl-NL', { minimumFractionDigits: d, maximumFractionDigits: d }) + '%';
export const PROFILE_FIELDS = ['horizon', 'maxDrop', 'maxTer', 'maxCountry'];
export const profileMissing = (p) => PROFILE_FIELDS.filter((k) => p[k] === null);

/** Verzamelt de feiten van één fonds of van een portefeuille (dan met jaarlijkse of gekozen herbalancering). */
export function subject(etf, x, now = today()) {
  if (x.kind === 'fund') {
    const f = x.fund, bad = priceProblem(f), pts = bad ? [] : series(f, now);
    return { name: f.name, points: pts, why: bad ?? (pts.length <= MIN_MONTHS ? `${Math.max(0, pts.length - 1)} maanden koershistorie, minstens ${MIN_MONTHS} nodig` : null), ter: f.ter ? f.ter.v / 10000 : null, geo: allocation(f, 'country'), size: f.size };
  }
  const a = analyze(etf, x.portfolio, 0, now); if (!a.valid) return { name: x.portfolio.name, points: [], why: a.why.replace(/\.$/, ''), ter: null, geo: { ok: false, why: a.why }, size: null };
  const parts = partsOf(etf, x.portfolio).filter((p) => p.w > 0), c = common(parts.map((p) => p.fund), now);
  const pts = c.ok ? backtest(c.returns, parts.map((p) => p.w), c.from, { start: 1e9, monthly: 0, rebalance: x.portfolio.rebalance, txCost: x.portfolio.txCost }).rows.map((r) => [r.ym, r.value]) : [];
  return { name: x.portfolio.name, points: pts, why: c.ok ? null : c.why, ter: a.ter.ok ? a.ter.v : null, geo: combined(parts, 'country'), size: null };
}
/** Toetsen: { ok: true | false | null (onbekend), label, text } */
export function assess(s, p) {
  const t = [], add = (id, ok, label, text) => t.push({ id, ok, label, text }), facts = {};
  if (s.why) { add('daling', null, 'Koersdaling', s.why); add('looptijd', null, 'Looptijd', s.why); }
  else {
    const v = s.points.map((q) => q[1]), dd = -maxDrawdown(v), rs = returnsOf(s.points), y = Math.floor(rs.length / 12); facts.drawdown = dd; facts.months = rs.length;
    let w12 = null; for (let i = 0; i + 12 < v.length; i++) { const r = v[i + 12] / v[i] - 1; if (w12 === null || r < w12) w12 = r; } facts.worst12 = w12;
    add('daling', dd <= p.maxDrop / 10000, 'Koersdaling', `Grootste daling in ${y} jaar historie: ${pc(dd)}. Jij accepteert hooguit ${pc(p.maxDrop / 10000, 0)}.`);
    const h = holding(s.points, p.horizon * 12); facts.holding = h;
    if (p.horizon < 5) add('looptijd', false, 'Looptijd', `${p.horizon} jaar is kort voor beleggen in aandelen.${h ? ` In het verleden eindigde ${pc(h.loss, 0)} van de perioden van ${p.horizon} jaar met verlies.` : ''}`);
    else if (!h) add('looptijd', null, 'Looptijd', `De koershistorie (${y} jaar) is te kort om perioden van ${p.horizon} jaar te beoordelen.`);
    else add('looptijd', h.loss <= 0.1, 'Looptijd', `Van alle perioden van ${p.horizon} jaar eindigde ${pc(h.loss, 0)} met verlies; het slechtste resultaat was ${pc(h.worst)}.`);
  }
  if (s.ter === null) add('kosten', null, 'Kosten', 'De lopende kosten zijn onbekend.'); else add('kosten', s.ter <= p.maxTer / 10000 + 1e-12, 'Kosten', `${pc(s.ter, 2)} per jaar. Jouw grens is ${pc(p.maxTer / 10000, 2)}.`);
  if (!s.geo.ok) add('spreiding', null, 'Spreiding', 'De landenverdeling is onbekend.'); else { const l = largest(s.geo); add('spreiding', l.w <= p.maxCountry / 10000, 'Spreiding', `${l.name} is ${pc(l.w)}. Jouw grens is ${pc(p.maxCountry / 10000, 0)}.`); }
  if (s.size && s.size.v < 100) add('omvang', false, 'Fondsomvang', `Klein fonds (${s.size.v} miljoen ${s.size.cur}): grotere kans op opheffing.`);
  const no = t.filter((x) => x.ok === false).length, unk = t.filter((x) => x.ok === null).length;
  // Bij onbekende gegevens nooit "past": eerst moet duidelijk zijn wat er ontbreekt.
  const verdict = no ? (no >= 2 || t.find((x) => x.id === 'daling')?.ok === false ? 'past niet' : 'past deels') : unk ? 'onvoldoende' : 'past';
  return { name: s.name, tests: t, verdict, facts };
}
export const VERDICT = { past: 'Past bij je criteria', 'past deels': 'Past deels bij je criteria', 'past niet': 'Past niet bij je criteria', onvoldoende: 'Onvoldoende gegevens' };
/** Wat eerst geregeld moet zijn, los van welk fonds ook. */
export function firstThings(p) {
  const o = []; if (p.buffer === 'nee') o.push('Je hebt nog geen buffer. Moet je bij een tegenvaller verkopen tijdens een daling, dan maak je het verlies definitief.'); if (p.debt === 'ja') o.push('Je hebt een lening met hoge rente. Aflossen levert die rente zeker op; een beleggingsrendement is onzeker.'); if (p.buffer === null || p.debt === null) o.push('Vul in of je een buffer en dure schulden hebt. Dat weegt zwaarder dan de keuze tussen fondsen.'); return o;
}
