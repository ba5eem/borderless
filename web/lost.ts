// The 404 page: the missing page is an island shaped like "404", on no map, somewhere in an ocean.
// Turn the globe and the pulse gets stronger the closer you are; it surfaces when you are nearly
// over it. Drag, fling or use the arrow keys, or have it shown. Nothing is stored or sent.
// With prefers-reduced-motion nothing moves except by the visitor's hand.

import { fillRing, projectFrom } from './globe.ts';
import { itemAt, sure } from './sure.ts';
import type { LonLat, Position, Ring } from './globe.ts';

export interface Spot extends LonLat { sea: string }
interface Colours { sea: string; rim: string; grid: string; land: string; gold: string; mut: string; fg: string }
/** A turn to a place, `ms` long. */
interface Glide { from: LonLat; dLon: number; dLat: number; t0: number; ms: number }
/** The pointer that holds the globe, where and when it last was. */
interface Held { id: number; x: number; y: number; t: number }

const RAD = Math.PI / 180;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Open water with room for the island (checked against data/land.json in lost.test.ts). */
export const SPOTS: Spot[] = [
  { lon: -42, lat: 30, sea: 'North Atlantic' }, { lon: -15, lat: -28, sea: 'South Atlantic' }, { lon: 78, lat: -28, sea: 'Indian Ocean' },
  { lon: -165, lat: 36, sea: 'North Pacific' }, { lon: -115, lat: -32, sea: 'South Pacific' },
];
/** The coastline of "404" in degrees east and north of its middle. The 0 is two rings: shore and lagoon. */
const FOUR: Ring = [[1.5, -7], [1.5, -3], [-5, -3], [-5, -0.5], [0, 7], [3.2, 7], [-1.6, 0], [1.5, 0], [1.5, 3], [4.3, 3], [4.3, 0], [5.6, 0], [5.6, -3], [4.3, -3], [4.3, -7]];
const ZERO: Ring = [[-2.4, -7], [-4.6, -4.4], [-4.6, 4.4], [-2.4, 7], [2.4, 7], [4.6, 4.4], [4.6, -4.4], [2.4, -7]];
const LAGOON: Ring = [[-1.6, -3.6], [-1.6, 3.6], [-0.8, 4.4], [0.8, 4.4], [1.6, 3.6], [1.6, -3.6], [0.8, -4.4], [-0.8, -4.4]];
const at = (ring: Ring, dx: number) => ring.map(([x, y]): Position => [x + dx, y]);
export const ISLAND = [at(FOUR, -11.6), ZERO, LAGOON, at(FOUR, 11)];
/** The island's rings as [lon, lat] around a spot. */
export const islandAt = (spot: LonLat) => ISLAND.map((ring) => ring.map(([x, y]): Position => [spot.lon + x / Math.cos((spot.lat + y) * RAD), spot.lat + y]));

/** Degrees along the surface between two places. */
export function apart(a: LonLat, b: LonLat) {
  const c = Math.sin(a.lat * RAD) * Math.sin(b.lat * RAD) + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.cos((a.lon - b.lon) * RAD);
  return Math.acos(clamp(c, -1, 1)) / RAD;
}
export const FOUND = 10;
/** How strong the pulse is, 0 to 1, that many degrees away. */
export const strength = (deg: number) => clamp(1 - (deg - FOUND) / 120, 0, 1) ** 1.5;
export const word = (deg: number) => (deg > 110 ? 'No pulse here' : deg > 70 ? 'A faint pulse' : deg > 40 ? 'Getting warmer' : 'Very close now');

/** One heartbeat, for a phase from 0 to 1: flat, a spike, a dip, a small wave. */
const beat = (p: number) => Math.exp(-(((p - 0.3) / 0.025) ** 2)) - 0.35 * Math.exp(-(((p - 0.37) / 0.025) ** 2)) + 0.16 * Math.exp(-(((p - 0.6) / 0.05) ** 2));

