// Startpunt voor GitHub Actions. Sleutel en wachtwoord komen uit de geheime instellingen, nooit uit bestanden.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { checkPassword } from '../src/storage/crypto.js';
import { feedKey, openFeed, parseFeed, writeFeed } from '../src/storage/feed.js';
import { collect, readFunds } from './kern.mjs';

const { ALPHAVANTAGE_KEY: key = '', TOEGANG_WACHTWOORD: password = '', ALPHAVANTAGE_URL: base = 'https://www.alphavantage.co/query', PAUZE_MS = '2500' } = process.env;
const file = new URL('../data/koersen.json', import.meta.url), stop = (t) => { console.error(`::error::${t}`); process.exit(1); };
if (!key) stop('Geheim ALPHAVANTAGE_KEY ontbreekt (Settings > Secrets and variables > Actions).');
const weak = checkPassword(password); if (weak) stop(`Geheim TOEGANG_WACHTWOORD ontbreekt of is te zwak. ${weak}`);

let prev = null, prevFile = null;
if (existsSync(file)) { try { prevFile = parseFeed(readFileSync(file, 'utf8')); prev = await openFeed(prevFile, await feedKey(prevFile, password)); } catch { prevFile = prev = null; console.log('Vorige gegevens zijn niet te openen met dit wachtwoord; er wordt opnieuw begonnen.'); } }
const get = async (params) => {
  const u = new URL(base); for (const [k, v] of Object.entries({ ...params, apikey: key })) u.searchParams.set(k, v);
  let r; try { r = await fetch(u, { redirect: 'error', signal: AbortSignal.timeout(30000) }); } catch { throw new Error('geen verbinding met Alpha Vantage'); } // geen adres in de melding: daar staat de sleutel in
  if (!r.ok) throw new Error(`Alpha Vantage antwoordt met fout ${r.status}`); try { return JSON.parse(await r.text()); } catch { throw new Error('onleesbaar antwoord'); }
};
let funds; try { funds = readFunds(JSON.parse(readFileSync(new URL('./fondsen.json', import.meta.url), 'utf8'))); } catch (e) { stop(`backend/fondsen.json klopt niet: ${e.message}`); }
const p = await collect({ funds, prev, now: new Date().toISOString(), get, pause: () => new Promise((r) => setTimeout(r, Number(PAUZE_MS))) });
mkdirSync(new URL('../data/', import.meta.url), { recursive: true }); writeFileSync(file, await writeFeed(p, password, prevFile));
for (const l of p.log) console.log(`${l.ok ? 'OK  ' : 'FOUT'} ${l.symbol}: ${l.ok ? 'bijgewerkt' : l.text}`); // geen koersen in het openbare logboek
console.log(`${p.used} verzoeken gebruikt.`); if (p.log.every((l) => !l.ok)) stop('Geen enkel fonds is bijgewerkt. De vorige gegevens blijven zichtbaar op de pagina.');
