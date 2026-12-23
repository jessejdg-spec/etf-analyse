// Monte Carlo-simulatie van een belegging met maandelijkse inleg.
//
// Model: maandrendementen zijn onafhankelijk en lognormaal verdeeld (geometrische Brownse beweging).
// Invoer r = verwacht (gemiddeld) jaarrendement, vol = standaardafwijking van het jaarrendement.
//   s² = ln(1 + vol² / (1+r)²)   en   m = ln(1+r) − s²/2
// Een jaar heeft dan exact gemiddelde 1+r en standaardafwijking vol. Per maand: N(m/12, s²/12).
// Volgorde per maand: rendement over het beginvermogen → fondskosten → inleg aan het maandeinde.

/** Reproduceerbare toevalsgenerator (mulberry32): zelfde startgetal = zelfde uitkomst. */
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export function normals(seed) { const u = rng(seed); let spare = null; return () => { if (spare !== null) { const s = spare; spare = null; return s; } let x, y, q; do { x = 2 * u() - 1; y = 2 * u() - 1; q = x * x + y * y; } while (q >= 1 || q === 0); const f = Math.sqrt((-2 * Math.log(q)) / q); spare = y * f; return x * f; }; }
export function quantile(sorted, p) { const i = (sorted.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo); }

export function monthParams(r, vol) { const s2 = Math.log(1 + (vol * vol) / ((1 + r) * (1 + r))), m = Math.log(1 + r) - s2 / 2; return { mu: m / 12, sigma: Math.sqrt(s2 / 12) }; }
/** Inleg in maand n (1 = eerste): elk jaar verhoogd met stepUp. */
export const contributionAt = (monthly, stepUp, n) => monthly * Math.pow(1 + stepUp, Math.floor((n - 1) / 12));

/**
 * variants: [{ r, vol, fee, contrib }] — alle varianten gebruiken dezelfde toevalstrekkingen,
 * zodat een verschil door de invoer komt en niet door toeval.
 */
export function simulate({ start, monthly, stepUp, years, inflation, sims, seed, variants }) {
  if (sims < 1000) throw new RangeError('Minimaal 1.000 simulaties.');
  const N = years * 12, every = years <= 3 ? 1 : years <= 10 ? 3 : 12, z = normals(seed), K = variants.length;
  const P = variants.map((v) => ({ ...monthParams(v.r, v.vol), keep: Math.pow(1 - v.fee, 1 / 12), c: v.contrib ?? 1 }));
  const plan = Array.from({ length: N + 1 }, (_, n) => (n ? contributionAt(monthly, stepUp, n) : 0));
  const marks = []; for (let n = 0; n <= N; n += every) marks.push(n); if (marks.at(-1) !== N) marks.push(N);
  const at = new Int32Array(N + 1).fill(-1); marks.forEach((n, i) => { at[n] = i; });
  const snap = marks.map(() => new Float64Array(sims)), end = variants.map(() => new Float64Array(sims)), v = new Float64Array(K);
  for (let s = 0; s < sims; s++) {
    v.fill(start); snap[0][s] = start;
    for (let n = 1; n <= N; n++) {
      const e = z();
      for (let k = 0; k < K; k++) { const p = P[k]; v[k] = v[k] * Math.exp(p.mu + p.sigma * e) * p.keep + plan[n] * p.c; }
      if (at[n] >= 0) snap[at[n]][s] = v[0];
    }
    for (let k = 0; k < K; k++) end[k][s] = v[k];
  }
  let run = start; const paidAt = [start]; for (let n = 1; n <= N; n++) { run += plan[n]; paidAt.push(run); }
  const rows = marks.map((n, i) => { const a = snap[i].sort(), q = (x) => quantile(a, x), med = q(0.5); return { n, p10: q(0.1), p25: q(0.25), p50: med, p75: q(0.75), p90: q(0.9), paid: paidAt[n], real: med / Math.pow(1 + inflation, n / 12), real10: q(0.1) / Math.pow(1 + inflation, n / 12) }; });
  const paidEnd = (k) => start + (paidAt[N] - start) * P[k].c;
  return { rows, paid: paidAt[N], end: end.map((a, k) => { const s = a.sort(); return { median: quantile(s, 0.5), p10: quantile(s, 0.1), p90: quantile(s, 0.9), mean: s.reduce((x, y) => x + y, 0) / sims, paid: paidEnd(k), sorted: s }; }) };
}
/** Aandeel simulaties dat x haalt, resp. onder x eindigt, met de onzekerheid door het eindige aantal trekkingen (95%). */
export function chance(sorted, test) { let n = 0; for (const v of sorted) if (test(v)) n++; const p = n / sorted.length; return { p, margin: 1.96 * Math.sqrt((p * (1 - p)) / sorted.length) }; }
