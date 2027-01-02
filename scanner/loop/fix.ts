#!/usr/bin/env node
// Turns a proven run into a correction, and proves that the correction matters. It runs in the job without the
// Claude key, trusts nothing the other job wrote, and reads the boards again itself.
//   node loop/fix.ts results.json <pr body file> <runs.jsonl>
// Writes: the correction, a recording its test replays, the version bump and its changelog entry. Exits 0 with "branch=" on
// stdout when there is something to propose.

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { readSeed, readOverrides, repoFile } from '../src/catalog.ts';
import { PLATFORMS, fetchJobs } from '../src/ats/index.ts';
import { boardKey } from '../src/ownboards.ts';
import { itemAt } from '../src/sure.ts';
import { step } from '../../scripts/bump-version.ts';
import { parseLog } from './log.ts';
import { investigation, firstLook, proof, TOKEN } from './evidence.ts';
import type { RunRow } from './log.ts';
import type { Investigation, ReadBoard } from './evidence.ts';
import type { Day, StatusError } from '../../web/types.ts';
import type { BoardEntry, BoardOverride, BoardRef, SeedCompany } from '../src/types.ts';

/** Whether a board is really gone. Anything else (busy, refusing us, unreachable) says nothing about its address, and is not corrected. */
export const isGone = (err: StatusError | null) => err?.status === 404 || err?.status === 410;

/** One run of test/board-fixes.test.ts: its exit code and its line about the company. */
export interface TestRun { code: number | null; line: string; assertion: boolean }
/** A proven correction, with the test before and after it. */
export interface Proposal { company: SeedCompany; old: BoardRef; now: BoardRef; why: string; board: ReadBoard; before: TestRun; after: TestRun }

const scanner = path.join(import.meta.dirname, '..');
const split = (k: unknown): BoardRef => { const i = String(k).indexOf(':'); const b = { platform: String(k).slice(0, i), token: String(k).slice(i + 1) }; if (!Object.hasOwn(PLATFORMS, b.platform) || !TOKEN.test(b.token)) throw new Error('not a board'); return b; };

/** job_board_overrides.json with one line added at the top of its list; everything else stays byte for byte. */
export function withOverride(text: string, company: string, entry: BoardOverride): string {
  if (!/^[a-z0-9][a-z0-9-]{0,80}$/.test(company)) throw new Error('not a company id');
  if (Object.hasOwn(JSON.parse(text).companies, company)) throw new Error(`${company} already has a correction: that is for a person`);
  const at = '"companies": {\n';
  if (text.split(at).length !== 2) throw new Error('job_board_overrides.json has another shape than expected');
  const out = text.replace(at, () => `${at}    ${JSON.stringify(company)}: ${JSON.stringify(entry)},\n`);
  JSON.parse(out);
  return out;
}

/** data/job_boards.json with the dead board replaced by the new one, so that the list and the correction agree. */
export function withBoard(text: string, company: string, old: BoardRef, now: BoardRef, { note, total, today }: { note: string; total: number; today: Day }): string {
  const d: { companies: Record<string, BoardEntry> } = JSON.parse(text), e = Object.hasOwn(d.companies, company) ? d.companies[company] : null;
  if (JSON.stringify(d, null, 2) + '\n' !== text) throw new Error('job_boards.json has another format than expected');
  if (!e) return text;
  const rest = (e.boards ?? []).filter((b) => ![boardKey(old), boardKey(now)].includes(boardKey(b)));
  e.boards = [{ ...now, found_via: 'manual', evidence: note, open_jobs: total }, ...rest];
  e.unverified_guesses = (e.unverified_guesses ?? []).filter((g) => boardKey(g) !== boardKey(now));
  e.checked_on = today;
  return JSON.stringify(d, null, 2) + '\n';
}

