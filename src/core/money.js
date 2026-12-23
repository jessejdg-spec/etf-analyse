// Geldmodel: ALLE bedragen zijn gehele eurocenten (integer). Alleen percentages zijn breuken.

/** Grootste toegestane bedrag: € 100 miljard. Ruim binnen Number.MAX_SAFE_INTEGER. */
export const MAX_CENTS = 1e13;

export const isCents = (n) => Number.isInteger(n) && Math.abs(n) <= MAX_CENTS;

/** Rond af op hele centen, helft van nul af (symmetrisch voor + en −). */
export function roundCents(x) {
  if (!Number.isFinite(x)) throw new RangeError('Bedrag is geen eindig getal');
  const r = Math.sign(x) * Math.round(Math.abs(x));
  return r === 0 ? 0 : r;
}

export const sum = (list) => list.reduce((a, b) => a + b, 0);

const NL = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/;
const EN = /^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/;

/**
 * Tekst → centen, of null als het bedrag niet eenduidig is. Raadt nooit.
 * decimal: ',' (1.234,56), '.' (1,234.56) of 'auto'.
 */
export function parseAmount(input, decimal = 'auto') {
  if (typeof input !== 'string') return null;
  let s = input.normalize('NFKC').replace(/[\u2212\u2013]/g, '-').replace(/€|EUR/gi, '').replace(/\s+/g, '');
  if (!s || s.length > 24) return null;
  let sign = 1;
  if (/^[+-]/.test(s)) { if (s[0] === '-') sign = -1; s = s.slice(1); }
  else if (/[+-]$/.test(s)) { if (s.endsWith('-')) sign = -1; s = s.slice(0, -1); }
  let m = null;
  if (decimal === ',') m = NL.exec(s);
  else if (decimal === '.') m = EN.exec(s);
  else {
    m = NL.exec(s);
    // "1,234" kan 1234 of 1,234 betekenen: weigeren in plaats van raden.
    if (!m && !/^\d{1,3},\d{3}$/.test(s)) m = EN.exec(s);
  }
  if (!m) return null;
  const whole = Number(m[1].replace(/[.,]/g, ''));
  const cents = sign * (whole * 100 + Number((m[2] ?? '').padEnd(2, '0') || 0));
  return isCents(cents) ? (cents === 0 ? 0 : cents) : null;
}

const f2 = new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR' });
const f0 = new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
export const euro = (c) => (c === null || c === undefined ? '–' : f2.format(c / 100));
export const euro0 = (c) => (c === null || c === undefined ? '–' : f0.format(c / 100));
export const signedEuro = (c) => (c > 0 ? '+' : '') + euro(c);
/** Centen → tekst voor een invoerveld: 123456 → "1234,56" */
export const toInput = (c) => (c === null || c === undefined ? '' : (c / 100).toFixed(2).replace('.', ','));

// Percentages worden opgeslagen als gehele basispunten: 2,5% = 250.
export function parsePct(input) {
  const s = String(input ?? '').replace('%', '').replace(',', '.').trim();
  if (!/^[+-]?\d{1,4}(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}
export const pct = (bp, digits = 1) =>
  bp === null || bp === undefined ? '–' : (bp / 100).toLocaleString('nl-NL', { minimumFractionDigits: 0, maximumFractionDigits: digits }) + '%';
export const pctInput = (bp) => (bp === null || bp === undefined ? '' : String(bp / 100).replace('.', ','));
