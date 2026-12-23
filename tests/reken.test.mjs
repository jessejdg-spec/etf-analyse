import test from 'node:test';
import assert from 'node:assert/strict';
import * as X from '../src/etf/metrics.js';
import * as S from '../src/etf/spread.js';
import { evaluate, effectiveWeights, rank, applyFilters, CRITERIA } from '../src/etf/score.js';
import { analyze, backtest } from '../src/etf/portfolio.js';
import * as MC from '../src/etf/montecarlo.js';
import { project, projectionInputs } from '../src/etf/project.js';
import * as I from '../src/etf/importers.js';
import { blankFund } from '../src/etf/blank.js';
import { demoState } from '../src/etf/demo.js';
import { defaultWeights, emptyEtf, emptyState, validateState } from '../src/core/model.js';
import { addMonths } from '../src/core/dates.js';
import { createBackup, readBackup } from '../src/storage/backup.js';

const bytes = (s) => new TextEncoder().encode(s).buffer;

const NOW = '2026-12-23', demo = () => demoState(NOW), sc = { weights: defaultWeights(), period: 60, riskFree: 0 }, near = (a, b, t, m) => assert.ok(Math.abs(a - b) <= t, `${m ?? ''} ${a} ≠ ${b} (±${t})`);
const src = 'fictief', asOf = '2026-11-30';
const fund = (o = {}) => ({ ...blankFund(), id: o.id ?? 'f', name: 'Fictief', distribution: 'acc', ...o });
const priced = (rets, o = {}) => { let p = 1e8; const n = rets.length, pts = [[addMonths('2026-11', -n), p]]; rets.forEach((r, i) => { p = Math.round(p * (1 + r)); pts.push([addMonths('2026-11', i + 1 - n), p]); }); return fund({ prices: { src, asOf, currency: 'EUR', adjusted: true, delay: '', points: pts }, ...o }); };
const hold = (rows) => ({ src, asOf, items: rows.map(([name, w, country = 'Japan', sector = 'Energy', isin = '']) => ({ name, w: w * 10000, country, sector, isin, ticker: '' })) });

test('rendement: 1% per maand geeft 12,68% per jaar, geen schommeling en geen daling', () => {
  const r = X.fundStats(priced(Array(60).fill(0.01)), 60, 0, NOW); assert.ok(r.ok); near(r.cagr, 1.01 ** 12 - 1, 1e-6); near(r.vol, 0, 1e-6); near(r.drawdown, 0, 1e-9); assert.equal(r.from, '2021-11'); assert.equal(r.to, '2026-11');
});
test('volatiliteit en maximale daling: met de hand nagerekend', () => {
  const rs = Array.from({ length: 36 }, (_, i) => (i % 2 ? -0.02 : 0.04)), r = X.fundStats(priced(rs), 36, 0, NOW); near(r.vol, 0.03 * Math.sqrt(36 / 35) * Math.sqrt(12), 1e-6); near(X.maxDrawdown([1, 1.5, 0.75, 1.2]), -0.5, 1e-12);
});
test('rendement: te kort, andere munt, zonder dividend, verouderd of met gat → onvoldoende gegevens', () => {
  assert.match(X.fundStats(priced(Array(40).fill(0.01)), 60, 0, NOW).why, /40 van 60/); assert.match(X.fundStats(fund(), 60, 0, NOW).why, /geen koershistorie/);
  const f = priced(Array(60).fill(0.01)); f.prices.currency = 'USD'; assert.match(X.fundStats(f, 60, 0, NOW).why, /USD/); f.prices.currency = 'EUR'; f.prices.adjusted = false; assert.ok(X.fundStats(f, 60, 0, NOW).ok); f.distribution = 'dist'; assert.match(X.fundStats(f, 60, 0, NOW).why, /dividend/); f.distribution = null; assert.equal(X.fundStats(f, 60, 0, NOW).ok, false);
  const g = priced(Array(60).fill(0.01)); assert.match(X.fundStats(g, 60, 0, '2027-06-01').why, /lopen maar tot/); g.prices.points.splice(30, 1); assert.equal(X.fundStats(g, 60, 0, NOW).ok, false);
});
test('lopende maand telt niet mee', () => { const f = priced(Array(60).fill(0.01)); f.prices.points.push(['2026-12', 1]); near(X.fundStats(f, 60, 0, NOW).cagr, 1.01 ** 12 - 1, 1e-6); });