/** What Claude wrote, made safe to show on GitHub: plain words only, no links, mentions or markup. */
export const plain = (s: unknown) => String(s ?? '').replace(/https?:\/\/\S+/g, '(link)').replace(/[^\p{L}\p{N} .,;:'"()?!%$€£&/+-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 500);

function runTest(company: string): TestRun {
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=tap', 'test/board-fixes.test.ts'], { cwd: scanner, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: process.env.HOME } });
  const line = r.stdout.split('\n').find((l) => l.includes(` - ${company}: `)) ?? '';
  return { code: r.status, line: line.trim(), assertion: r.stdout.includes('ERR_ASSERTION') };
}

export async function propose(row: RunRow, { today = new Date().toISOString().slice(0, 10), look = null, log = [] }: { today?: Day; look?: Investigation | null; log?: RunRow[] } = {}): Promise<Proposal> {
  const company = readSeed().find((c) => c.id === row.company);
  if (!company) throw new Error('unknown company');
  if (Object.hasOwn(readOverrides(), company.id)) throw new Error(`${company.id} already has a correction`);
  const old = split(row.board), now = split(row.found);
  const inv = look ?? investigation(company);
  if (!look) {
    const err = await fetchJobs(old.platform, old.token, { preview: true }).then(() => null, (e: StatusError) => e);
    if (!isGone(err)) throw new Error('the old board is not gone any more');
    await firstLook(inv);
    await inv.tryBoard(now.platform, now.token);
  }
  // The owner's word counts as proof, but only as the log has it, for this very board, and only if it lists roles.
  const yes = row.confirms && log.find((r) => r.id === row.confirms && r.owner === 'accepted' && r.verdict === 'moved' && r.company === row.company && r.board === row.board && r.found === row.found);
  const lists = inv.boards.some((b) => boardKey(b) === boardKey(now) && b.total > 0);
  const why = proof(inv, now.platform, now.token) ?? (yes && lists ? `the owner looked at the board and accepted run ${yes.id}` : null);
  if (!why) throw new Error('the proof does not hold on a second reading');
  const board = inv.boards.find((b) => boardKey(b) === boardKey(now));
  if (!board) throw new Error('the new board was not read');

  const recording = path.join(scanner, 'test', 'board-fixes', `${company.id}.json`), overrides = repoFile('data/job_board_overrides.json');
  if (fs.existsSync(recording)) throw new Error('there is already a recording for this company');
  fs.writeFileSync(recording, JSON.stringify({ company: company.id, old, error: row.error, new: now, titles: board.titles.slice(0, 5), total: board.total, recordedOn: today, run: row.id }, null, 1) + '\n');
  const before = runTest(company.id);
  if (before.code === 0 || !before.assertion || !before.line.startsWith('not ok')) throw new Error('the test does not fail without the correction');
  const note = `Moved from ${boardKey(old)}; ${why}; checked ${today} by the maintenance loop`, list = repoFile('data/job_boards.json');
  fs.writeFileSync(overrides, withOverride(fs.readFileSync(overrides, 'utf8'), company.id, { add: [{ ...now, note }], remove: [boardKey(old)] }));
  fs.writeFileSync(list, withBoard(fs.readFileSync(list, 'utf8'), company.id, old, now, { note, total: board.total, today }));
  const after = runTest(company.id);
  if (after.code !== 0 || !after.line.startsWith('ok')) throw new Error('the test does not pass with the correction');
  return { company, old, now, why, board, before, after };
}

const labelOf = (platform: string) => PLATFORMS[platform]?.label ?? platform;
/** The version step a merged correction is, with what it says on /changelog. */
export const release = (p: Pick<Proposal, 'company' | 'now'>) => step('patch', { title: 'A job board that moved', items: [
  ['fixed', `${plain(p.company.name)} moved its job board to ${labelOf(p.now.platform)}. Its roles are now read from there.`],
] });

export const body = (p: Proposal, row: RunRow) => `${p.company.name}'s job board stopped answering, and its roles are now on another one. This corrects the address.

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
  const row = (JSON.parse(fs.readFileSync(itemAt(process.argv, 2), 'utf8')) as RunRow[]).find((r) => r.kind === 'board' && r.result === 'ready');
  if (!row) { console.error('Nothing to propose.'); process.exit(0); }
  try {
    const p = await propose(row, { log: parseLog(fs.readFileSync(itemAt(process.argv, 4), 'utf8')) });
    release(p);
    fs.writeFileSync(itemAt(process.argv, 3), body(p, row));
    console.log(`branch=loop/${p.company.id}-${String(row.id).replace(/[^0-9-]/g, '')}`);
    console.log(`title=Job board: ${p.company.name.replace(/[^\p{L}\p{N} .&-]/gu, '')} moved to ${labelOf(p.now.platform)}`);
    console.log(`run_id=${String(row.id).replace(/[^0-9-]/g, '')}`);
  } catch (err) { console.error(`Not proposed: ${(err as Error).message}`); process.exit(3); }
  process.exit(0);
}
