// The maps on /wiring (#297) and /backend name only parts, files, connections, routes and tables that exist.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as wiring from '../../web/wiring-data.ts';
import * as backend from '../../web/backend-data.ts';

const at = (f: string) => new URL(`../../${f}`, import.meta.url);
const here = (f: string) => fs.existsSync(at(f));
const read = (f: string) => fs.readFileSync(at(f), 'utf8');

for (const [name, { LANES, PARTS, WIRES, PATHS }] of Object.entries({ wiring, backend })) {
test(`${name}: every part is on a lane, has words, and points at code that is there`, () => {
  const lanes = new Set(LANES.map((l) => l.id));
  assert.equal(new Set(PARTS.map((p) => p.id)).size, PARTS.length);
  for (const p of PARTS) {
    assert.ok(lanes.has(p.lane) && p.name && p.line && p.what, p.id);
    for (const f of [...p.files, ...(p.doc ? [p.doc] : [])]) assert.ok(here(f), `${p.id}: ${f}`);
  }
});

test(`${name}: wires join two parts, none is left alone, and every path runs along wires`, () => {
  const ids = new Set(PARTS.map((p) => p.id)), wires = new Set(WIRES.map(([a, b]) => `${a}>${b}`));
  for (const [a, b, what] of WIRES) assert.ok(ids.has(a) && ids.has(b) && a !== b && what, `${a}>${b}`);
  assert.equal(wires.size, WIRES.length);
  for (const id of ids) assert.ok(WIRES.some(([a, b]) => a === id || b === id), `${id} is not connected`);
  for (const p of PATHS) for (const [a, b, text] of p.steps) assert.ok(wires.has(`${a}>${b}`) && text, `${p.id}: ${a}>${b}`);
});
}

test('backend: every table is on the map once, and every table and route it names is real', () => {
  const dir = 'scanner/db/migrations', sql = fs.readdirSync(at(dir)).map((f) => read(`${dir}/${f}`)).join('\n') + read('scanner/src/db.ts');
  const real = new Set([...sql.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?([a-z_]+)/g)].map((m) => m[1]));
  real.delete('schema_migrations');
  const named = backend.PARTS.filter((p) => p.rows?.[0] === 'Tables').flatMap((p) => p.rows![1].map(([t]) => t));
  assert.deepEqual([...named].sort(), [...real].sort());
  for (const [, , , call] of backend.PATHS.flatMap((p) => p.steps)) for (const [, list] of (call ?? '').matchAll(/INSERT INTO ([a-z_, ]+)/g)) for (const t of list.trim().split(', ')) assert.ok(real.has(t), t);
  // The server writes its routes as text or as an escaped pattern, some with a choice at the end.
  const src = read('scanner/src/server.ts').replaceAll('\\/', '/').replace(/\([^()|]*\\d[^()]*\)|\(\[[^\]]+\][^()]*\)/g, ':id');
  const routes = [...backend.PARTS.flatMap((p) => (p.rows?.[0] === 'Routes' ? p.rows[1].map(([r]) => r) : [])),
    ...backend.PATHS.flatMap((p) => p.steps.flatMap(([, , , call]) => [...(call ?? '').matchAll(/(?:GET|POST) \/[\w/:-]+/g)].map((m) => m[0])))];
  assert.ok(routes.length > 25);
  for (const r of routes) {
    const path = r.split(' ')[1], cut = path.lastIndexOf('/'), last = path.slice(cut + 1);
    const choice = [...src.matchAll(/([\w/:-]+\/)\(([\w|]+)\)/g)].some((m) => m[1] === path.slice(0, cut + 1) && m[2].split('|').includes(last));
    assert.ok(src.includes(`'${path}'`) || src.includes(`^${path}$`) || choice, r);
  }
});