test('score: ontbrekend essentieel gegeven geeft géén score en staat onderaan', () => {
  const e = demo().etf, r = rank(e.funds.map((f) => evaluate(f, sc, NOW))); assert.equal(r.at(-1).f.id, 'demo-e6'); assert.equal(r.at(-1).score, null); assert.ok(r.at(-1).essential.some((m) => m.id === 'kosten')); assert.ok(r.slice(0, -1).every((x) => x.score > 0 && x.score <= 100));
});
test('score: ontbrekend gegeven kan een score nooit verhogen', () => {
  for (const f of demo().etf.funds.slice(0, 5)) { const a = evaluate(f, sc, NOW).score; for (const k of ['size', 'td', 'spread']) { const b = evaluate({ ...f, [k]: null }, sc, NOW); assert.ok(b.score <= a + 1e-9, `${f.name} ${k}`); assert.ok(b.completeness < 1); } }
});
test('score: rendement telt voor hooguit 40%', () => {
  const w = Object.fromEntries(CRITERIA.map((c) => [c.id, 0])); const e = effectiveWeights({ ...w, rendement: 10, kosten: 3 }); near(e.w.rendement / e.total, 0.4, 1e-9); assert.ok(e.capped); assert.equal(evaluate(demo().etf.funds[0], { ...sc, weights: { ...w, rendement: 10 } }, NOW).score, null);
});
test('score: gewichten veranderen de rangorde; weging klopt met de hand', () => {
  const e = demo().etf, w = Object.fromEntries(CRITERIA.map((c) => [c.id, 0])), a = evaluate(e.funds[2], { ...sc, weights: { ...w, kosten: 1, omvang: 3 } }, NOW), p = (i) => a.parts.find((x) => x.id === i).s; near(a.score, (p('kosten') + 3 * p('omvang')) / 4, 1e-9); near(p('kosten'), 60, 1e-9);
  const best = (o) => rank(e.funds.map((f) => evaluate(f, { ...sc, weights: { ...w, ...o } }, NOW)))[0].f.id; assert.equal(best({ kosten: 10 }), 'demo-e1'); assert.notEqual(best({ kosten: 10 }), best({ volatiliteit: 10 }));
});
test('filters: onbekende waarde voldoet nooit stilzwijgend', () => {
  const l = demo().etf.funds.map((f) => evaluate(f, sc, NOW)), r = applyFilters(l, { maxTer: 40 }); assert.ok(r.pass.every((e) => e.f.ter.v <= 40)); assert.deepEqual(r.unknown.map((e) => e.f.id), ['demo-e6']); assert.equal(applyFilters(l, { dist: 'dist' }).pass.length, 1); assert.equal(applyFilters(l, { text: 'opkomend' }).pass.length, 1); assert.equal(applyFilters(l, { country: 'Bestaat niet' }).pass.length, 0);
});
test('overlap: kleinste gewicht per gedeeld bedrijf; onvolledige lijst geeft geen getal', () => {
  const a = fund({ id: 'a', holdings: hold([['ASML HOLDING NV', 50], ['Apple Inc', 30], ['Shell PLC', 20]]) }), b = fund({ id: 'b', holdings: hold([['ASML Holding', 20], ['APPLE', 40], ['Ander', 40]]) }), o = S.overlap(a, b); near(o.w, 0.5, 1e-9); assert.equal(o.count, 2);
  assert.equal(S.overlap(a, fund()).ok, false); assert.match(S.overlap(a, fund({ holdings: hold([['X', 80]]) })).why, /80%/); near(S.overlap(a, a).w, 1, 1e-9);
});
test('overlap: gebruikt ISIN als beide lijsten die volledig hebben', () => {
  const a = fund({ holdings: hold([['Naam A', 100, 'Japan', 'Energy', 'US0378331005']]) }), b = fund({ holdings: hold([['Heel andere naam', 100, 'Japan', 'Energy', 'US0378331005']]) }); assert.equal(S.overlap(a, b).by, 'isin'); near(S.overlap(a, b).w, 1, 1e-9);
});
test('spreiding: gewogen, vertaald samengevoegd, onbekend blijft zichtbaar', () => {
  const a = fund({ holdings: hold([['A', 60, 'United States'], ['B', 40, 'Japan']]) }), b = fund({ geo: { items: [{ name: 'Verenigde Staten', w: 5000 }], scheme: '', src, asOf } }), c = S.combined([{ fund: a, w: 0.5 }, { fund: b, w: 0.5 }], 'country'); near(c.map.get('Verenigde Staten'), 0.55, 1e-9); near(c.known, 0.75, 1e-9);
  assert.equal(S.combined([{ fund: a, w: 0.3 }, { fund: fund(), w: 0.7 }], 'country').ok, false);
});

