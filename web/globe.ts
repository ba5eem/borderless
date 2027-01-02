// A small globe that turns to the selected company's headquarters (issue #64).
// Canvas, orthographic projection, land outlines bundled in data/land.json (Natural Earth,
// public domain), so nothing is loaded from another site. Without a known headquarters it
// spins slowly. With prefers-reduced-motion it jumps instead of turning, and does not spin.

/** A place, or the middle of the side of the globe you see. */
export interface LonLat { lon: number; lat: number }
export type Position = [lon: number, lat: number];
export type Ring = Position[];

const RAD = Math.PI / 180;
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Where [lon, lat] lands on a globe of radius r at (cx, cy) seen from above `view`, and whether it is on the near side. */
export function projectFrom(view: LonLat, lon: number, lat: number, r: number, cx: number, cy: number): [x: number, y: number, front: boolean] {
  const l = (lon - view.lon) * RAD, p = lat * RAD, p0 = view.lat * RAD;
  const cosc = Math.sin(p0) * Math.sin(p) + Math.cos(p0) * Math.cos(p) * Math.cos(l);
  let x = Math.cos(p) * Math.sin(l);
  let y = Math.cos(p0) * Math.sin(p) - Math.sin(p0) * Math.cos(p) * Math.cos(l);
  // Points on the far side go outside the rim, further out the further round they are, so a coast
  // that runs over the horizon leaves the disc where it should. Clip to the disc when filling.
  if (cosc < 0) { const n = Math.hypot(x, y) || 1e-9, out = (1 - cosc) / n; x *= out / n; y *= out / n; }
  return [cx + x * r, cy - y * r, cosc >= 0];
}

const wrap = (lon: number) => ((lon % 360) + 540) % 360 - 180;

/** Whether a [lon, lat] ring encloses a place: coasts crossed going from it to the north pole, which is sea. Works across 180°. */
export const encloses = (ring: Ring, lon: number, lat: number) => {
  let odd = false, [px, py] = ring.at(-1) ?? [0, 0]; // the last point joins up with the first
  for (const [x, y] of ring) {
    const a = wrap(px - lon), b = wrap(x - lon);
    if ((a > 0) !== (b > 0) && Math.abs(a - b) < 180 && py + (y - py) * a / (a - b) > lat) odd = !odd;
    [px, py] = [x, y];
  }
  return odd;
};

/** Fills one land outline on a globe already clipped to its disc. */
export function fillRing(ctx: CanvasRenderingContext2D, view: LonLat, ring: Ring, r: number, cx: number, cy: number) {
  ctx.beginPath();
  // Land around the point opposite the viewer comes out inside out: fill all but the traced shape.
  if (encloses(ring, view.lon + 180, -view.lat)) ctx.rect(cx - r, cy - r, 2 * r, 2 * r);
  let was: (LonLat & { far: boolean }) | null = null;
  for (const [lon, lat] of ring) {
    const [x, y] = projectFrom(view, lon, lat, r, cx, cy), far = Math.hypot(x - cx, y - cy) > 4 * r;
    if (!was) ctx.moveTo(x, y);
    // Close to the opposite point a straight edge would cut across the disc: go in small steps.
    else if (far && was.far) for (let k = 1; k <= 16; k++) ctx.lineTo(...projectFrom(view, was.lon + wrap(lon - was.lon) * k / 16, was.lat + (lat - was.lat) * k / 16, r, cx, cy).slice(0, 2) as [number, number]);
    else ctx.lineTo(x, y);
    was = { lon, lat, far };
  }
  ctx.closePath();
  ctx.fill('evenodd');
}

