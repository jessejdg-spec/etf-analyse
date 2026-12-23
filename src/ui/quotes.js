// Koersen: laat zien hoe de fondsen bewegen en werkt zichzelf bij zodra de back-end nieuwe gegevens publiceert.
import { addDays, fmtDate, fmtMonthShort } from '../core/dates.js';
import { chartCard, line } from './charts.js';
import { btn, card, h, select, table } from './dom.js';
import { p1, p2 } from './etf-common.js';
import { head } from './head.js';

const arrow = (x, f = p2) => (x === null || x === undefined ? h('span', { class: 'muted' }, '–') : h('span', { class: x > 0 ? 'good' : x < 0 ? 'bad' : null }, `${x > 0 ? '▲' : x < 0 ? '▼' : '■'} ${f(Math.abs(x))}`));
const money = (v, cur) => (v === null ? '–' : (v / 10000).toLocaleString('nl-NL', { style: 'currency', currency: cur || 'EUR' }));
const RANGES = { m1: ['1 maand', 30], m3: ['3 maanden', 91], y1: ['1 jaar', 12], y3: ['3 jaar', 36], y5: ['5 jaar', 60], all: ['Alles', 999] };
const stamp = (iso) => new Date(iso).toLocaleString('nl-NL', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

/** Verandering in procenten vanaf hetzelfde beginpunt voor alle gekozen fondsen. */
export function lines(m, ids, range) {
  const day = range === 'm1' || range === 'm3', src = new Map(ids.map((id) => [id, day ? m.daily[id] ?? [] : m.funds.find((f) => f.id === id)?.prices?.points ?? []]).filter(([, s]) => s.length > 1)); if (!src.size) return { x: [], rows: [], day };
  const end = [...src.values()].map((s) => s.at(-1)[0]).sort().at(-1), from = day ? addDays(end, -RANGES[range][1]) : null;
  const cut = new Map([...src].map(([id, s]) => [id, day ? s.filter((q) => q[0] >= from) : s.slice(-(RANGES[range][1] + 1))])), first = [...cut.values()].map((s) => s[0]?.[0] ?? '').sort().at(-1), x = [...new Set([...cut.values()].flatMap((s) => s.map((q) => q[0])))].filter((d) => d >= first).sort();
  return { day, x, rows: [...cut].map(([id, s]) => { const map = new Map(s), base = s.find((q) => q[0] >= first)?.[1]; let last = null; return { id, v: x.map((d) => { if (map.has(d)) last = map.get(d); return last === null ? null : (last / base - 1) * 100; }) }; }) };
}
export default function quotes(app) {
  const m = app.market, { ui } = app, top = head('Koersen', btn('Nu controleren', () => app.refresh(true)));
  if (!m) return h('div', null, top, card('Nog geen koersen', h('p', null, 'De back-end heeft nog geen gegevens gepubliceerd, of is nu niet bereikbaar. De pagina probeert het vanzelf opnieuw.')));
  ui.range ??= 'm3'; ui.on ??= new Set(m.funds.slice(0, 5).map((f) => f.id)); const col = (t, id) => t.c[m.funds.findIndex((f) => f.id === id) % 8], nm = new Map(m.funds.map((f) => [f.id, f.name])), l = lines(m, [...ui.on], ui.range), bad = m.log.filter((x) => !x.ok), age = (Date.now() - Date.parse(m.generatedAt)) / 864e5;
  return h('div', null, top, h('p', { class: 'muted lead', role: 'status' }, app.demo ? 'Nagebootste koersen: elke vijf seconden een verzonnen handelsdag.' : `Laatste analyse: ${stamp(m.generatedAt)}. Slotkoersen, dus niet realtime. Deze pagina kijkt elke tien minuten of er iets nieuws is.`),
    age > 4.5 ? h('p', { class: 'note warn' }, 'De back-end heeft al ruim vier dagen niets nieuws gepubliceerd. Kijk op GitHub bij Actions of het schema nog aanstaat.') : null,
    bad.length ? h('p', { class: 'note warn' }, `Niet bijgewerkt: ${bad.map((x) => `${x.symbol} (${x.text})`).join('; ')}. Hier staan nog de vorige koersen.`) : null,
    h('div', { class: 'tiles' }, m.funds.map((f) => { const c = m.analysis[f.id].changes; return h('div', { class: 'tile' + (app.fresh.has(f.id) ? ' fresh' : '') }, h('span', null, f.name), h('strong', null, money(c.last, f.symbolCurrency)), h('span', null, arrow(c.day), h('span', { class: 'muted small' }, c.date ? ` op ${fmtDate(c.date)}` : ' nog geen dagkoers'))); })),
    chartCard({ title: 'Koersverandering vergeleken', chips: ['werkelijk'], height: 340, note: `In procenten vanaf hetzelfde beginpunt. ${l.day ? 'Dagkoersen.' : 'Maandkoersen, met dividend herbelegd.'}`, controls: h('div', { class: 'filters inline' }, h('label', null, 'Periode', select(Object.entries(RANGES).map(([k, v]) => [k, v[0]]), ui.range, (v) => { ui.range = v; app.render(); })), h('fieldset', { class: 'checks' }, h('legend', null, 'ETF’s'), m.funds.map((f) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: ui.on.has(f.id), onchange: (e) => { if (e.target.checked) ui.on.add(f.id); else ui.on.delete(f.id); app.render(); } }), f.name)))),
      head: [l.day ? 'Datum' : 'Maand', ...l.rows.map((r) => ({ label: nm.get(r.id), num: 1 }))], rows: () => l.x.map((d, i) => [l.day ? fmtDate(d) : fmtMonthShort(d), ...l.rows.map((r) => (r.v[i] === null ? '–' : p1(r.v[i] / 100)))]).reverse(),
      build: (t) => ({ type: 'line', tick: (v) => v.toLocaleString('nl-NL') + '%', fmt: (i) => (i.parsed.y > 0 ? '+' : '') + i.parsed.y.toLocaleString('nl-NL', { maximumFractionDigits: 1 }) + '%', data: { labels: l.x.map((d) => (l.day ? `${+d.slice(8)} ${fmtMonthShort(d.slice(0, 7)).slice(0, 3)}` : fmtMonthShort(d))), datasets: l.rows.map((r) => line(nm.get(r.id), r.v, col(t, r.id))) } }) }),
    card('Verandering per periode', table(['ETF', ...['1 dag', '1 week', '1 maand', '3 maanden', '12 maanden', 'Onder hoogste stand'].map((x) => ({ label: x, num: 1 }))], m.funds.map((f) => { const a = m.analysis[f.id], c = a.changes; return [f.name, arrow(c.day), arrow(c.week), arrow(c.month), arrow(c.quarter), arrow(a.year), a.fromPeak === undefined ? '–' : p1(Math.abs(a.fromPeak))]; })), h('p', { class: 'muted small' }, 'Dag tot drie maanden: kale slotkoersen. Twaalf maanden en hoogste stand: maandkoersen met dividend herbelegd. ' + (app.demo ? 'Verzonnen gegevens.' : 'Bron: Alpha Vantage.'))),
    h('h2', { class: 'section' }, 'Analyse van de back-end'), h('div', { class: 'grid2' }, m.funds.map((f) => { const a = m.analysis[f.id]; return card(f.name, h('ul', { class: 'notes' }, a.notes.map((n) => h('li', null, h('span', { class: 'kind k-' + n.kind.replace(' ', '') }, n.kind), h('span', null, n.text)))), a.holding.length ? table(['Aangehouden', { label: 'Eindigde lager', num: 1 }, { label: 'Slechtste', num: 1 }, { label: 'Midden', num: 1 }], a.holding.map((x) => [`${x.months / 12} jaar`, p1(x.loss), p1(x.worst), p1(x.median)])) : null); })),
    m.correlations ? card('Bewegen ze samen?', table(['', ...m.correlations.ids.map((_, i) => ({ label: String(i + 1), num: 1 }))], m.correlations.ids.map((id, i) => [`${i + 1}. ${nm.get(id)}`, ...m.correlations.m[i].map((v) => (v === null ? '–' : v.toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })))])), h('p', { class: 'muted small' }, `1 = volledig samen, 0 = los van elkaar. ${m.correlations.months} maanden.`)) : null,
    h('p', { class: 'muted small' }, 'Koersen uit het verleden voorspellen geen toekomstige koersen.'));
}
