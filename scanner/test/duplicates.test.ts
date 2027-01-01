// One employer, one entry (#497): no two listed companies lead to the same careers page or job board, except the ones
// looked at below, and what people saved under an entry that was merged away is found under the one that stays.
import test from 'node:test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { currentCatalog } from '../src/catalog.ts';
import { boardKey } from '../src/ownboards.ts';
import { landedOn } from '../src/pageroles.ts';
import { boardEntry } from '../src/discover.ts';
import { MERGED_IDS, currentId, mergeMine, mergeTracker } from '../../web/merged.ts';
import type { JobRecord } from '../../web/types.ts';

/** Companies that share a careers page or board and stay apart, with the reason. Ids in order, joined by a space. */
const APART: Record<string, string> = {
  'atlassian trello': 'Trello is Atlassian’s',
  'optum unitedhealth-group': 'Optum is UnitedHealth Group’s',
  // Two names with two sites. The data shows only the shared page, not that they are one employer:
  'blhack-srl lhub-srl': 'both send applicants to underdogsgroup.it',
  'clevertech lumenalta': 'Clevertech’s careers link leads to Lumenalta’s',
  'docplanner gipo-ianiri-informatica': 'Gipo lists Docplanner’s careers page',
  'mailup teamsystem': 'MailUp’s careers page has TeamSystem’s board',
  'transperfect unbabel': 'Unbabel’s careers link leads to TransPerfect’s',
};

const { companies, jobBoards, excluded } = currentCatalog();
const listed = companies.filter((c) => !Object.hasOwn(excluded, c.id));

test('no employer is listed twice: same careers page or job board', () => {
  const by = new Map<string, Set<string>>(), add = (k: string, id: string) => { if (!by.has(k)) by.set(k, new Set()); by.get(k)!.add(id); };
  for (const c of listed) {
    const e = jobBoards[c.id], page = e?.careers_page?.final_url || e?.careers_page?.url;
    for (const b of e?.boards ?? []) add(boardKey(b), c.id);
    if (page) { const u = new URL(page); add(`${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}${u.search}`.toLowerCase(), c.id); }
  }
  const shared = [...by].filter(([, ids]) => ids.size > 1).map(([k, ids]) => [[...ids].sort().join(' '), k]);
  assert.deepEqual(shared.filter(([ids]) => !APART[ids]).map(([ids, k]) => `${ids}: ${k}`), [], 'merge them (RENAMED in scripts/build_companies.py), or say above why they stay apart');
  assert.deepEqual(Object.keys(APART).filter((k) => !shared.some(([ids]) => ids === k)), [], 'no longer shared: take it off the list');
});

test('a careers link leads to the employer, not to a hiring system’s front page or a sign-in', () => {
  for (const [url, to] of [
    ['https://careers.smartrecruiters.com/SeaplaneIOInc', 'https://jobs.smartrecruiters.com/'],
    ['https://www.amazon.jobs/', 'https://atoz.amazon/en-us/jobs/#origurl=https%3A%2F%2Fwww.amazon.jobs%2F'],
  ]) assert.equal(landedOn(url, to), null, to);
  for (const [url, to] of [
    ['https://messagebird.com/careers#jobs', 'https://bird.com/careers'],
    ['https://acme.com/jobs', 'https://jobs.lever.co/acme'],
    ['https://acme.com/jobs', 'https://acme.bamboohr.com/'],
    ['https://acme.com/jobs', 'https://acme.com/careers?from=https://acme.com/jobs'],
    ['https://acme.com/jobs', 'https://careers.acme.com/%zz'],
  ]) assert.equal(landedOn(url, to), to);
  const found = boardEntry({ name: 'A' }, { boards: [], guesses: [], errors: [], page: { url: 'https://jobs.smartrecruiters.com/A', finalUrl: 'https://jobs.smartrecruiters.com/' } }, '2027-01-01');
  assert.deepEqual(found.careers_page, { url: 'https://jobs.smartrecruiters.com/A', final_url: null }, 'the weekly re-check does not bring it back');
  const wrong = listed.filter((c) => { const p = jobBoards[c.id]?.careers_page; return p?.final_url && !landedOn(p.url, p.final_url); }).map((c) => c.id);
  assert.deepEqual(wrong, []);
});

test('what was merged: the newer evidence on the entry that stays, and the same ids in the app', () => {
  const { duplicates } = JSON.parse(fs.readFileSync(new URL('../../companies.json', import.meta.url), 'utf8')) as { duplicates: { id?: string; merged_ids?: string[] }[] };
  assert.deepEqual(Object.fromEntries(duplicates.flatMap((d) => (d.merged_ids ?? []).map((gone) => [gone, d.id]))), MERGED_IDS);
  const byId = new Map(companies.map((c) => [c.id, c]));
  for (const [gone, id] of Object.entries(MERGED_IDS)) {
    const c = byId.get(id)!;
    assert.ok(!byId.has(gone) && !Object.hasOwn(jobBoards, gone) && Object.hasOwn(jobBoards, id), gone);
    assert.equal(c.us_citizen_research?.status, 'Verified', id);
    assert.equal(c.worldwide_hiring!.evidence![0].source_type, 'owner_research', id);
    assert.ok(c.worldwide_hiring!.evidence!.length > 1, `${id} keeps the older source`);
  }
  assert.deepEqual(['cartodb', 'recharge-payments'].map((id) => jobBoards[id].boards!.map(boardKey)), [['pinpoint:carto'], ['ashby:recharge']], 'and the boards that work');
});

test('what you saved under the entry that is gone is under the one that stays', () => {
  const mine = { watch: { carto: true, acme: true }, notes: { carto: 'Ask Ana', cartodb: 'Maps', recharge: 'Shopify' } };
  mergeMine(mine);
  assert.deepEqual(mine, { watch: { cartodb: true, acme: true }, notes: { cartodb: 'Maps\nAsk Ana', 'recharge-payments': 'Shopify' } });
  mergeMine(mine);
  assert.equal(mine.notes.cartodb, 'Maps\nAsk Ana', 'once');
  const t = mergeTracker({ jobs: { a: { company: 'xapo-bank' } as JobRecord, b: { company: 'acme' } as JobRecord }, away: { 'xapo-bank': { at: '2027-01-01T00:00:00Z' } }, limits: {} });
  assert.deepEqual([t.jobs.a.company, t.jobs.b.company, Object.keys(t.away)], ['xapo', 'acme', ['xapo']]);
  assert.deepEqual([currentId('carto'), currentId('constructor')], ['cartodb', 'constructor']);
});
