// The /quality page: draws every GitHub issue as a line from the hour it was filed to the hour it
// was closed, one band per wave of review. The data is a snapshot taken from GitHub
// (data/quality.json: [number, opened, closed or null, wave, title]), made by scripts/quality.ts; nothing is fetched from GitHub.

import { itemAt } from './sure.ts';

interface Wave { name: string; by: string; count: number; open: number; bugs: number; security: number; medianHours: number; first: string }
type Issue = [number: number, opened: string, closed: string | null, wave: number, title: string];
interface Snapshot { asOf: string; total: number; open: number; medianHours: number; fromApp: number; waves: Wave[]; issues: Issue[] }

const NS = 'http://www.w3.org/2000/svg';
const HOUR = 36e5;
const REPO = 'https://github.com/ba5eem/borderless/issues/';

const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, text?: string) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (text !== undefined) e.textContent = text;
  return e;
};
const hours = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : `${h < 10 ? h.toFixed(1) : Math.round(h)} h`);

function draw(Q: Snapshot) {
  const host = document.getElementById('tl-chart');
  const tip = document.getElementById('tl-tip');
  if (!host || !tip || !Q?.issues?.length) return;

  // The days on which some issue was open, each as wide as the next; the others are left out.
  const DAY = 24 * HOUR, end = (it: Issue) => Date.parse(it[2] ?? Q.asOf), dayOf = (t: number) => Math.floor(t / DAY);
  const days = [...new Set(Q.issues.flatMap((it) => { const a = dayOf(Date.parse(it[1])), z = dayOf(end(it)); return Array.from({ length: z - a + 1 }, (_, i) => a + i); }))].sort((a, b) => a - b);
  const W = 1100, left = 8, right = 8, top = 22, lane = 1.8, laneGap = 0.6, bandGap = 26;
  const x = (t: number) => left + ((days.indexOf(dayOf(t)) + (t % DAY) / DAY) / days.length) * (W - left - right);

  const byWave = Q.waves.map((): Issue[] => []);
  for (const it of Q.issues) byWave[it[3]]?.push(it);

  // Bands: one per wave, each lane one issue, in the order they were filed.
  let y = top;
  const bands = byWave.map((list, w) => {
    const b = { w, list, y: y + 16, h: list.length * (lane + laneGap) };
    y = b.y + b.h + bandGap;
    return b;
  });
  const H = y - bandGap + 26;

  const issueOf = new Map<Element, Issue>();
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'xMidYMin meet' });
  // Day lines and labels.
  for (const [i, d] of days.entries()) {
    const gx = x(d * DAY), gap = i > 0 && days[i - 1] !== d - 1;
    root.append(svg('line', { class: gap ? 'gl gap' : 'gl', x1: gx, x2: gx, y1: top - 6, y2: H - 22 }));
    root.append(svg('text', { class: 'ax', x: gx + 4, y: H - 6 }, new Date(d * DAY).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })));
  }
  bands.forEach((b) => {
    const wave = itemAt(Q.waves, b.w);
    root.append(svg('text', x(Date.parse(wave.first)) > W * .7 ? { class: 'wl', x: W - right, y: b.y - 6, 'text-anchor': 'end' } : { class: 'wl', x: x(Date.parse(wave.first)), y: b.y - 6 }, `${wave.name} (${wave.count})`));
    const g = svg('g', { class: 'w' + b.w });
    b.list.forEach((it, i) => {
      const o = Date.parse(it[1]), c = end(it);
      const r = svg('rect', { class: it[2] ? 'b' : 'b open', x: x(o), y: b.y + i * (lane + laneGap), width: Math.max(2.5, x(c) - x(o)), height: lane });
      issueOf.set(r, it);
      g.append(r);
    });
    root.append(g);
  });

  const show = (rect: SVGElement) => {
    const it = issueOf.get(rect);
    if (!it) return;
    const h = (end(it) - Date.parse(it[1])) / HOUR;
    tip.textContent = '';
    const a = document.createElement('a');
    a.href = REPO + it[0];
    a.textContent = `#${it[0]}`;
    tip.append(a, ` ${it[4]}. ${it[2] ? `Closed in ${hours(h)}` : 'Still open'}.`);
  };
  root.addEventListener('pointerover', (e) => { if ((e.target as Element).matches?.('rect.b')) show(e.target as SVGElement); });
  root.addEventListener('click', (e) => { if ((e.target as Element).matches?.('rect.b')) show(e.target as SVGElement); });
  host.append(root);
}

async function main() {
  try {
    const r = await fetch('/data/quality.json');
    if (r.ok) draw(await r.json());
  } catch { /* the table below carries the same waves */ }
}

if (typeof document !== 'undefined') main();
