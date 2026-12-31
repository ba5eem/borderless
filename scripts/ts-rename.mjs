#!/usr/bin/env node
// Renames .js files to .ts with git, and every relative import that names them.
//   node scripts/ts-rename.mjs web/facts.js scanner/src/db.js ...
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const files = process.argv.slice(2).map((f) => path.posix.normalize(f));
for (const f of files) execFileSync('git', ['mv', f, f.replace(/\.js$/, '.ts')]);
const moved = new Set(files);
const tracked = execFileSync('git', ['ls-files', 'web', 'scanner', 'scripts', 'ios/scripts', '.github/scripts', 'mcp'], { encoding: 'utf8' }).split('\n');
let n = 0;
for (const f of tracked) {
  if (!/\.(m?js|ts)$/.test(f) || f.startsWith('web/vendor/')) continue;
  const src = fs.readFileSync(f, 'utf8');
  const out = src.replace(/((?:from|import)\s*\(?\s*)(['"])(\.[^'"\n]+\.js)\2/g, (m, lead, q, spec) => (
    moved.has(path.posix.join(path.posix.dirname(f), spec)) ? `${lead}${q}${spec.replace(/\.js$/, '.ts')}${q}` : m));
  if (out !== src) { fs.writeFileSync(f, out); n++; }
}
console.log(`${files.length} renamed, imports changed in ${n} files`);
