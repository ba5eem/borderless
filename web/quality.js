// The /quality page: draws every GitHub issue as a line from the hour it was filed to the hour it
// was closed, one band per wave of review. The data is a snapshot taken from GitHub
// (data/quality.json: [number, opened, closed, wave, title]); nothing is fetched from GitHub.

const NS = 'http://www.w3.org/2000/svg';
const HOUR = 36e5;
const REPO = 'https://github.com/ba5eem/borderless/issues/';

const svg = (tag, attrs = {}, text) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
};
const hours = (h) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : `${h < 10 ? h.toFixed(1) : Math.round(h)} h`);

function draw(Q) {
  const host = document.getElementById('tl-chart');
  const tip = document.getElementById('tl-tip');
  if (!host || !Q?.issues?.length) return;

  const t0 = Date.UTC(2026, 11, 15), t1 = Date.UTC(2026, 11, 18, 12);
  const W = 1100, left = 8, right = 8, top = 22, lane = 1.8, laneGap = 0.6, bandGap = 26;
  const x = (t) => left + ((t - t0) / (t1 - t0)) * (W - left - right);

  const byWave = Q.waves.map(() => []);
  for (const it of Q.issues) byWave[it[3]].push(it);

  // Bands: one per wave, each lane one issue, in the order they were filed.
  let y = top;
  const bands = byWave.map((list, w) => {
    const b = { w, y: y + 16, h: list.length * (lane + laneGap) };
    y = b.y + b.h + bandGap;
    return b;
  });
  const H = y - bandGap + 26;

  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'xMidYMin meet' });
  // Day lines and labels.
  for (let d = 0; d <= 3; d++) {
    const t = t0 + d * 24 * HOUR, gx = x(t);
    root.append(svg('line', { class: 'gl', x1: gx, x2: gx, y1: top - 6, y2: H - 22 }));
    root.append(svg('text', { class: 'ax', x: gx + 4, y: H - 6 }, `Dec ${15 + d}`));
  }
  bands.forEach((b) => {
    const wave = Q.waves[b.w];
    root.append(svg('text', { class: 'wl', x: x(Date.parse(wave.first)), y: b.y - 6 }, `${wave.name} (${wave.count})`));
    const g = svg('g', { class: 'w' + b.w });
    byWave[b.w].forEach((it, i) => {
      const o = Date.parse(it[1]), c = Date.parse(it[2]);
      const r = svg('rect', { class: 'b', x: x(o), y: b.y + i * (lane + laneGap), width: Math.max(2.5, x(c) - x(o)), height: lane });
      r.dataset.i = `${b.w}:${i}`;
      g.append(r);
    });
    root.append(g);
  });

  const show = (rect) => {
    const [w, i] = rect.dataset.i.split(':').map(Number);
    const it = byWave[w][i];
    const h = (Date.parse(it[2]) - Date.parse(it[1])) / HOUR;
    tip.textContent = '';
    const a = document.createElement('a');
    a.href = REPO + it[0];
    a.textContent = `#${it[0]}`;
    tip.append(a, ` ${it[4]}. Closed in ${hours(h)}.`);
  };
  root.addEventListener('pointerover', (e) => { if (e.target.matches?.('rect.b')) show(e.target); });
  root.addEventListener('click', (e) => { if (e.target.matches?.('rect.b')) show(e.target); });
  host.append(root);
}

async function main() {
  try {
    const r = await fetch('/data/quality.json');
    if (r.ok) draw(await r.json());
  } catch { /* the table below carries the same waves */ }
}

if (typeof document !== 'undefined') main();
