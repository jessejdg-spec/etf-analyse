// DOM-hulp. Tekst komt altijd als tekstknooppunt in de pagina, nooit als HTML.
import { parseAmount, parsePct, pctInput, toInput } from '../core/money.js';
import { isISODate, isMonth } from '../core/dates.js';

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') Object.assign(el.style, v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'selected' || k === 'multiple' || k === 'open' || k === 'required' || k === 'indeterminate') el[k] = !!v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  add(el, kids);
  return el;
}
function add(el, kids) { for (const k of kids.flat(Infinity)) if (k !== null && k !== undefined && k !== false) el.append(k instanceof Node ? k : document.createTextNode(String(k))); }
/** Vervangt de inhoud van een element; slaat lege waarden over. */
export const fill = (el, ...kids) => { el.replaceChildren(); add(el, kids); };
export const btn = (label, onclick, cls = '', extra = {}) => h('button', { type: 'button', class: 'btn ' + cls, onclick, ...extra }, label);
export const select = (options, value, onchange, extra = {}) => {
  const s = h('select', { onchange: (e) => onchange?.(e.target.value, e), ...extra }, options.map((o) => (o.options ? h('optgroup', { label: o.label }, o.options.map(([v, l]) => h('option', { value: v }, l))) : h('option', { value: o[0] }, o[1]))));
  s.value = value ?? ''; return s;
};
export const chip = (kind) => h('span', { class: 'chip chip-' + kind }, { werkelijk: 'Werkelijk', begroot: 'Begroot', voorspeld: 'Voorspeld' }[kind]);
export const empty = (title, text, ...actions) => h('div', { class: 'empty' }, h('h3', null, title), h('p', null, text), actions.length ? h('div', { class: 'row' }, actions) : null);
export const card = (title, ...kids) => h('section', { class: 'card' }, title ? h('h2', null, title) : null, kids);
export function table(head, rows, { cls = '', caption } = {}) {
  const num = head.map((x) => typeof x === 'object' && x?.num), lab = head.map((x) => (typeof x === 'object' ? x.label : x));
  return h('div', { class: 'table-wrap' }, h('table', { class: cls }, caption ? h('caption', null, caption) : null,
    h('thead', null, h('tr', null, lab.map((l, i) => h('th', { scope: 'col', class: num[i] ? 'num' : null }, l)))),
    h('tbody', null, rows.map((r) => h('tr', { class: r.cls }, (r.cells ?? r).map((c, i) => h('td', { class: num[i] ? 'num' : typeof c === 'string' && /^\d\d-\d\d-\d{4}$/.test(c) ? 'nowrap' : null }, c)))))));
}

