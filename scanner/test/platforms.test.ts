// Which hiring system an employer uses, and where you met it before (#330).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { identify, sharedBefore, sharedText, systemOf } from '../../web/platforms.ts';
import { systems } from '../../web/platforms-ui.ts';
import { RESEARCH, VENDORS } from '../../web/platforms-data.ts';
import type { PlatformCompany } from '../../web/platforms.ts';
import { company, part } from './make.ts';
import type { Company, JobRecord } from '../../web/types.ts';

const board = (platform: string, status = 'ok') => ({ platform, token: 'acme', status, errors: 0, checkedAt: '2027-01-01T05:00:00Z' });
const co = (id: string, x: Partial<PlatformCompany> = {}): PlatformCompany => ({ id, name: id[0].toUpperCase() + id.slice(1), boards: [], careers: null, page: null, ...x });

test('each identification says how sure it is and where it comes from', () => {
  const [a] = identify(co('a', { boards: [board('greenhouse')] }));
  assert.deepEqual([a.key, a.name, a.confidence, a.checkedAt], ['greenhouse', 'Greenhouse', 'confirmed', '2027-01-01T05:00:00Z']);
  assert.match(a.source, /job board/);
  // A board that does not answer may have moved.
  assert.equal(identify(co('b', { boards: [board('lever', 'error')] }))[0].confidence, 'likely');
  const [c] = identify(co('c', { careers: 'https://acme.wd5.myworkdayjobs.com/en-US/jobs' }));
  assert.deepEqual([c.key, c.confidence], ['workday', 'likely']);
  assert.match(c.source, /careers link/);
  assert.deepEqual(identify(co('d', { careers: 'https://acme.test/careers' })), [], 'unknown stays unknown');
});

test('a role’s system: its own board, else its link, else the employer’s', () => {
  const gh = co('a', { boards: [board('greenhouse')] });
  assert.equal(systemOf({ platform: 'lever', url: null }, gh), 'lever');
  assert.equal(systemOf({ url: 'https://jobs.ashbyhq.com/x/1' }, null), 'ashby');
  assert.equal(systemOf({ url: 'https://x.test/1' }, gh), 'greenhouse');
  assert.equal(systemOf({ url: 'https://x.test/1' }, co('b', { boards: [board('greenhouse'), board('lever')] })), null, 'two systems: not known which');
  assert.equal(systemOf({ platform: 'hiringcafe', url: 'https://x.test/1' }, null), null, 'a search site is not a hiring system');
});

test('an earlier application on the same system is named; the same employer, roles only opened and other systems are not', () => {
  const cos = [co('a', { boards: [board('greenhouse')] }), co('b', { boards: [board('greenhouse')] }), co('l', { boards: [board('lever')] })];
  const byId = (id: string) => cos.find((c) => c.id === id);
  const jobs = part<Record<string, JobRecord>>({
    1: { key: '1', company: 'a', companyName: 'A', platform: 'greenhouse', appliedAt: '2026-12-20T10:00:00Z' },
    2: { key: '2', company: 'b', companyName: 'B', platform: 'greenhouse', appliedAt: '2026-12-21T10:00:00Z' },
    3: { key: '3', company: 'l', companyName: 'L', platform: 'lever', appliedAt: '2026-12-22T10:00:00Z' },
    4: { key: '4', companyName: 'Typed In', source: 'you', url: 'https://boards.greenhouse.io/typed/jobs/1', appliedAt: 'unknown' },
    5: { key: '5', companyName: 'Only Opened', url: 'https://boards.greenhouse.io/o/jobs/1', opened: '2026-12-22T10:00:00Z' },
    6: { key: '6', companyName: ' b ', source: 'you', url: 'https://boards.greenhouse.io/b/jobs/1', appliedAt: '2026-12-23T10:00:00Z' },
  });
  const s = sharedBefore(cos[1], jobs, byId);
  assert.deepEqual(s.map((x) => [x.key, x.companies.map((c) => c.name)]), [['greenhouse', ['A', 'Typed In']]]);
  assert.deepEqual(sharedBefore(cos[2], jobs, byId), []);
  // A posting on one of two boards counts only for that one.
  const two = co('t', { boards: [board('greenhouse'), board('lever')] });
  assert.deepEqual(sharedBefore(two, jobs, byId).map((x) => x.key), ['greenhouse', 'lever']);
  assert.deepEqual(sharedBefore(two, jobs, byId, 'lever').map((x) => x.key), ['lever']);
});

test('the note names the employer and never says that anything is shared', () => {
  const t = sharedText({ key: 'greenhouse', name: 'Greenhouse', confidence: 'confirmed', companies: [{ name: 'Company A', id: 'a' }, { name: 'B', id: 'b' }, { name: 'C', id: 'c' }, { name: 'D', id: 'd' }] });
  assert.equal(t, 'You previously applied to Company A, B and 2 others, which also use Greenhouse.');
  assert.equal(sharedText({ key: 'lever', name: 'Lever', confidence: 'likely', companies: [{ name: 'Company A', id: 'a' }] }), 'You previously applied to Company A, which also uses Lever. This employer seems to use it too.');
});

test('what is known about each vendor has a source and the day it was read', () => {
  const keys = new Set(VENDORS.map((v) => v.key));
  assert.equal(keys.size, VENDORS.length);
  for (const k of ['greenhouse', 'workday', 'ashby', 'lever']) assert.ok(keys.has(k), k);
  assert.deepEqual([...new Set(VENDORS.map((v) => v.type))].sort(), ['ats', 'screening']);
  for (const v of VENDORS) {
    assert.ok(v.name && v.says, v.key);
    if (v.finding === 'not-checked') assert.equal(v.sources.length, 0, v.key); else assert.ok(v.sources.length, v.key);
  }
  for (const s of [...VENDORS, ...RESEARCH].flatMap((v) => v.sources)) { assert.match(s.url, /^https:\/\//); assert.match(s.checked, /^\d{4}-\d\d-\d\d$/); assert.ok(s.label); }
});

test('the list of systems counts employers, puts yours first and says how many are not known', () => {
  const cos = [co('a', { boards: [board('greenhouse')] }), co('b', { careers: 'https://boards.greenhouse.io/b' }), co('l', { boards: [board('lever')] }), co('x')];
  const { list, unknown } = systems(cos.map((c) => company(c as Partial<Company>)), { 1: part({ key: '1', company: 'l', appliedAt: 'unknown' }) });
  assert.deepEqual(list.map((s) => [s.name, s.rows.length, s.confirmed, s.applied]), [['Lever', 1, 1, ['L']], ['Greenhouse', 2, 1, []]]);
  assert.equal(unknown, 1);
});