test('portefeuille: risico volgt de covariantieformule en is gelijk aan de historie bij maandelijks herbalanceren', () => {
  const e = demo().etf, p = { ...e.portfolios[1], rebalance: 'maand', txCost: 0 }, a = analyze(e, p, 0, NOW); assert.ok(a.valid); near(a.risk.vol, a.history.vol, 1e-6); near(a.risk.contrib.reduce((x, y) => x + y, 0), 1, 1e-9); assert.ok(a.risk.vol < a.risk.undiversified);
  a.corr.m.forEach((r, i) => r.forEach((v, j) => { near(v, a.corr.m[j][i], 1e-12); if (i === j) near(v, 1, 1e-12); assert.ok(Math.abs(v) <= 1 + 1e-12); }));
});
test('portefeuille: gewogen kosten; niet 100% geeft geen analyse', () => {
  const e = demo().etf, p = e.portfolios[0]; near(analyze(e, p, 0, NOW).ter.v, 0.85 * 0.0015 + 0.15 * 0.0022, 1e-12);
  const bad = analyze(e, { ...p, items: [{ fundId: 'demo-e1', w: 9900 }] }, 0, NOW); assert.equal(bad.valid, false); assert.match(bad.why, /99%/); assert.equal(analyze(e, { ...p, items: [] }, 0, NOW).valid, false);
  const m = analyze(e, { ...p, items: [{ fundId: 'demo-e1', w: 5000 }, { fundId: 'demo-e6', w: 5000 }] }, 0, NOW); assert.equal(m.ter.ok, false); assert.equal(m.risk.ok, false); assert.equal(m.history.ok, false); assert.equal(m.look.ok, false); assert.equal(m.overlap[0][1].ok, false);
});
test('historie: inleg, herbalancering en kosten met de hand nagerekend', () => {
  const b = (o) => backtest([[0.1, 0], [0, 0]], [0.5, 0.5], '2026-10', { start: 10000, monthly: 0, rebalance: 'nooit', txCost: 0, ...o });
  assert.equal(b().end, 10500); assert.equal(b({ monthly: 1000 }).end, 12500); assert.equal(b({ monthly: 1000 }).paid, 12000);
  near(b().drift[0], 5500 / 10500, 1e-12); near(b({ rebalance: 'maand' }).drift[0], 0.5, 1e-12);
  const c = b({ txCost: 100, start: 10000 }); assert.equal(c.end, Math.round(9900 * 1.05)); const d = b({ rebalance: 'maand', txCost: 100 }); near(d.costs, 100 + 0.01 * (2 * 247.5), 1);
});

