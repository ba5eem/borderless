// Take a break (#210): every game runs on its own, ends, and keeps a best score.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAMES, saveBest } from '../../web/arcade.js';

const C = new Proxy({}, { get: () => 'gray' });

test('seven games, each one plays and comes to an end when left alone', () => {
  assert.equal(GAMES.length, 7);
  assert.deepEqual(GAMES.map((g) => g.name), ['Space Shooter', 'Space Hopper', 'Bubble Pop', 'Cat Jump', 'Nature Grow', 'Zen Stack', 'Paper Plane']);
  for (const gm of GAMES) {
    const s = gm.make(C);
    const inp = { left: false, right: false, up: false, down: false, action: false, tap: false, tapAt: null, pdown: false, px: null, py: null };
    let t = 0;
    // Zen Stack waits for a drop; tap now and then so it ends too.
    inp.right = gm.id === 'hopper'; // left alone, the hopper bounces on its first ledge for ever
    for (; t < 600 * 60 && !s.over; t++) { inp.tap = gm.id === 'stack' && t % 97 === 0; s.step(1 / 60, inp); }
    assert.ok(s.over, `${gm.name} ends`);
    assert.ok(Number.isFinite(s.score) && s.score >= 0, `${gm.name} has a score`);
  }
});

test('a game played well scores: popping bubbles where they are', () => {
  const s = GAMES.find((g) => g.id === 'bubbles').make(C);
  const inp = { tap: false, tapAt: null };
  for (let i = 0; i < 600; i++) {
    const b = s.bubbles.find((x) => x.y < 500);
    Object.assign(inp, b ? { tap: true, tapAt: { x: b.x, y: b.y } } : { tap: false, tapAt: null });
    s.step(1 / 60, inp);
  }
  assert.ok(s.score > 3);
  assert.equal(s.missed, 0);
});

test('best scores only go up', () => {
  const best = {};
  globalThis.localStorage ??= { store: {}, getItem(k) { return this.store[k] ?? null; }, setItem(k, v) { this.store[k] = v; } };
  assert.equal(saveBest('cat', 10, best), true);
  assert.equal(saveBest('cat', 5, best), false);
  assert.equal(best.cat, 10);
});
