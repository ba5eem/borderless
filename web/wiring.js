// The map on /wiring (#297). The cards are laid out by CSS; this draws the wires between them, and
// shows what a part does when it is pointed at, focused or pressed. What it says is in wiring-data.js.

import { h, ext } from './dom.js';
import { LANES, PARTS, WIRES, PATHS } from './wiring-data.js';

const REPO = 'https://github.com/ba5eem/borderless/blob/main/';
const NS = 'http://www.w3.org/2000/svg';
const STATE = { live: 'Live', you: 'Your key', owner: 'Owner only', off: 'Switched off', planned: 'Coming' };
const part = new Map(PARTS.map((p) => [p.id, p])), key = (a, b) => `${a}>${b}`;
const map = document.getElementById('map'), panel = document.getElementById('about-part'), pathBar = document.getElementById('paths');
const cards = new Map(), wires = new Map();
let pinned = null, path = null, step = -1;

const svg = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
const layer = svg('svg', { class: 'w-wires', 'aria-hidden': 'true' }), dots = svg('g', {});

// ---------- the cards ----------
for (const l of LANES) {
  const list = h('ul', null, PARTS.filter((p) => p.lane === l.id).map((p) => {
    const b = h('button', { type: 'button', class: `w-part ${p.state ?? 'live'}`, 'aria-pressed': 'false', 'data-id': p.id },
      h('b', null, p.name), h('span', null, p.line));
    b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && !pinned && !path) show(p.id); });
    b.addEventListener('focus', () => { if (!pinned && !path && b.matches(':focus-visible')) show(p.id); });
    b.addEventListener('click', () => { path = null; pinned = pinned === p.id ? null : p.id; paths(); show(p.id); });
    cards.set(p.id, b);
    return h('li', null, b);
  }));
  map.append(h('section', { class: `w-lane l-${l.id}`, 'aria-label': l.title }, h('h2', null, l.title), list));
}
map.prepend(layer);

