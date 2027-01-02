// The maps on /wiring (#297) and /backend. The cards are laid out by CSS; this draws the wires between them, and
// shows what a part does when it is pointed at, focused or pressed. What they say
// is in wiring-data.ts and backend-data.ts.

import { h, ext } from './dom.ts';
import { itemAt, sure } from './sure.ts';

export type PartState = 'live' | 'you' | 'owner' | 'off' | 'planned';
export interface Lane { id: string; title: string }
type Named = [name: string, words: string];
/** A card. `rows` is a title and what is inside; no `state` means live. */
export interface Part {
  id: string;
  lane: string;
  name: string;
  line: string;
  what: string;
  files: string[];
  state?: PartState;
  doc?: string;
  libs?: Named[];
  rows?: [title: string, rows: Named[]];
}
export type Wire = [from: string, to: string, what: string];
export type Step = [from: string, to: string, what: string, call?: string];
export interface Path { id: string; name: string; note?: string; steps: Step[] }
export interface MapData { LANES: Lane[]; PARTS: Part[]; WIRES: Wire[]; PATHS: Path[] }

interface Point { x: number; y: number }
/** A card on the map: its edges and its middle. */
interface Card extends Point { l: number; r: number; t: number; b: number }
type Side = 'l' | 'r' | 't';
/** A wire as it is laid: the side of each card, the gaps it runs along, and where in them. */
interface End { a: string; b: string; sa: Side; sb: Side; gap?: number; gap2?: number; x?: number; x2?: number; high?: number; low?: number }
interface Port { e: End; id: string; side: Side; other: Card; k: 'pa' | 'pb' }
interface Run { e: End; gap: number; k: 'x' | 'x2' }

const REPO = 'https://github.com/ba5eem/borderless/blob/main/';
const NS = 'http://www.w3.org/2000/svg';
const STATE: Record<PartState, string> = { live: 'Live', you: 'Your key', owner: 'Owner only', off: 'Switched off', planned: 'Coming' };
/** What the map has under this name: the cards, wires and ends are all made here, from the same lists. */
const of = <V,>(m: ReadonlyMap<string, V>, id: string) => sure(m.get(id), `${id} on the map`);
/** `over`: a wire that skips a lane goes over the top of the cards, not behind them. */
export function drawMap({ LANES, PARTS, WIRES, PATHS }: MapData, { over = false } = {}) {
const part = new Map(PARTS.map((p) => [p.id, p])), key = (a: string, b: string) => `${a}>${b}`;
const onPage = (id: string) => sure(document.getElementById(id), `#${id} in the page`), map = onPage('map'), panel = onPage('about-part'), pathBar = onPage('paths');
const cards = new Map<string, HTMLButtonElement>(), wires = new Map<string, SVGPathElement>();
let pinned: string | null = null, path: Path | null = null, step = -1;

const svg = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); return e; };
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
map.classList.toggle('over', over);

