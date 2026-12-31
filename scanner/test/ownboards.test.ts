// Whose job board is it (#237), and what a failed weekly check keeps (#247). No network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keepOwnBoards, isDirectory, namedLike, ownEntries } from '../src/ownboards.ts';
import { keepLastGood } from '../src/discover.ts';
import { readSeed, readJobBoards, readOverrides } from '../src/catalog.ts';
import type { BoardRef, SeedCompany } from '../src/types.ts';

const cargo = { id: 'cargo', name: 'Cargo', website: 'https://www.getcargo.ai/' };
const board = (key: string, via = 'linked_page') => { const [platform, token] = key.split(':'); return { platform, token, found_via: via }; };
const tokens = (r: { boards: BoardRef[] }) => r.boards.map((b) => b.token);

test('a page that links to many employers gives only the company its own board', () => {
  const r = keepOwnBoards(cargo, ['ashby:cargo', 'ashby:stripe', 'lever:plaid', 'greenhouse:gitlab'].map((k) => board(k)));
  assert.deepEqual(tokens(r), ['cargo']);
  assert.equal(r.held.length, 3);
});

test('a parent company\'s board under another name is kept, and so are hand-checked ones', () => {
  assert.deepEqual(tokens(keepOwnBoards({ id: 'gatsby', name: 'Gatsby' }, [board('greenhouse:netlify')])), ['netlify']);
  assert.deepEqual(tokens(keepOwnBoards(cargo, ['a:one', 'a:two', 'a:three'].map((k) => board(k, 'manual')))), ['one', 'two', 'three']);
});

test('a job system\'s own board is not the company\'s, except for that company', () => {
  assert.deepEqual(tokens(keepOwnBoards({ id: 'ocient', name: 'Ocient' }, [board('gem:gem'), board('gem:ocient-inc-')])), ['ocient-inc-']);
  assert.deepEqual(tokens(keepOwnBoards({ id: 'gem', name: 'Gem' }, [board('gem:gem')])), ['gem']);
});

test('names match by id, alias or domain, and Workday by its tenant', () => {
  assert.ok(namedLike(cargo, board('ashby:getcargo')));
  assert.ok(namedLike({ id: 'x', name: 'X Y', aliases: ['Payward'] }, board('ashby:Payward')));
  assert.ok(namedLike({ id: 'acme', name: 'Acme' }, board('workday:acme.wd5/Careers')));
  assert.equal(namedLike(cargo, board('ashby:stripe')), false);
});

test('directories are known, but one that is itself listed keeps its own site', () => {
  assert.equal(isDirectory('https://www.ycombinator.com/companies/cargo/jobs', cargo), true);
  assert.equal(isDirectory('https://notycombinator.com/', cargo), false);
  assert.equal(isDirectory('https://himalayas.app/careers', { id: 'himalayas', name: 'Himalayas', website: 'https://himalayas.app/' } as SeedCompany), false);
});

test('the list in the repository holds no board the rule or a correction would drop', () => {
  const list = readJobBoards();
  const own = ownEntries(readSeed(), list, readOverrides());
  assert.deepEqual(Object.keys(list).filter((id) => own[id] !== list[id]), []);
});

const co = { id: 'acme', name: 'Acme', website: 'https://acme.test' };
const prev = { checked_on: '2026-12-13', boards: [board('ashby:acme', 'careers_page')], careers_page: { url: 'https://acme.test/jobs' }, errors: [] };
const now = (extra: object) => ({ checked_on: '2026-12-20', boards: [], careers_page: null, errors: [], ...extra });

test('a site that could not be read keeps the board and page that worked', () => {
  const r = keepLastGood(co, prev, now({ errors: ['page https://acme.test/jobs: fetch failed'] }));
  assert.deepEqual(tokens(r), ['acme']);
  assert.deepEqual(r.careers_page, prev.careers_page);
  assert.equal(r.kept_from, '2026-12-13');
  // Still down a week later: the date is that of the check that worked.
  assert.equal(keepLastGood(co, r, now({ errors: ['page https://acme.test/jobs: HTTP 503'] })).kept_from, '2026-12-13');
});

test('a board that is gone is dropped the second time', () => {
  const once = keepLastGood(co, prev, now({ errors: ['ashby/acme: HTTP 404 from x'] }));
  assert.equal(once.boards[0].misses, 1);
  assert.deepEqual(keepLastGood(co, once, now({ errors: ['ashby/acme: HTTP 404 from x'] })).boards, []);
});

test('a check that read everything, a correction or a better board wins over the old entry', () => {
  assert.deepEqual(keepLastGood(co, prev, now({})).boards, []);
  const failed = now({ errors: ['page https://acme.test/jobs: HTTP 503'] });
  assert.deepEqual(keepLastGood(co, prev, failed, { remove: ['ashby:Acme'] }).boards, []);
  assert.deepEqual(tokens(keepLastGood(co, prev, { ...failed, boards: [board('lever:acme', 'jobs_url')] })), ['acme']);
  assert.equal(keepLastGood(co, prev, { ...failed, boards: [board('lever:acme', 'jobs_url')] }).boards[0].platform, 'lever');
});