test('Monte Carlo: gemiddelde en spreiding van één jaar komen uit op de invoer', () => {
  const r = MC.simulate({ start: 1e6, monthly: 0, stepUp: 0, years: 1, inflation: 0, sims: 200000, seed: 5, variants: [{ r: 0.07, vol: 0.18, fee: 0 }] }), a = r.end[0].sorted; near(r.end[0].mean / 1e6, 1.07, 0.0015); near(X.sd([...a]) / 1e6, 0.18, 0.0015);
});
test('Monte Carlo: percentielen volgen de gesloten lognormale formule', () => {
  const T = 10, { mu, sigma } = MC.monthParams(0.06, 0.15), r = MC.simulate({ start: 1e6, monthly: 0, stepUp: 0, years: T, inflation: 0.02, sims: 100000, seed: 9, variants: [{ r: 0.06, vol: 0.15, fee: 0 }] }).rows.at(-1), q = (z) => 1e6 * Math.exp(120 * mu + Math.sqrt(120) * sigma * z);
  for (const [k, z] of [['p10', -1.28155], ['p25', -0.67449], ['p50', 0], ['p75', 0.67449], ['p90', 1.28155]]) near(r[k] / q(z), 1, 0.012, k); near(r.real, r.p50 / 1.02 ** 10, 1e-6);
});
test('Monte Carlo: gemiddelde met inleg volgt de annuïteitenformule', () => {
  const i = 1.05 ** (1 / 12) - 1, n = 240, fv = 1e6 * 1.05 ** 20 + 30000 * ((1 + i) ** n - 1) / i, r = MC.simulate({ start: 1e6, monthly: 30000, stepUp: 0, years: 20, inflation: 0, sims: 100000, seed: 3, variants: [{ r: 0.05, vol: 0.12, fee: 0 }] }); near(r.end[0].mean / fv, 1, 0.006); assert.equal(r.paid, 1e6 + 240 * 30000);
});
test('Monte Carlo: zonder schommeling is de uitkomst exact, inclusief kosten en verhoging van de inleg', () => {
  const r = MC.simulate({ start: 1e6, monthly: 0, stepUp: 0, years: 10, inflation: 0, sims: 1000, seed: 1, variants: [{ r: 0.05, vol: 0, fee: 0.002 }] }); near(r.end[0].median, 1e6 * (1.05 * 0.998) ** 10, 0.01); assert.equal(r.rows.at(-1).p10, r.rows.at(-1).p90);
  const s = MC.simulate({ start: 0, monthly: 100, stepUp: 0.1, years: 3, inflation: 0, sims: 1000, seed: 1, variants: [{ r: 0, vol: 0, fee: 0 }] }); near(s.paid, 1200 * (1 + 1.1 + 1.21), 1e-6); near(s.end[0].median, s.paid, 1e-6);
});
test('Monte Carlo: minimaal 1.000 simulaties, reproduceerbaar, percentielen geordend', () => {
  const o = { start: 1e6, monthly: 1e4, stepUp: 0, years: 15, inflation: 0.02, sims: 1000, seed: 4, variants: [{ r: 0.05, vol: 0.2, fee: 0 }] }; assert.throws(() => MC.simulate({ ...o, sims: 999 })); assert.deepEqual(MC.simulate(o).rows, MC.simulate(o).rows); assert.notEqual(MC.simulate(o).end[0].median, MC.simulate({ ...o, seed: 5 }).end[0].median);
  for (const r of MC.simulate(o).rows) assert.ok(r.p10 <= r.p25 && r.p25 <= r.p50 && r.p50 <= r.p75 && r.p75 <= r.p90);
});
test('koppeling: ander gewicht verandert risico én prognose', () => {
  const s = demo(), a = project(s, NOW); assert.ok(a.ok); const t = structuredClone(s); t.etf.portfolios[0].items = [{ fundId: 'demo-e1', w: 4000 }, { fundId: 'demo-e2', w: 6000 }]; const b = project(t, NOW); assert.notEqual(a.inputs.vol.v, b.inputs.vol.v); assert.notEqual(a.inputs.ter.v, b.inputs.ter.v); assert.notEqual(a.median, b.median); assert.equal(a.inputs.ret.v, 500);
});
test('koppeling: kans, kosteneffect en gevoeligheid hebben de juiste richting', () => {
  const r = project(demo(), NOW), m = r.effects.map((e) => e.median); assert.ok(m[1] < m[0] && m[0] < m[2] && m[3] < m[4] && m[4] < m[0] && m[0] < m[5] && m[5] < m[6] && m[7] > m[0] && m[8] < m[0]); assert.ok(r.costEffect > 0); assert.ok(r.goalChance.p > 0 && r.goalChance.p < 1); assert.ok(r.loss.p < 0.3);
});
test('koppeling: historisch rendement wordt niet nogmaals met kosten verlaagd', () => {
  const s = demo(); s.etf.projection.returnMode = 'historisch'; const r = project(s, NOW), i = r.inputs, m = MC.simulate({ start: i.start, monthly: i.monthly, stepUp: 0, years: 20, inflation: 0, sims: 5000, seed: 1, variants: [{ r: i.ret.v / 1e4, vol: i.vol.v / 1e4, fee: 0 }] }); near(r.median, m.end[0].median, 1); assert.ok(r.costEffect > 0);
});
test('koppeling: ontbrekende gegevens geven geen uitkomst en geen standaardwaarde', () => {
  const s = emptyState(); let r = project(s, NOW); assert.equal(r.ok, false); assert.ok(r.why.some((w) => /volatiliteit/.test(w)) && r.why.some((w) => /fondskosten/.test(w)));
  assert.ok(r.why.some((w) => /verwacht rendement/.test(w)) && r.why.some((w) => /inflatie/.test(w))); Object.assign(s.etf.projection, { vol: 1500, ter: 20, ret: 500, inflation: 200 }); assert.match(project(s, NOW).why[0], /startkapitaal/); s.etf.projection.monthly = 10000; assert.ok(project(s, NOW).ok); assert.equal(projectionInputs(s, NOW).ret.v, 500);
});
test('doel in koopkracht van nu is moeilijker te halen dan nominaal', () => { const s = demo(), a = project(s, NOW).goalChance.p; s.etf.projection.goalReal = true; assert.ok(project(s, NOW).goalChance.p < a); });