// ---------- the wires: out of a card, along the gap beside it, into the other ----------
function draw() {
  layer.replaceChildren(); wires.clear();
  if (getComputedStyle(layer).display === 'none') return;
  const o = map.getBoundingClientRect(), box = (id: string): Card => { const r = of(cards, id).getBoundingClientRect(); return { l: r.left - o.left, r: r.right - o.left, t: r.top - o.top, b: r.bottom - o.top, y: r.top - o.top + r.height / 2, x: r.left - o.left + r.width / 2 }; };
  layer.setAttribute('width', String(o.width)); layer.setAttribute('height', String(o.height));
  const at = new Map(PARTS.map((p) => [p.id, box(p.id)])), care = (id: string) => of(part, id).lane === 'care';
  const bottom = Math.min(...PARTS.filter((p) => p.lane === 'care').map((p) => of(at, p.id).t)); // the row below
  const lefts = [...new Set(PARTS.filter((p) => p.lane !== 'care').map((p) => Math.round(of(at, p.id).l)))];
  // Which side each end leaves from, and which gap it runs along.
  const ends = WIRES.map(([a, b]): End => {
    const A = of(at, a), B = of(at, b);
    if (care(a) && care(b)) return { a, b, sa: 't', sb: 't' };
    if (care(a) || care(b)) return { a, b, sa: care(a) ? 't' : 'l', sb: care(b) ? 't' : 'l', gap: Math.round(care(a) ? B.l : A.l) };
    if (Math.abs(A.l - B.l) < 8) return { a, b, sa: 'r', sb: 'r', gap: lefts.filter((x) => x > A.r).sort((x, y) => x - y)[0] ?? Math.round(A.r + 40) };
    const next = lefts.filter((x) => x > A.r).sort((x, y) => x - y)[0];
    if (over && next !== undefined && B.l - next > 8) return { a, b, sa: 'r', sb: 'l', gap: next, gap2: Math.round(B.l) };
    return A.l < B.l ? { a, b, sa: 'r', sb: 'l', gap: Math.round(B.l) } : { a, b, sa: 'l', sb: 'r', gap: Math.round(A.l) };
  });
  // Ends on one side of a card, wires in one gap and runs above the bottom row each get their own line.
  const spread = <T, K>(list: T[], of: (e: T) => K) => { const n = new Map<K, T[]>(); for (const e of list) { const k = of(e); n.set(k, [...(n.get(k) ?? []), e]); } return n; };
  const port = new Map<string, Point>();
  const all = ends.flatMap((e): Port[] => [{ e, id: e.a, side: e.sa, other: of(at, e.b), k: 'pa' }, { e, id: e.b, side: e.sb, other: of(at, e.a), k: 'pb' }]);
  for (const group of spread(all, (x) => `${x.id}${x.side}`).values()) {
    const top = group[0]?.side === 't';
    group.sort((x, y) => (top ? x.other.x - y.other.x : x.other.y - y.other.y));
    group.forEach((x, i) => { const B = of(at, x.id), f = (i + 1) / (group.length + 1); port.set(`${ends.indexOf(x.e)}${x.k}`, top ? { x: B.l + (B.r - B.l) * f, y: B.t } : { x: x.side === 'l' ? B.l : B.r, y: B.t + (B.b - B.t) * f }); });
  }
  const runs = ends.flatMap((e): Run[] => (e.gap === undefined ? [] : [{ e, gap: e.gap, k: 'x' }, ...(e.gap2 ? [{ e, gap: e.gap2, k: 'x2' as const }] : [])]));
  for (const [gap, group] of spread(runs, (x) => x.gap)) group.forEach((x, i) => { x.e[x.k] = gap - 48 + (40 * (i + 1)) / (group.length + 1) + 4; });
  const high = ends.filter((e) => e.gap2), top = Math.min(...[...at.values()].map((b) => b.t));
  high.forEach((e, i) => { e.high = top - 34 + (28 * (i + 1)) / (high.length + 1); });
  const low = ends.filter((e) => e.sa === 't' || e.sb === 't');
  low.forEach((e, i) => { e.low = bottom - 58 + (30 * (i + 1)) / (low.length + 1); });
  const turns = (e: End, p: Point, q: Point): Point[] => {
    const low = () => sure(e.low, 'the line above the bottom row'), x = () => sure(e.x, 'the line in the gap');
    if (e.gap === undefined) return [{ x: p.x, y: low() }, { x: q.x, y: low() }];
    if (e.sa === 't') return [{ x: p.x, y: low() }, { x: x(), y: low() }, { x: x(), y: q.y }];
    if (e.sb === 't') return [{ x: x(), y: p.y }, { x: x(), y: low() }, { x: q.x, y: low() }];
    if (!e.gap2) return [{ x: x(), y: p.y }, { x: x(), y: q.y }];
    const high = sure(e.high, 'the line over the cards'), x2 = sure(e.x2, 'the line in the second gap');
    return [{ x: x(), y: p.y }, { x: x(), y: high }, { x: x2, y: high }, { x: x2, y: q.y }];
  };
  ends.forEach((e, i) => {
    const p = of(port, `${i}pa`), q = of(port, `${i}pb`), pts = [p, ...turns(e, p, q), q];
    const el = svg('path', { d: round(pts), class: 'w-wire' });
    layer.append(el); wires.set(key(e.a, e.b), el);
  });
  layer.append(dots);
  paint();
}
/** A line with right angles and small round corners. */
function round(pts: Point[], r = 7) {
  const start = itemAt(pts, 0), z = itemAt(pts, pts.length - 1);
  let d = `M${start.x} ${start.y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const a = itemAt(pts, i - 1), b = itemAt(pts, i), c = itemAt(pts, i + 1), to = (p: Point) => { const L = Math.hypot(p.x - b.x, p.y - b.y) || 1, k = Math.min(r, L / 2) / L; return `${(b.x + (p.x - b.x) * k).toFixed(1)} ${(b.y + (p.y - b.y) * k).toFixed(1)}`; };
    d += `L${to(a)}Q${b.x.toFixed(1)} ${b.y.toFixed(1)} ${to(c)}`;
  }
  return `${d}L${z.x} ${z.y}`;
}

// ---------- what is lit ----------
let shown: string | null = null;
function paint() {
  const lit = new Set<string>(), on = new Set<string>();
  if (path) path.steps.forEach(([a, b], i) => { on.add(a); on.add(b); if (step < 0 || step === i) lit.add(key(a, b)); });
  else if (shown) { on.add(shown); for (const [a, b] of WIRES) if (a === shown || b === shown) { lit.add(key(a, b)); on.add(a); on.add(b); } }
  map.classList.toggle('focus', on.size > 0);
  for (const [id, b] of cards) { b.classList.toggle('on', on.has(id)); b.classList.toggle('main', !path && id === shown); b.setAttribute('aria-pressed', String(id === pinned)); }
  dots.replaceChildren();
  for (const [k, el] of wires) el.setAttribute('class', `w-wire${lit.has(k) ? ' on' : ''}`);
  // A number sits near the middle of its wire, but not on a card and not on another number.
  const o = map.getBoundingClientRect(), boxes = path ? [...cards.values()].map((c) => c.getBoundingClientRect()).map((c) => ({ l: c.left - o.left, r: c.right - o.left, t: c.top - o.top, b: c.bottom - o.top })) : [], put: Point[] = [];
  const free = (q: Point) => put.every((n) => Math.hypot(n.x - q.x, n.y - q.y) > 21) && boxes.every((c) => q.x < c.l || q.x > c.r || q.y < c.t || q.y > c.b);
  if (path) path.steps.forEach(([a, b], i) => {
    const el = wires.get(key(a, b));
    if (!el || (step >= 0 && step !== i)) return;
    const L = el.getTotalLength(), spots = [.5, .4, .6, .3, .7, .2, .8, .12, .88].map((f) => el.getPointAtLength(L * f)), p = spots.find(free) ?? itemAt(spots, 0), g = svg('g', { class: 'w-num', transform: `translate(${p.x} ${p.y})` }), t = svg('text', { y: 4 });
    put.push(p); (t as { textContent: unknown }).textContent = i + 1; g.append(svg('circle', { r: 10 }), t); dots.append(g);
  });
}

// ---------- the panel ----------
function show(id: string) { shown = id; paint(); renderPanel(); }
const go = (id: string) => h('button', { type: 'button', class: 'w-link', onclick: () => { path = null; pinned = id; paths(); show(id); of(cards, id).focus({ preventScroll: true }); } }, of(part, id).name);
function renderPanel() {
  if (path) return panel.replaceChildren(h('h2', null, path.name), path.note ? h('p', null, path.note) : '', h('ol', { class: 'w-steps' }, path.steps.map(([a, b, text, call], i) => h('li', { onpointerenter: () => { step = i; paint(); }, onpointerleave: () => { step = -1; paint(); } },
    h('b', null, `${of(part, a).name} → ${of(part, b).name}`), h('span', null, text), call ? h('code', null, call) : null))));
  const p = shown === null ? undefined : part.get(shown);
  if (!p) return panel.replaceChildren(h('h2', null, 'Point at any part'), h('p', null, 'You will see what it does, what it is connected to, and the code behind it. Press it to keep it open. Or follow one of the paths above.'),
    h('ul', { class: 'w-legend' }, (['live', 'you', 'owner', 'off', 'planned'] as const).filter((s) => PARTS.some((x) => (x.state ?? 'live') === s)).map((s) => h('li', null, h('i', { class: `w-tag ${s}` }, STATE[s]), { live: 'Everyone uses it', you: 'Optional, with your own AI key', owner: 'Behind the owner’s sign-in', off: 'Built, not switched on yet', planned: 'Not available yet' }[s]))));
  const line = ([, , text]: Wire, other: string) => h('li', null, go(other), h('span', null, text));
  const into = WIRES.filter((w) => w[1] === p.id), out = WIRES.filter((w) => w[0] === p.id);
  panel.replaceChildren(...[h('h2', null, p.name), h('i', { class: `w-tag ${p.state ?? 'live'}` }, STATE[p.state ?? 'live']), h('p', null, p.what),
    p.rows ? [h('h3', null, p.rows[0]), h('ul', { class: 'w-flow' }, p.rows[1].map(([n, t]) => h('li', null, h('code', null, n), h('span', null, t))))] : null,
    into.length ? [h('h3', null, 'Gets'), h('ul', { class: 'w-flow' }, into.map((w) => line(w, w[0])))] : null,
    out.length ? [h('h3', null, 'Sends'), h('ul', { class: 'w-flow' }, out.map((w) => line(w, w[1])))] : null,
    p.libs ? [h('h3', null, 'Uses'), h('ul', { class: 'w-flow' }, p.libs.map(([n, t]) => h('li', null, h('b', null, n), h('span', null, t))))] : null,
    h('h3', null, 'Code'), h('ul', { class: 'w-files' }, [...p.files, ...(p.doc ? [p.doc] : [])].map((f) => h('li', null, ext(REPO + f, f))))].flat().filter(Boolean) as Node[]);
}

// ---------- the paths ----------
function paths() {
  pathBar.replaceChildren(...PATHS.map((x) => h('button', { type: 'button', 'aria-pressed': String(path === x), onclick: () => { path = path === x ? null : x; pinned = null; shown = null; step = -1; paths(); paint(); renderPanel(); (pathBar.children[PATHS.indexOf(x)] as HTMLElement).focus(); } }, x.name)));
}

const clear = () => { path = null; pinned = null; shown = null; paths(); paint(); renderPanel(); };
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && (path || pinned)) clear(); });
map.addEventListener('click', (e) => { if (!(e.target as Element).closest('.w-part')) clear(); });
paths(); renderPanel(); draw();
new ResizeObserver(draw).observe(map);
document.fonts?.ready.then(draw);
}
