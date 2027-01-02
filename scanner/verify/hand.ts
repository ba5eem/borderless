#!/usr/bin/env node
// Turns proven checks into a change to data/verifications.json. Runs in the job without the Claude key,
// trusts nothing the other job wrote, and reads every page again itself.
//   node verify/hand.ts results.json <pr body file>
// Prints "ids=", "branch=" and "title=" when there is something to propose, and "dropped=" for the runs left out.

import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { readSeed, readJobBoards, repoFile } from '../src/catalog.ts';
import { itemAt } from '../src/sure.ts';
import { plain } from '../loop/fix.ts';
import { step } from '../../scripts/bump-version.ts';
import { live, proof, found } from './evidence.ts';
import type { RunRow, Signal } from '../loop/log.ts';
import type { Failure, Page, Source } from './evidence.ts';
import type { Verification } from '../src/catalog.ts';
import type { JobBoards, SeedCompany } from '../src/types.ts';
import type { Day } from '../../web/types.ts';

/** A signal whose quote was found again. */
export interface CheckedSignal extends Signal { label: string; on: Day }
/** What a proven check adds to data/verifications.json. */
export interface NewEntry extends Verification { quote: string; url: string; signals?: CheckedSignal[]; run: string }
export interface Rechecked { company: SeedCompany; signals: CheckedSignal[]; entry: NewEntry }

const FILE = repoFile('data', 'verifications.json');
const WORDS: Record<string, string> = { worldwide_confirmed: 'Hires worldwide', regional_only: 'Hires in some regions only', hybrid_or_onsite: 'Hybrid or in an office' };
const code = (s: unknown) => String(s).replace(/[`\r\n|<>]/g, ' ').trim();

/** Reads the cited pages again. → { entry, signals } or throws with the reason it is not proposed. */
export async function recheck(row: RunRow, { source = live, companies = readSeed(), boards = readJobBoards(), today = new Date().toISOString().slice(0, 10) }: { source?: Pick<Source, 'page'>; companies?: SeedCompany[]; boards?: JobBoards; today?: Day } = {}): Promise<Rechecked> {
  const company = companies.find((c) => c.id === row.company);
  if (!company) throw new Error('unknown company');
  const own = boards[company.id]?.boards ?? [], read = (u: unknown): Promise<Page | Failure> => source.page(String(u)).catch((err: Error) => ({ error: err.message }));
  const page = await read(row.url), verdict = row.verdict ?? '', quote = row.quote ?? '', p = proof({ company, boards: own, verdict, quote, page });
  if (!p.ok) throw new Error(p.why);
  // Facts about money and people: "verified" only when the company's own page says it in those words, else left out.
  const signals: CheckedSignal[] = [];
  for (const s of row.signals ?? []) {
    const at = s.url === row.url ? page : await read(s.url);
    if (found({ company, boards: own, quote: s.quote, page: at }).ok) signals.push({ kind: plain(s.kind), value: plain(s.value), label: 'verified', quote: s.quote, url: (at as Page).finalUrl, on: today });
  }
  return { company, signals, entry: { verdict, quote: quote.replace(/\s+/g, ' ').trim(), url: (page as Page).finalUrl, ...(row.verdict === 'regional_only' && row.regions?.length ? { regions: row.regions.map(plain).filter(Boolean) } : {}), on: today, ...(signals.length ? { signals } : {}), run: plain(row.id) } };
}

export function withEntries(text: string, entries: Record<string, Verification>): string {
  const d: { companies: Record<string, Verification> } = JSON.parse(text);
  Object.assign(d.companies, entries);
  d.companies = Object.fromEntries(Object.entries(d.companies).sort(([a], [b]) => a.localeCompare(b)));
  return JSON.stringify(d, null, 2) + '\n';
}

export const body = (list: (Rechecked & { row: RunRow })[]) => `What these companies say about where they hire, read from their own pages. Each quote was found again by plain code after Claude reported it.

| Company | Was | Now | Quote | Page |
|---|---|---|---|---|
${list.map(({ company, entry }) => `| ${plain(company.name)} | ${plain(company.worldwide_hiring?.status).replace(/_/g, ' ')} | **${WORDS[entry.verdict]}** | \`${code(entry.quote)}\` | \`${code(entry.url)}\` |`).join('\n')}
${list.some((x) => x.signals.length) ? `\n**Also stated by the company**\n\n${list.flatMap((x) => x.signals.map((s) => `- ${plain(x.company.name)}, ${s.kind}: ${s.value} (\`${code(s.quote)}\`)`)).join('\n')}\n` : ''}
**What Claude made of it** (its words, not checked)

${list.map(({ company, row }) => `- ${plain(company.name)}: ${plain(row.reason)}`).join('\n')}

Cost: $${list.reduce((s, x) => s + x.row.usd, 0).toFixed(3)}.

**For you:** open each page and read the quote in its place. Remove a line from \`data/verifications.json\` to leave that company as it was. Press *Approve workflows to run* for the usual checks, then merge or close. A merged check holds for 90 days.
`;

/** Writes the checks, and the version step they are with what it says on /changelog. */
export function write(list: Pick<Rechecked, 'company' | 'entry'>[]) {
  fs.writeFileSync(FILE, withEntries(fs.readFileSync(FILE, 'utf8'), Object.fromEntries(list.map((x) => [x.company.id, x.entry]))));
  const names = list.map((x) => plain(x.company.name));
  return step('patch', { title: 'Where companies hire, checked', items: [
    ['better', names.length === 1 ? `Where ${names[0]} hires was checked on its own pages.` : `Where these companies hire was checked on their own pages: ${names.join(', ')}.`],
  ] });
}

/** What the workflow reads: the runs that go into the draft, and the ready ones that did not hold, so that the log does not keep them as ready (#392). */
export function outputs(ready: Pick<RunRow, 'id'>[], list: Pick<Rechecked & { row: RunRow }, 'company' | 'row'>[]): string[] {
  const ids = list.map((x) => plain(x.row.id));
  return [
    `ids=${ids.join(' ')}`,
    `dropped=${ready.map((r) => plain(r.id)).filter((id) => !ids.includes(id)).join(' ')}`,
    `branch=verify/${itemAt(ids, 0).replace(/[^v0-9-]/g, '')}`,
    `title=Where ${list.length === 1 ? itemAt(list, 0).company.name.replace(/[^\p{L}\p{N} .&-]/gu, '') : `${list.length} companies`} hire${list.length === 1 ? 's' : ''}, checked on their own pages`,
  ];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const list: (Rechecked & { row: RunRow })[] = [];
  const ready = (JSON.parse(fs.readFileSync(itemAt(process.argv, 2), 'utf8')) as RunRow[]).filter((r) => r.kind === 'verify' && r.result === 'ready');
  for (const row of ready) {
    try { list.push({ row, ...(await recheck(row)) }); } catch (err) { console.error(`${row.company}: not proposed, ${(err as Error).message}`); }
  }
  if (list.length) {
    write(list);
    fs.writeFileSync(itemAt(process.argv, 3), body(list));
    console.log(outputs(ready, list).join('\n'));
  }
}