// ---------- the wires: out of a card, along the gap beside it, into the other ----------
function draw() {
  layer.replaceChildren(); wires.clear();
  if (getComputedStyle(layer).display === 'none') return;
  const o = map.getBoundingClientRect(), box = (id) => { const r = cards.get(id).getBoundingClientRect(); return { l: r.left - o.left, r: r.right - o.left, t: r.top - o.top, b: r.bottom - o.top, y: r.top - o.top + r.height / 2, x: r.left - o.left + r.width / 2 }; };
  layer.setAttribute('width', o.width); layer.setAttribute('height', o.height);
  const at = new Map(PARTS.map((p) => [p.id, box(p.id)])), care = (id) => part.get(id).lane === 'care';
  const bottom = Math.min(...PARTS.filter((p) => p.lane === 'care').map((p) => at.get(p.id).t)); // the row below
  const lefts = [...new Set(PARTS.filter((p) => p.lane !== 'care').map((p) => Math.round(at.get(p.id).l)))];
  // Which side each end leaves from, and which gap it runs along.
  const ends = WIRES.map(([a, b]) => {
    const A = at.get(a), B = at.get(b);
    if (care(a) && care(b)) return { a, b, sa: 't', sb: 't' };
    if (care(a) || care(b)) return { a, b, sa: care(a) ? 't' : 'l', sb: care(b) ? 't' : 'l', gap: Math.round(care(a) ? B.l : A.l) };
    if (Math.abs(A.l - B.l) < 8) return { a, b, sa: 'r', sb: 'r', gap: lefts.filter((x) => x > A.r).sort((x, y) => x - y)[0] ?? Math.round(A.r + 48) };
    return A.l < B.l ? { a, b, sa: 'r', sb: 'l', gap: Math.round(B.l) } : { a, b, sa: 'l', sb: 'r', gap: Math.round(A.l) };
  });
  // Ends on one side of a card, wires in one gap and runs above the bottom row each get their own line.
  const spread = (list, of) => { const n = new Map(); for (const e of list) { const k = of(e); n.set(k, [...(n.get(k) ?? []), e]); } return n; };
  const port = new Map();
  const all = ends.flatMap((e) => [{ e, id: e.a, side: e.sa, other: at.get(e.b), k: 'pa' }, { e, id: e.b, side: e.sb, other: at.get(e.a), k: 'pb' }]);
  for (const group of spread(all, (x) => `${x.id}${x.side}`).values()) {
    const top = group[0].side === 't';
    group.sort((x, y) => (top ? x.other.x - y.other.x : x.other.y - y.other.y));
    group.forEach((x, i) => { const B = at.get(x.id), f = (i + 1) / (group.length + 1); port.set(`${ends.indexOf(x.e)}${x.k}`, top ? { x: B.l + (B.r - B.l) * f, y: B.t } : { x: x.side === 'l' ? B.l : B.r, y: B.t + (B.b - B.t) * f }); });
  }
  for (const [gap, group] of spread(ends.filter((e) => e.gap !== undefined), (e) => e.gap)) group.forEach((e, i) => { e.x = gap - 48 + (40 * (i + 1)) / (group.length + 1) + 4; });
  const low = ends.filter((e) => e.sa === 't' || e.sb === 't');
  low.forEach((e, i) => { e.low = bottom - 58 + (30 * (i + 1)) / (low.length + 1); });
  ends.forEach((e, i) => {
    const p = port.get(`${i}pa`), q = port.get(`${i}pb`);
    const pts = e.gap === undefined ? [p, { x: p.x, y: e.low }, { x: q.x, y: e.low }, q]
      : e.sa === 't' ? [p, { x: p.x, y: e.low }, { x: e.x, y: e.low }, { x: e.x, y: q.y }, q]
        : e.sb === 't' ? [p, { x: e.x, y: p.y }, { x: e.x, y: e.low }, { x: q.x, y: e.low }, q]
          : [p, { x: e.x, y: p.y }, { x: e.x, y: q.y }, q];
    const el = svg('path', { d: round(pts), class: 'w-wire' });
    layer.append(el); wires.set(key(e.a, e.b), el);
  });
  layer.append(dots);
  paint();
}
/** A line with right angles and small round corners. */
function round(pts, r = 7) {
  let d = `M${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]], to = (p) => { const L = Math.hypot(p.x - b.x, p.y - b.y) || 1, k = Math.min(r, L / 2) / L; return `${(b.x + (p.x - b.x) * k).toFixed(1)} ${(b.y + (p.y - b.y) * k).toFixed(1)}`; };
    d += `L${to(a)}Q${b.x.toFixed(1)} ${b.y.toFixed(1)} ${to(c)}`;
  }
  const z = pts.at(-1);
  return `${d}L${z.x} ${z.y}`;
}

// ---------- what is lit ----------
let shown = null;
function paint() {
  const lit = new Set(), on = new Set();
  if (path) path.steps.forEach(([a, b], i) => { on.add(a); on.add(b); if (step < 0 || step === i) lit.add(key(a, b)); });
  else if (shown) { on.add(shown); for (const [a, b] of WIRES) if (a === shown || b === shown) { lit.add(key(a, b)); on.add(a); on.add(b); } }
  map.classList.toggle('focus', on.size > 0);
  for (const [id, b] of cards) { b.classList.toggle('on', on.has(id)); b.classList.toggle('main', !path && id === shown); b.setAttribute('aria-pressed', String(id === pinned)); }
  dots.replaceChildren();
  for (const [k, el] of wires) el.setAttribute('class', `w-wire${lit.has(k) ? ' on' : ''}`);
  if (path) path.steps.forEach(([a, b], i) => {
    const el = wires.get(key(a, b));
    if (!el || (step >= 0 && step !== i)) return;
    const p = el.getPointAtLength(el.getTotalLength() / 2), g = svg('g', { class: 'w-num', transform: `translate(${p.x} ${p.y})` }), t = svg('text', { y: 4 });
    t.textContent = i + 1; g.append(svg('circle', { r: 10 }), t); dots.append(g);
  });
}

// ---------- the panel ----------
function show(id) { shown = id; paint(); renderPanel(); }
const go = (id) => h('button', { type: 'button', class: 'w-link', onclick: () => { path = null; pinned = id; paths(); show(id); cards.get(id).focus({ preventScroll: true }); } }, part.get(id).name);
function renderPanel() {
  if (path) return panel.replaceChildren(h('h2', null, path.name), h('ol', { class: 'w-steps' }, path.steps.map(([a, b, text], i) => h('li', { onpointerenter: () => { step = i; paint(); }, onpointerleave: () => { step = -1; paint(); } },
    h('b', null, `${part.get(a).name} → ${part.get(b).name}`), h('span', null, text)))));
  const p = part.get(shown);
  if (!p) return panel.replaceChildren(h('h2', null, 'Point at any part'), h('p', null, 'You will see what it does, what it is connected to, and the code behind it. Press it to keep it open. Or follow one of the paths above.'),
    h('ul', { class: 'w-legend' }, ['live', 'you', 'owner', 'off', 'planned'].map((s) => h('li', null, h('i', { class: `w-tag ${s}` }, STATE[s]), { live: 'Everyone uses it', you: 'Optional, with your own AI key', owner: 'Behind the owner’s sign-in', off: 'Built, not switched on yet', planned: 'Not available yet' }[s]))));
  const line = ([a, b, text], other) => h('li', null, go(other), h('span', null, text));
  const into = WIRES.filter((w) => w[1] === p.id), out = WIRES.filter((w) => w[0] === p.id);
  panel.replaceChildren(...[h('h2', null, p.name), h('i', { class: `w-tag ${p.state ?? 'live'}` }, STATE[p.state ?? 'live']), h('p', null, p.what),
    into.length ? [h('h3', null, 'Gets'), h('ul', { class: 'w-flow' }, into.map((w) => line(w, w[0])))] : null,
    out.length ? [h('h3', null, 'Sends'), h('ul', { class: 'w-flow' }, out.map((w) => line(w, w[1])))] : null,
    p.libs ? [h('h3', null, 'Uses'), h('ul', { class: 'w-flow' }, p.libs.map(([n, t]) => h('li', null, h('b', null, n), h('span', null, t))))] : null,
    h('h3', null, 'Code'), h('ul', { class: 'w-files' }, [...p.files, ...(p.doc ? [p.doc] : [])].map((f) => h('li', null, ext(REPO + f, f))))].flat().filter(Boolean));
}

// ---------- the paths ----------
function paths() {
  pathBar.replaceChildren(...PATHS.map((x) => h('button', { type: 'button', 'aria-pressed': String(path === x), onclick: () => { path = path === x ? null : x; pinned = null; shown = null; step = -1; paths(); paint(); renderPanel(); pathBar.children[PATHS.indexOf(x)].focus(); } }, x.name)));
}

const clear = () => { path = null; pinned = null; shown = null; paths(); paint(); renderPanel(); };
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && (path || pinned)) clear(); });
map.addEventListener('click', (e) => { if (!e.target.closest('.w-part')) clear(); });
paths(); renderPanel(); draw();
new ResizeObserver(draw).observe(map);
document.fonts?.ready.then(draw);
