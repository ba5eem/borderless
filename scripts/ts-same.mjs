#!/usr/bin/env node
// Shows that converting a file to TypeScript changed its types and nothing else: the JavaScript of
// the .js file at <base> and of today's .ts file, both without comments, must be the same.
//   node scripts/ts-same.mjs <base> [file.ts ...]   prints each difference; exits 1 if there is one
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { OPTIONS, strip } from './build-web.mjs';

const [base, ...only] = process.argv.slice(2);
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 });
const before = new Set(git('ls-tree', '-r', '--name-only', base, 'web', 'scanner').split('\n'));
const now = git('ls-files', '-co', '--exclude-standard', 'web', 'scanner').split('\n')
  .filter((f) => f.endsWith('.ts') && !f.endsWith('.d.ts') && before.has(f.replace(/\.ts$/, '.js')) && (!only.length || only.includes(f)));
const plain = (src, file) => strip(src, file, { ...OPTIONS, removeComments: true })
  .replace(/((?:from|import)\s*\(?\s*)(['"])(\.[^'"\n]+?)(?:\.[jt]s)?\2/g, "$1'$3'");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-same-'));
let differ = 0;
for (const f of now) {
  const js = f.replace(/\.ts$/, '.js');
  const a = plain(git('show', `${base}:${js}`), js), b = plain(fs.readFileSync(f, 'utf8'), f);
  if (a === b) continue;
  differ++;
  fs.writeFileSync(path.join(dir, 'before'), a);
  fs.writeFileSync(path.join(dir, 'after'), b);
  console.log(`\n=== ${f}\n${spawnSync('diff', ['-U1', path.join(dir, 'before'), path.join(dir, 'after')], { encoding: 'utf8' }).stdout.split('\n').slice(2).join('\n')}`);
}
fs.rmSync(dir, { recursive: true, force: true });
console.log(`${now.length} converted files compared with ${base}: ${now.length - differ} the same, ${differ} different`);
process.exit(differ ? 1 : 0);
