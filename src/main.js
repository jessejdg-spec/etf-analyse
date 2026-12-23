// Losstaande ETF-analyse: opstarten, opslaan en navigeren.
import { emptyState, validateState } from './core/model.js';
import { addDays, today } from './core/dates.js';
import { emptyEtf } from './core/model.js';
import { analyzeMarket, correlations } from './etf/market.js';
import { feedKey, openFeed, parseFeed } from './storage/feed.js';
import { demoState } from './etf/demo.js';
import { available } from './storage/crypto.js';
import { destroyAll, Vault, WrongPassword } from './storage/vault.js';
import { btn, confirmBox, form, h, toast } from './ui/dom.js';
import { destroyCharts } from './ui/charts.js';
import quotes from './ui/quotes.js';
import assessment from './ui/assessment.js';
import explorer from './ui/explorer.js';
import builder from './ui/portfolio.js';
import projection from './ui/projection.js';
import data from './ui/data.js';

const STEPS = [['koersen', 'Koersen', 'Actueel en analyse', quotes], ['etf', 'ETF Explorer', 'Zoeken en vergelijken', explorer], ['portefeuille', 'Portfolio Builder', 'Verdelen en risico', builder], ['projectie', 'Wealth Projection', 'Vermogen simuleren', projection], ['afweging', 'Afweging', 'Past het bij mij?', assessment]];
const VIEWS = { ...Object.fromEntries(STEPS.map(([k, , , v]) => [k, v])), gegevens: data }, LOCK = 30 * 60000, POLL = 10 * 60000, FEED = 'data/koersen.json';
const root = document.getElementById('app'), app = { state: null, vault: null, demo: false, ui: {}, market: null, fresh: new Set() }, ICON = document.querySelector('link[rel=icon]').href;
let queue = Promise.resolve(), timer = null, last = 0, key = null, ticker = null;
const brand = (n) => h('div', { class: 'brand' }, h('img', { src: ICON, alt: '', width: n, height: n }), h('span', null, 'ETF-analyse')), topBrand = brand(28);

const setTheme = (t) => { if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme; };
app.theme = () => { try { return localStorage.getItem('etf-thema') ?? 'auto'; } catch { return 'auto'; } };
app.setTheme = (t) => { try { localStorage.setItem('etf-thema', t); } catch { /* alleen gemak */ } setTheme(t); app.render(); };

/** Kopie maken → wijzigen → valideren → versleuteld opslaan → pas dan tonen. Bij een fout blijft alles zoals het was. */
app.commit = (fn, { message = null } = {}) => {
  const p = queue.then(async () => { const d = structuredClone(app.state), r = await fn(d), next = validateState(d); if (app.vault) await app.vault.save(next); app.state = next; app.render(); if (message) toast(message); return r; });
  queue = p.catch(() => {}); return p;
};
app.replace = (state, message) => app.commit((d) => { for (const k of Object.keys(d)) delete d[k]; Object.assign(d, structuredClone(state)); }, { message });
app.go = (r) => { if (location.hash === '#/' + r) app.render(true); else location.hash = '#/' + r; };
app.leave = () => { clearInterval(ticker); key = null; app.vault?.close(); app.vault = app.state = null; location.hash = ''; location.reload(); };
// ------------------------------------------------------------ gegevens van de back-end
async function loadFeed() {
  let r; try { r = await fetch(FEED, { cache: 'no-cache', credentials: 'omit', signal: AbortSignal.timeout(20000) }); } catch { return { state: 'onbereikbaar' }; }
  if (r.status === 404) return { state: 'leeg' }; if (!r.ok) return { state: 'onbereikbaar' };
  try { return { state: 'ok', file: parseFeed(await r.text()) }; } catch { return { state: 'onbereikbaar' }; }
}
/** Neemt een pakket over. De eigen aanvullingen van de gebruiker (posities, bied/laat) blijven staan. */
async function accept(m) {
  if (m?.schema !== 1) throw new Error('Onbekende versie van de gegevens. Herlaad de pagina.');
  const funds = validateState({ ...emptyState(), etf: { ...emptyEtf(), funds: m.funds } }).etf.funds, old = app.market;
  await app.commit((d) => { for (const f of funds) { const i = d.etf.funds.findIndex((x) => x.id === f.id), o = d.etf.funds[i]; const n = o ? { ...f, holdings: f.holdings ?? o.holdings, ...Object.fromEntries(['spread', 'geo', 'sector', 'top10', 'td', 'size', 'ter'].map((k) => [k, f[k] ?? o[k]])) } : f; if (i < 0) d.etf.funds.push(n); else d.etf.funds[i] = n; } });
  app.market = { ...m, funds }; app.fresh = new Set(old ? funds.filter((f) => old.analysis[f.id]?.changes.last !== m.analysis[f.id].changes.last || old.analysis[f.id]?.changes.date !== m.analysis[f.id].changes.date).map((f) => f.id) : []); app.render();
  if (app.fresh.size) setTimeout(() => { app.fresh = new Set(); }, 4000);
}
let busy = false;
app.refresh = async (manual = false) => {
  if (app.demo) return manual && toast('In de demo komen er vanzelf verzonnen koersen bij.', 'info'); if (busy || !key) return; busy = true;
  try { const f = await loadFeed(); if (f.state !== 'ok') return manual && toast(f.state === 'leeg' ? 'De back-end heeft nog niets gepubliceerd.' : 'De back-end is nu niet bereikbaar.', 'info'); if (app.market && f.file.generatedAt <= app.market.generatedAt) return manual && toast('Je hebt de nieuwste gegevens al.', 'info'); await accept(await openFeed(f.file, key.key)); toast('Nieuwe koersen en analyse binnen.'); }
  catch (e) { if (manual || !app.market) toast(e.message === 'Onjuist wachtwoord, of het bestand is beschadigd.' ? 'Het wachtwoord van de back-end is gewijzigd. Vergrendel en log opnieuw in.' : e.message, 'fout'); } finally { busy = false; }
};

