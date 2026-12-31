// The map on /wiring (#297) names only parts, files and connections that exist.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LANES, PARTS, WIRES, PATHS } from '../../web/wiring-data.js';

const here = (f) => fs.existsSync(new URL(`../../${f}`, import.meta.url));

test('every part is on a lane, has words, and points at code that is there', () => {
  const lanes = new Set(LANES.map((l) => l.id));
  assert.equal(new Set(PARTS.map((p) => p.id)).size, PARTS.length);
  for (const p of PARTS) {
    assert.ok(lanes.has(p.lane) && p.name && p.line && p.what, p.id);
    for (const f of [...p.files, ...(p.doc ? [p.doc] : [])]) assert.ok(here(f), `${p.id}: ${f}`);
  }
});

test('wires join two parts, none is left alone, and every path runs along wires', () => {
  const ids = new Set(PARTS.map((p) => p.id)), wires = new Set(WIRES.map(([a, b]) => `${a}>${b}`));
  for (const [a, b, what] of WIRES) assert.ok(ids.has(a) && ids.has(b) && a !== b && what, `${a}>${b}`);
  assert.equal(wires.size, WIRES.length);
  for (const id of ids) assert.ok(WIRES.some(([a, b]) => a === id || b === id), `${id} is not connected`);
  for (const p of PATHS) for (const [a, b, text] of p.steps) assert.ok(wires.has(`${a}>${b}`) && text, `${p.id}: ${a}>${b}`);
});
