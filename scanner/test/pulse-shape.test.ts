// The copy of the hiring data that a browser keeps outlives a release (#432), so the page may meet data
// that an earlier version fetched. It may do so only while the data has the same shape.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PULSE_SHAPE, trimOldest } from '../../web/pulse.ts';

/** The declarations of `name` and of every type it is made of, without comments and spacing. */
function shapeOf(src: string, name: string): string {
  const bare = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const all = new Map([...bare.matchAll(/^export (?:interface|type) (\w+)[\s\S]*?(?=^export |^import |^\/\/|(?![\s\S]))/gm)].map((m) => [m[1], m[0].replace(/\s+/g, ' ').trim()]));
  const seen = new Set<string>(), todo = [name];
  for (let n = todo.pop(); n; n = todo.pop()) {
    if (seen.has(n) || !all.has(n)) continue;
    seen.add(n);
    todo.push(...(all.get(n)!.match(/\b[A-Z]\w+/g) ?? []));
  }
  assert.ok(seen.has('PulseCompany') && seen.has('ReachCounts'), 'the types of the data were found');
  return [...seen].sort().map((n) => all.get(n)).join('\n');
}

test('a kept copy of the hiring data is used after a release only while the data has the same shape', () => {
  const text = shapeOf(fs.readFileSync(path.join(import.meta.dirname, '..', '..', 'web', 'types.ts'), 'utf8'), 'Pulse');
  const now = crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);
  // The types of /api/pulse changed? Raise PULSE_SHAPE in web/pulse.ts if data kept before would break the page, and put the new pair here.
  assert.deepEqual([PULSE_SHAPE, now], [1, '5967cb4a3725d14f']);
});

test('a full cache lets the oldest go, and none that is still needed (#555)', () => {
  const m = new Map([['watched', 1], ['loading', null], ['old', 1], ['older now', 1], ['new', 1]] as [string, number | null][]);
  trimOldest(m, 3, (k, v) => v === null || k === 'watched');
  assert.deepEqual([...m.keys()], ['watched', 'loading', 'new']);
  trimOldest(m, 1, (k, v) => v === null || k === 'watched');
  assert.deepEqual([...m.keys()], ['watched', 'loading']);
});
