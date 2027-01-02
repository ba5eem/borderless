#!/usr/bin/env node
// Builds the browser extension: extension/ -> dist/extension/, the folder a browser loads
// (chrome://extensions, Load unpacked). Each part becomes one file; nothing built is kept in the
// repository. The version is the app's (web/version.js).
//
//   node scripts/build-extension.ts                              for borderless.cyclebyte.dev
//   node scripts/build-extension.ts --site https://my.host       also for a Borderless of your own, with its port if it has one
//   node scripts/build-extension.ts --site http://localhost      … or one on this computer (any port)

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const root = path.join(import.meta.dirname, '..');
const need = createRequire(path.join(root, 'scanner', 'package.json'));
const PARTS = ['background', 'bridge', 'filler', 'popup'];

/** A site's address as a match pattern: its pages, at that port; without one, also at any other port where it runs on this computer (background.ts). Throws on anything that is not a plain http(s) origin. */
export function sitePattern(site: string): string {
  const u = new URL(site);
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || (u.pathname !== '/' && u.pathname !== '') || u.search || u.hash) throw new Error(`Not a site address: ${site}`);
  return `${u.protocol}//${u.host}/*`;
}

export async function buildExtension({ to = path.join(root, 'dist', 'extension'), sites = [] as string[] } = {}) {
  const { build } = need('esbuild') as typeof import('esbuild');
  const from = path.join(root, 'extension');
  fs.rmSync(to, { recursive: true, force: true });
  fs.mkdirSync(to, { recursive: true });
  await build({ entryPoints: PARTS.map((p) => path.join(from, 'src', `${p}.ts`)), outdir: to, bundle: true, format: 'iife', target: 'chrome116', charset: 'utf8', legalComments: 'none', logLevel: 'warning' });
  fs.copyFileSync(path.join(from, 'popup.html'), path.join(to, 'popup.html'));
  const manifest = JSON.parse(fs.readFileSync(path.join(from, 'manifest.json'), 'utf8'));
  const version = /VERSION = '([\d.]+)'/.exec(fs.readFileSync(path.join(root, 'web', 'version.js'), 'utf8'))?.[1];
  if (!version) throw new Error('web/version.js has no version');
  manifest.version = version;
  const bridge = manifest.content_scripts.find((c: { js: string[] }) => c.js.includes('bridge.js'));
  bridge.matches = [...new Set([...bridge.matches, ...sites.map(sitePattern)])];
  fs.writeFileSync(path.join(to, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return { to, manifest };
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const sites = process.argv.flatMap((a, i, all) => (a === '--site' && all[i + 1]) || []);
  const { to, manifest } = await buildExtension({ sites });
  console.log(`${path.relative(root, to)}: version ${manifest.version}, for ${manifest.content_scripts[0].matches.join(', ')}`);
}
