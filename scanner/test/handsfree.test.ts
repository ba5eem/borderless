// Baby mode finds jobs and companies by what the lists say about themselves (#542), so that a class can be renamed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (f: string) => fs.readFileSync(new URL(`../../web/${f}`, import.meta.url), 'utf8');

test('Baby mode looks for no class of the page', () => {
  const src = read('handsfree.ts').replace(/\/\*[\s\S]*?\*\/|(?<![:'"])\/\/.*$/gm, '');
  const quoted = [...src.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)].map((m) => m[1]);
  assert.ok(quoted.includes('[data-job]'), 'the strings are read');
  assert.deepEqual(quoted.filter((q) => /(?:^|[\s,>])[a-z]*\.[a-z][\w-]*(?=$|[\s,.:[>])/.test(q) && !/\.ts$/.test(q)), []);
});

test('every list with jobs or companies says which is which', () => {
  for (const f of ['company-panel.ts', 'mobile.ts', 'mobile-matches.ts', 'matches.ts', 'opportunities.ts', 'newjobs.ts', 'applications.ts']) assert.match(read(f), /'data-job-title'/, f);
  for (const f of ['matrix.ts', 'mobile.ts', 'views.ts', 'watchlist.ts', 'season.ts']) assert.match(read(f), /'data-co-open'[\s\S]*?'data-co-name'/, f);
});
