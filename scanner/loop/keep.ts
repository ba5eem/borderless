#!/usr/bin/env node
// Keeps the log. All of it works on a checkout of the branch `loop-log`.
//   node loop/keep.ts add <dir> <results.json> [--pr <run id> <number>] [--stopped <run id> <why>]
//   node loop/keep.ts owner <dir> accepted|changed|rejected <run id | pr:number> [note]
//   node loop/keep.ts comment <dir> <text>      the owner's "/loop accept <run id>" and so on
//   node loop/keep.ts report <results.json>     what a start did, for the switch issue

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseLog, printLog, summary } from './log.ts';
import { plain } from './fix.ts';
import { itemAt } from '../src/sure.ts';
import type { OwnerAnswer, RunRow } from './log.ts';

/** The owner's answer on a run; `id` is a run's id or "pr:<number>". */
export interface Answer { what: OwnerAnswer; id: string; note?: string }

const WORDS: Record<string, OwnerAnswer> = { accept: 'accepted', change: 'changed', reject: 'rejected' };

/** "/loop reject 202612310300-2 it is another company" -> { what, id, note }, or null. */
export function command(text: unknown): Answer | null {
  const m = /^\/loop\s+(accept|change|reject)\s+(\d{12}-\d{1,3})(?:\s+([\s\S]*))?$/.exec(String(text ?? '').trim());
  if (!m) return null;
  const word = itemAt(m, 1), what = WORDS[word], note = plain(m[3]);
  return !what || (word !== 'accept' && !note) ? null : { what, id: itemAt(m, 2), note };
}

/** Writes the owner's answer on a run. The last answer counts. */
export function answer(rows: RunRow[], { what, id, note = '' }: Answer): RunRow[] {
  // One draft of the verification loop holds several checks; the answer is on all of them.
  const hits = rows.filter((r) => (id.startsWith('pr:') ? r.pr === Number(id.slice(3)) : r.kind === 'board' && r.id === id));
  if (!hits.length) throw new Error(`no run ${id}`);
  for (const hit of hits) Object.assign(hit, { owner: what, note, ownerAt: new Date().toISOString() });
  return rows;
}

export function report(rows: RunRow[]): string {
  if (!rows.length) return '';
  const lines = rows.map((r) => r.kind === 'eval'
    ? `| \`${r.id}\` | eval: ${plain(r.company)} | **${r.result}** | $${r.usd.toFixed(3)} | ${plain(r.tries?.join('; ') ?? 'not recorded')} |`
    : `| \`${r.id}\` | ${plain(r.company)} | **${plain(r.verdict)}**${r.confirms ? ` (you accepted \`${plain(r.confirms)}\`)` : ''}${r.found ? ` ${plain(r.found)}` : ''} | $${r.usd.toFixed(3)} | ${r.proof ? `Proof: ${plain(r.proof)}. ` : ''}${plain(r.reason)} |`);
  const boards = rows.some((r) => r.kind === 'board');
  return [`| Run | What | Result | Cost | Why |`, '|---|---|---|---|---|', ...lines, '',
    ...(boards ? ['`/loop accept` on a moved board also says: I opened it, and it is this company. The loop may then open its draft.', '', 'Right or wrong? Answer with `/loop accept <run>`, `/loop change <run> <what was off>` or `/loop reject <run> <why>`.'] : [])].join('\n');
}

function main([what, dir, ...a]: string[]) {
  if (!dir) throw new Error('add, owner, comment or report, and the folder of the log');
  if (what === 'report') return console.log(report(JSON.parse(fs.readFileSync(dir, 'utf8'))));
  const file = path.join(dir, 'runs.jsonl');
  let rows = fs.existsSync(file) ? parseLog(fs.readFileSync(file, 'utf8')) : [];
  if (what === 'add') {
    const have = new Set(rows.map((r) => r.id));
    for (const { recorded, ...r } of JSON.parse(fs.readFileSync(itemAt(a, 0), 'utf8')) as RunRow[]) if (!have.has(r.id)) rows.push({ ...r, owner: null, pr: null }); // only the owner's own answer sets these
    const i = a.indexOf('--pr'), j = a.indexOf('--stopped');
    const at = (ids: string) => rows.filter((r) => String(ids).split(' ').includes(r.id));
    if (i > 0) for (const r of at(itemAt(a, i + 1))) Object.assign(r, { pr: Number(a[i + 2]), result: 'draft' });
    if (j > 0) for (const r of at(itemAt(a, j + 1))) Object.assign(r, { result: 'not proposed', why: plain(a[j + 2]) });
  } else if (what === 'owner') rows = answer(rows, { what: a[0] as OwnerAnswer, id: itemAt(a, 1), note: plain(a.slice(2).join(' ')) });
  else if (what === 'comment') {
    const c = command(a.join(' '));
    if (!c) throw new Error('Not understood. "/loop change" and "/loop reject" need a reason.');
    rows = answer(rows, c);
  } else throw new Error('add, owner, comment or report');
  fs.writeFileSync(file, printLog(rows));
  fs.writeFileSync(path.join(dir, 'README.md'), summary(rows));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