/** g: the globe, tg: the line of its pulse. */
function start(g: CanvasRenderingContext2D, tg: CanvasRenderingContext2D) {
  const $ = (id: string) => sure(document.getElementById(id), `#${id} of 404.html`);
  const globe = g.canvas, trace = tg.canvas, status = $('lost-word'), show = $('lost-show');
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');

  let gone = location.pathname;
  try { gone = decodeURIComponent(gone); } catch { /* shown as typed */ }
  $('lost-path').textContent = gone.length > 60 ? `${gone.slice(0, 59)}…` : gone;
  $('lost-hint').hidden = $('lost-map').hidden = show.hidden = false;

  let land: Ring[] = [], C = {} as Colours, spot: Spot, island: Ring[], view: LonLat, found: number | null, shown: boolean, began: number | null, vel: LonLat, glide: Glide | null, held: Held | null, phase: number, samples: number[], quiet: number, raf = 0, last = 0;

  /** Hides the island somewhere new, on the far side of the globe. */
  function hide() {
    const others = SPOTS.filter((s) => s !== spot);
    spot = itemAt(others, Math.floor(Math.random() * others.length));
    island = islandAt(spot);
    view = { lon: spot.lon + 180 + (Math.random() - 0.5) * 80, lat: 12 };
    found = null; shown = false; began = null; glide = null; held = null; phase = 0; samples = [];
    vel = { lon: still.matches ? 0 : 60, lat: 0 }; // a turn to show that it turns; it slows to a stop
    show.textContent = 'Show me where it is';
    wake();
  }

  function say(text: string) { if (status.textContent !== text) status.textContent = text; }

  function discover(now: number) {
    found = now;
    held = null; globe.classList.remove('held');
    vel = { lon: 0, lat: 0 };
    if (!shown) glideTo(spot, 500);
    const secs = began === null ? 0 : Math.max(1, Math.round((now - began) / 1000));
    say(shown ? `404 Island, ${spot.sea}. Open roles: 0` : `Found in ${secs} s! 404 Island, ${spot.sea}. Open roles: 0`);
    show.textContent = 'Lose it again';
  }

  function glideTo(to: LonLat, ms: number) {
    if (still.matches) { view = { lon: to.lon, lat: to.lat }; glide = null; return; }
    glide = { from: { ...view }, dLon: ((((to.lon - view.lon) % 360) + 540) % 360) - 180, dLat: to.lat - view.lat, t0: performance.now(), ms };
  }

  // -------------------------------------------------------------- drawing
  function colours() {
    const cs = getComputedStyle(document.documentElement);
    const get = (n: string, or: string) => cs.getPropertyValue(n).trim() || or;
    C = { sea: get('--panel2', '#18212C'), rim: get('--line2', '#2C3A4A'), grid: get('--line3', '#1A232E'), land: get('--blue2', '#3B5F8C'), gold: get('--gold', '#F0D27E'), mut: get('--mut', '#8E9BAA'), fg: get('--fg', '#E3E8EE') };
  }

  function fit() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    for (const c of [globe, trace]) {
      const w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    }
    wake();
  }

  function traceIsland(r: number, c: number) {
    g.beginPath();
    for (const ring of island) {
      ring.forEach(([lon, lat], i) => {
        const [x, y] = projectFrom(view, lon, lat, r, c, c);
        if (i) g.lineTo(x, y); else g.moveTo(x, y);
      });
      g.closePath();
    }
  }

  function drawGlobe(now: number, deg: number) {
    const W = globe.width, u = W / globe.clientWidth, c = W / 2, r = c - 2 * u;
    g.clearRect(0, 0, W, W);
    g.save();
    g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2);
    g.fillStyle = C.sea; g.fill(); g.clip();
    g.strokeStyle = C.grid; g.lineWidth = u;
    const line = (points: Ring) => {
      let pen = false;
      g.beginPath();
      for (const [lon, lat] of points) {
        const [x, y, front] = projectFrom(view, lon, lat, r, c, c);
        if (front && pen) g.lineTo(x, y); else g.moveTo(x, y);
        pen = front;
      }
      g.stroke();
    };
    for (let lon = -180; lon < 180; lon += 20) line(Array.from({ length: 37 }, (_, i) => [lon, -90 + i * 5]));
    for (let lat = -80; lat <= 80; lat += 20) line(Array.from({ length: 73 }, (_, i) => [-180 + i * 5, lat]));
    g.fillStyle = C.land;
    for (const ring of land) fillRing(g, view, ring, r, c, c);

    // The island: a shadow under the water when close, solid once found.
    const seen = found !== null ? 1 : began === null ? 0 : clamp((38 - deg) / 60, 0, 0.45);
    if (seen) {
      traceIsland(r, c);
      g.lineJoin = 'round';
      g.strokeStyle = C.gold;
      for (const [w, a] of [[26, 0.1], [14, 0.16]] as const) { g.globalAlpha = a * seen; g.lineWidth = w * u; g.stroke(); }
      g.globalAlpha = seen; g.fillStyle = C.gold; g.fill('evenodd');
      g.globalAlpha = 1;
    }
    // Rings go out from it, three times, when it is found.
    if (found !== null && !still.matches) {
      const [x, y] = projectFrom(view, spot.lon, spot.lat, r, c, c);
      g.strokeStyle = C.gold; g.lineWidth = 2 * u;
      for (let i = 0; i < 3; i++) {
        const k = (now - found - 250 - i * 350) / 1500;
        if (k <= 0 || k >= 1) continue;
        g.globalAlpha = (1 - k) * 0.8;
        g.beginPath(); g.arc(x, y, r * (0.2 + 0.8 * (1 - (1 - k) ** 3)), 0, Math.PI * 2); g.stroke();
      }
      g.globalAlpha = 1;
    }
    g.restore();
    g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2);
    g.lineWidth = u; g.strokeStyle = C.rim; g.stroke();
    // Where you are looking.
    if (found === null) {
      g.strokeStyle = C.fg; g.lineWidth = 1.5 * u;
      g.beginPath();
      for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) { g.moveTo(c + x * 7 * u, c + y * 7 * u); g.lineTo(c + x * 16 * u, c + y * 16 * u); }
      g.stroke();
    }
  }

  function drawTrace(dt: number, deg: number) {
    const W = trace.width, H = trace.height, u = W / trace.clientWidth, n = Math.ceil(trace.clientWidth);
    const s = found !== null ? 1 : strength(deg), rate = 0.8 + s * 1.4, speed = 130; // beats a second; pixels a second
    if (still.matches) samples = Array.from({ length: n }, (_, i) => s * beat((i / speed * rate) % 1));
    else for (let i = Math.round(dt * speed); i > 0; i--) { phase = (phase + rate / speed) % 1; samples.push(s * beat(phase)); }
    if (samples.length > n) samples.splice(0, samples.length - n);
    tg.clearRect(0, 0, W, H);
    tg.beginPath();
    const mid = H * 0.7, from = n - samples.length;
    tg.moveTo(0, mid);
    samples.forEach((v, i) => tg.lineTo((from + i) * u, mid - v * H * 0.6));
    tg.strokeStyle = s > 0.02 ? C.gold : C.mut; tg.lineWidth = 2 * u; tg.lineJoin = 'round'; tg.stroke();
  }

  // -------------------------------------------------------------- the loop: runs only while something is going on
  function wake() { quiet = performance.now(); raf ||= requestAnimationFrame(frame); }

  function frame(now: number) {
    const dt = clamp((now - last) / 1000, 0, 0.05);
    last = now; raf = 0;
    if (glide) {
      const k = clamp((now - glide.t0) / glide.ms, 0, 1), e = 1 - (1 - k) ** 3;
      view = { lon: glide.from.lon + glide.dLon * e, lat: glide.from.lat + glide.dLat * e };
      if (k === 1) glide = null;
    } else if (!held && (vel.lon || vel.lat)) {
      turn(vel.lon * dt, vel.lat * dt);
      const slow = Math.exp(-dt * 1.8);
      vel = Math.hypot(vel.lon, vel.lat) < 1 ? { lon: 0, lat: 0 } : { lon: vel.lon * slow, lat: vel.lat * slow };
    }
    const deg = apart(view, spot);
    if (found === null && began !== null && deg < FOUND) discover(now);
    if (found === null) say(began === null ? 'Drag the globe' : word(deg));
    drawGlobe(now, deg);
    drawTrace(dt, deg);
    const busy = held || glide || vel.lon || vel.lat;
    if (busy) quiet = now;
    if (busy || (!still.matches && now - quiet < 4000)) raf = requestAnimationFrame(frame);
  }

  const turn = (dLon: number, dLat: number) => { view = { lon: view.lon + dLon, lat: clamp(view.lat + dLat, -80, 80) }; };
  const touched = () => { began ??= performance.now(); glide = null; wake(); };

  // -------------------------------------------------------------- hands on the globe
  globe.addEventListener('pointerdown', (e) => {
    if (e.button || held) return;
    touched();
    vel = { lon: 0, lat: 0 };
    held = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp };
    globe.setPointerCapture(e.pointerId);
    globe.classList.add('held');
  });
  globe.addEventListener('pointermove', (e) => {
    if (e.pointerId !== held?.id) return;
    const per = 1 / (globe.clientWidth / 2) / RAD, dt = Math.max(1, e.timeStamp - held.t) / 1000;
    const dLon = -(e.clientX - held.x) * per, dLat = (e.clientY - held.y) * per;
    turn(dLon, dLat);
    vel = { lon: clamp(vel.lon * 0.6 + dLon / dt * 0.4, -400, 400), lat: clamp(vel.lat * 0.6 + dLat / dt * 0.4, -400, 400) };
    held = { id: held.id, x: e.clientX, y: e.clientY, t: e.timeStamp };
  });
  const letGo = (e: PointerEvent) => {
    if (e.pointerId !== held?.id) return;
    if (still.matches || e.type !== 'pointerup' || e.timeStamp - held.t > 80) vel = { lon: 0, lat: 0 };
    held = null;
    globe.classList.remove('held');
    wake();
  };
  globe.addEventListener('pointerup', letGo);
  globe.addEventListener('pointercancel', letGo);
  globe.addEventListener('keydown', (e) => {
    const by = ({ ArrowLeft: [-6, 0], ArrowRight: [6, 0], ArrowUp: [0, 6], ArrowDown: [0, -6] } as Record<string, [number, number]>)[e.key];
    if (!by || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    touched();
    vel = { lon: 0, lat: 0 };
    turn(...by);
  });
  show.addEventListener('click', () => {
    if (found !== null) return hide();
    shown = true; held = null; vel = { lon: 0, lat: 0 };
    touched();
    glideTo(spot, 1400);
  });

  colours();
  hide();
  new ResizeObserver(fit).observe($('lost-map'));
  fetch('/data/land.json').then((r) => r.json()).then((d) => { land = d.rings; wake(); }).catch(() => { /* an ocean planet: the search still works */ });
}

if (typeof document !== 'undefined') {
  const pen = (id: string) => (document.getElementById(id) as HTMLCanvasElement | null)?.getContext('2d');
  const g = pen('lost-globe'), tg = pen('lost-trace');
  if (g && tg) start(g, tg); // without them the page is the words it came with
}
