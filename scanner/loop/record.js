#!/usr/bin/env node
// Records an eval case from the live web, for a board problem whose right answer is known.
//   node loop/record.js <case id> <company id> '<expect as JSON>' [--from <run id>] [--note "..."] [--page url]... [--board platform:token]... [--old platform:token]
// expect: { "verdicts": ["moved"], "board": "ashby:acme", "never": ["greenhouse:acme"], "proof": true }
// A correction from the log becomes a case with --from, which also lets the loop open pull requests again.

import fs from 'node:fs';
import { readSeed } from '../src/catalog.js';
import { investigation, firstLook } from './evidence.js';

const [id, companyId, expect, ...rest] = process.argv.slice(2);
const opt = (n) => rest.flatMap((a, i) => (a === `--${n}` ? [rest[i + 1]] : []));
const company = readSeed().find((c) => c.id === companyId);
if (!company || !/^[a-z0-9-]+$/.test(id ?? '')) throw new Error('Usage: record.js <case id> <company id> <expect JSON> [options]');
const split = (k) => { const i = k.indexOf(':'); return { platform: k.slice(0, i), token: k.slice(i + 1) }; };
const inv = investigation(company);
await firstLook(inv);
for (const u of opt('page')) await inv.readPage(u);
for (const b of opt('board')) { const { platform, token } = split(b); await inv.tryBoard(platform, token); }
const e = { never: [], ...JSON.parse(expect) }, old = opt('old')[0];
const c = {
  id, from: opt('from')[0] ?? null, note: opt('note')[0] ?? '', recordedOn: new Date().toISOString().slice(0, 10),
  company: { id: company.id, name: company.name, website: company.website, aliases: company.aliases, additional_websites: company.additional_websites, careers: company.careers },
  board: old ? split(old) : null, error: old ? 'HTTP 404' : null, expect: e,
  recorded: { pages: [...inv.pages, ...inv.failed.filter((f) => f.url)], boards: [...inv.boards, ...inv.failed.filter((f) => f.platform)] },
};
fs.writeFileSync(new URL(`./cases/${id}.json`, import.meta.url), JSON.stringify(c, null, 1) + '\n');
console.log(id, 'pages', inv.pages.map((p) => `${p.finalUrl} ${p.text.length}`), 'boards', inv.boards.map((b) => `${b.platform}:${b.token} ${b.total}`), 'failed', inv.failed.length);
process.exit(0);
