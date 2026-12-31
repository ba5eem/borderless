#!/usr/bin/env node
// Turns a proven run into a correction, and proves that the correction matters. It runs in the job without the
// Claude key, trusts nothing the other job wrote, and reads the boards again itself.
//   node loop/fix.js results.json <pr body file> <runs.jsonl>
// Writes: the correction, a recording its test replays, and the version bump. Exits 0 with "branch=" on
// stdout when there is something to propose.

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { readSeed, readOverrides, repoFile } from '../src/catalog.js';
import { PLATFORMS, fetchJobs } from '../src/ats/index.js';
import { boardKey } from '../src/ownboards.js';
import { parseLog } from './log.js';
import { investigation, firstLook, proof, TOKEN } from './evidence.js';

const scanner = path.join(import.meta.dirname, '..');
const split = (k) => { const i = String(k).indexOf(':'); const b = { platform: String(k).slice(0, i), token: String(k).slice(i + 1) }; if (!Object.hasOwn(PLATFORMS, b.platform) || !TOKEN.test(b.token)) throw new Error('not a board'); return b; };

/** job_board_overrides.json with one line added at the top of its list; everything else stays byte for byte. */
export function withOverride(text, company, entry) {
  if (!/^[a-z0-9][a-z0-9-]{0,80}$/.test(company)) throw new Error('not a company id');
  if (Object.hasOwn(JSON.parse(text).companies, company)) throw new Error(`${company} already has a correction: that is for a person`);
  const at = '"companies": {\n';
  if (text.split(at).length !== 2) throw new Error('job_board_overrides.json has another shape than expected');
  const out = text.replace(at, () => `${at}    ${JSON.stringify(company)}: ${JSON.stringify(entry)},\n`);
  JSON.parse(out);
  return out;
}

/** What Claude wrote, made safe to show on GitHub: plain words only, no links, mentions or markup. */
export const plain = (s) => String(s ?? '').replace(/https?:\/\/\S+/g, '(link)').replace(/[^\p{L}\p{N} .,;:'"()?!%$€£&/+-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 500);

function runTest(company) {
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', 'test/board-fixes.test.js'], { cwd: scanner, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME } });
  const line = r.stdout.split('\n').find((l) => l.includes(` - ${company}: `)) ?? '';
  return { code: r.status, line: line.trim(), assertion: r.stdout.includes('ERR_ASSERTION') };
}

export async function propose(row, { today = new Date().toISOString().slice(0, 10), look = null, log = [] } = {}) {
  const company = readSeed().find((c) => c.id === row.company);
  if (!company) throw new Error('unknown company');
  if (Object.hasOwn(readOverrides(), company.id)) throw new Error(`${company.id} already has a correction`);
  const old = split(row.board), now = split(row.found);
  const inv = look ?? investigation(company);
  if (!look) {
    const err = await fetchJobs(old.platform, old.token, { preview: true }).then(() => null, (e) => e);
    if (!(err?.status === 404 || err?.status === 410)) throw new Error('the old board is not gone any more');
    await firstLook(inv);
    await inv.tryBoard(now.platform, now.token);
  }
  // The owner's word counts as proof, but only as the log has it, for this very board, and only if it lists roles.
  const yes = row.confirms && log.find((r) => r.id === row.confirms && r.owner === 'accepted' && r.verdict === 'moved' && r.company === row.company && r.board === row.board && r.found === row.found);
  const lists = inv.boards.some((b) => boardKey(b) === boardKey(now) && b.total > 0);
  const why = proof(inv, now.platform, now.token) ?? (yes && lists ? `the owner looked at the board and accepted run ${yes.id}` : null);
  if (!why) throw new Error('the proof does not hold on a second reading');
  const board = inv.boards.find((b) => boardKey(b) === boardKey(now));

  const recording = path.join(scanner, 'test', 'board-fixes', `${company.id}.json`), overrides = repoFile('data/job_board_overrides.json');
  if (fs.existsSync(recording)) throw new Error('there is already a recording for this company');
  fs.writeFileSync(recording, JSON.stringify({ company: company.id, old, error: row.error, new: now, titles: board.titles.slice(0, 5), total: board.total, recordedOn: today, run: row.id }, null, 1) + '\n');
  const before = runTest(company.id);
  if (before.code === 0 || !before.assertion || !before.line.startsWith('not ok')) throw new Error('the test does not fail without the correction');
  fs.writeFileSync(overrides, withOverride(fs.readFileSync(overrides, 'utf8'), company.id, { add: [{ ...now, note: `Moved from ${boardKey(old)}; ${why}; checked ${today} by the maintenance loop` }], remove: [boardKey(old)] }));
  const after = runTest(company.id);
  if (after.code !== 0 || !after.line.startsWith('ok')) throw new Error('the test does not pass with the correction');
  return { company, old, now, why, board, before, after };
}

export const body = (p, row) => `${p.company.name}'s job board stopped answering, and its roles are now on another one. This corrects the address.

| | |
|---|---|
| Before | \`${boardKey(p.old)}\`: ${plain(row.error)} |
| After | \`${boardKey(p.now)}\`: ${p.board.total} open roles |
| Proof | ${plain(p.why)} |
| Run | \`${row.id}\`, started by: ${plain(row.trigger)}, ${row.model ? `\`${plain(row.model)}\`` : 'no Claude call'}, $${row.usd.toFixed(3)} |

**The same test, before and after the correction**

\`\`\`
before  ${p.before.line}
after   ${p.after.line}
\`\`\`

The whole scanner suite passed as well before this was opened.

**What Claude made of it** (its words, not checked): ${plain(row.reason)}

**For you:** open the new board and check that it is this company. Press *Approve workflows to run* for the usual checks, then merge, change or close it. Which one you do is written in the run log. After the next deploy, the board is read from the next weekly re-check, or at once with *Re-check* in the owner's view.
`;

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const row = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).find((r) => r.kind === 'board' && r.result === 'ready');
  if (!row) { console.error('Nothing to propose.'); process.exit(0); }
  try {
    const p = await propose(row, { log: parseLog(fs.readFileSync(process.argv[4], 'utf8')) });
    execFileSync(process.execPath, [repoFile('scripts/bump-version.mjs'), 'patch'], { cwd: path.join(scanner, '..'), stdio: ['ignore', 'ignore', 'inherit'] });
    fs.writeFileSync(process.argv[3], body(p, row));
    console.log(`branch=loop/${p.company.id}-${String(row.id).replace(/[^0-9-]/g, '')}`);
    console.log(`title=Job board: ${p.company.name.replace(/[^\p{L}\p{N} .&-]/gu, '')} moved to ${PLATFORMS[p.now.platform].label}`);
    console.log(`run_id=${String(row.id).replace(/[^0-9-]/g, '')}`);
  } catch (err) { console.error(`Not proposed: ${err.message}`); process.exit(3); }
  process.exit(0);
}
