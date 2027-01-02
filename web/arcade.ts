// Take a Break (#210): a small arcade of calm, casual games for a few minutes away from the job
// search. Web only. Each game is made here, drawn on one canvas with shapes in the theme's
// colours, and works with the keyboard or a finger. Best scores stay in this browser. No ads,
// accounts, purchases or leaderboards, and nothing is sent anywhere.

import { createArticles } from './articles.ts';
import type { ArticlesContext } from './articles.ts';
import { h } from './dom.ts';
import { itemAt } from './sure.ts';

type Ctx = CanvasRenderingContext2D;
export interface Point { x: number; y: number }
/** The theme's colours, and what a game makes of them. */
export interface Colours {
  bg: string; fg: string; panel: string; line: string; mut: string; blue: string; green: string; gold: string; red: string;
  dark: boolean; night: string; star: string; sky: string;
}
/** What the player does: keys held, `tap` for this step only, `pdown` while a finger or the mouse is down. */
export interface Input {
  left: boolean; right: boolean; up: boolean; down: boolean; action: boolean;
  tap: boolean; tapAt: Point | null; pdown: boolean; px: number | null; py: number | null;
}
type Key = 'left' | 'right' | 'up' | 'down' | 'action';
/** One round of a game. */
export interface Game { score: number; over: boolean; step(dt: number, inp: Input): void; draw(g: Ctx): void }
/** A game before its two functions are put on it. */
type Setup<G extends Game> = Omit<G, 'step' | 'draw'>;
export interface GameInfo { id: string; name: string; icon: string; blurb: string; how: string; make: (C: Colours) => Game }
export type BestScores = Record<string, number>;

interface Shot extends Point { gone?: boolean }
interface Rock extends Point { r: number; vy: number; vx: number; hp: number; a: number; gone?: boolean }
interface Spark extends Point { vx: number; vy: number; t: number }
/** x, y and speed (a star) or size (a cloud). */
type Backdrop = [x: number, y: number, v: number];
interface Shooter extends Game { x: number; lives: number; hurt: number; cd: number; t: number; shots: Shot[]; rocks: Rock[]; sparks: Spark[]; stars: Backdrop[] }
interface Pad extends Point { w: number; vx: number }
interface Hopper extends Game { x: number; y: number; vy: number; cam: number; top: number; pads: Pad[] }
interface Bubble extends Point { r: number; vy: number; wob: number; gold: boolean; hue: string; gone?: boolean }
interface Bubbles extends Game { missed: number; t: number; aim: Point; bubbles: Bubble[]; pops: (Point & { r: number; t: number })[] }
type Obstacle = { kind: 'box'; x: number; w: number; h: number } | { kind: 'yarn'; x: number; w: number; h: number; y: number };
interface CatRun extends Game { y: number; vy: number; t: number; speed: number; dist: number; gap: number; things: Obstacle[]; legs: number }
interface Item { x: number; h: number; kind: 'drop' | 'stone'; r: number; gone?: boolean }
interface Vine extends Game { x: number; h: number; water: number; trail: { x: number; h: number }[]; items: Item[]; leaves: { h: number; x: number; side: number }[]; next: number }
interface Block { x: number; w: number }
interface Stack extends Game { blocks: Block[]; cur: Block; dir: number; speed: number; cam: number; perfect: number; falling: (Block & { y: number; vy: number })[] }
interface Column { x: number; top: number; gap: number; w: number; passed?: boolean }
interface Plane extends Game { y: number; vy: number; t: number; cols: Column[]; cd: number; clouds: Backdrop[] }

const BEST_KEY = 'borderless-arcade-best';
const W = 360, H = 540;
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const pick = <T>(xs: readonly T[]): T => itemAt(xs, Math.floor(Math.random() * xs.length));

/** Best scores, by game id, from this browser. */
export function loadBest(): BestScores { try { return JSON.parse(localStorage.getItem(BEST_KEY) ?? 'null') ?? {}; } catch { return {}; } }
/** Keeps a score if it beats the best; says whether it did. */
export function saveBest(id: string, score: number, best = loadBest()) {
  if (!(score > (best[id] ?? 0))) return false;
  best[id] = score;
  try { localStorage.setItem(BEST_KEY, JSON.stringify(best)); } catch { /* private mode: kept for this visit only */ }
  return true;
}

/** Steering from the keys or, while a finger or the mouse is down, toward the pointer. */
const steer = (inp: Input, x: number, speed: number, dt: number) => {
  if (inp.left) return x - speed * dt;
  if (inp.right) return x + speed * dt;
  if (inp.pdown && inp.px !== null) return x + clamp(inp.px - x, -speed * dt * 1.6, speed * dt * 1.6);
  return x;
};

// ---------------------------------------------------------------- the games
// Each: make(C) returns { score, over, step(dt, inp), draw(g) }. C holds the theme colours.

