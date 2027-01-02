#!/usr/bin/env node
// A pull request that changes the app must bump its version exactly one step from the base
// branch's: MAJOR when it breaks saved data or links, MINOR for something new that a
// job seeker would use, PATCH for everything else
// (docs/RELEASE.md). Run with the base commit: node .github/scripts/version-check.ts <base-sha>.
// Changes to tests, docs, CI or the iOS app (which has its own version) need no bump, nor does a tool that only
// development uses (devDependencies): servers run without them.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { bump, readVersion } from '../../scripts/bump-version.ts';

/** Paths that ship in the web app or the server: changing one is a release. */
export const APP = /^(web\/|scanner\/src\/|scanner\/db\/|scanner\/package(-lock)?\.json$|data\/|companies\.json$)/;

const PACKAGES = ['scanner/package.json', 'scanner/package-lock.json'];
/** What a server gets from scanner/package.json or its lockfile: everything but the tools for development and the names of the scripts. Pure. */
export function shipped(text: string): string {
  const { devDependencies: _dev, scripts: _scripts, packages, ...rest } = JSON.parse(text) as Record<string, unknown> & { packages?: Record<string, Record<string, unknown>> };
  const kept = Object.entries(packages ?? {}).filter(([, p]) => !p.dev).map(([name, { devDependencies: _, ...p }]) => [name, p]);
  return JSON.stringify([rest, kept]);
}

/** What is wrong with the bump, or null. Pure: base and head are web/version.js's text. */
export function problem(changed: string[], base: string, head: string) {
  const app = changed.filter((f) => APP.test(f));
  if (!app.length) return null;
  const was = readVersion(base), now = readVersion(head);
  if (!now.version || !now.released) return 'web/version.js has no VERSION or RELEASED';
  const { version, released } = was;
  if (!version || !released) return 'web/version.js had no VERSION or RELEASED before this pull request';
  const steps = ['patch', 'minor', 'major'].map((k) => [k, bump(version, k)]);
  if (now.version === version) {
    return `This pull request changes the app (${app.slice(0, 3).join(', ')}${app.length > 3 ? ', …' : ''}) but VERSION is still ${version}.\n`
      + `Run one of: ${steps.map(([k, v]) => `node scripts/bump-version.ts ${k} (${v})`).join('; ')}.`;
  }
  if (!steps.some(([, v]) => v === now.version)) {
    return `VERSION went from ${version} to ${now.version}; one step is ${steps.map(([k, v]) => `${v} (${k})`).join(', ')}.`;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(now.released) || now.released < released) return `RELEASED ${now.released} is not a date on or after ${released}.`;
  return null;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const baseSha = process.argv[2];
  if (!baseSha) { console.log('No base commit (not a pull request): nothing to check.'); process.exit(0); }
  const git = (...a: string[]) => execFileSync('git', a, { encoding: 'utf8' });
  const changed = git('diff', '--name-only', `${baseSha}...HEAD`).split('\n').filter(Boolean)
    .filter((f) => { if (!PACKAGES.includes(f)) return true; try { return shipped(git('show', `${baseSha}:${f}`)) !== shipped(fs.readFileSync(f, 'utf8')); } catch { return true; } });
  let base: string;
  try { base = git('show', `${baseSha}:web/version.js`); } catch { console.log('The base has no web/version.js: nothing to check.'); process.exit(0); }
  const p = problem(changed, base, fs.readFileSync('web/version.js', 'utf8'));
  if (p) { console.error(p); process.exit(1); }
  const { version } = readVersion(fs.readFileSync('web/version.js', 'utf8'));
  console.log(`Version ${version}: ok.`);
}
