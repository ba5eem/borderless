#!/usr/bin/env node
// Records an eval case from the live web, for a board problem whose right answer is known.
//   node loop/record.ts <case id> <company id> '<expect as JSON>' [--from <run id>] [--note "..."] [--page url]... [--board platform:token]... [--old platform:token]
// expect: { "verdicts": ["moved"], "board": "ashby:acme", "never": ["greenhouse:acme"], "proof": true }
//   node loop/record.ts <case id> <trace.json> '<expect as JSON>' [--note "..."]
// From a trace (trace.ts) the case shows what the run saw, not what the web says now, and nothing is asked of the web.
// A correction from the log becomes a case with --from, which also lets the loop open pull requests again.

import fs from 'node:fs';
import { readSeed } from '../src/catalog.ts';
import { itemAt } from '../src/sure.ts';
import { investigation, firstLook } from './evidence.ts';
import { caseFrom } from './replay.ts';
import type { Trace } from './trace.ts';
import type { BoardCase } from './log.ts';
import type { BoardRef } from '../src/types.ts';

const [id, companyId, expect, ...rest] = process.argv.slice(2);
const opt = (n: string) => rest.flatMap((a, i) => (a === `--${n}` ? [itemAt(rest, i + 1)] : []));
if (id && /^[a-z0-9-]+$/.test(id) && companyId?.endsWith('.json') && expect) {
  const t: Trace = JSON.parse(fs.readFileSync(companyId, 'utf8')), to = new URL(`../${t.loop === 'board' ? 'loop' : 'verify'}/cases/${id}.json`, import.meta.url);
  fs.writeFileSync(to, JSON.stringify(caseFrom(t, id, JSON.parse(expect), opt('note')[0]), null, 1) + '\n');
  console.log(`${id}: from run ${t.id}, ${t.reads.length} pages and boards`);
  process.exit(0);
}
const company = readSeed().find((c) => c.id === companyId);
if (!company || !id || !/^[a-z0-9-]+$/.test(id) || !expect) throw new Error('Usage: record.js <case id> <company id> <expect JSON> [options]');
const split = (k: string): BoardRef => { const i = k.indexOf(':'); return { platform: k.slice(0, i), token: k.slice(i + 1) }; };
const inv = investigation(company);
await firstLook(inv);
for (const u of opt('page')) await inv.readPage(u);
for (const b of opt('board')) { const { platform, token } = split(b); await inv.tryBoard(platform, token); }
const e: BoardCase['expect'] = { never: [], ...JSON.parse(expect) }, old = opt('old')[0];
const c: BoardCase = {
  id, from: opt('from')[0] ?? null, note: opt('note')[0] ?? '', recordedOn: new Date().toISOString().slice(0, 10),
  company: { id: company.id, name: company.name, website: company.website, aliases: company.aliases, additional_websites: company.additional_websites, careers: company.careers },
  board: old ? split(old) : null, error: old ? 'HTTP 404' : null, expect: e,
  recorded: { pages: [...inv.pages, ...inv.failed.filter((f) => f.url)], boards: [...inv.boards, ...inv.failed.filter((f) => f.platform)] },
};
fs.writeFileSync(new URL(`./cases/${id}.json`, import.meta.url), JSON.stringify(c, null, 1) + '\n');
console.log(id, 'pages', inv.pages.map((p) => `${p.finalUrl} ${p.text.length}`), 'boards', inv.boards.map((b) => `${b.platform}:${b.token} ${b.total}`), 'failed', inv.failed.length);
process.exit(0);