function spaceShooter(C: Colours): Shooter {
  const s = { score: 0, over: false, x: W / 2, lives: 3, hurt: 0, cd: 0, t: 0, shots: [], rocks: [], sparks: [], stars: Array.from({ length: 50 }, () => [rand(0, W), rand(0, H), rand(20, 70)]) } as Setup<Shooter> as Shooter;
  s.step = (dt, inp) => {
    s.t += dt; s.hurt = Math.max(0, s.hurt - dt);
    s.x = clamp(steer(inp, s.x, 280, dt), 18, W - 18);
    for (const st of s.stars) { st[1] += st[2] * dt; if (st[1] > H) { st[1] = 0; st[0] = rand(0, W); } }
    if ((s.cd -= dt) <= 0) { s.shots.push({ x: s.x, y: H - 62 }); s.cd = 0.22; }
    if (Math.random() < dt * (0.9 + s.t / 25)) { const r = rand(12, 26); s.rocks.push({ x: rand(r, W - r), y: -r, r, vy: rand(60, 110) + s.t * 2, vx: rand(-25, 25), hp: r > 20 ? 2 : 1, a: rand(0, 6) }); }
    for (const b of s.shots) b.y -= 480 * dt;
    for (const r of s.rocks) { r.y += r.vy * dt; r.x += r.vx * dt; r.a += dt; }
    for (const b of s.shots) for (const r of s.rocks) if (!b.gone && !r.gone && Math.hypot(b.x - r.x, b.y - r.y) < r.r) {
      b.gone = true;
      if (--r.hp <= 0) { r.gone = true; s.score += r.r > 20 ? 20 : 10; for (let i = 0; i < 6; i++) s.sparks.push({ x: r.x, y: r.y, vx: rand(-90, 90), vy: rand(-90, 90), t: 0.5 }); }
    }
    for (const r of s.rocks) if (!r.gone && !s.hurt && Math.hypot(r.x - s.x, r.y - (H - 44)) < r.r + 12) { r.gone = true; s.hurt = 1.5; if (--s.lives <= 0) s.over = true; }
    for (const p of s.sparks) { p.x += p.vx * dt; p.y += p.vy * dt; p.t -= dt; }
    s.shots = s.shots.filter((b) => !b.gone && b.y > -10);
    s.rocks = s.rocks.filter((r) => !r.gone && r.y < H + 40);
    s.sparks = s.sparks.filter((p) => p.t > 0);
  };
  s.draw = (g) => {
    g.fillStyle = C.night; g.fillRect(0, 0, W, H);
    g.fillStyle = C.mut; for (const [x, y, v] of s.stars) g.fillRect(x, y, v > 50 ? 2 : 1, v > 50 ? 2 : 1);
    g.fillStyle = C.gold; for (const b of s.shots) g.fillRect(b.x - 1.5, b.y - 6, 3, 10);
    for (const r of s.rocks) {
      g.save(); g.translate(r.x, r.y); g.rotate(r.a); g.beginPath();
      for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2, rr = r.r * (i % 2 ? 0.82 : 1); g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      g.closePath(); g.fillStyle = r.hp > 1 ? C.line : C.panel; g.fill(); g.strokeStyle = C.mut; g.lineWidth = 2; g.stroke(); g.restore();
    }
    g.fillStyle = C.gold; for (const p of s.sparks) { g.globalAlpha = p.t * 2; g.fillRect(p.x, p.y, 3, 3); } g.globalAlpha = 1;
    if (!(s.hurt && Math.floor(s.hurt * 10) % 2)) {
      const y = H - 44;
      g.fillStyle = C.blue; g.beginPath(); g.moveTo(s.x, y - 18); g.lineTo(s.x + 15, y + 12); g.lineTo(s.x, y + 6); g.lineTo(s.x - 15, y + 12); g.closePath(); g.fill();
      g.fillStyle = C.red; g.fillRect(s.x - 3, y + 8, 6, 5 + Math.random() * 5);
    }
    hud(g, C, `${s.score}`, '♥'.repeat(s.lives), C.star);
  };
  return s;
}

