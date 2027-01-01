// What the two AI loops hand over (#478): the files they change, in a copy of the repository, pass the
// tests that the workflow runs next, and every one of them is in the workflow's `git add`.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readSeed, readOverrides, readJobBoards } from '../src/catalog.ts';

const root = path.join(import.meta.dirname, '..', '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-proposals-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

/** Runs the edits in a copy, commits what the workflow adds, and says what the tests made of it. */
function proposal(name: string, edits: string, workflow: string, tests: string[]) {
  const at = path.join(tmp, name), scanner = path.join(at, 'scanner');
  const run = (cwd: string, cmd: string, ...a: string[]) => {
    const r = spawnSync(cmd, a, { cwd, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME } });
    assert.equal(r.status, 0, `${cmd} ${a.join(' ')}\n${r.stdout}${r.stderr}`);
    return r.stdout;
  };
  for (const d of ['scanner', 'scripts', 'data', 'web', 'companies.json']) fs.cpSync(path.join(root, d), path.join(at, d), { recursive: true, filter: (f) => path.basename(f) !== 'node_modules' });
  fs.symlinkSync(path.join(root, 'scanner/node_modules'), path.join(scanner, 'node_modules'));
  const git = (...a: string[]) => run(at, 'git', '-c', 'user.name=t', '-c', 'user.email=t@example.test', ...a);
  git('init', '-q'); git('add', '-A'); git('commit', '-qm', 'before');
  run(scanner, process.execPath, '--input-type=module', '-e', edits);
  run(scanner, process.execPath, '--test', ...tests);
  const add = /^\s*git add (.+)$/m.exec(fs.readFileSync(path.join(root, '.github/workflows', workflow), 'utf8'))![1];
  git('add', ...add.split(' '));
  assert.equal(git('status', '--porcelain').split('\n').filter((l) => l && l[1] !== ' ').join('\n'), '', `changed, and not in the draft: see git add in ${workflow}`);
  return fs.readFileSync(path.join(at, 'web/changelog-data.ts'), 'utf8').split('\n').slice(0, 20).join('\n');
}

test('the job board loop: a correction passes the changelog test, and the draft has every file it changed (#478)', () => {
  const overrides = readOverrides(), boards = readJobBoards();
  const c = readSeed().find((x) => !Object.hasOwn(overrides, x.id) && boards[x.id]?.boards?.length === 1 && boards[x.id].boards![0].platform === 'greenhouse')!;
  const log = proposal('loop', `
import { propose, release } from './loop/fix.ts';
import { investigation } from './loop/evidence.ts';
import { replay } from './loop/run.ts';
const company = ${JSON.stringify(c)}, old = ${JSON.stringify(`greenhouse:${boards[c.id].boards![0].token}`)};
const look = investigation(company, replay({ pages: [], boards: [{ platform: 'ashby', token: 'moved-here', total: 2, name: null, titles: ['Engineer', 'Designer'], texts: [] }] }));
await look.tryBoard('ashby', 'moved-here');
const row = { kind: 'board', id: 'r1', company: company.id, board: old, found: 'ashby:moved-here', verdict: 'moved', owner: 'accepted', error: 'HTTP 404', usd: 0 };
release(await propose({ ...row, id: 'r2', confirms: 'r1' }, { look, log: [row] }));
`, 'loop.yml', ['test/changelog.test.ts', 'test/board-fixes.test.ts']);
  assert.match(log, /\['fixed', '.+ moved its job board to Ashby\. Its roles are now read from there\.'\]/);
});

test('the verification loop: the same (#478)', () => {
  const [a, b] = readSeed();
  const entry = { verdict: 'regional_only', quote: 'q', url: 'https://acme.test/', on: '2027-01-01', run: 'v1' };
  const log = proposal('verify', `
import { write } from './verify/hand.ts';
write(${JSON.stringify([{ company: a, entry }, { company: { ...b, name: "O'Neil \\ Söhne\n`x`" }, entry }])});
`, 'verify.yml', ['test/changelog.test.ts']);
  assert.match(log, /\['better', 'Where these companies hire was checked on their own pages: .+, O\\'Neil Söhne x\.'\]/);
});
