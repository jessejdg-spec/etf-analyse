// Versleuteld gegevensbestand van de back-end. Zelfde versleuteling in Node (schrijven) en browser (lezen).
import * as C from './crypto.js';

const FORMAT = 'etf-analyse-koersen';
export class FeedError extends Error {}
const aad = (h) => [FORMAT, 1, h.iterations, h.salt, h.generatedAt].join('|');
export function parseFeed(text) {
  let f; try { f = JSON.parse(text); } catch { throw new FeedError('Het gegevensbestand is onleesbaar.'); }
  if (f?.format !== FORMAT || f.version !== 1 || !Number.isInteger(f.iterations) || f.iterations < 100000 || f.iterations > 5000000) throw new FeedError('Dit is geen gegevensbestand van deze app.'); return f;
}
export const feedKey = (f, password) => C.deriveKey(password, C.fromB64(f.salt), f.iterations);
export async function openFeed(f, key) { try { return JSON.parse(await C.openText(key, { iv: C.fromB64(f.iv), ct: C.fromB64(f.data) }, aad(f))); } catch { throw new FeedError('Onjuist wachtwoord, of het bestand is beschadigd.'); } }
/** Behoudt het zout van het vorige bestand, zodat een open pagina nieuwe gegevens kan lezen zonder opnieuw om het wachtwoord te vragen. */
export async function writeFeed(payload, password, prev = null) {
  const h = { iterations: C.KDF_ITERATIONS, salt: prev?.salt ?? C.toB64(C.randomBytes(16)), generatedAt: payload.generatedAt }, box = await C.sealText(await feedKey(h, password), JSON.stringify(payload), aad(h));
  return JSON.stringify({ format: FORMAT, version: 1, ...h, iv: C.toB64(box.iv), data: C.toB64(box.ct) });
}
