// The web build (scripts/build-web.ts): types out, everything else as it was.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { buildWeb, importsTs } from '../../scripts/build-web.ts';
import { createServer } from '../src/server.ts';
import { nobody, pool } from './make.ts';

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
  const { first, phone } = await built;
  assert.doesNotMatch(fs.readFileSync(path.join(real, 'theme.js'), 'utf8'), /^\s*(?:export|import)\b/m, 'theme.js is a classic script');
  assert.deepEqual([first.length, phone.length], [108, 99]);
  const files = [...fs.readFileSync(path.join(real, 'index.html'), 'utf8').matchAll(/(?:href|src)="(js\/[^"]+)"/g)].map((m) => m[1]);
  assert.ok(files.length <= 7, `${files.length} files for both layouts together, ${files}`); // five for a visit; they were 31 (#530)
  assert.deepEqual(first.filter((m) => /^(?:backup|backup-io|data-ui|chat\/talks)\.js$/.test(m)), [], 'backups load with ⇅ Your data (#554)');
  for (const m of [...first, ...phone]) assert.ok(fs.existsSync(path.join(real, m)), m);
  // The checker cannot see these: a worker with a wrong address fails only when it is opened.
  let named = 0;
  for (const f of all(real).filter((x) => x.endsWith('.js') && !x.startsWith('vendor'))) {
    for (const [, u] of fs.readFileSync(path.join(real, f), 'utf8').matchAll(/new URL\((?:'|"|`)(\.\/[^'"`]+)(?:'|"|`), ?import\.meta\.url\)/g)) {
      const file = path.join(real, path.dirname(f), u.replace(/\$\{.*$/, ''));
      assert.ok(fs.existsSync(file), `${f}: ${u}`);
      named++;
    }
  }
  assert.ok(named >= 5, `found ${named}`);
  // In js/ the same addresses are written out from the module they stand in (#346).
  let moved = 0;
  for (const f of all(path.join(real, 'js')).filter((x) => x.endsWith('.js'))) {
    const code = fs.readFileSync(path.join(real, 'js', f), 'utf8');
    for (const [, u, from] of code.matchAll(/new URL\("(\.\/[^"]+)", ?new URL\("([^"]+)", ?import\.meta\.url\)\.href\)/g)) { assert.ok(fs.existsSync(path.join(real, path.dirname(from), u)), `${f}: ${u}`); moved++; }
    for (const [, u] of code.matchAll(/(?:from ?|import\(?)"([./][^"]+\.js)"/g)) assert.ok(fs.existsSync(u.startsWith('/') ? path.join(real, u) : path.join(real, 'js', path.dirname(f), u)), `${f}: ${u}`);
  }
  assert.ok(moved >= 5, `found ${moved}`);
  for (const f of all(real).filter((x) => x.endsWith('.html'))) for (const [, src] of fs.readFileSync(path.join(real, f), 'utf8').matchAll(/<script[^>]* src="\/?([^"]+)"/g)) assert.ok(fs.existsSync(path.join(real, src)), `${f}: ${src}`);
});

test('each free scanner asks for a few files of its own, and its AI part only when opened', async () => {
  await built;
  for (const page of ['ats-scanner', 'disc']) {
    const files = [...fs.readFileSync(path.join(real, `${page}.html`), 'utf8').matchAll(/(?:href|src)="(js\/scan\/[^"]+)"/g)].map((m) => m[1]!);
    assert.ok(files.length >= 1 && files.length <= 8, `${page}: ${files}`);
    const code = files.map((f) => fs.readFileSync(path.join(real, f), 'utf8')).join('\n');
    assert.ok(Buffer.byteLength(code) < 130_000, `${page}: ${Buffer.byteLength(code)} bytes`);
    assert.doesNotMatch(code, /dangerouslyAllowBrowser|indexedDB/, page);
  }
  assert.doesNotMatch(fs.readFileSync(path.join(real, 'ats-worker.js'), 'utf8'), /from ?["']\.\/vendor\/ats/, 'the scanner is one file');
});

test('the app in a few files: names change with what is in them, and the owner’s code is in none that others get (#346)', async () => {
  const from = path.join(tmp, 'c'), to = path.join(tmp, 'c-out');
  const page = '<head>\n<link rel="modulepreload" href="desktop.js" media="(min-width: 821px)">\n<link rel="modulepreload" href="mobile.js" media="(max-width: 820px)">\n<script type="module" src="boot.js"></script>\n</head>';
  put(from, {
    'index.html': page, 'boot.ts': "import { a } from './a.ts';\nconsole.log(a, () => import('./mobile.ts'), () => import('./desktop.ts'), () => import('./owner/tool.ts'));\n",
    'desktop.ts': "import { b } from './b.ts';\nimport { a } from './a.ts';\nconsole.log(a, b);\n", 'b.ts': "export const b: string = 'both';\n",
    'a.ts': "export const a: string = 'first';\n", 'mobile.ts': "import { b } from './b.ts';\nimport { a } from './a.ts';\nexport const phone = [a, b, new URL('./x.svg', import.meta.url)];\n",
    'owner/tool.ts': "import { a } from '../a.ts';\nexport const secret = ['only-the-owner', a];\n", 'x.svg': '<svg/>',
  });
  const { first, phone } = await buildWeb({ from, to });
  assert.deepEqual([first, phone], [['a.js', 'b.js', 'boot.js', 'desktop.js'], ['a.js', 'b.js', 'boot.js', 'mobile.js']], 'each layout for itself, and nothing loaded on demand');
  const names = () => all(path.join(to, 'js')).filter((f) => f.endsWith('.js')).sort();
  const before = names(), html = fs.readFileSync(path.join(to, 'index.html'), 'utf8');
  assert.match(html, /<link rel="modulepreload" href="js\/mobile-\w+\.js" media="\(max-width: 820px\)">/);
  assert.match(html, /<link rel="modulepreload" href="js\/chunk-\w+\.js">\n<script type="module" src="js\/boot-\w+\.js"><\/script>/);
  assert.match(html, /<link rel="modulepreload" href="js\/desktop-\w+\.js" media="\(min-width: 821px\)">/);
  for (const f of before) assert.equal(fs.readFileSync(path.join(to, 'js', f), 'utf8').includes('only-the-owner'), f.startsWith('owner'), f);
  await buildWeb({ from, to });
  assert.deepEqual(names(), before, 'the same sources give the same names');
  put(from, { 'a.ts': "export const a: string = 'second';\n" });
  await buildWeb({ from, to });
  assert.ok(names().find((f) => f.startsWith('boot-')) !== before.find((f) => f.startsWith('boot-')), 'a change reaches the names of what imports it');
  put(from, { 'a.ts': "export { secret as a } from './owner/tool.ts';\n" });
  await assert.rejects(buildWeb({ from, to }), /the owner's code would be in/);
});

test('popups that need different parts of the first visit do not cut it into pieces (#530)', async () => {
  const from = path.join(tmp, 'p'), to = path.join(tmp, 'p-out'), parts = ['a', 'b', 'c', 'd'];
  put(from, {
    'index.html': '<head>\n<link rel="modulepreload" href="desktop.js" media="(min-width: 821px)">\n<link rel="modulepreload" href="mobile.js" media="(max-width: 820px)">\n<script type="module" src="boot.js"></script>\n</head>',
    ...Object.fromEntries(parts.map((p) => [`${p}.ts`, `export const ${p}: string = 'part ${p}';\n`])),
    'wide.ts': "export const wide: string = 'for the desktop';\n",
    'boot.ts': "const open = [() => import('./one.ts'), () => import('./two.ts'), () => import('./three.ts')];\nvoid import('./mobile.ts'); void import('./desktop.ts');\nconsole.log(open);\n",
    'desktop.ts': "import { wide } from './wide.ts';\nimport { a } from './a.ts';\nimport { b } from './b.ts';\nimport { c } from './c.ts';\nimport { d } from './d.ts';\nconsole.log(wide, a, b, c, d);\n",
    'mobile.ts': "import { a } from './a.ts';\nimport { b } from './b.ts';\nimport { c } from './c.ts';\nimport { d } from './d.ts';\nconsole.log(a, b, c, d);\n",
    'one.ts': "import { a } from './a.ts';\nexport const one = a;\n", 'two.ts': "import { a } from './a.ts';\nimport { b } from './b.ts';\nexport const two = [a, b];\n", 'three.ts': "import { c } from './c.ts';\nexport const three = c;\n",
  });
  await buildWeb({ from, to });
  const files = all(path.join(to, 'js')).filter((f) => f.endsWith('.js')), html = fs.readFileSync(path.join(to, 'index.html'), 'utf8');
  const holds = (word: string) => files.filter((f) => fs.readFileSync(path.join(to, 'js', f), 'utf8').includes(word));
  assert.equal(new Set(parts.map((p) => String(holds(`part ${p}`)))).size, 1, 'one file for all that both layouts load');
  assert.equal([...html.matchAll(/"js\//g)].length, 4, 'the start, the shared file and each layout');
  assert.match(String(holds('for the desktop')), /^desktop-/, 'and not in what the phone loads');
});

test('what the build does with a file depends on its code, not on its comments or texts (#367)', async () => {
  assert.equal(importsTs("// see './x.ts'\nconst a = './x.ts';\n"), false);
  assert.equal(importsTs("import { b } from './b.ts';\n"), true);
  assert.equal(importsTs("const b = () => import('./b.ts');\n"), true);
  const from = path.join(tmp, 'd'), to = path.join(tmp, 'd-out'), plain = "(function () { /* like './theme.ts' */ })();\n";
  put(from, { 'theme.js': plain, 'old.js': plain, 'types.ts': "import type { X } from './x.ts';\nexport interface A { x: X }\nexport type { X };\nexport {};\n" });
  await buildWeb({ from, to });
  for (const f of ['theme.js', 'old.js']) assert.equal(fs.readFileSync(path.join(to, f), 'utf8'), plain);
  put(from, { 'types.ts': 'export interface A { x: string }\nexport const LIMIT = 5;\n' });
  await assert.rejects(buildWeb({ from, to }), /types\.ts: a types\.ts holds types only/);
  assert.ok(fs.existsSync(path.join(to, 'theme.js')), 'the last build is still there');
});

test('a new build takes the place of the last one between two renames, and a failed one gives it back (#364)', async (t) => {
  const from = path.join(tmp, 'e'), to = path.join(tmp, 'e-out');
  put(from, { 'a.ts': 'export const a = 1;\n' });
  await buildWeb({ from, to });
  const calls: string[] = [], { renameSync, rmSync } = fs;
  t.mock.method(fs, 'renameSync', (a: string, b: string) => { calls.push('rename'); renameSync(a, b); });
  t.mock.method(fs, 'rmSync', (p: string, o: fs.RmOptions) => { calls.push(p === to ? 'REMOVED WHILE SERVED' : 'rm'); rmSync(p, o); });
  await buildWeb({ from, to });
  assert.deepEqual(calls.slice(-3), ['rename', 'rename', 'rm'], calls.join());
  assert.ok(!calls.includes('REMOVED WHILE SERVED'));
  t.mock.method(fs, 'renameSync', (a: string, b: string) => { if (a.endsWith('.next')) throw new Error('disk full'); renameSync(a, b); });
  await assert.rejects(buildWeb({ from, to }), /disk full/);
  assert.ok(fs.existsSync(path.join(to, 'a.js')), 'the last build is back in its place');
});

test('the server serves the build, not its sources, and says how to make one', async () => {
  await built;
  const db = pool();
  assert.throws(() => createServer(db, { webDir: '/nonexistent', requireWeb: true }), /npm run build:web/);
  const server = createServer(db, { webDir: real, requireWeb: true, auth: nobody() });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  try {
    const get = (p: string) => fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${p}`);
    const status = async (p: string) => { const r = await get(p); await r.arrayBuffer(); return r.status; };
    for (const p of ['/', '/boot.js', '/facts.js', '/ats-worker.js', '/vendor/ats/analyze.js']) assert.equal(await status(p), 200, p);
    for (const p of ['/boot.ts', '/facts.ts', '/types.ts', '/types.js', '/vendor/ats/analyze.ts', '/vendor/ats/types.js', '/owner/review.js', '/owner/review.ts']) assert.equal(await status(p), 404, p);
  } finally { server.closeAllConnections(); await new Promise((r) => server.close(r)); }
});
