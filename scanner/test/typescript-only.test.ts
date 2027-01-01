// The repository rule (CLAUDE.md): TypeScript only. Each JavaScript file left has its reason there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const ROOT = new URL('../../', import.meta.url);
const LEFT = ['design/mobile/mobile.js', 'design/pulse/core.js', 'design/pulse/viz.js', 'mcp/index.js', 'scanner/src/cli.js', 'scanner/src/server.js', 'web/theme.js', 'web/version.js'];
const git = fs.existsSync(new URL('.git', ROOT));
// Once each: in the middle of a merge git names a conflicted file three times.
const tracked = () => [...new Set(execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' }).split('\n'))].filter((f) => f && fs.existsSync(new URL(f, ROOT)));

test('no new JavaScript: the files left are the ones CLAUDE.md gives a reason for', { skip: !git && 'not a git checkout' }, () => {
  const js = tracked().filter((f) => /\.(?:js|mjs|cjs|jsx)$/i.test(f) && !f.startsWith('web/vendor/'));
  assert.deepEqual(js.sort(), LEFT, 'write it in TypeScript (CLAUDE.md)');
  const rules = fs.readFileSync(new URL('CLAUDE.md', ROOT), 'utf8');
  for (const f of LEFT) assert.ok(rules.includes(f.split('/').at(-1)!), `${f} has its reason in CLAUDE.md`);
});

test('no script written inside a page of the app, and no file that turns type checking off', { skip: !git && 'not a git checkout' }, () => {
  for (const f of tracked()) {
    if (/^web\/[^/]+\.html$/.test(f)) assert.doesNotMatch(fs.readFileSync(new URL(f, ROOT), 'utf8'), /<script(?![^>]*\b(?:src=|type="application\/(?:ld\+)?json"))[^>]*>/i, f);
    if (/\.ts$/.test(f) && !f.startsWith('web/vendor/') && !f.endsWith('typescript-only.test.ts')) assert.doesNotMatch(fs.readFileSync(new URL(f, ROOT), 'utf8'), /^\s*\/\/\s*@ts-nocheck/m, f);
  }
});
