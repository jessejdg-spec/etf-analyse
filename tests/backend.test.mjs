import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { collect, readFunds } from '../backend/kern.mjs';
import { feedKey, openFeed, parseFeed, writeFeed } from '../src/storage/feed.js';
import { analyzeMarket, changes, holding } from '../src/etf/market.js';
import { assess, firstThings, subject, VERDICT } from '../src/etf/assess.js';
import { parseDaily } from '../src/etf/importers.js';
import { addDays, addMonths, monthEnd } from '../src/core/dates.js';
import { demoState } from '../src/etf/demo.js';

const cfg = () => JSON.parse(readFileSync(new URL('../backend/fondsen.json', import.meta.url))), NOW = '2026-12-23T05:30:00.000Z', PW = 'fictief-toegang-woord-7';
const fake = (o = {}) => { const calls = []; return { calls, get: async (p) => { calls.push(p); if (o.fail?.(p, calls.length)) return o.fail(p, calls.length); const s = p.symbol ?? p.keywords;
  if (p.function === 'SYMBOL_SEARCH') return { bestMatches: [{ '1. symbol': s, '2. name': 'x', '4. region': 'XETRA', '8. currency': 'EUR' }] };
  if (p.function === 'TIME_SERIES_DAILY') return { 'Meta Data': { '2. Symbol': s }, 'Time Series (Daily)': Object.fromEntries(Array.from({ length: 100 }, (_, i) => [addDays('2026-12-22', -i), { '4. close': String(150 - i * 0.1) }])) };
  return { 'Meta Data': { '2. Symbol': s }, 'Monthly Adjusted Time Series': Object.fromEntries(Array.from({ length: 80 }, (_, i) => [monthEnd(addMonths('2026-11', -i)), { '5. adjusted close': (150 * 0.995 ** i * (1 + 0.04 * Math.sin(i * 1.3))).toFixed(4) }])) }; } }; };
const run = (f, o = {}) => collect({ funds: readFunds(cfg()), prev: null, now: NOW, get: f.get, ...o });

test('fondsenlijst: gecontroleerde percentages en geldige opbouw', () => { const f = readFunds(cfg()); assert.equal(f.length, 3); assert.equal(f[0].geo.items.reduce((a, i) => a + i.w, 0), 8840); assert.equal(f[0].sector.items.reduce((a, i) => a + i.w, 0), 10000); assert.throws(() => readFunds([{ ...cfg()[0], symbol: '' }]), /koerscode/); assert.throws(() => readFunds([{ ...cfg()[0], ter: { v: 14 } }])); });
test('eerste keer: drie verzoeken per fonds; volgende dag nog maar één', async () => {
  const f = fake(), a = await run(f); assert.equal(f.calls.length, 9); assert.ok(a.log.every((l) => l.ok)); assert.equal(a.funds[0].prices.points.length, 80); assert.ok(a.scores.vwce > 0); assert.equal(a.scores.eunl, null); // landenverdeling ontbreekt
  const g = fake(), b = await run(g, { prev: a, now: '2026-12-24T05:30:00.000Z' }); assert.deepEqual(g.calls.map((c) => c.function), Array(3).fill('TIME_SERIES_DAILY')); assert.deepEqual(b.funds[0].prices, a.funds[0].prices); const h = fake(); await run(h, { prev: a, now: '2026-12-31T05:30:00.000Z' }); assert.equal(h.calls.length, 6);
});
test('daglimiet: stopt direct, oude koersen en peildatum blijven staan', async () => {
  const a = await run(fake()), f = fake({ fail: (p, n) => n === 2 && { Information: 'limit' } }), b = await run(f, { prev: a, now: '2026-12-24T05:30:00.000Z' }); assert.equal(f.calls.length, 2); assert.equal(b.log.filter((l) => !l.ok).length, 2); assert.deepEqual(b.funds.map((x) => x.prices.asOf), a.funds.map((x) => x.prices.asOf)); assert.deepEqual(b.daily.eunl, a.daily.eunl);
  const c = fake(); await run(c, { prev: b, now: '2026-12-25T05:30:00.000Z' }); assert.notEqual(c.calls[0].symbol, f.calls[0].symbol); // achterblijvers eerst
});
test('dagbudget wordt nooit overschreden; fout bij één fonds raakt de rest niet', async () => {
  const f = fake(), a = await run(f, { budget: 5 }); assert.equal(f.calls.length, 5); assert.ok(a.log.some((l) => /dagbudget/.test(l.text)));
  const g = fake({ fail: (p) => p.symbol === 'EUNL.DEX' && { 'Error Message': 'x' } }), b = await run(g); assert.deepEqual(b.log.filter((l) => !l.ok).map((l) => l.id), ['eunl']); assert.equal(b.funds.find((x) => x.id === 'eunl').prices, null); assert.ok(b.funds.find((x) => x.id === 'is3n').prices);
});
test('gegevensbestand: alleen met wachtwoord leesbaar, wijziging valt op, zout blijft gelijk', async () => {
  const a = await run(fake()), t = await writeFeed(a, PW), f = parseFeed(t); for (const w of ['VWCE', 'Vanguard', 'daily', PW]) assert.ok(!t.includes(w), w); const k = await feedKey(f, PW); assert.deepEqual(await openFeed(f, k), JSON.parse(JSON.stringify(a))); await assert.rejects(openFeed(f, await feedKey(f, 'ander-wachtwoord-99'))); await assert.rejects(openFeed({ ...f, generatedAt: '2030-01-01T00:00:00Z' }, k)); assert.throws(() => parseFeed('{"a":1}'));
  const g = parseFeed(await writeFeed(a, PW, f)); assert.equal(g.salt, f.salt); assert.notEqual(g.iv, f.iv); await openFeed(g, k);
});
test('koersverandering: met de hand nagerekend; te korte reeks geeft niets', () => {
  const d = Array.from({ length: 40 }, (_, i) => [addDays('2026-11-13', i), 1000000 + i * 10000]), c = changes(d); assert.equal(c.date, '2026-12-22'); assert.ok(Math.abs(c.day - (1390000 / 1380000 - 1)) < 1e-12); assert.ok(Math.abs(c.week - (1390000 / 1320000 - 1)) < 1e-12); assert.ok(Math.abs(c.month - (1390000 / 1090000 - 1)) < 1e-12); assert.equal(c.quarter, null); assert.equal(changes([]).day, null);
  assert.throws(() => parseDaily({ 'Meta Data': { '2. Symbol': 'A' }, 'Time Series (Daily)': {} }, 'A')); assert.throws(() => parseDaily({}, 'A'));
});
test('aanhoudperioden: aandeel met verlies klopt', () => { const p = Array.from({ length: 61 }, (_, i) => ['m', i < 31 ? 100 + i : 130 - (i - 30)]), h = holding(p, 12); assert.equal(h.periods, 49); assert.equal(h.loss, p.slice(0, 49).filter((q, i) => p[i + 12][1] < q[1]).length / 49); assert.equal(holding(p.slice(0, 30), 12), null); });
test('marktanalyse: verouderde of ontbrekende koersen worden gemeld, niet verborgen', () => { const f = readFunds(cfg())[0]; assert.match(analyzeMarket(f, [], '2026-12-23').notes[0].text, /Te weinig koershistorie/); assert.ok(analyzeMarket(f, [['2026-12-01', 1], ['2026-12-02', 1]], '2026-12-23').notes.some((n) => /laatste dagkoers/.test(n.text))); });

