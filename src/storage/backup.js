// Versleutelde back-ups in één zelfstandig bestand, los van browser en kluis.
import * as C from './crypto.js';
import { ValidationError, validateState } from '../core/model.js';

const FORMAT = 'etf-analyse-backup';
export const MAX_BACKUP = 200 * 1024 * 1024;
export class BackupError extends Error {}
const aad = (h) => [FORMAT, h.version, h.createdAt, h.iterations, h.salt].join('|');

export async function createBackup(state, password, now = new Date()) {
  const salt = C.randomBytes(16);
  const h = { version: 1, createdAt: now.toISOString(), iterations: C.KDF_ITERATIONS, salt: C.toB64(salt) };
  const box = await C.sealText(await C.deriveKey(password, salt, h.iterations), JSON.stringify(state), aad(h));
  return JSON.stringify({ format: FORMAT, ...h, kdf: 'PBKDF2-SHA-256', cipher: 'AES-256-GCM', iv: C.toB64(box.iv), sha256: await C.sha256(box.ct), data: C.toB64(box.ct) });
}
/** Leest, ontsleutelt en valideert. Wijzigt niets; geeft een schone state terug of gooit BackupError. */
export async function readBackup(text, password) {
  let f;
  if (typeof text !== 'string' || !text.trim()) throw new BackupError('Het bestand is leeg.');
  try { f = JSON.parse(text); } catch { throw new BackupError('Dit bestand is geen geldige back-up of is afgebroken.'); }
  if (f?.format !== FORMAT) throw new BackupError('Dit is geen back-up van deze applicatie.');
  if (f.version !== 1) throw new BackupError(`Back-upversie ${Number(f.version) || '?'} wordt niet ondersteund.`);
  if (!Number.isInteger(f.iterations) || f.iterations < 100000 || f.iterations > 5000000) throw new BackupError('De back-up bevat ongeldige sleutelinstellingen.');
  let ct, iv, salt;
  try { ct = C.fromB64(f.data); iv = C.fromB64(f.iv); salt = C.fromB64(f.salt); } catch { throw new BackupError('De back-up is beschadigd.'); }
  if (iv.length !== 12 || salt.length !== 16 || (await C.sha256(ct)) !== f.sha256) throw new BackupError('De back-up is beschadigd: de controlesom klopt niet.');
  let plain;
  try { plain = await C.openText(await C.deriveKey(password, salt, f.iterations), { iv, ct }, aad(f)); } catch { throw new BackupError('Onjuist wachtwoord, of de back-up is gewijzigd.'); }
  try { return { state: validateState(JSON.parse(plain)), createdAt: f.createdAt }; }
  catch (e) { throw new BackupError('De inhoud van de back-up is ongeldig' + (e instanceof ValidationError ? `: ${e.message}` : '.')); }
}