export function createGlobe({ size = 112 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.className = 'globe';
  canvas.width = canvas.height = size * Math.min(2, window.devicePixelRatio || 1);
  canvas.style.width = canvas.style.height = `${size}px`;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Globe');
  const ctx = canvas.getContext('2d'); // none where the browser gives no canvas: then it stays empty
  let land: Ring[] | null = null, view: LonLat = { lon: 0, lat: 15 }, target: LonLat | null = null, marker: LonLat | null = null, anim: number | null = null, spin: number | null = null, lastSpin = 0;

  fetch('/data/land.json').then((r) => r.json()).then((d) => { land = d.rings; draw(); }).catch(() => {});

  const css = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

  const project = (...at: [lon: number, lat: number, r: number, cx: number, cy: number]) => projectFrom(view, ...at);

  function draw() {
    if (!ctx) return;
    const W = canvas.width, r = W / 2 - 2 * (W / size), c = W / 2;
    ctx.clearRect(0, 0, W, W);
    ctx.beginPath(); ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.fillStyle = css('--panel2', '#18212C'); ctx.fill();
    ctx.lineWidth = W / size; ctx.strokeStyle = css('--line2', '#2C3A4A'); ctx.stroke();
    // Graticule every 30°.
    ctx.save(); ctx.beginPath(); ctx.arc(c, c, r, 0, Math.PI * 2); ctx.clip();
    ctx.strokeStyle = css('--line3', '#1A232E'); ctx.lineWidth = W / size * 0.8;
    for (let lon = -180; lon < 180; lon += 30) line(ctx, Array.from({ length: 37 }, (_, i) => [lon, -90 + i * 5]), r, c);
    for (let lat = -60; lat <= 60; lat += 30) line(ctx, Array.from({ length: 73 }, (_, i) => [-180 + i * 5, lat]), r, c);
    if (land) {
      ctx.fillStyle = css('--blue2', '#3B5F8C');
      for (const ring of land) fillRing(ctx, view, ring, r, c, c);
    }
    ctx.restore();
    if (marker) {
      const [x, y, front] = project(marker.lon, marker.lat, r, c, c);
      if (front) {
        ctx.beginPath(); ctx.arc(x, y, 4.5 * W / size, 0, Math.PI * 2);
        ctx.fillStyle = css('--gold', '#F0D27E'); ctx.fill();
        ctx.lineWidth = 1.5 * W / size; ctx.strokeStyle = css('--bg', '#0F141B'); ctx.stroke();
      }
    }
  }

  function line(ctx: CanvasRenderingContext2D, points: Ring, r: number, c: number) {
    ctx.beginPath();
    let pen = false;
    for (const [lo, la] of points) {
      const [x, y, front] = project(lo, la, r, c, c);
      if (!front) { pen = false; continue; }
      if (pen) ctx.lineTo(x, y); else ctx.moveTo(x, y);
      pen = true;
    }
    ctx.stroke();
  }

  function startSpin() {
    if (spin || reduced()) return;
    lastSpin = performance.now();
    const step = (t: number) => {
      view.lon = ((view.lon + (t - lastSpin) * 0.006 + 180) % 360) - 180;
      lastSpin = t;
      draw();
      spin = requestAnimationFrame(step);
    };
    spin = requestAnimationFrame(step);
  }
  const stopSpin = () => { if (spin) cancelAnimationFrame(spin); spin = null; };

  /** Turns to { lat, lon } (or spins when null). */
  function focus(hq: Partial<LonLat> | null, label = '') {
    const { lat, lon } = hq ?? {}, known = lat !== undefined && lon !== undefined;
    canvas.setAttribute('aria-label', known ? `Globe turned to ${label}` : 'Globe: headquarters not known');
    if (anim) cancelAnimationFrame(anim);
    anim = null;
    marker = known ? { lat, lon } : null;
    if (!known) { target = null; startSpin(); draw(); return; }
    stopSpin();
    const to = { lon, lat: Math.max(-60, Math.min(60, lat)) };
    if (target && target.lon === to.lon && target.lat === to.lat) { draw(); return; }
    target = to;
    if (reduced()) { view = { ...to }; draw(); return; }
    const from = { ...view }, dLon = ((to.lon - from.lon + 540) % 360) - 180, t0 = performance.now(), dur = 900;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / dur), e = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
      view = { lon: from.lon + dLon * e, lat: from.lat + (to.lat - from.lat) * e };
      draw();
      anim = k < 1 ? requestAnimationFrame(step) : null;
    };
    anim = requestAnimationFrame(step);
  }

  draw();
  return { el: canvas, focus, redraw: draw };
}