const S = (o) => ({ name: 'x', points: Array.from({ length: 133 }, (_, i) => [addMonths('2015-11', i), Math.round(1e6 * 1.005 ** i * (i > 60 && i < 66 ? 0.8 : 1))]), why: null, ter: 0.002, geo: { ok: true, map: new Map([['A', 0.6]]) }, size: null, ...o }), P = { horizon: 5, maxDrop: 4000, maxTer: 30, maxCountry: 7000, buffer: 'ja', debt: 'nee', amount: null };
test('afweging: past alleen als alles bekend is én binnen de grenzen valt', () => {
  assert.equal(assess(S(), P).verdict, 'past'); assert.equal(assess(S(), { ...P, maxDrop: 1000 }).verdict, 'past niet'); assert.equal(assess(S(), { ...P, maxTer: 10 }).verdict, 'past deels'); assert.equal(assess(S({ ter: null }), P).verdict, 'onvoldoende'); assert.equal(assess(S({ why: 'geen koersen', points: [] }), P).verdict, 'onvoldoende'); assert.equal(assess(S({ geo: { ok: false } }), P).verdict, 'onvoldoende'); assert.equal(assess(S(), { ...P, horizon: 2 }).tests.find((t) => t.id === 'looptijd').ok, false);
  assert.ok(Object.values(VERDICT).every((v) => !/koop|verkoop|advies/i.test(v)));
});
test('afweging: buffer en schulden komen vóór de fondskeuze', () => { assert.equal(firstThings(P).length, 0); assert.equal(firstThings({ ...P, buffer: 'nee', debt: 'ja' }).length, 2); assert.equal(firstThings({ ...P, buffer: null }).length, 1); });
test('afweging: werkt voor fonds en portefeuille, en meldt een ongeldige verdeling', () => {
  const e = demoState('2026-12-23').etf, a = subject(e, { kind: 'fund', fund: e.funds[0] }, '2026-12-23'), b = subject(e, { kind: 'portfolio', portfolio: e.portfolios[0] }, '2026-12-23'); assert.equal(a.why, null); assert.equal(b.why, null); assert.ok(b.points.length > 100 && b.ter > 0.0015 && b.geo.ok); assert.match(subject(e, { kind: 'portfolio', portfolio: { ...e.portfolios[0], items: [{ fundId: 'demo-e1', w: 5000 }] } }, '2026-12-23').why, /50%/);
});
