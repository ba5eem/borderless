// The company panel: one line for each section, tips for a hiring system, and a project to show
// (web/fold.ts, web/ats-tips.ts, web/project.ts, web/layout.ts: #436 to #443).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activityKey, newsKey, profileKey, rolesTitle, signalsKey } from '../../web/fold.ts';
import { tipsFor, tipsText } from '../../web/ats-tips.ts';
import { MIN_CLOSED, openFor, projectBrief, projectKey, roleToAim } from '../../web/project.ts';
import { cleanLayout } from '../../web/layout.ts';
import type { CompanyDetail, DetailPosting } from '../../web/types.ts';
import type { PrepCompany } from '../../web/prepare.ts';

test('how many roles are open, and what is not known is said so', () => {
  assert.equal(rolesTitle(5, 5), '5 open roles');
  assert.equal(rolesTitle(1, 1), '1 open role');
  assert.equal(rolesTitle(5, 54), '5 of 54 open roles');
  assert.equal(rolesTitle(null, 1200), '1,200 open roles');
  assert.equal(rolesTitle(0, null), 'Open roles · number not known');
});

test('the one line of each section', () => {
  assert.equal(activityKey({ new30: 3, closed30: null }), '3 new and ? closed in 30 days');
  assert.equal(signalsKey({ tracked: 'page' }, null), 'No job board, so no history');
  assert.equal(signalsKey({ tracked: 'board' }, { observed: 7, active: 6 }), 'Opened roles in 6 of 7 months read');
  assert.equal(newsKey(null, 'Reading…'), 'Reading…');
  assert.equal(newsKey({ news: [] }, ''), 'Nothing found');
  assert.equal(profileKey({ size: '', tech: [], overlap: [] }, undefined, true), 'Nothing collected yet');
});

test('tips: every one has its source and day, and a system without its own says so', () => {
  for (const key of ['workable', 'greenhouse', 'ashby', 'workday', 'lever', 'constructor']) {
    const s = tipsFor({ key, name: 'X' });
    assert.ok(s.tips.length >= 3, key);
    for (const t of s.tips) { assert.match(t.source.url, /^https:\/\/[a-z]+\.(?:workable|greenhouse|ashbyhq|workday)\.(?:com|io)\//); assert.match(t.source.checked, /^\d{4}-\d\d-\d\d$/); }
    assert.equal(s.general, ['lever', 'constructor'].includes(key), key);
  }
  const text = tipsText([tipsFor({ key: 'lever', name: 'Lever' })]);
  assert.match(text, /through Lever\. General tips/);
  assert.match(text, /do not add a skill, number, title or employer that is not there/);
});

const job = (x: Partial<DetailPosting>) => ({ id: 1, title: 'Support Engineer', url: 'https://jobs.example.test/1', state: 'open', posted: null, firstSeen: '2026-12-01', closedOn: null, cats: [], ...x }) as unknown as DetailPosting;
const closed = (n: number, days: number) => Array.from({ length: n }, () => job({ posted: '2026-11-01', closedOn: new Date(Date.parse('2026-11-01') + days * 864e5).toISOString().slice(0, 10) as DetailPosting['closedOn'] }));
const co = { id: 'acme', name: 'Acme', tech: ['React'], cats: {} } as unknown as PrepCompany;
const brief = (open: DetailPosting[], gone: DetailPosting[]) => projectBrief(co, { open, closed: gone } as unknown as CompanyDetail, null, '2027-01-01');

test('how long roles stay open is said only from enough of them', () => {
  assert.equal(openFor(closed(MIN_CLOSED - 1, 20)), null);
  assert.deepEqual(openFor(closed(MIN_CLOSED, 20)), { days: 20, of: MIN_CLOSED });
});

test('a project fits the days that are left, and a guess is called one', () => {
  const guess = brief([job({ posted: '2026-12-30' })], []);
  assert.equal(guess.days, 14);
  assert.match(guess.timing, /^Posted 2 days ago\. Too few .* is a guess/);
  const known = brief([job({ posted: '2026-12-22' })], closed(6, 20));
  assert.equal(known.days, 10);
  assert.match(known.timing, /The 6 roles they took down .* about 20 days, so plan for 10\./);
  const late = brief([job({ posted: '2026-12-01' })], closed(6, 20));
  assert.equal(late.days, 3);
  assert.match(late.timing, /may close any day: apply now/);
  assert.match(brief([job({})], []).timing, /^First seen 31 days ago/);
  const none = brief([], []);
  assert.equal(none.role, null);
  assert.match(projectKey(none, co), /before a role opens/);
  for (const b of [guess, known, late]) assert.equal(b.steps.at(-1)!.days.match(/\d+$/)![0], String(b.days), 'the plan ends on the last day');
});

test('the role it is for is of a kind you look for, and the newest of those', () => {
  const a = job({ id: 1, posted: '2026-12-30', cats: ['sales'] }), b = job({ id: 2, posted: '2026-12-10', cats: ['swe'] }), c = job({ id: 3, posted: '2026-12-20', cats: ['swe'] });
  assert.equal(roleToAim([a, b, c], { categories: ['swe'] })!.id, 3);
  assert.equal(roleToAim([b, a, c], null)!.id, 1);
  assert.equal(roleToAim([], null), null);
});

test('a layout saved before the roles came first gets the new order, and one you made yourself stays', () => {
  const old = ['profile', 'activity', 'roles', 'news', 'signals', 'prepare', 'evidence'];
  assert.deepEqual(cleanLayout({ order: { aside: old } }).order.aside.slice(0, 3), ['roles', 'effort', 'project']);
  const own = ['news', ...old.filter((x) => x !== 'news')];
  assert.deepEqual(cleanLayout({ order: { aside: own } }).order.aside, [...own, 'effort', 'project', 'note']);
  assert.equal(cleanLayout({ order: { aside: own }, hidden: { evidence: true } }).hidden.note, true, 'the note was part of Evidence');
});
