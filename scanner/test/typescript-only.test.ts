// The repository rule (CLAUDE.md): TypeScript only. Each JavaScript file left has its reason there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { escapes, escapesIn, type Part } from './escapes.ts';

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

// A test whose types are turned off still passes when what it tests is renamed or gone (#548). make.ts and journey.ts have
// what makes a cast needless. Data from outside (a request's body, a reply) may be `any` where it is declared.
test('no test turns a type off, and no journey waits for a time instead of what it expects', { skip: !git && 'not a git checkout' }, () => {
  const tests = tracked().filter((f) => /^scanner\/(?:test|browser)\/.*\.ts$/.test(f) && !f.endsWith('typescript-only.test.ts'));
  assert.ok(tests.some((f) => f.startsWith('scanner/browser/journeys/')) && tests.includes('scanner/test/make.ts'), 'the tests are where this looks');
  for (const f of tests) {
    const text = fs.readFileSync(new URL(f, ROOT), 'utf8');
    assert.doesNotMatch(text, /^(?!\s*\/\/).*\bas any\b/m, `${f}: write the type it has (scanner/test/make.ts has helpers)`);
    assert.doesNotMatch(text, /^.*@ts-(?:expect-error|ignore)/m, `${f}: write the type it has`);
    assert.doesNotMatch(text, /\bwaitForTimeout\b/, `${f}: wait for what you expect, or use lull() and say why (scanner/browser/journey.ts)`);
  }
});

// Where the code tells the checker to trust it, it can be wrong without anyone noticing (#546). Write a guard, a better type,
// or sure() and itemAt() of web/sure.ts instead. `node test/escapes.ts` prints this table as it is now: a number may go
// down and not up. `bang` is `x!`; `double` is `as unknown as`.
const AT_MOST: Record<Part, { bang: number; double: number }> = {
  web: { bang: 491, double: 28 },
  server: { bang: 0, double: 0 },
  extension: { bang: 0, double: 0 },
  tools: { bang: 0, double: 0 },
};
test('no more places that turn the type checker off than there were', { skip: !git && 'not a git checkout' }, () => {
  assert.deepEqual(escapesIn('x.ts', "const a = b!.c, d = e as unknown as F, g = 'h!', i = j !== k; // l!").map((e) => e.kind), ['bang', 'double']);
  for (const [part, list] of Object.entries(escapes(tracked())) as [Part, ReturnType<typeof escapesIn>][]) for (const kind of ['bang', 'double'] as const) {
    const found = list.filter((e) => e.kind === kind), most = AT_MOST[part][kind];
    assert.ok(found.length <= most, `${part}: ${found.length} × ${kind === 'bang' ? 'x!' : 'as unknown as'}, and at most ${most} are allowed:\n${found.map((e) => `${e.file}:${e.line}  ${e.text}`).slice(0, 20).join('\n')}`);
  }
});