export function toast(msg, kind = 'ok') {
  let box = document.querySelector('.toasts');
  if (!box) document.body.append((box = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' })));
  const t = h('div', { class: 'toast toast-' + kind }, msg); box.append(t);
  setTimeout(() => t.remove(), kind === 'fout' ? 9000 : 4500);
}
function openDialog(content, cls = '') {
  const d = h('dialog', { class: cls }, content);
  d.addEventListener('close', () => d.remove());
  document.body.append(d); d.showModal(); return d;
}
/** Bevestiging. `type`: woord dat de gebruiker moet overtypen bij onomkeerbare acties. */
export function confirmBox({ title, text, action = 'Doorgaan', danger = false, type = null }) {
  return new Promise((ok) => {
    let res = false;
    const go = h('button', { type: 'submit', class: 'btn ' + (danger ? 'danger' : 'primary'), disabled: !!type }, action);
    const d = openDialog(h('form', { onsubmit: (e) => { e.preventDefault(); res = true; d.close(); } }, h('h2', null, title), [].concat(text).map((t) => h('p', null, t)),
      type ? h('label', { class: 'field' }, h('span', null, `Typ ${type} om te bevestigen`), h('input', { type: 'text', autocomplete: 'off', oninput: (e) => { go.disabled = e.target.value.trim() !== type; } })) : null,
      h('div', { class: 'row end' }, btn('Annuleren', () => d.close()), go)));
    d.addEventListener('close', () => ok(res));
  });
}

let fid = 0;
/** Eén formulierveld. Geeft { el, read } terug; read() → {value} of {error}. */
export function field(f, value) {
  const id = 'f' + ++fid, common = { id, name: f.name, 'aria-describedby': id + 'h', autocomplete: f.autocomplete ?? 'off' };
  let input;
  if (f.type === 'select') input = select(f.options, value ?? f.options[0]?.[0], f.onchange, common);
  else if (f.type === 'checkbox') input = h('input', { ...common, type: 'checkbox', checked: !!value });
  else if (f.type === 'textarea') input = h('textarea', { ...common, rows: 3, maxlength: f.max ?? 500 }, value ?? '');
  else if (f.type === 'money') input = h('input', { ...common, type: 'text', inputmode: 'decimal', placeholder: '0,00', value: toInput(value) });
  else if (f.type === 'pct') input = h('input', { ...common, type: 'text', inputmode: 'decimal', value: pctInput(value) });
  else if (f.type === 'int') input = h('input', { ...common, type: 'number', min: f.min, max: f.max, step: 1, value: value ?? '' });
  else input = h('input', { ...common, type: f.type ?? 'text', maxlength: f.type === 'month' || f.type === 'date' ? null : f.max ?? 200, placeholder: f.type === 'month' ? 'JJJJ-MM' : null, value: value ?? '' });
  const err = h('span', { class: 'err', role: 'alert' }), hint = h('span', { class: 'hint', id: id + 'h' }, f.hint ?? '');
  const el = f.type === 'checkbox' ? h('label', { class: 'field check' }, input, h('span', null, f.label), hint, err) : h('label', { class: 'field' }, h('span', null, f.label, f.unit ? h('em', null, f.unit) : null), input, hint, err);
  const read = () => {
    const raw = f.type === 'checkbox' ? input.checked : input.value.trim();
    let v = raw, e = null;
    if (f.type === 'checkbox' || f.type === 'select') v = raw;
    else if (raw === '') { v = ['money', 'pct', 'int', 'date', 'month'].includes(f.type) ? null : ''; if (f.required) e = 'Vul dit veld in.'; }
    else if (f.type === 'money') { v = parseAmount(raw); if (v === null) e = 'Geen eenduidig bedrag. Voorbeeld: 1.234,56'; else if (v < 0 && !f.negative) e = 'Vul een positief bedrag in.'; }
    else if (f.type === 'pct') { v = parsePct(raw); if (v === null) e = 'Geen geldig percentage. Voorbeeld: 2,5'; else if (v < (f.min ?? -5000) || v > (f.max ?? 5000)) e = `Kies een waarde tussen ${(f.min ?? -5000) / 100}% en ${(f.max ?? 5000) / 100}%.`; }
    else if (f.type === 'int') { v = Number(raw); if (!Number.isInteger(v) || v < f.min || v > f.max) e = `Kies een heel getal van ${f.min} tot ${f.max}.`; }
    else if (f.type === 'date') { if (!isISODate(raw)) e = 'Geen geldige datum.'; }
    else if (f.type === 'month') { const m = /^(\d{1,2})-(\d{4})$/.exec(raw); if (m) v = `${m[2]}-${m[1].padStart(2, '0')}`; if (!isMonth(v)) e = 'Gebruik JJJJ-MM.'; }
    err.textContent = e ?? ''; input.setAttribute('aria-invalid', e ? 'true' : 'false');
    return e ? { error: e, input } : { value: v };
  };
  return { el, input, read };
}
/** Formulier met validatie. onSubmit mag een fout gooien; die wordt in het formulier getoond. */
export function form({ fields, values = {}, submit = 'Opslaan', onSubmit, extra = [], cls = 'grid-form' }) {
  const fs = fields.map((f) => ({ f, ...field(f, values[f.name]) })), msg = h('p', { class: 'err form-err', role: 'alert' });
  const go = h('button', { type: 'submit', class: 'btn primary' }, submit);
  const el = h('form', { novalidate: true, onsubmit: async (e) => {
    e.preventDefault(); msg.textContent = ''; const out = {}; let bad = null;
    for (const x of fs) { const r = x.read(); if (r.error) bad ??= r.input; else out[x.f.name] = r.value; }
    if (bad) return bad.focus();
    go.disabled = true;
    try { await onSubmit(out); } catch (er) { msg.textContent = er.message; } finally { go.disabled = false; }
  } }, h('div', { class: cls }, fs.map((x) => x.el)), msg, h('div', { class: 'row end' }, extra, go));
  return el;
}
export function formDialog({ title, intro, onSubmit, remove, ...rest }) {
  const d = openDialog([h('h2', null, title), intro ? h('p', { class: 'muted' }, intro) : null,
    form({ ...rest, onSubmit: async (v) => { await onSubmit(v); d.close(); }, extra: [remove ? btn('Verwijderen', async () => { if (await remove()) d.close(); }, 'danger quiet') : null, h('span', { class: 'grow' }), btn('Annuleren', () => d.close())] })]);
  return d;
}
export function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type })), a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
}
