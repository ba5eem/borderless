#!/usr/bin/env node
// Bumps the app's version in web/version.js, the one the bottom bar and the plain pages show.
//
//   node scripts/bump-version.ts patch   fixes, wording, design, pages about the project   1.2.3 -> 1.2.4
//   node scripts/bump-version.ts minor   something new that a job seeker would use       1.2.3 -> 1.3.0
//   node scripts/bump-version.ts major   breaks saved data or links                      1.2.3 -> 2.0.0
//
// When in doubt, patch. Numbers do not stop at 9: 1.2.10 follows 1.2.9.
//
// RELEASED becomes today's date (UTC). Every pull request that changes the app needs exactly one
// bump from the version on its base branch; CI checks it (.github/scripts/version-check.ts).

import fs from 'node:fs';
import path from 'node:path';

const FILE = path.join(import.meta.dirname, '..', 'web', 'version.js');
const KINDS = ['major', 'minor', 'patch'];

/** The version one `kind` step after `v` ('1.2.3', 'minor' -> '1.3.0'). */
export function bump(v: string, kind: string | undefined) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v);
  if (!m) throw new Error(`not a version: ${v}`);
  const [a, b, c] = m.slice(1).map(Number);
  if (kind === 'major') return `${a + 1}.0.0`;
  if (kind === 'minor') return `${a}.${b + 1}.0`;
  if (kind === 'patch') return `${a}.${b}.${c + 1}`;
  throw new Error(`kind is one of ${KINDS.join(', ')}`);
}

/** web/version.js's text with the new version and release date. */
export function rewrite(src: string, version: string, released: string) {
  const out = src
    .replace(/export const VERSION = '[^']*';/, `export const VERSION = '${version}';`)
    .replace(/export const RELEASED = '[^']*';/, `export const RELEASED = '${released}';`);
  if (out === src && !src.includes(`'${version}'`)) throw new Error('VERSION and RELEASED not found in web/version.js');
  return out;
}

/** VERSION and RELEASED as written in a copy of web/version.js. */
export function readVersion(src: string) {
  return {
    version: /export const VERSION = '([^']*)';/.exec(src)?.[1] ?? null,
    released: /export const RELEASED = '([^']*)';/.exec(src)?.[1] ?? null,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const kind = process.argv[2];
  if (!KINDS.includes(kind!)) {
    console.error('Usage: node scripts/bump-version.ts patch|minor|major\n  patch  fixes, wording, design, pages about the project\n  minor  something new that a job seeker would use\n  major  breaks saved data or links');
    process.exit(2);
  }
  const src = fs.readFileSync(FILE, 'utf8');
  const { version } = readVersion(src);
  const next = bump(version!, kind);
  const today = new Date().toISOString().slice(0, 10);
  fs.writeFileSync(FILE, rewrite(src, next, today));
  console.log(`${version} -> ${next} (${kind}), released ${today}`);
}
