// Gedeeld door ETF Explorer, Portfolio Builder en Wealth Projection.
import { today } from '../core/dates.js';
import { evaluate } from '../etf/score.js';
import { uid } from '../core/model.js';
import { formDialog, h, toast } from './dom.js';

export const p1 = (x) => (x === null || x === undefined ? '–' : (x * 100).toLocaleString('nl-NL', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%');
export const p2 = (x) => (x === null || x === undefined ? '–' : (x * 100).toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%');
export const na = (why) => h('span', { class: 'na', title: why }, 'Onvoldoende gegevens', why ? h('span', { class: 'small' }, `: ${why}`) : null);
export const naBox = (why) => h('p', { class: 'note' }, h('strong', null, 'Onvoldoende gegevens. '), String(why).replace(/^./, (c) => c.toUpperCase()), '.');

const evalCache = new WeakMap();
/** Beoordelingen van alle fondsen, één keer berekend per versie van de gegevens. */
export function evaluated(state) { let r = evalCache.get(state.etf); if (!r) evalCache.set(state.etf, (r = state.etf.funds.map((f) => evaluate(f, state.etf.scoring, today())))); return r; }

export function portfolioDialog(app, fundId = null) {
  formDialog({ title: 'Nieuwe portefeuille', fields: [{ name: 'name', label: 'Naam', required: true, max: 60 }], onSubmit: async (v) => { await app.commit((d) => { const id = uid(); d.etf.portfolios.push({ id, name: v.name, start: 0, monthly: 0, rebalance: 'jaar', txCost: 0, items: fundId ? [{ fundId, w: 10000 }] : [] }); d.etf.activeId = id; }, { message: 'Portefeuille gemaakt.' }); app.go('portefeuille'); } });
}
export function addToPortfolio(app, ids) {
  const e = app.state.etf, p = e.portfolios.find((x) => x.id === e.activeId);
  if (!p) return portfolioDialog(app, ids[0]);
  const fresh = ids.filter((i) => !p.items.some((x) => x.fundId === i)); if (!fresh.length) return toast(`Staat al in "${p.name}".`, 'info');
  return app.commit((d) => { const q = d.etf.portfolios.find((x) => x.id === p.id); for (const f of fresh) q.items.push({ fundId: f, w: q.items.length ? 0 : 10000 }); }, { message: `Toegevoegd aan "${p.name}". Stel daar de verdeling in.` });
}

