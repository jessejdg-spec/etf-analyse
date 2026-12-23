// Datums zijn ISO-teksten (JJJJ-MM-DD), maanden JJJJ-MM. Geen tijdzones, dus geen verschuivingen.

const pad = (n) => String(n).padStart(2, '0');

export function isoDate(y, m, d) {
  if (![y, m, d].every(Number.isInteger) || y < 1970 || y > 2150 || m < 1 || m > 12 || d < 1) return null;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return d > last ? null : `${y}-${pad(m)}-${pad(d)}`;
}
export function isISODate(s) {
  const m = typeof s === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return !!m && isoDate(+m[1], +m[2], +m[3]) === s;
}
export const isMonth = (s) => typeof s === 'string' && isISODate(s + '-01') && s.length === 7;

/** Leest uitsluitend eenduidige notaties: jjjjmmdd, jjjj-mm-dd en dd-mm-jjjj (Nederlandse volgorde). */
export function parseDate(text) {
  const s = String(text ?? '').trim();
  let m;
  if ((m = /^(\d{4})(\d{2})(\d{2})$/.exec(s))) return isoDate(+m[1], +m[2], +m[3]);
  if ((m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T]\d{1,2}:\d{2}(:\d{2})?)?$/.exec(s))) return isoDate(+m[1], +m[2], +m[3]);
  if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s))) return isoDate(+m[3], +m[2], +m[1]);
  return null;
}
export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export const monthOf = (iso) => iso.slice(0, 7);
export function addMonths(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`;
}
export function monthsBetween(a, b) {
  const [y1, m1] = a.split('-').map(Number), [y2, m2] = b.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
}
export const monthNo = (ym) => Number(ym.slice(5, 7));
export function monthEnd(ym) {
  const [y, m] = ym.split('-').map(Number);
  return `${ym}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
}
export const dayNumber = (iso) => Math.round(Date.parse(iso + 'T00:00:00Z') / 864e5);
export const addDays = (iso, n) => new Date((dayNumber(iso) + n) * 864e5).toISOString().slice(0, 10);
export function monthRange(from, to) {
  const out = [];
  for (let m = from; m <= to && out.length < 2400; m = addMonths(m, 1)) out.push(m);
  return out;
}
export const MONTHS = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];
export const fmtDate = (iso) => (iso ? `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}` : '–');
export const fmtMonth = (ym) => `${MONTHS[monthNo(ym) - 1]} ${ym.slice(0, 4)}`;
export const fmtMonthShort = (ym) => `${monthNo(ym) === 3 ? 'mrt' : MONTHS[monthNo(ym) - 1].slice(0, 3)} ’${ym.slice(2, 4)}`;
