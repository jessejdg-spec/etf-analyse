// Versleuteling uitsluitend via de Web Crypto API van de browser: PBKDF2-SHA-256 + AES-256-GCM.
export const KDF_ITERATIONS = 600000; // OWASP-richtlijn voor PBKDF2-HMAC-SHA-256
export const MIN_PASSWORD = 12;
export class CryptoError extends Error {}
const enc = new TextEncoder(), dec = new TextDecoder('utf-8', { fatal: true });

export const available = () => globalThis.isSecureContext !== false && !!globalThis.crypto?.subtle;
export const randomBytes = (n) => crypto.getRandomValues(new Uint8Array(n));

export async function deriveKey(password, salt, iterations) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
/** Elke versleuteling krijgt een nieuwe willekeurige IV van 96 bits. aad bindt de inhoud aan zijn plaats. */
export async function seal(key, bytes, aad) {
  const iv = randomBytes(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(aad) }, key, bytes));
  return { iv, ct };
}
export async function open(key, box, aad) {
  try { return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: box.iv, additionalData: enc.encode(aad) }, key, box.ct)); }
  catch { throw new CryptoError('Ontsleutelen mislukt'); }
}
export const sealText = (key, text, aad) => seal(key, enc.encode(text), aad);
export const openText = async (key, box, aad) => dec.decode(await open(key, box, aad));
/** Dataversleutelingssleutel: niet-exporteerbaar in het geheugen. */
export const importDataKey = (raw) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

export function toB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromB64(s) { const b = atob(s), out = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i); return out; }
export async function sha256(bytes) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join(''); }

export function checkPassword(p) {
  if (p.length < MIN_PASSWORD) return `Gebruik minimaal ${MIN_PASSWORD} tekens. Een zin van vier of vijf willekeurige woorden werkt goed.`;
  if (new Set(p).size < 6) return 'Dit wachtwoord bevat te weinig verschillende tekens.';
  if (/^(.{1,4})\1+$/.test(p) || /^(wachtwoord|password|welkom|qwerty|123456)/i.test(p)) return 'Dit wachtwoord is te makkelijk te raden.';
  return null;
}
