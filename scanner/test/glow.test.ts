import { test } from 'node:test';
import assert from 'node:assert/strict';
import { postedGlow } from '../../web/views.ts';
import { part } from './make.ts';

test('a company glows by how recently it posted: red 1h, yellow 6h, green 1 day (#205)', () => {
  const now = Date.parse('2026-12-17T12:00:00Z');
  const at = (mins: number) => ({ newAt: new Date(now - mins * 60e3).toISOString() });
  assert.equal(postedGlow(at(30), now)!.cls, 'glow-1h');
  assert.equal(postedGlow(at(5 * 60), now)!.cls, 'glow-6h');
  assert.equal(postedGlow(at(20 * 60), now)!.cls, 'glow-1d');
  assert.equal(postedGlow(at(25 * 60), now), null);
  assert.equal(postedGlow({ newAt: null }, now), null);
  assert.equal(postedGlow(part({}), now), null);
});