test('koersbestand: gecorrigeerde slotkoers, laatste per maand, sprong gemeld, onzin geweigerd', () => {
  const r = I.readPriceCSV(bytes('timestamp,open,high,low,close,adjusted close,volume,dividend amount\n2026-11-30,1,1,1,11.0,10.50,5,0\n2026-11-15,1,1,1,9,9,5,0\n2026-10-30,1,1,1,10,10.00,5,0\n2026-09-30,1,1,1,1,3,5,0')); assert.equal(r.column, 'adjusted close'); assert.ok(r.adjusted); assert.deepEqual(r.points, [['2026-09', 30000], ['2026-10', 100000], ['2026-11', 105000]]); assert.equal(r.jumps.length, 1); assert.equal(r.asOf, '2026-11-30');
  const n = I.readPriceCSV(bytes('Datum;Slotkoers\n30-11-2026;101,25\n31-10-2026;100,00')); assert.equal(n.points[1][1], 1012500); assert.equal(n.adjusted, false);
  for (const b of ['', 'a;b\n1;2', 'datum;x\n30-11-2026;1', 'datum;koers\nx;y\nz;q']) assert.throws(() => I.readPriceCSV(bytes(b)));
});
test('positielijst: iShares-indeling met aanhef en toelichting', () => {
  const t = 'iShares Fictief\nFund Holdings as of,"30/Nov/2026"\n\u00a0\nTicker,Name,Sector,Asset Class,Market Value,Weight (%),Notional Value,Shares,Price,Location,Exchange,Market Currency\n"AAA","FICTIEF A INC","Information Technology","Equity","1,000.00","60.50","1","1","1","United States","X","USD"\n"BBB","FICTIEF B","Energy","Equity","1","39.40","1","1","1","Japan","X","JPY"\n"USD","USD CASH","Cash and/or Derivatives","Cash","1","-0.10","1","1","1","United States","-","USD"\n"Toelichting: dit is een zin."', r = I.readHoldingsCSV(bytes(t)); assert.equal(r.items.length, 2); assert.equal(r.asOf, '2026-11-30'); near(r.total, 0.999, 1e-9); assert.equal(r.neg, 1); const f = fund({ holdings: { src, asOf, items: r.items } }); near(S.allocation(f, 'country').map.get('Verenigde Staten'), 0.605, 1e-9);
  assert.throws(() => I.readHoldingsCSV(bytes('Name,Weight (%)\nA,90\nB,30')), /tellen op/); assert.throws(() => I.readHoldingsCSV(bytes('foo,bar\n1,2')), /Geen positielijst/); assert.equal(I.fundDate('Nov 23, 2026'), '2026-11-23');
});
test('Alpha Vantage: alleen een volledig kloppend antwoord wordt gebruikt', () => {
  const ok = { 'Meta Data': { '2. Symbol': 'VWCE.DEX' }, 'Monthly Adjusted Time Series': { '2026-11-30': { '5. adjusted close': '150.1000' }, '2026-10-30': { '5. adjusted close': '148.0000' } } }; assert.deepEqual(I.parseAlphaVantage(ok, 'VWCE.DEX').points, [['2026-10', 1480000], ['2026-11', 1501000]]);
  assert.throws(() => I.parseAlphaVantage(ok, 'ANDERS.DEX'), /andere code/); assert.throws(() => I.parseAlphaVantage({ Information: 'limit' }, 'X'), /weigert/); assert.throws(() => I.parseAlphaVantage({ 'Error Message': 'x' }, 'X'), /kent deze code niet/); assert.throws(() => I.parseAlphaVantage({}, 'X')); assert.throws(() => I.parseAlphaVantage(null, 'X'));
  const m = { bestMatches: [{ '1. symbol': 'VWCE.DEX', '2. name': 'Fonds', '4. region': 'XETRA', '8. currency': 'EUR' }] }; assert.equal(I.parseSearch(m, 'vwce.dex').currency, 'EUR'); assert.equal(I.parseSearch(m, 'VWCE'), null); assert.throws(() => I.parseSearch({ Note: 'x' }, 'X'));
});
test('verdeling invoeren: optellen boven 100% of onduidelijke regel geweigerd', () => { assert.deepEqual(I.parseAllocation('Verenigde Staten 62,9\nJapan: 5.9%'), [{ name: 'Verenigde Staten', w: 6290 }, { name: 'Japan', w: 590 }]); assert.throws(() => I.parseAllocation('A 60\nB 60')); assert.throws(() => I.parseAllocation('zomaar')); });
test('back-up: exact terug, onleesbaar zonder wachtwoord, beschadigd of van een andere app geweigerd', async () => {
  const d = demo(), b = await createBackup(d, 'fictief-wachtwoord-1'); assert.deepEqual((await readBackup(b, 'fictief-wachtwoord-1')).state, d); assert.ok(!b.includes('Fictief')); await assert.rejects(readBackup(b, 'fout-wachtwoord-99')); const f = JSON.parse(b); await assert.rejects(readBackup(JSON.stringify({ ...f, data: 'AAAA' + f.data.slice(4) }), 'fictief-wachtwoord-1'), /controlesom/); await assert.rejects(readBackup(JSON.stringify({ ...f, format: 'financieel-dashboard-backup' }), 'x'), /geen back-up/);
});
test('validatie: onbekende ETF, dubbele ETF en feiten zonder bron geweigerd', () => {
  const t = (f) => { const s = demo(); f(s.etf); assert.throws(() => validateState(s)); }; t((e) => e.portfolios[0].items.push({ fundId: 'weg', w: 0 })); t((e) => e.portfolios[0].items.push(e.portfolios[0].items[0])); t((e) => { e.funds[0].ter = { v: 10, src: '', asOf }; }); t((e) => { e.funds[0].prices.points.reverse(); }); t((e) => { e.projection.sims = 500; });
});
