// Copies pdf.js (Mozilla, Apache-2.0), which reads a résumé's PDF in the browser, into web/vendor/pdfjs/ from the
// package pdfjs-dist on npm. The files are the published ones, byte for byte, under another name.
//   npm run vendor:pdfjs               fetch this version and write its files
//   npm run vendor:pdfjs -- --check    fetch it and say whether the files here are still the same
// For a new version: change VERSION and INTEGRITY (npm view pdfjs-dist@<version> dist.integrity), run it, then
// npm test. It is not in package.json, because it would bring 70 MB to every install for three files, so
// Dependabot does not see it: .github/workflows/audit.yml asks npm about this version by itself.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const VERSION = '4.10.38';
export const INTEGRITY = 'sha512-/Y3fcFrXEAsMjJXeL9J8+ZG9U01LbuWaYypvDW2ycW1jL269L3js3DVBjDJ0Up9Np1uqDXsDrRihHANhZOlwdQ==';
const FILES = { 'build/pdf.min.mjs': 'pdf.js', 'build/pdf.worker.min.mjs': 'pdf.worker.js', LICENSE: 'LICENSE' };
const TO = path.join(import.meta.dirname, '../web/vendor/pdfjs');

/** Fetches the package and copies its files, or only compares them. → the names of the files that differed */
function vendor(check: boolean): string[] {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-pdfjs-'));
  try {
    execFileSync('npm', ['pack', `pdfjs-dist@${VERSION}`, '--silent', '--ignore-scripts', '--pack-destination', dir], { stdio: ['ignore', 'ignore', 'inherit'] });
    const tgz = path.join(dir, `pdfjs-dist-${VERSION}.tgz`);
    const got = `sha512-${createHash('sha512').update(fs.readFileSync(tgz)).digest('base64')}`;
    if (got !== INTEGRITY) throw new Error(`pdfjs-dist ${VERSION} is not the package expected: ${got}`);
    execFileSync('tar', ['-xzf', tgz, '-C', dir, ...Object.keys(FILES).map((f) => `package/${f}`)]);
    return Object.entries(FILES).flatMap(([from, name]) => {
      const fresh = fs.readFileSync(path.join(dir, 'package', from)), to = path.join(TO, name);
      if (fs.existsSync(to) && fresh.equals(fs.readFileSync(to))) return [];
      if (!check) fs.writeFileSync(to, fresh);
      return [name];
    });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const check = process.argv.includes('--check'), changed = vendor(check);
  console.log(`web/vendor/pdfjs: pdfjs-dist ${VERSION}, ${!changed.length ? 'the published files' : `${check ? 'NOT the published files' : 'written'}: ${changed.join(', ')}`}`);
  if (check && changed.length) process.exitCode = 1;
}