app.render = (top = false) => {
  if (!app.state) return; const route = location.hash.replace(/^#\//, '') || 'koersen', at = VIEWS[route] ? route : 'koersen', y = scrollY; destroyCharts(); let body;
  try { body = VIEWS[at](app); } catch (e) { console.error(e); body = h('div', { class: 'card' }, h('h2', null, 'Dit scherm kon niet worden getoond'), h('p', null, 'Je gegevens zijn niet gewijzigd. Herlaad de pagina.')); }
  const status = app.demo ? ['Demo. Alle fondsen, koersen en bedragen zijn verzonnen.', btn('Demo sluiten', app.leave)] : null;
  root.replaceChildren(h('div', { class: 'shell' }, h('header', { class: 'topbar' }, h('div', null, topBrand,
    h('nav', { class: 'flow', 'aria-label': 'Onderdelen' }, STEPS.map(([k, t, s], i) => h('a', { href: '#/' + k, 'aria-current': k === at ? 'step' : null }, h('b', null, String(i + 1)), h('span', null, h('strong', null, t), h('span', { class: 'small muted' }, s))))),
    h('div', { class: 'row nowrap' }, btn('Gegevens', () => app.go('gegevens'), at === 'gegevens' ? 'on' : ''), app.vault ? btn('Vergrendelen', app.leave) : null))),
    h('main', { id: 'main' }, status ? h('div', { class: 'status' }, status) : null, body)));
  scrollTo(0, top ? 0 : y);
};

function activity() { if (!app.vault) return; last = Date.now(); clearTimeout(timer); timer = setTimeout(app.leave, LOCK); }
for (const e of ['pointerdown', 'keydown', 'scroll']) addEventListener(e, activity, { passive: true });
document.addEventListener('visibilitychange', () => { if (document.hidden || !app.vault) return; if (Date.now() - last > LOCK) app.leave(); else app.refresh(); });
addEventListener('hashchange', () => app.render(true));

function start(state, vault, demo = false) { Object.assign(app, { state, vault, demo, ui: {} }); activity(); if (vault) navigator.storage?.persist?.().catch(() => {}); if (!VIEWS[location.hash.slice(2)]) location.hash = '#/koersen'; app.render(true); clearInterval(ticker); ticker = demo ? setInterval(demoTick, 5000) : setInterval(() => app.refresh(), POLL); }

// ------------------------------------------------------------ demo met nagebootste koersen
function demoMarket(daily, now) { const funds = app.state.etf.funds; return { schema: 1, generatedAt: new Date().toISOString(), log: [], daily, funds, analysis: Object.fromEntries(funds.map((f) => [f.id, analyzeMarket(f, daily[f.id], now)])), correlations: correlations(funds, now) }; }
function startDemo() {
  const s = demoState(today()), daily = {}; for (const f of s.etf.funds) { let v = f.prices.points.at(-1)[1]; const a = []; for (let d = addDays(today(), -1), n = 0; n < 100; d = addDays(d, -1)) { if ([0, 6].includes(new Date(d).getUTCDay())) continue; a.push([d, Math.round(v)]); v /= 1 + (Math.random() - 0.48) * 0.02; n++; } daily[f.id] = a.reverse(); }
  app.state = s; app.market = demoMarket(daily, today()); start(s, null, true);
}
function demoTick() {
  if (!app.demo || document.hidden || document.querySelector('dialog') || document.activeElement?.matches('input:not([type=checkbox]), select, textarea')) return;
  const daily = Object.fromEntries(Object.entries(app.market.daily).map(([id, a]) => { const [d, v] = a.at(-1); let n = addDays(d, 1); while ([0, 6].includes(new Date(n).getUTCDay())) n = addDays(n, 1); return [id, [...a, [n, Math.round(v * (1 + (Math.random() - 0.48) * 0.02))]].slice(-130)]; })), now = Object.values(daily)[0].at(-1)[0];
  app.market = { ...demoMarket(daily, today()), analysis: Object.fromEntries(app.market.funds.map((f) => [f.id, { ...app.market.analysis[f.id], changes: analyzeMarket(f, daily[f.id], now).changes }])) }; app.fresh = new Set(app.market.funds.map((f) => f.id)); if (!location.hash.slice(2) || location.hash === '#/koersen') app.render();
}
const gate = (...kids) => root.replaceChildren(h('main', { class: 'gate' }, h('div', { class: 'card gate-card' }, brand(36), kids))), demo = () => btn('Bekijk de demo', startDemo);

/**
 * Eén wachtwoord voor alles: het opent de gegevens van de back-end en versleutelt je eigen invoer in deze browser.
 * Is het wachtwoord bij GitHub gewijzigd, dan wordt één keer om het oude gevraagd om je invoer over te zetten.
 */
async function login(pw, oldPw) {
  const f = await loadFeed(), exists = await Vault.exists(); let k = null, m = null;
  if (f.state === 'ok') { k = { key: await feedKey(f.file, pw) }; try { m = await openFeed(f.file, k.key); } catch { if (!exists) throw new Error('Onjuist wachtwoord.'); } }
  if (!m && !exists) throw new Error(f.state === 'leeg' ? 'De back-end heeft nog niets gepubliceerd. Volg de stappen in de README op GitHub en start daar de eerste keer het ophalen.' : 'De gegevens van de back-end zijn niet bereikbaar. Probeer het later opnieuw.');
  let vault, state;
  if (!exists) { state = emptyState(); vault = await Vault.create(pw, state); }
  else { try { ({ vault, state } = await Vault.unlock(oldPw || pw)); } catch (e) { if (!(e instanceof WrongPassword)) throw e; if (m && !oldPw) return gateMove(pw); throw new Error(oldPw ? 'Het oude wachtwoord klopt niet.' : 'Onjuist wachtwoord.'); } if (oldPw) await vault.changePassword(oldPw, pw); }
  key = k; app.market = null; start(validateState(state), vault);
  if (m) await accept(m); else toast(f.state === 'ok' ? 'De koersgegevens zijn met een ander wachtwoord versleuteld. Je eigen invoer is wel geopend.' : 'De back-end is niet bereikbaar. Je ziet de laatst bewaarde gegevens.', 'info');
}
function gateMove(pw) { gate(h('h1', null, 'Wachtwoord gewijzigd'), h('p', null, 'Je nieuwe wachtwoord klopt. Je eigen invoer in deze browser is nog met het oude versleuteld. Vul dat één keer in.'), form({ cls: 'stack', submit: 'Overzetten', fields: [{ name: 'old', label: 'Oud wachtwoord', type: 'password', required: true }], onSubmit: ({ old }) => login(pw, old) }), h('div', { class: 'row gate-alt' }, lost())); }
const lost = () => btn('Eigen invoer wissen', async () => { if (await confirmBox({ title: 'Eigen invoer wissen?', text: 'Je portefeuilles en grenzen in deze browser verdwijnen. De koersgegevens van de back-end blijven bestaan.', action: 'Wissen', danger: true, type: 'VERWIJDER' })) { try { await destroyAll(); app.leave(); } catch (e) { toast(e.message, 'fout'); } } });
async function welcome() {
  gate(h('h1', null, 'ETF’s volgen, vergelijken en afwegen'), form({ cls: 'stack', submit: 'Openen', fields: [{ name: 'pw', label: 'Toegangswachtwoord', type: 'password', required: true, autocomplete: 'current-password', hint: 'Het wachtwoord dat je bij GitHub als TOEGANG_WACHTWOORD hebt ingesteld' }], onSubmit: ({ pw }) => login(pw) }), h('div', { class: 'row gate-alt' }, demo(), (await Vault.exists().catch(() => false)) ? lost() : null), h('p', { class: 'muted small' }, 'Rekenhulpmiddel, geen beleggingsadvies.')); root.querySelector('input')?.focus();
}
setTheme(app.theme());
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => app.render());
// Een andere website mag deze pagina niet in een kader tonen (GitHub Pages kan dat niet met een header blokkeren).
if (window.top !== window.self) gate(h('h1', null, 'Open deze pagina in een eigen tabblad'), h('p', null, 'Uit veiligheid werkt de app niet binnen een andere website.'));
else if (!available()) gate(h('h1', null, 'Beveiligde verbinding nodig'), h('p', null, 'Open de app via het https-adres van GitHub Pages.'), h('div', { class: 'row' }, demo()));
else welcome();
