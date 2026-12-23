// Versleutelde opslag in IndexedDB. Er wordt NOOIT onversleutelde inhoud weggeschreven.
import * as C from './crypto.js';

const DB = 'etf-analyse';
export class VaultError extends Error {}
export class WrongPassword extends VaultError {}
export class ConflictError extends VaultError {}

const req = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const done = (tx) => new Promise((ok, no) => { tx.oncomplete = ok; tx.onerror = () => no(tx.error); tx.onabort = () => no(tx.error ?? new VaultError('Opslaan afgebroken')); });
function openDB() {
  return new Promise((ok, no) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { for (const s of ['meta', 'segments', 'snapshot']) r.result.createObjectStore(s); };
    r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); ok(r.result); };
    r.onerror = () => no(new VaultError('De lokale opslag van de browser is niet beschikbaar (privévenster of geblokkeerde opslag?).'));
    r.onblocked = () => no(new VaultError('Sluit andere tabbladen van deze app.'));
  });
}
/** Eén deel voor instellingen en één voor ETF's: alleen wat wijzigt wordt opnieuw versleuteld. */
export const split = ({ etf, ...core }) => new Map([['core', JSON.stringify(core)], ['etf', JSON.stringify(etf)]]);
const join = (texts) => ({ ...JSON.parse(texts.get('core')), etf: JSON.parse(texts.get('etf')) });

export class Vault {
  #db; #key; #texts = new Map(); #seq = {}; #header;
  static async exists() {
    // Kijk eerst of de database bestaat: openen zou anders een lege database aanmaken.
    if (indexedDB.databases && !(await indexedDB.databases()).some((d) => d.name === DB)) return false;
    const db = await openDB(); try { return !!(await req(db.transaction('meta').objectStore('meta').get('header'))); } finally { db.close(); } }

