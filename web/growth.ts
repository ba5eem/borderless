// How many companies Borderless follows, and how that has grown (issue #95): a count and a
// sparkline in the header, from the daily counts the server records after each scan.

import { h, num } from './dom.ts';
import type { Day, Pulse } from './types.ts';

const SVG = 'http://www.w3.org/2000/svg';
const s = (tag: string, attrs: Record<string, string | number>, ...kids: (Node | string)[]) => { const el = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v as string); el.append(...kids); return el; };
const fmt = (d: Day) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** The change over the last 30 days, from history [[day, count], …] and today's count. */
export function growth(history: [Day, number][] | null | undefined, now: number, today = new Date().toISOString().slice(0, 10)) {
  const pts = (history ?? []).filter(([d, n]) => d && Number.isFinite(n));
  const cut = new Date(Date.parse(today + 'T00:00:00Z') - 30 * 86400e3).toISOString().slice(0, 10);
  const base = [...pts].reverse().find(([d]) => d <= cut) ?? pts[0];
  return { pts, delta: base ? now - base[1] : null, since: base?.[0] ?? null };
}

export function growthEl(catalog: Partial<Pulse['catalog']> | null | undefined, now: number) {
  const { pts, delta, since } = growth(catalog?.history, now);
  const research = catalog?.fromResearch ?? 0;
  const label = `${num(now)} companies`;
  const change = delta === null || since === null ? (catalog?.added30 ? `+${catalog.added30} in 30 days` : '') : delta > 0 ? `+${num(delta)} since ${fmt(since)}` : delta < 0 ? `${num(delta)} since ${fmt(since)}` : `no change since ${fmt(since)}`;
  const tip = [`Borderless follows ${label}.`, change ? change.replace(/^\+/, 'Up ') + '.' : '', research ? `${num(research)} were found through research and are being checked.` : '', 'Companies without a followable job board drop off.', 'This is the catalog growing, not the employers.'].filter(Boolean).join(' ');
  const kids: Node[] = [h('span', { class: 'gn m' }, label)];
  const [first] = pts;
  if (first && pts.length >= 2) {
    const W = 64, H = 16, P = 2;
    const series = [...pts, ...(pts.at(-1)?.[1] === now ? [] : [[new Date().toISOString().slice(0, 10), now]] as [Day, number][])];
    const lo = Math.min(...series.map((p) => p[1])), hi = Math.max(...series.map((p) => p[1]));
    const x = (i: number) => P + (i / (series.length - 1)) * (W - 2 * P);
    const y = (v: number) => (hi === lo ? H / 2 : H - P - ((v - lo) / (hi - lo)) * (H - 2 * P));
    const svg = s('svg', { class: 'spark', viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': `Companies followed, ${fmt(first[0])} to today: ${num(first[1])} to ${num(now)}` },
      s('polyline', { points: series.map((p, i) => `${x(i).toFixed(1)},${y(p[1]).toFixed(1)}`).join(' '), fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }),
      s('circle', { cx: x(series.length - 1).toFixed(1), cy: y(now).toFixed(1), r: '2', fill: 'currentColor' }),
      ...series.map((p, i) => s('rect', { x: (x(i) - W / series.length / 2).toFixed(1), y: '0', width: (W / series.length).toFixed(1), height: H, fill: 'transparent' }, s('title', {}, `${fmt(p[0])}: ${num(p[1])} companies`))));
    kids.push(svg);
  }
  if (change) kids.push(h('span', { class: 'gd' + ((delta ?? 0) > 0 || (delta === null && catalog?.added30) ? ' up' : '') }, change));
  return h('span', { class: 'growth', title: tip }, ...kids);
}
