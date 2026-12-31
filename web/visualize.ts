// The /visualize page: draws the hero's hiring matrix and the department bar from the latest
// scan (/api/pulse, the same payload the app uses). Nothing else is fetched. When the API cannot
// be reached, or has too little history to draw, the page keeps the screenshot it shipped with.

import type { Pulse } from './types.ts';

const ROWS = 14;
const MONTH = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
const DEPTS = ['eng', 'pd', 'dat', 'sup', 'gtm', 'oth'];
const DAY = 864e5;

/** The app's ramp: 0, 1, 2, 3–4, 5–8, 9–16, 17–32, 33–64, 65+. */
export const level = (n: number) => (n > 0 ? Math.min(8, Math.ceil(Math.log2(n)) + 1) : 0);

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string | null, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const fmt = (n: number) => n.toLocaleString('en-US');

function drawMatrix(P: Pulse) {
  const fig = document.getElementById('live');
  const rows = P.companies
    .filter((c) => Array.isArray(c.months) && c.open! > 0)
    .sort((a, b) => b.open! - a.open!)
    .slice(0, ROWS);
  const active = rows.filter((c) => c.months!.some((m) => m.some((n) => n > 0)));
  if (!fig || rows.length < 6 || active.length < 4) return;

  const head = document.getElementById('live-head')!;
  head.append(el('span', null, 'Company'));
  P.months.forEach((m, i) => head.append(el('span', i === P.months.length - 1 ? 'now' : null, MONTH[+m.slice(5, 7) - 1])));
  head.append(el('span', null, 'Open'));

  const box = document.getElementById('live-rows')!;
  const now = Date.now();
  rows.forEach((c, r) => {
    const row = el('div', 'lm-row');
    row.append(el('span', 'n', c.name));
    const fresh = c.newAt && now - Date.parse(c.newAt) < DAY;
    c.months!.forEach((m, i) => {
      const n = m.reduce((a, b) => a + b, 0);
      const cell = el('i', 'r' + level(n));
      if (fresh && i === c.months!.length - 1) cell.classList.add('glow');
      cell.title = `${c.name}, ${P.months[i]}: ${n} role${n === 1 ? '' : 's'} posted`;
      cell.style.setProperty('--d', `${r * 35 + i * 18}ms`);
      row.append(cell);
    });
    row.append(el('span', 'o', fmt(c.open!)));
    box.append(row);
  });

  const open = P.companies.reduce((a, c) => a + (c.open ?? 0), 0);
  document.getElementById('live-cap')!.textContent =
    `Drawn just now from the scan of ${P.asOf}: the ${rows.length} employers with the most open roles, of ${fmt(P.companies.length)} tracked (${fmt(open)} open roles in all).`;
  fig.querySelector('.lm-live')!.removeAttribute('aria-hidden');
  document.documentElement.classList.add('js');
  fig.classList.add('live', 'reveal');
  requestAnimationFrame(() => requestAnimationFrame(() => fig.classList.add('in')));
}

function drawDepts(P: Pulse) {
  const sums = DEPTS.map(() => 0);
  for (const c of P.companies) (c.depts ?? []).forEach((n, i) => { sums[i] += n; });
  const total = sums.reduce((a, b) => a + b, 0);
  const bar = document.getElementById('dept');
  if (!bar || !total) return;
  ([...bar.children] as HTMLElement[]).forEach((i, k) => { i.style.flex = `${sums[k]} 1 0`; });
  bar.classList.add('live');
  const items = document.querySelectorAll('#dept-legend li');
  items.forEach((li, k) => { li.textContent += ` ${Math.round((sums[k] / total) * 100)}%`; });
  document.getElementById('dept-note')!.textContent = `Across all ${fmt(total)} open roles on job boards in the scan of ${P.asOf}.`;
}

async function main() {
  try {
    const r = await fetch('/api/pulse');
    if (!r.ok) return;
    const P = await r.json();
    if (!Array.isArray(P?.companies) || !Array.isArray(P?.months)) return;
    drawMatrix(P);
    drawDepts(P);
  } catch { /* offline or no API: the screenshot stays */ }
}

if (typeof document !== 'undefined') main();
