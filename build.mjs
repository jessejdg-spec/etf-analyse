// Voegt src/ samen tot één index.html. Gebruik: npm install && npm run build
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFileSync as rd, writeFileSync } from 'node:fs';

const at = (p) => new URL(p, import.meta.url), txt = (p) => rd(at(p), 'utf8'), b64 = (p) => rd(at(p)).toString('base64');
const out = await build({ entryPoints: [at('src/main.js').pathname], bundle: true, format: 'iife', target: 'es2022', charset: 'utf8', write: false, legalComments: 'inline' });
const parts = { APP: '\n' + out.outputFiles[0].text, CHART: '\n' + txt('src/vendor/chart.umd.min.js') + '\n', CSS: '\n' + txt('src/style.css').replace('__FONT__', `data:font/woff2;base64,${b64('src/vendor/hanken-grotesk.woff2')}`) };
for (const [k, v] of Object.entries(parts)) if (/<\/(script|style)|<!--/i.test(v)) throw new Error(`Onveilige tekst in ${k}`);
// De browser voert alleen precies deze code uit: elke wijziging of toevoeging heeft een andere vingerafdruk.
const sha = (s) => `'sha256-${createHash('sha256').update(s).digest('base64')}'`;
const csp = `default-src 'none'; script-src ${sha(parts.CHART)} ${sha(parts.APP)}; style-src ${sha(parts.CSS)}; font-src data:; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'`;
let html = txt('src/template.html');
for (const [k, v] of Object.entries({ ...parts, CSP: csp, ICON: `data:image/svg+xml;base64,${b64('src/icon.svg')}` })) html = html.replace(`__${k}__`, () => v);
writeFileSync(at('index.html'), html);
console.log(`index.html: ${Math.round(html.length / 1024)} kB`);
