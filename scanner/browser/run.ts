// Runs the browser journeys (npm run test:browser): all files in journeys/, or those you name, several at the same time.
//
//   node browser/run.ts                                   all of them
//   node browser/run.ts chat data                         browser/journeys/chat.ts and data.ts
//   node browser/run.ts --test-name-pattern='#418' chat   anything that starts with - goes to node --test
//
// Each file has a process, a throwaway database, a server and a browser to itself (journey.ts), so none sees what
// another did. The web app is the same for all and is only read: it is built once, here. How many files run at once is
// JOURNEY_JOBS, or else 3: with more on four cores a page waits for its turn and the journeys for the page.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildWeb } from '../../scripts/build-web.ts';

const dir = path.join(import.meta.dirname, 'journeys'), all = fs.readdirSync(dir).filter((f) => f.endsWith('.ts')).map((f) => f.slice(0, -3));
const args = process.argv.slice(2), named = args.filter((a) => !a.startsWith('-')).map((a) => path.basename(a, '.ts')), unknown = named.filter((n) => !all.includes(n));
if (unknown.length) { console.error(`No journeys by the name ${unknown.join(', ')}. There are: ${all.join(', ')}`); process.exit(1); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-web-')), web = path.join(tmp, 'web');
try {
  if (process.env.DATABASE_URL) await buildWeb({ to: web }); // without a database every journey is skipped
  const files = (named.length ? named : all).map((n) => path.join(dir, `${n}.ts`));
  const { status } = spawnSync(process.execPath, ['--test', `--test-concurrency=${process.env.JOURNEY_JOBS || 3}`, ...args.filter((a) => a.startsWith('-')), ...files], { stdio: 'inherit', env: { ...process.env, JOURNEY_WEB: web } });
  process.exitCode = status ?? 1;
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
