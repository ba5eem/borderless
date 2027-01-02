// The app's version (web/version.js) moves one semver step with every pull request that changes
// the app: scripts/bump-version.ts makes the bump, .github/scripts/version-check.ts checks it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { bump, rewrite, readVersion } from '../../scripts/bump-version.ts';
import { problem, shipped, APP } from '../../.github/scripts/version-check.ts';

const file = (v: string, d = '2026-12-17') => `export const VERSION = '${v}';\nexport const RELEASED = '${d}';\n`;

test('bump: one step of major, minor or patch', () => {
  assert.equal(bump('1.2.3', 'patch'), '1.2.4');
  assert.equal(bump('1.2.3', 'minor'), '1.3.0');
  assert.equal(bump('1.2.3', 'major'), '2.0.0');
  assert.throws(() => bump('1.2', 'patch'));
  assert.throws(() => bump('1.2.3', 'huge'));
});

test('rewrite: changes VERSION and RELEASED and nothing else', () => {
  const src = `// note\n${file('1.0.0')}export function f() {}\n`;
  const out = rewrite(src, '1.1.0', '2026-12-18');
  assert.deepEqual(readVersion(out), { version: '1.1.0', released: '2026-12-18' });
  assert.equal(out.replace(/'1\.1\.0'/, "'1.0.0'").replace(/'2026-12-18'/, "'2026-12-17'"), src);
  assert.deepEqual(Object.keys(readVersion(fs.readFileSync(path.join(import.meta.dirname, '..', '..', 'web', 'version.js'), 'utf8'))), ['version', 'released']);
});

test('version check: an app change needs exactly one step; docs and tests need none', () => {
  const base = file('1.0.0');
  assert.equal(problem(['README.md', 'scanner/test/api.test.js', '.github/workflows/test.yml', 'ios/BorderlessPulse/App.swift'], base, base), null);
  assert.match(problem(['web/app.js'], base, base)!, /VERSION is still 1\.0\.0[\s\S]*bump-version\.ts minor \(1\.1\.0\)/);
  assert.equal(problem(['web/app.js'], base, file('1.0.1', '2026-12-18')), null);
  assert.equal(problem(['scanner/src/server.js'], base, file('1.1.0', '2026-12-18')), null);
  assert.equal(problem(['web/app.js'], base, file('2.0.0', '2026-12-18')), null);
  assert.match(problem(['web/app.js'], base, file('1.2.0', '2026-12-18'))!, /one step is 1\.0\.1 \(patch\), 1\.1\.0 \(minor\), 2\.0\.0 \(major\)/);
  assert.match(problem(['web/app.js'], base, file('1.0.1', '2026-12-01'))!, /RELEASED/);
  for (const f of ['web/index.html', 'scanner/src/api.js', 'scanner/db/migrations/009.sql', 'data/job_boards.json']) assert.ok(APP.test(f), f);
  for (const f of ['docs/RELEASE.md', 'scanner/test/x.test.ts', 'scanner/browser/journeys/data.ts']) assert.ok(!APP.test(f), f);
});

test('version check: a tool that only development uses is no change of the app; what servers install is (#547)', () => {
  const pkg = (pgAt: string, esbuild: string) => JSON.stringify({ name: 'x', scripts: { lint: esbuild }, dependencies: { pg: pgAt }, devDependencies: { esbuild } });
  const lock = (pgAt: string, esbuild: string) => JSON.stringify({ packages: { '': { dependencies: { pg: pgAt }, devDependencies: { esbuild } }, 'node_modules/pg': { version: pgAt }, 'node_modules/esbuild': { version: esbuild, dev: true } } });
  for (const make of [pkg, lock]) {
    assert.equal(shipped(make('8.0.0', '1.0.0')), shipped(make('8.0.0', '2.0.0')));
    assert.notEqual(shipped(make('8.0.0', '1.0.0')), shipped(make('8.0.1', '1.0.0')));
  }
  // pg itself is pinned, like every other package here: a server gets the version that was tested (#560).
  const real = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'package.json'), 'utf8'));
  for (const [name, v] of Object.entries<string>({ ...real.dependencies, ...real.devDependencies })) assert.match(v, /^\d+\.\d+\.\d+$/, name);
});