  static async #wrap(password, raw, vaultId) {
    const salt = C.randomBytes(16), kek = await C.deriveKey(password, salt, C.KDF_ITERATIONS);
    return { kdf: { name: 'PBKDF2-SHA-256', iterations: C.KDF_ITERATIONS, salt }, wrapped: await C.seal(kek, raw, `sleutel|${vaultId}`) };
  }
  static async #unwrap(password, h) {
    const kek = await C.deriveKey(password, h.kdf.salt, h.kdf.iterations);
    try { return await C.open(kek, h.wrapped, `sleutel|${h.vaultId}`); } catch { throw new WrongPassword('Onjuist wachtwoord.'); }
  }
  static async create(password, state) {
    if (await Vault.exists()) throw new VaultError('Er bestaat al een opslag van deze app in deze browser.');
    const v = new Vault(), raw = C.randomBytes(32), vaultId = crypto.randomUUID();
    v.#db = await openDB(); v.#key = await C.importDataKey(raw);
    v.#header = { version: 1, vaultId, revision: 0, ...(await Vault.#wrap(password, raw, vaultId)) };
    raw.fill(0);
    await v.save(state);
    return v;
  }
  static async unlock(password) {
    const v = new Vault(); v.#db = await openDB();
    const tx = v.#db.transaction(['meta', 'segments']);
    const [h, man, keys, vals] = await Promise.all([req(tx.objectStore('meta').get('header')), req(tx.objectStore('meta').get('manifest')), req(tx.objectStore('segments').getAllKeys()), req(tx.objectStore('segments').getAll())]);
    if (!h) throw new VaultError('Geen opslag gevonden.');
    const raw = await Vault.#unwrap(password, h);
    v.#key = await C.importDataKey(raw); raw.fill(0); v.#header = h;
    const boxes = new Map(keys.map((k, i) => [k, vals[i]]));
    try {
      const m = JSON.parse(await C.openText(v.#key, man, `inhoud|${h.vaultId}|${h.revision}`));
      for (const [name, seq] of Object.entries(m)) v.#texts.set(name, await C.openText(v.#key, boxes.get(name), `${name}|${h.vaultId}|${seq}`));
      v.#seq = m;
      return { vault: v, state: join(v.#texts) };
    } catch { v.close(); throw new VaultError('De opgeslagen gegevens zijn beschadigd of gewijzigd. Herstel een back-up.'); }
  }
  /**
   * Slaat op in één ondeelbare IndexedDB-transactie: alles of niets.
   * Weigert als een ander tabblad intussen heeft opgeslagen.
   */
  async save(state, { snapshotOf = null } = {}) {
    const texts = split(state), rev = this.#header.revision, next = rev + 1, id = this.#header.vaultId, seq = {}, puts = [];
    for (const [name, text] of texts) {
      if (this.#texts.get(name) === text) { seq[name] = this.#seq[name]; continue; }
      seq[name] = next; puts.push([name, await C.sealText(this.#key, text, `${name}|${id}|${next}`)]);
    }
    const manifest = await C.sealText(this.#key, JSON.stringify(seq), `inhoud|${id}|${next}`);
    const snap = snapshotOf ? { ...(await C.sealText(this.#key, JSON.stringify(snapshotOf.state), `momentopname|${id}`)), label: await C.sealText(this.#key, JSON.stringify(snapshotOf.label), `label|${id}`) } : null;
    const header = { ...this.#header, revision: next };
    const tx = this.#db.transaction(['meta', 'segments', 'snapshot'], 'readwrite', { durability: 'strict' }), fin = done(tx);
    fin.catch(() => {});
    const cur = await req(tx.objectStore('meta').get('header'));
    if ((cur?.revision ?? 0) !== rev || (cur && cur.vaultId !== id) || (!cur && rev > 0)) { tx.abort(); await fin.catch(() => {}); throw new ConflictError('De gegevens zijn in een ander tabblad gewijzigd of verwijderd. Vergrendel en open opnieuw; je laatste wijziging is niet opgeslagen.'); }
    tx.objectStore('meta').put(header, 'header'); tx.objectStore('meta').put(manifest, 'manifest');
    for (const [n, b] of puts) tx.objectStore('segments').put(b, n);
    for (const n of this.#texts.keys()) if (!texts.has(n)) tx.objectStore('segments').delete(n);
    if (snap) tx.objectStore('snapshot').put(snap, 'laatste');
    try { await fin; } catch (e) { throw new VaultError(e?.name === 'QuotaExceededError' ? 'Onvoldoende opslagruimte. Er is niets gewijzigd.' : 'Opslaan is mislukt. Er is niets gewijzigd.'); }
    this.#header = header; this.#texts = texts; this.#seq = seq;
  }
  async snapshot() {
    const s = await req(this.#db.transaction('snapshot').objectStore('snapshot').get('laatste')), id = this.#header.vaultId;
    if (!s) return null;
    return { label: JSON.parse(await C.openText(this.#key, s.label, `label|${id}`)), load: async () => JSON.parse(await C.openText(this.#key, s, `momentopname|${id}`)) };
  }
  async verify(password) { const raw = await Vault.#unwrap(password, this.#header); raw.fill(0); }
  async changePassword(oldPw, newPw) {
    const raw = await Vault.#unwrap(oldPw, this.#header), header = { ...this.#header, ...(await Vault.#wrap(newPw, raw, this.#header.vaultId)) };
    raw.fill(0);
    const tx = this.#db.transaction('meta', 'readwrite', { durability: 'strict' }), fin = done(tx); fin.catch(() => {});
    const cur = await req(tx.objectStore('meta').get('header'));
    if (cur?.revision !== header.revision) { tx.abort(); throw new ConflictError('Gewijzigd in een ander tabblad. Probeer opnieuw.'); }
    tx.objectStore('meta').put(header, 'header'); await fin; this.#header = header;
  }
  close() { this.#db?.close(); this.#key = null; this.#texts = new Map(); }
}
export async function destroyAll() {
  await new Promise((ok, no) => { const r = indexedDB.deleteDatabase(DB); r.onsuccess = ok; r.onerror = () => no(new VaultError('Verwijderen mislukt.')); r.onblocked = () => no(new VaultError('Sluit eerst alle andere tabbladen van deze app en probeer opnieuw.')); });
  try { localStorage.removeItem('etf-thema'); } catch { /* opslag geblokkeerd: niets te wissen */ }
}
export async function persistence() {
  try { return { persisted: await navigator.storage.persisted(), ...(await navigator.storage.estimate()) }; } catch { return { persisted: false }; }
}