function spaceHopper(C: Colours): Hopper {
  const s = { score: 0, over: false, x: W / 2, y: H - 80, vy: -700, cam: 0, top: H - 80, pads: [] } as Setup<Hopper> as Hopper;
  let y = H - 40;
  const pad = (py: number) => { const moving = s.score > 60 && Math.random() < 0.3; s.pads.push({ x: rand(20, W - 90), y: py, w: rand(55, 80), vx: moving ? pick([-60, 60]) : 0 }); };
  s.pads.push({ x: W / 2 - 40, y, w: 80, vx: 0 });
  while (y > -H) { y -= rand(60, 100); pad(y); }
  s.step = (dt, inp) => {
    s.x = steer(inp, s.x, 260, dt);
    if (s.x < -12) s.x = W + 12; if (s.x > W + 12) s.x = -12;
    const prev = s.y;
    s.vy += 1400 * dt; s.y += s.vy * dt;
    for (const p of s.pads) {
      if (p.vx) { p.x += p.vx * dt; if (p.x < 0 || p.x + p.w > W) p.vx *= -1; }
      if (s.vy > 0 && prev + 14 <= p.y && s.y + 14 >= p.y && s.x > p.x - 8 && s.x < p.x + p.w + 8) { s.y = p.y - 14; s.vy = -720; }
    }
    s.top = Math.min(s.top, s.y);
    s.cam = Math.min(s.cam, s.top - H * 0.45);
    s.score = Math.max(s.score, Math.round((H - 80 - s.top) / 10));
    const highest = Math.min(...s.pads.map((p) => p.y));
    if (highest > s.cam - 40) pad(highest - rand(60, 95 + Math.min(40, s.score / 10)));
    s.pads = s.pads.filter((p) => p.y < s.cam + H + 20);
    if (s.y > s.cam + H + 30) s.over = true;
  };
  s.draw = (g) => {
    g.fillStyle = C.night; g.fillRect(0, 0, W, H);
    g.fillStyle = C.mut;
    for (let i = 0; i < 40; i++) { const sy = ((i * 97 - s.cam * 0.3) % H + H) % H; g.fillRect((i * 53) % W, sy, 1.5, 1.5); }
    g.save(); g.translate(0, -s.cam);
    for (const p of s.pads) { g.fillStyle = p.vx ? C.gold : C.green; roundRect(g, p.x, p.y, p.w, 8, 4); g.fill(); }
    // The hopper: a round helmet with a visor.
    g.fillStyle = C.star; g.beginPath(); g.arc(s.x, s.y, 13, 0, Math.PI * 2); g.fill();
    g.fillStyle = C.blue; roundRect(g, s.x - 8, s.y - 6, 16, 8, 4); g.fill();
    g.restore();
    hud(g, C, `${s.score}`, '', C.star);
  };
  return s;
}

