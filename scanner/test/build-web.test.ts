// The web build (scripts/build-web.ts): types out, everything else as it was.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { buildWeb } from '../../scripts/build-web.ts';
import { createServer, moduleGraph } from '../src/server.ts';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-build-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const put = (dir: string, files: Record<string, string>) => { for (const [f, text] of Object.entries(files)) { const p = path.join(dir, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); } };
const real = path.join(tmp, 'real');
const built = buildWeb({ to: real });
const all = (dir: string) => fs.readdirSync(dir, { recursive: true }).map(String);

test('types are stripped and local imports end in .js', async () => {
  const from = path.join(tmp, 'a'), to = path.join(tmp, 'a-out');
  put(from, {
    'a.ts': "import type { Tee } from './t.ts';\nimport { b } from './b.ts';\nexport const c = (x: Tee) => import('./c.ts');\nexport { b };\n",
    'b.ts': 'export const b = 1 as number;\n', 'c.ts': 'export {};\n', 't.ts': 'export interface Tee { x: string }\n',
    'plain.js': "import { b } from './b.ts';\n", 'page.html': '<p>./b.ts</p>', 'vendor/v.js': "import './x.ts'  // left alone\n", 'vendor/v.d.ts': 'export {};\n',
    'vendor/ours/w.ts': "import type { X } from './types.ts';\nimport './x.ts';\nexport const w = 1 as X;\n", 'vendor/ours/x.ts': 'export {};\n', 'vendor/ours/types.ts': 'export type X = number;\n',
  });
  await buildWeb({ from, to });
  const a = fs.readFileSync(path.join(to, 'a.js'), 'utf8');
  assert.doesNotMatch(a, /\.ts\b|Tee/);
  assert.match(a, /from ["']\.\/b\.js["']/);
  assert.match(a, /import\(["']\.\/c\.js["']\)/);
  assert.match(fs.readFileSync(path.join(to, 'plain.js'), 'utf8'), /\.\/b\.js/, 'a .js file may import a converted one');
  for (const f of ['vendor/v.js', 'page.html']) assert.deepEqual(fs.readFileSync(path.join(to, f)), fs.readFileSync(path.join(from, f)), f);
  assert.match(fs.readFileSync(path.join(to, 'vendor/ours/w.js'), 'utf8'), /^import ['"]\.\/x\.js['"];\nexport const w = 1;/, 'our own code in vendor/ is built like the rest');
  assert.ok(!all(to).some((f) => f.endsWith('types.js')), 'files with only types are left out');
  assert.deepEqual(all(to).filter((f) => f.endsWith('.ts')), [], 'no TypeScript is served');
});

test('a removed file is gone after the next build, and a broken one leaves the last build in place', async () => {
  const from = path.join(tmp, 'b'), to = path.join(tmp, 'b-out');
  put(from, { 'old.ts': 'export const o = 1;\n', 'keep.ts': 'export const k = 1;\n' });
  await buildWeb({ from, to });
  fs.rmSync(path.join(from, 'old.ts'));
  await buildWeb({ from, to });
  assert.deepEqual(all(to), ['keep.js']);
  put(from, { 'keep.ts': 'export const k = ;\n' });
  await assert.rejects(buildWeb({ from, to }), /keep\.ts:1: Expression expected/);
  put(from, { 'keep.ts': 'export const k = import(`./x.ts`);\n' });
  await assert.rejects(buildWeb({ from, to }), /not turned into \.js/);
  assert.match(fs.readFileSync(path.join(to, 'keep.js'), 'utf8'), /k = 1/);
  assert.ok(!fs.existsSync(`${to}.next`));
});

test('the real build: the same first download, and every file a script names by address is there', async () => {
  await built;
  assert.doesNotMatch(fs.readFileSync(path.join(real, 'theme.js'), 'utf8'), /^\s*(?:export|import)\b/m, 'theme.js is a classic script');
  const g = moduleGraph(real);
  assert.equal(g.length, 77); // browser-safe.ts is one: ids, hashes and storage where a browser refuses them (#355)
  for (const m of g) assert.ok(fs.existsSync(path.join(real, m)), m);
  // The checker cannot see these: a worker with a wrong address fails only when it is opened.
  let named = 0;
  for (const f of all(real).filter((x) => x.endsWith('.js') && !x.startsWith('vendor'))) {
    for (const [, u] of fs.readFileSync(path.join(real, f), 'utf8').matchAll(/new URL\((?:'|"|`)(\.\/[^'"`]+)(?:'|"|`), import\.meta\.url\)/g)) {
      const file = path.join(real, path.dirname(f), u.replace(/\$\{.*$/, ''));
      assert.ok(fs.existsSync(file), `${f}: ${u}`);
      named++;
    }
  }
  assert.ok(named >= 5, `found ${named}`);
  for (const f of all(real).filter((x) => x.endsWith('.html'))) for (const [, src] of fs.readFileSync(path.join(real, f), 'utf8').matchAll(/<script[^>]* src="\/?([^"]+)"/g)) assert.ok(fs.existsSync(path.join(real, src)), `${f}: ${src}`);
});

test('the server serves the build, not its sources, and says how to make one', async () => {
  await built;
  const db = { query: async () => ({ rows: [] }) };
  assert.throws(() => createServer(db as any, { webDir: '/nonexistent', requireWeb: true }), /npm run build:web/);
  const server = createServer(db as any, { webDir: real, requireWeb: true, auth: { session: async () => null } as any });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  try {
    const get = (p: string) => fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${p}`);
    const status = async (p: string) => { const r = await get(p); await r.arrayBuffer(); return r.status; };
    for (const p of ['/', '/app.js', '/facts.js', '/ats-worker.js', '/vendor/ats/analyze.js']) assert.equal(await status(p), 200, p);
    for (const p of ['/app.ts', '/facts.ts', '/types.ts', '/types.js', '/vendor/ats/analyze.ts', '/vendor/ats/types.js', '/owner/review.js', '/owner/review.ts']) assert.equal(await status(p), 404, p);
  } finally { server.closeAllConnections(); await new Promise((r) => server.close(r)); }
});
