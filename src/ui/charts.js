// Chart.js-laag met vaste betekenis: doorgetrokken/vol = werkelijk, gearceerd = begroot, gestreept = voorspeld.
import { euro } from '../core/money.js';
import { h, table, chip } from './dom.js';

const live = new Set();
export function destroyCharts() { for (const c of live) c.destroy(); live.clear(); }
const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
export function theme() { return { c: [1, 2, 3, 4, 5, 6, 7, 8].map((i) => css('--c' + i)), ink: css('--ink'), muted: css('--muted'), grid: css('--line'), surface: css('--surface') }; }
export function hatch(color) {
  const c = document.createElement('canvas'); c.width = c.height = 8; const x = c.getContext('2d');
  x.strokeStyle = color; x.lineWidth = 2; x.beginPath(); x.moveTo(-2, 6); x.lineTo(6, -2); x.moveTo(2, 10); x.lineTo(10, 2); x.stroke();
  return x.createPattern(c, 'repeat');
}
export const line = (label, data, color, o = {}) => ({ label, data, borderColor: color, backgroundColor: color, borderWidth: 2, pointRadius: 0, pointHoverRadius: 5, tension: 0, spanGaps: false, ...o });
export const dashed = { borderDash: [6, 4], voorspeld: true };
const compact = (v) => { const e = v / 100, a = Math.abs(e); return (e < 0 ? '−' : '') + '€ ' + (a >= 1e6 ? (a / 1e6).toLocaleString('nl-NL', { maximumFractionDigits: 1 }) + ' mln' : a >= 10000 ? Math.round(a / 1000) + 'k' : Math.round(a).toLocaleString('nl-NL')); };
const crosshair = { id: 'crosshair', afterDatasetsDraw(c) { const a = c.tooltip?.getActiveElements?.() ?? []; if (c.config.type !== 'line' || !a.length) return; const x = a[0].element.x, g = c.ctx; g.save(); g.strokeStyle = css('--muted'); g.lineWidth = 1; g.beginPath(); g.moveTo(x, c.chartArea.top); g.lineTo(x, c.chartArea.bottom); g.stroke(); g.restore(); } };

/** build(theme) → { type, data, options? }. `rows` levert dezelfde cijfers als tabel. */
export function chartCard({ title, note, chips = [], height = 280, build, head, rows, controls = null, wide = false }) {
  const canvas = h('canvas', { role: 'img', 'aria-label': `${title}. Kies "Tabel" voor de cijfers.` }), box = h('div', { class: 'chart', style: { height: height + 'px' } }, canvas);
  const tbl = h('div', { class: 'chart-table', hidden: true });
  const tog = head ? h('button', { type: 'button', class: 'link', 'aria-pressed': 'false', onclick: () => { const on = tbl.hidden; if (on && !tbl.firstChild) tbl.append(table(head, rows())); tbl.hidden = !on; box.hidden = on; tog.textContent = on ? 'Grafiek' : 'Tabel'; tog.setAttribute('aria-pressed', on); } }, 'Tabel') : null;
  requestAnimationFrame(() => {
    if (!canvas.isConnected) return;
    const t = theme(), cfg = build(t), hor = cfg.options?.indexAxis === 'y', vAxis = hor ? 'x' : 'y', cAxis = hor ? 'y' : 'x', st = cfg.stacked, mixed = cfg.type === 'bar' && cfg.data.datasets.some((d) => d.type === 'line');
    live.add(new Chart(canvas, {
      type: cfg.type, data: cfg.data, plugins: [crosshair],
      options: {
        responsive: true, maintainAspectRatio: false, animation: false, indexAxis: hor ? 'y' : 'x', interaction: { mode: 'index', intersect: false, axis: cAxis },
        font: { family: 'Hanken Grotesk' }, layout: { padding: { top: 4 } },
        plugins: {
          legend: { display: cfg.data.datasets.length > 1, position: 'top', align: 'start', labels: { color: t.ink, boxWidth: 22, boxHeight: cfg.type === 'line' ? 0 : 9, padding: 14, font: { family: 'Hanken Grotesk', size: 13 }, ...(mixed ? { usePointStyle: true, pointStyleWidth: 22, generateLabels: (c) => Chart.defaults.plugins.legend.labels.generateLabels(c).map((l) => ({ ...l, pointStyle: c.data.datasets[l.datasetIndex].type === 'line' ? 'line' : 'rect' })) } : {}) } },
          tooltip: { backgroundColor: t.ink, titleColor: t.surface, bodyColor: t.surface, padding: 10, cornerRadius: 6, boxHeight: 2, boxWidth: 14, titleFont: { family: 'Hanken Grotesk', weight: 600 }, bodyFont: { family: 'Hanken Grotesk' }, filter: (i) => i.raw !== null, callbacks: { label: (i) => ` ${cfg.fmt ? cfg.fmt(i) : euro(hor ? i.parsed.x : i.parsed.y)}  ${i.dataset.label ?? ''}` } },
        },
        scales: {
          [vAxis]: { stacked: st, grid: { color: t.grid }, border: { display: false }, ticks: { color: t.muted, maxTicksLimit: 6, callback: cfg.tick ?? compact, font: { family: 'Hanken Grotesk', size: 12 } }, ...(cfg.max ? { max: cfg.max } : {}), beginAtZero: cfg.type === 'bar' },
          [cAxis]: { stacked: st, grid: { display: false }, border: { color: t.grid }, ticks: { color: t.muted, autoSkip: !hor, maxRotation: 0, autoSkipPadding: 16, font: { family: 'Hanken Grotesk', size: 12 } } },
        },
      },
    }));
  });
  return h('section', { class: 'card' + (wide ? ' wide' : '') }, h('div', { class: 'card-head' }, h('h2', null, title), h('div', { class: 'row' }, chips.map(chip), tog)), note ? h('p', { class: 'muted small' }, note) : null, controls, box, tbl);
}
export const bar = (label, data, color, o = {}) => ({ label, data, backgroundColor: color, borderRadius: 3, maxBarThickness: 26, categoryPercentage: 0.7, barPercentage: 0.9, ...o });
export const budgetBar = (label, data, color, o = {}) => bar(label, data, hatch(color), { borderColor: color, borderWidth: 1, ...o });