function bubblePop(C: Colours): Bubbles {
  const s = { score: 0, over: false, missed: 0, t: 0, aim: { x: W / 2, y: H / 2 }, bubbles: [], pops: [] } as Setup<Bubbles> as Bubbles;
  const popAt = (x: number, y: number) => {
    for (const b of s.bubbles) if (!b.gone && Math.hypot(b.x - x, b.y - y) < b.r + 6) {
      b.gone = true; s.score += b.gold ? 5 : 1; s.pops.push({ x: b.x, y: b.y, r: b.r, t: 0.3 }); return;
    }
  };
  s.step = (dt, inp) => {
    s.t += dt;
    if (Math.random() < dt * (1.2 + s.t / 30)) { const r = rand(14, 30); s.bubbles.push({ x: rand(r, W - r), y: H + r, r, vy: rand(50, 90) + s.t, wob: rand(0, 6), gold: Math.random() < 0.08, hue: pick([C.blue, C.green, C.gold, C.red]) }); }
    s.aim.x = clamp(s.aim.x + ((inp.right ? 1 : 0) - (inp.left ? 1 : 0)) * 300 * dt, 0, W);
    s.aim.y = clamp(s.aim.y + ((inp.down ? 1 : 0) - (inp.up ? 1 : 0)) * 300 * dt, 0, H);
    if (inp.tap && inp.tapAt) popAt(inp.tapAt.x, inp.tapAt.y);
    else if (inp.tap && inp.action) popAt(s.aim.x, s.aim.y);
    for (const b of s.bubbles) { b.y -= b.vy * dt; b.wob += dt * 2; b.x += Math.sin(b.wob) * 20 * dt; if (b.y < -b.r && !b.gone) { b.gone = true; if (++s.missed >= 10) s.over = true; } }
    for (const p of s.pops) p.t -= dt;
    s.bubbles = s.bubbles.filter((b) => !b.gone); s.pops = s.pops.filter((p) => p.t > 0);
  };
  s.draw = (g) => {
    g.fillStyle = C.bg; g.fillRect(0, 0, W, H);
    for (const b of s.bubbles) {
      g.globalAlpha = 0.25; g.fillStyle = b.gold ? C.gold : b.hue; g.beginPath(); g.arc(b.x, b.y, b.r, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1; g.strokeStyle = b.gold ? C.gold : b.hue; g.lineWidth = b.gold ? 3 : 2; g.stroke();
      g.fillStyle = C.fg; g.globalAlpha = 0.6; g.beginPath(); g.arc(b.x - b.r * 0.35, b.y - b.r * 0.35, b.r * 0.18, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
    }
    g.strokeStyle = C.mut; for (const p of s.pops) { g.globalAlpha = p.t / 0.3; g.beginPath(); g.arc(p.x, p.y, p.r * (1.6 - p.t * 2), 0, Math.PI * 2); g.stroke(); } g.globalAlpha = 1;
    g.strokeStyle = C.fg; g.lineWidth = 1.5; g.beginPath(); g.arc(s.aim.x, s.aim.y, 9, 0, Math.PI * 2); g.moveTo(s.aim.x - 14, s.aim.y); g.lineTo(s.aim.x + 14, s.aim.y); g.moveTo(s.aim.x, s.aim.y - 14); g.lineTo(s.aim.x, s.aim.y + 14); g.stroke();
    hud(g, C, `${s.score}`, `missed ${s.missed}/10`);
  };
  return s;
}

function catJump(C: Colours): CatRun {
  const GROUND = H - 90;
  const s = { score: 0, over: false, y: GROUND, vy: 0, t: 0, speed: 200, dist: 0, gap: 1, things: [], legs: 0 } as Setup<CatRun> as CatRun;
  s.step = (dt, inp) => {
    s.t += dt; s.speed = 200 + s.t * 6; s.dist += s.speed * dt; s.score = Math.floor(s.dist / 20); s.legs += dt * s.speed / 20;
    const onGround = s.y >= GROUND;
    if ((inp.tap || inp.up) && onGround) s.vy = -620;
    s.vy += (inp.action || inp.pdown ? 1500 : 2300) * dt; s.y = Math.min(GROUND, s.y + s.vy * dt);
    if (s.y >= GROUND) s.vy = 0;
    if ((s.gap -= dt) <= 0) {
      const kind = s.t > 15 && Math.random() < 0.3 ? 'yarn' : 'box';
      s.things.push(kind === 'box' ? { kind, x: W + 20, w: rand(22, 38), h: rand(24, 46) } : { kind, x: W + 20, w: 22, h: 22, y: GROUND - rand(70, 90) });
      s.gap = rand(0.9, 1.6) * 220 / s.speed * 1.4;
    }
    for (const o of s.things) {
      o.x -= s.speed * dt;
      const top = o.kind === 'box' ? GROUND - o.h : o.y, bottom = o.kind === 'box' ? GROUND : o.y + o.h;
      if (o.x < 84 && o.x + o.w > 52 && s.y > top + 4 && s.y - 30 < bottom) s.over = true;
    }
    s.things = s.things.filter((o) => o.x > -60);
  };
  s.draw = (g) => {
    g.fillStyle = C.bg; g.fillRect(0, 0, W, H);
    g.fillStyle = C.panel; g.fillRect(0, GROUND, W, H - GROUND);
    g.strokeStyle = C.line; g.lineWidth = 2; g.beginPath(); g.moveTo(0, GROUND); g.lineTo(W, GROUND); g.stroke();
    g.fillStyle = C.line; for (let i = 0; i < 8; i++) { const x = ((i * 70 - s.dist * 0.5) % (W + 70) + W + 70) % (W + 70) - 35; g.fillRect(x, GROUND + 14 + (i % 3) * 12, 18, 2); }
    for (const o of s.things) {
      if (o.kind === 'box') { g.fillStyle = C.gold; g.fillRect(o.x, GROUND - o.h, o.w, o.h); g.strokeStyle = C.bg; g.beginPath(); g.moveTo(o.x, GROUND - o.h); g.lineTo(o.x + o.w, GROUND); g.stroke(); }
      else { g.fillStyle = C.red; g.beginPath(); g.arc(o.x + 11, o.y + 11, 11, 0, Math.PI * 2); g.fill(); g.strokeStyle = C.bg; g.beginPath(); g.arc(o.x + 11, o.y + 11, 6, 0, 4); g.stroke(); }
    }
    drawCat(g, C, 68, s.y, s.y < GROUND ? 0 : s.legs);
    hud(g, C, `${s.score}`, '');
  };
  return s;
}
function drawCat(g: Ctx, C: Colours, x: number, y: number, legs: number) {
  g.fillStyle = C.fg; g.strokeStyle = C.fg; g.lineWidth = 4; g.lineCap = 'round';
  g.beginPath(); g.moveTo(x - 16, y - 18); g.quadraticCurveTo(x - 30, y - 34, x - 22, y - 44); g.stroke(); // tail
  g.beginPath(); g.ellipse(x, y - 16, 18, 10, 0, 0, Math.PI * 2); g.fill();
  const k = Math.sin(legs) * 5;
  g.lineWidth = 3; g.beginPath(); g.moveTo(x - 10, y - 8); g.lineTo(x - 10 + k, y); g.moveTo(x + 10, y - 8); g.lineTo(x + 10 - k, y); g.stroke();
  g.beginPath(); g.arc(x + 18, y - 26, 9, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.moveTo(x + 11, y - 31); g.lineTo(x + 13, y - 41); g.lineTo(x + 18, y - 34); g.moveTo(x + 19, y - 34); g.lineTo(x + 25, y - 41); g.lineTo(x + 26, y - 30); g.fill();
  g.fillStyle = C.gold; g.fillRect(x + 20, y - 28, 3, 3);
}

function natureGrow(C: Colours): Vine {
  const TIP_Y = H * 0.62;
  const s = { score: 0, over: false, x: W / 2, h: 0, water: 1, trail: [], items: [], leaves: [], next: 0 } as Setup<Vine> as Vine;
  s.step = (dt, inp) => {
    const rise = 60 + Math.min(60, s.h / 40);
    s.h += rise * dt; s.score = Math.floor(s.h / 10);
    s.x = clamp(steer(inp, s.x, 170, dt), 14, W - 14);
    s.trail.push({ x: s.x, h: s.h }); if (s.trail.length > 600) s.trail.shift();
    if (s.h > s.next) { s.leaves.push({ h: s.h, x: s.x, side: s.leaves.length % 2 ? 1 : -1 }); s.next = s.h + rand(28, 50); }
    s.water -= dt * 0.07;
    if (Math.random() < dt * 1.6) s.items.push({ x: rand(16, W - 16), h: s.h + H, kind: Math.random() < 0.6 ? 'drop' : 'stone', r: rand(9, 15) });
    for (const it of s.items) {
      const dy = it.h - s.h, sy = TIP_Y - dy;
      if (!it.gone && Math.abs(sy - TIP_Y) < it.r + 6 && Math.abs(it.x - s.x) < it.r + 6) {
        it.gone = true;
        if (it.kind === 'drop') s.water = Math.min(1, s.water + 0.22); else s.water -= 0.3;
      }
    }
    s.items = s.items.filter((it) => !it.gone && it.h > s.h - H);
    s.leaves = s.leaves.filter((l) => l.h > s.h - H);
    if (s.water <= 0) s.over = true;
  };
  s.draw = (g) => {
    g.fillStyle = C.bg; g.fillRect(0, 0, W, H);
    const sy = (hh: number) => TIP_Y + (s.h - hh);
    g.strokeStyle = C.green; g.lineWidth = 5; g.lineCap = 'round'; g.beginPath();
    s.trail.forEach((p, i) => { const y = sy(p.h); if (y < H + 10) (i ? g.lineTo(p.x, y) : g.moveTo(p.x, y)); }); g.stroke();
    g.fillStyle = C.green;
    for (const l of s.leaves) { const y = sy(l.h); g.beginPath(); g.ellipse(l.x + l.side * 11, y, 10, 5, l.side * 0.5, 0, Math.PI * 2); g.fill(); }
    for (const it of s.items) {
      const y = sy(it.h);
      if (it.kind === 'drop') { g.fillStyle = C.blue; g.beginPath(); g.moveTo(it.x, y - it.r * 1.4); g.quadraticCurveTo(it.x + it.r, y, it.x, y + it.r); g.quadraticCurveTo(it.x - it.r, y, it.x, y - it.r * 1.4); g.fill(); }
      else { g.fillStyle = C.line; g.beginPath(); g.ellipse(it.x, y, it.r * 1.2, it.r, 0.3, 0, Math.PI * 2); g.fill(); }
    }
    g.fillStyle = C.gold; g.beginPath(); g.arc(s.x, TIP_Y, 6, 0, Math.PI * 2); g.fill();
    g.fillStyle = C.panel; g.fillRect(W - 112, 14, 96, 8);
    g.fillStyle = s.water < 0.25 ? C.red : C.blue; g.fillRect(W - 112, 14, 96 * clamp(s.water, 0, 1), 8);
    hud(g, C, `${s.score}`, '');
  };
  return s;
}

function zenStack(C: Colours): Stack {
  const BH = 26, BASE = H - 60;
  const s = { score: 0, over: false, blocks: [{ x: W / 2 - 80, w: 160 }], cur: { x: 0, w: 160 }, dir: 1, speed: 150, cam: 0, perfect: 0, falling: [] } as Setup<Stack> as Stack;
  const last = () => itemAt(s.blocks, s.blocks.length - 1);
  const next = () => { const top = last(); s.cur = { x: s.dir > 0 ? 0 : W - top.w, w: top.w }; };
  next();
  const yOf = (i: number) => BASE - i * BH;
  s.step = (dt, inp) => {
    s.cur.x += s.dir * s.speed * dt;
    if (s.cur.x > W - s.cur.w && s.dir > 0) s.dir = -1;
    if (s.cur.x < 0 && s.dir < 0) s.dir = 1;
    if (inp.tap) {
      const top = last(), a = Math.max(top.x, s.cur.x), b = Math.min(top.x + top.w, s.cur.x + s.cur.w);
      if (b - a <= 0) { s.falling.push({ ...s.cur, y: yOf(s.blocks.length), vy: 0 }); s.over = true; return; }
      if (Math.abs(s.cur.x - top.x) < 4) { s.cur.x = top.x; s.perfect = 0.6; s.blocks.push({ x: top.x, w: top.w }); }
      else {
        const cut = s.cur.x < top.x ? { x: s.cur.x, w: top.x - s.cur.x } : { x: b, w: s.cur.x + s.cur.w - b };
        s.falling.push({ ...cut, y: yOf(s.blocks.length), vy: 0 });
        s.blocks.push({ x: a, w: b - a });
      }
      s.score = s.blocks.length - 1; s.speed = Math.min(380, s.speed + 8); s.dir = pick([-1, 1]);
      next();
    }
    s.cam += ((Math.max(0, s.blocks.length - 12) * BH) - s.cam) * Math.min(1, dt * 4);
    s.perfect = Math.max(0, s.perfect - dt);
    for (const f of s.falling) { f.vy += 1200 * dt; f.y += f.vy * dt; }
    s.falling = s.falling.filter((f) => f.y < H + s.cam + 60);
  };
  const tint = (i: number) => `hsl(${(200 + i * 9) % 360} 55% ${C.dark ? 55 : 48}%)`;
  s.draw = (g) => {
    g.fillStyle = C.bg; g.fillRect(0, 0, W, H);
    g.save(); g.translate(0, s.cam);
    s.blocks.forEach((b, i) => { g.fillStyle = i ? tint(i) : C.line; g.fillRect(b.x, yOf(i), b.w, BH - 2); });
    if (!s.over) { g.fillStyle = tint(s.blocks.length); g.fillRect(s.cur.x, yOf(s.blocks.length), s.cur.w, BH - 2); }
    g.globalAlpha = 0.6; for (const f of s.falling) { g.fillStyle = C.mut; g.fillRect(f.x, f.y, f.w, BH - 2); } g.globalAlpha = 1;
    g.restore();
    if (s.perfect) { g.fillStyle = C.gold; g.font = '600 15px system-ui, sans-serif'; g.textAlign = 'center'; g.fillText('Perfect', W / 2, 70); g.textAlign = 'left'; }
    hud(g, C, `${s.score}`, '');
  };
  return s;
}

function paperPlane(C: Colours): Plane {
  const GAP0 = 170;
  const s = { score: 0, over: false, y: H / 2, vy: 0, t: 0, cols: [], cd: 0.6, clouds: Array.from({ length: 6 }, () => [rand(0, W), rand(0, H), rand(20, 40)]) } as Setup<Plane> as Plane;
  s.step = (dt, inp) => {
    s.t += dt;
    const lift = inp.action || inp.pdown || inp.up;
    s.vy += (lift ? -900 : 520) * dt; s.vy = clamp(s.vy, -280, 320); s.y += s.vy * dt;
    const speed = 130 + Math.min(80, s.t * 2);
    if ((s.cd -= dt) <= 0) { const gap = Math.max(118, GAP0 - s.score * 2); s.cols.push({ x: W + 30, top: rand(50, H - 50 - gap), gap, w: 46 }); s.cd = 1.7; }
    for (const c of s.cols) {
      c.x -= speed * dt;
      if (!c.passed && c.x + c.w < 70) { c.passed = true; s.score++; }
      if (c.x < 86 && c.x + c.w > 54 && (s.y - 8 < c.top || s.y + 8 > c.top + c.gap)) s.over = true;
    }
    for (const cl of s.clouds) { cl[0] -= speed * 0.3 * dt; if (cl[0] < -60) { cl[0] = W + 60; cl[1] = rand(0, H); } }
    s.cols = s.cols.filter((c) => c.x > -60);
    if (s.y < 0 || s.y > H) s.over = true;
  };
  s.draw = (g) => {
    g.fillStyle = C.sky; g.fillRect(0, 0, W, H);
    g.fillStyle = C.bg; g.globalAlpha = 0.7; for (const [x, y, r] of s.clouds) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.arc(x + r, y + 6, r * 0.7, 0, Math.PI * 2); g.arc(x - r, y + 6, r * 0.6, 0, Math.PI * 2); g.fill(); } g.globalAlpha = 1;
    for (const c of s.cols) {
      g.fillStyle = C.green; roundRect(g, c.x, -10, c.w, c.top + 10, 8); g.fill(); roundRect(g, c.x, c.top + c.gap, c.w, H - c.top - c.gap + 10, 8); g.fill();
    }
    g.save(); g.translate(70, s.y); g.rotate(clamp(s.vy / 600, -0.5, 0.6));
    g.fillStyle = C.fg; g.beginPath(); g.moveTo(18, 0); g.lineTo(-14, -10); g.lineTo(-6, 0); g.lineTo(-14, 10); g.closePath(); g.fill();
    g.strokeStyle = C.mut; g.lineWidth = 1; g.beginPath(); g.moveTo(18, 0); g.lineTo(-6, 0); g.stroke();
    g.restore();
    hud(g, C, `${s.score}`, '');
  };
  return s;
}

function roundRect(g: Ctx, x: number, y: number, w: number, hh: number, r: number) { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, hh, r) : g.rect(x, y, w, hh); }
function hud(g: Ctx, C: Colours, left: string, right: string, ink = C.fg) {
  g.font = '600 18px ui-monospace, SFMono-Regular, Menlo, monospace'; g.fillStyle = ink; g.textAlign = 'left'; g.fillText(left, 14, 28);
  if (right) { g.font = '500 13px system-ui, sans-serif'; g.textAlign = 'right'; g.fillStyle = ink; g.fillText(right, W - 14, 26); g.textAlign = 'left'; }
}

export const GAMES: GameInfo[] = [
  { id: 'shooter', name: 'Space Shooter', icon: '🚀', blurb: 'Clear the drifting rocks before they reach you.', how: '← → or drag to move. Firing is automatic.', make: spaceShooter },
  { id: 'hopper', name: 'Space Hopper', icon: '🪐', blurb: 'Bounce from ledge to ledge, as high as you can.', how: '← → or hold a finger left or right of the hopper.', make: spaceHopper },
  { id: 'bubbles', name: 'Bubble Pop', icon: '🫧', blurb: 'Pop the bubbles before ten float away. Gold ones are worth five.', how: 'Tap or click a bubble. Or arrows to aim and Space to pop.', make: bubblePop },
  { id: 'cat', name: 'Cat Jump', icon: '🐈', blurb: 'A cat on the run. Hop the boxes, stay low under the yarn.', how: 'Space, ↑ or tap to jump. Hold for a longer jump.', make: catJump },
  { id: 'grow', name: 'Nature Grow', icon: '🌱', blurb: 'Grow a vine toward the light. Drink the rain, miss the stones.', how: '← → or drag to steer the tip.', make: natureGrow },
  { id: 'stack', name: 'Zen Stack', icon: '🧱', blurb: 'Drop each block on the last. What hangs over falls away.', how: 'Space or tap to drop.', make: zenStack },
  { id: 'plane', name: 'Paper Plane', icon: '✈️', blurb: 'Glide through the gaps between the hedges.', how: 'Hold Space, ↑ or a finger to climb; let go to glide.', make: paperPlane },
];

/** The theme's colours, read from the page so every game follows light and dark themes. */
function colours(): Colours {
  const cs = getComputedStyle(document.documentElement), v = (k: string, d: string) => cs.getPropertyValue(k).trim() || d;
  const bg = v('--bg', 'white');
  const dark = (() => { const m = getComputedStyle(document.body).backgroundColor.match(/\d+/g); return m ? (Number(m[0]) + Number(m[1]) + Number(m[2])) / 3 < 128 : false; })();
  return { bg, fg: v('--fg', 'black'), panel: v('--panel', bg), line: v('--line2', 'gray'), mut: v('--mut', 'gray'), blue: v('--blue', 'blue'), green: v('--green', 'green'), gold: v('--gold', 'goldenrod'), red: v('--red', 'red'), dark,
    night: dark ? bg : v('--fg', 'black'), star: dark ? v('--fg', 'white') : bg, sky: v('--panel', bg) };
}

/** The Take a Break dialog: a shelf of games, then one game at a time. */
export function createArcade(ctx: ArticlesContext) {
  const dialog = h('dialog', { class: 'settings arcade', 'aria-label': 'Take a break' });
  const canvas = h('canvas', { class: 'arc-canvas', width: W, height: H, tabindex: '0', 'aria-label': 'Game' });
  const g = canvas.getContext?.('2d');
  const keys = new Set<Key>();
  const inp: Input = { left: false, right: false, up: false, down: false, action: false, tap: false, tapAt: null, pdown: false, px: null, py: null };
  let game: Game | null = null, cur: GameInfo | null = null, raf = 0, last = 0, paused = false, C: Colours | null = null, ended = false, newBest = false;

  const shelf = h('div', { class: 'arc-shelf' });
  const play = h('div', { class: 'arc-play', hidden: true });
  const read = h('div', { class: 'arc-play arc-read', hidden: true }), readBody = h('div');
  const articles = createArticles(readBody, ctx, () => dialog.close());
  read.append(h('div', { class: 'arc-bar' }, h('button', { class: 'sg sm', type: 'button', onclick: () => showShelf() }, '← Back'), h('strong', null, '📰 Read articles')), readBody);
  const head = h('div', { class: 'shead' }, h('h2', null, '☕ Take a break'), h('button', { class: 'jb', type: 'button', onclick: () => dialog.close() }, 'Close'));
  dialog.append(head, h('p', { class: 'mut snote' }, 'A few minutes away from the search. Best scores stay in this browser. No ads, no accounts, nothing sent anywhere.'), shelf, play, read);

  function renderShelf() {
    const best = loadBest();
    shelf.replaceChildren(
      h('button', { class: 'arc-card', type: 'button', onclick: () => { shelf.hidden = true; read.hidden = false; read.querySelector('button')?.focus(); articles.show(); } },
        h('span', { class: 'arc-ic', 'aria-hidden': 'true' }, '📰'), h('strong', null, 'Read articles'), h('span', { class: 'mut' }, 'The newest posts by the employers here, and how many roles each has open.')),
      ...GAMES.map((gm) => h('button', { class: 'arc-card', type: 'button', onclick: () => start(gm) },
        h('span', { class: 'arc-ic', 'aria-hidden': 'true' }, gm.icon), h('strong', null, gm.name), h('span', { class: 'mut' }, gm.blurb),
        h('span', { class: 'm arc-best' }, best[gm.id] ? `Best ${best[gm.id]}` : 'No score yet'))),
      h('button', { class: 'arc-card surprise', type: 'button', onclick: () => start(pick(GAMES)) },
        h('span', { class: 'arc-ic', 'aria-hidden': 'true' }, '🎲'), h('strong', null, 'Surprise me'), h('span', { class: 'mut' }, 'One of the seven, picked for you.')));
  }

  const bar = h('div', { class: 'arc-bar' });
  const howEl = h('p', { class: 'mut arc-how' });
  play.append(bar, h('div', { class: 'arc-stage' }, canvas), howEl);
  function renderBar() {
    bar.replaceChildren(
      h('button', { class: 'sg sm', type: 'button', onclick: () => { stop(); showShelf(); } }, '← Games'),
      h('strong', null, cur ? `${cur.icon} ${cur.name}` : ''),
      h('span', { class: 'grow' }),
      h('span', { class: 'm mut' }, cur ? `Best ${loadBest()[cur.id] ?? 0}` : ''),
      h('button', { class: 'sg sm', type: 'button', onclick: () => togglePause() }, paused ? '▶ Resume' : '❚❚ Pause'),
      h('button', { class: 'sg sm', type: 'button', onclick: () => again() }, '↻ Restart'));
  }

  function showShelf() { play.hidden = true; read.hidden = true; shelf.hidden = false; renderShelf(); }
  function start(gm: GameInfo) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== W * dpr) { canvas.width = W * dpr; canvas.height = H * dpr; }
    g?.setTransform(dpr, 0, 0, dpr, 0, 0);
    cur = gm; C = colours(); game = gm.make(C); ended = false; newBest = false; paused = false;
    shelf.hidden = true; play.hidden = false; howEl.textContent = gm.how + ' P pauses.';
    renderBar(); canvas.focus({ preventScroll: true });
    cancelAnimationFrame(raf); last = performance.now(); raf = requestAnimationFrame(frame);
  }
  const again = () => { if (cur) start(cur); };
  function stop() { cancelAnimationFrame(raf); raf = 0; game = null; }
  function togglePause() { if (!game || ended) return; paused = !paused; renderBar(); if (!paused) { last = performance.now(); raf = requestAnimationFrame(frame); } else draw(); }

  function frame(t: number) {
    if (!game) return;
    const dt = Math.min(1 / 30, (t - last) / 1000); last = t;
    if (!paused && !ended) {
      Object.assign(inp, { left: keys.has('left'), right: keys.has('right'), up: keys.has('up'), down: keys.has('down'), action: keys.has('action') });
      game.step(dt, inp);
      inp.tap = false; inp.tapAt = null;
      if (game.over) { ended = true; newBest = !!cur && saveBest(cur.id, game.score); renderBar(); }
    }
    draw();
    if (!paused) raf = requestAnimationFrame(frame);
  }
  function draw() {
    if (!g || !game) return;
    game.draw(g);
    if (C && (paused || ended)) {
      g.fillStyle = C.bg; g.globalAlpha = 0.82; g.fillRect(0, H / 2 - 70, W, 140); g.globalAlpha = 1;
      g.fillStyle = C.fg; g.textAlign = 'center';
      g.font = '600 22px system-ui, sans-serif'; g.fillText(paused ? 'Paused' : newBest ? 'New best!' : 'Nice break', W / 2, H / 2 - 22);
      g.font = '500 15px system-ui, sans-serif';
      g.fillText(paused ? 'P or tap to resume' : `Score ${game.score} · best ${(cur && loadBest()[cur.id]) ?? game.score}`, W / 2, H / 2 + 6);
      if (ended) g.fillText('Space or tap to play again', W / 2, H / 2 + 32);
      g.textAlign = 'left';
    }
  }

  const KEYMAP: Record<string, Key> = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', Space: 'action', Enter: 'action' };
  dialog.addEventListener('keydown', (e) => {
    if (play.hidden || !game) return;
    if (e.target !== canvas && (e.target as Element).closest?.('button') && (e.code === 'Space' || e.code === 'Enter')) return;
    if (e.code === 'KeyP') { togglePause(); e.preventDefault(); return; }
    const k = KEYMAP[e.code];
    if (!k) return;
    e.preventDefault();
    if (ended && k === 'action' && !e.repeat) { again(); return; }
    if (paused) return;
    if (!keys.has(k) && (k === 'action' || k === 'up')) inp.tap = true;
    keys.add(k);
  });
  dialog.addEventListener('keyup', (e) => { const k = KEYMAP[e.code]; if (k) keys.delete(k); });
  const at = (e: PointerEvent): Point => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H }; };
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault(); canvas.setPointerCapture?.(e.pointerId); canvas.focus({ preventScroll: true });
    if (ended) { again(); return; }
    if (paused) { togglePause(); return; }
    const p = at(e); Object.assign(inp, { pdown: true, px: p.x, py: p.y, tap: true, tapAt: p });
  });
  canvas.addEventListener('pointermove', (e) => { if (inp.pdown) { const p = at(e); inp.px = p.x; inp.py = p.y; } });
  const up = () => { inp.pdown = false; inp.px = null; inp.py = null; };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  document.addEventListener('visibilitychange', () => { if (document.hidden && game && !paused && !ended) togglePause(); });
  dialog.addEventListener('close', () => { stop(); keys.clear(); up(); });

  function open() { showShelf(); if (!dialog.open) dialog.showModal(); }
  return { dialog, open, start: (id?: string) => { open(); start(GAMES.find((x) => x.id === id) ?? itemAt(GAMES, 0)); }, get game() { return game; } };
}
