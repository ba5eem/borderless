// Company intelligence: dated evidence and role reach (#143), the Watchlist digest (#153),
// Compare links (#159), hiring consistency and coverage (#160) and recurring skills (#161).
// The database part needs DATABASE_URL (a throwaway database is made and dropped).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { connect, migrate, tx } from '../src/db.ts';
import { syncCatalog } from '../src/sync.ts';
import { applyBoardScan, recordRead } from '../src/scan.ts';
import { pulseCache, companyDetail, newPostings } from '../src/api.ts';
import { companyHistory, monthCounts, dayStates } from '../src/intel.ts';
import type { BoardPosting, Pool } from '../src/types.ts';
import type { CompanyDetail, CompanyHistory, PulseCompany } from '../../web/types.ts';
import { companyEvidence, roleReach, evidenceShort, type ReachJob } from '../../web/evidence.ts';
import { skillsIn, titleKey } from '../../web/skillwords.ts';
import { aggregate, MIN_SAMPLE } from '../../web/skills.ts';
import { changesFor, unread, policySnap } from '../../web/watchlist.ts';
import { consistency, monthText } from '../../web/trends.ts';
import { linkIds, shareUrl } from '../../web/compare-pick.ts';

// ---------- evidence and reach (#143) ----------
const worldwide = { id: 'acme', status: 'source_verified_worldwide', conf: 'low', updated: '2022-10-10', ev: 'https://example.test/acme', src: 'Remote In Tech', quote: 'Worldwide', flags: [] };

test('weak evidence says why in words, with no likelihood number', () => {
  const stale = companyEvidence(worldwide, '2026-12-17');
  assert.equal(stale.age, 'stale');
  assert.ok(stale.notes.some((n) => /^Stale:/.test(n)));
  assert.ok(stale.notes.some((n) => /^Low confidence/.test(n)));
  const undated = companyEvidence({ ...worldwide, status: 'requires_verification', conf: 'unverified', updated: null }, '2026-12-17');
  assert.equal(undated.age, 'undated');
  assert.ok(undated.notes.some((n) => /^Undated/.test(n)));
  assert.ok(undated.notes.some((n) => /^Unverified/.test(n)));
  for (const e of [stale, undated]) assert.ok(!e.notes.join(' ').match(/\d+\s*%/), 'no percentages');
  assert.equal(evidenceShort(stale), 'Worldwide · Oct 2022 · low');
  const fresh = companyEvidence({ ...worldwide, conf: 'medium', updated: '2026-06-01' }, '2026-12-17');
  assert.equal(fresh.age, 'fresh');
});

test('a Germany-only opening at a worldwide employer is restricted, and says both facts', () => {
  const job = { location: 'Remote, Germany', workplace: 'remote', facts: { limit: { scope: 'country', where: 'Germany', quote: 'You must be located in Germany.' } } } as ReachJob;
  const r = roleReach(job, { livesIn: 'Philippines' }, 'worldwide');
  assert.equal(r.key, 'restricted');
  assert.match(r.why, /Germany only/);
  assert.match(r.why, /policy says worldwide, but this role does not/);
  assert.equal(roleReach(job, { livesIn: 'Germany' }, 'worldwide').key, 'fits');
  assert.equal(roleReach({ location: 'Remote', facts: null }, {}, 'worldwide').key, 'check', 'company policy never makes a role worldwide');
  assert.equal(roleReach({ location: 'Remote, Anywhere', facts: null }, {}).key, 'worldwide');
  assert.equal(roleReach({ location: 'Berlin', workplace: 'hybrid' }, {}).key, 'restricted');
  const us = { location: 'Remote (US)', facts: { limit: { scope: 'country', where: 'United States', quote: '' } } } as ReachJob;
  assert.equal(roleReach(us, { livesIn: 'Philippines', where: { us: true } }).key, 'check');
});

// ---------- skills (#161) ----------
test('skills are read from technical and nontechnical postings', () => {
  const keys = (t: string, d: string) => skillsIn(t, d).map(([k]) => k);
  assert.deepEqual(keys('Backend Engineer', 'Services in Go and PostgreSQL on Kubernetes.').sort(), ['go', 'kubernetes', 'postgres']);
  assert.deepEqual(keys('Payroll Specialist', 'Process payroll in NetSuite; advanced Excel skills; CPA preferred.').sort(), ['cpa', 'excel', 'netsuite', 'payroll']);
  assert.deepEqual(keys('Sales', 'Let’s go to market together, then go further.'), [], 'everyday "go" is not the language');
  assert.deepEqual(keys('Customer Success Manager', 'Every CSM owns renewals.'), ['account-management']);
  assert.equal(titleKey('Sr. Support Engineer (EMEA)'), titleKey('Senior support engineer'));
});

const role = (id: number, title: string, location: string, skills: any[], extra = {}): any => ({ id, title, location, cats: ['swe'], events: [['2026-12-01', 'opened']], firstSeen: '2026-12-01', years: null, seniority: null, skills, ...extra });
test('a shared posting and a repost count once; small samples are insufficient', () => {
  const shared = role(1, 'Backend Engineer', 'Remote', [['go', 'Go and SQL.']]);
  const a = { company: { id: 'a', name: 'A' }, hist: { roles: [shared, role(2, 'Backend Engineer', 'Remote', [['go', 'In Go.']]), role(3, 'Data Analyst', 'Remote', [['sql', 'SQL daily.']])] } as unknown as CompanyHistory };
  const b = { company: { id: 'b', name: 'B' }, hist: { roles: [shared] } as unknown as CompanyHistory };
  const x = aggregate([a, b]);
  assert.equal(x.postings, 3);
  // posting 1 is shared by A and B (one requisition); 2 is A's own; 3 is another title
  assert.equal(x.reqs, 3);
  assert.equal(x.insufficient, true);
  const repost = aggregate([{ company: { id: 'a', name: 'A' }, hist: { roles: [role(5, 'Recruiter', 'Remote', []), role(6, 'Recruiter', 'remote', [])] } as unknown as CompanyHistory }]);
  assert.deepEqual([repost.reqs, repost.reposts], [1, 1]);
  // Enough evidence: repeated vs isolated, and an employer's template sentence left out.
  const many = Array.from({ length: MIN_SAMPLE + 2 }, (_, i) => role(100 + i, `Engineer ${i}`, 'Remote', [['ml', 'We use machine learning in everything.'], ...(i < 3 ? [['python', `Python ${i}.`]] : []), ...(i === 4 ? [['rust', 'Rust here.']] : [])]));
  const y = aggregate([{ company: { id: 'a', name: 'A' }, hist: { roles: many.slice(0, 6) } as unknown as CompanyHistory }, { company: { id: 'b', name: 'B' }, hist: { roles: many.slice(6).concat([role(200, 'Engineer x', 'Remote', [['python', 'Python x.']])]) } as unknown as CompanyHistory }], { stack: ['Python'] });
  assert.equal(y.insufficient, false);
  assert.ok(!y.skills.some((s) => s.key === 'ml'), 'boilerplate left out');
  assert.ok(y.boilerplate > 0);
  const py = y.skills.find((s) => s.key === 'python');
  assert.deepEqual([py!.reqs, py!.employers.length, py!.repeat, py!.yours], [4, 2, 'recurring', true]);
  assert.equal(y.skills.find((s) => s.key === 'rust')!.repeat, 'isolated');
});

// ---------- watchlist digest (#153) ----------
test('the digest separates kinds, keeps quiet employers quiet, and dismissing one keeps the rest', () => {
  const c = { ...worldwide, coverage: { state: 'ok', checkedAt: '2026-12-17T02:00:00Z' } } as unknown as PulseCompany;
  const d = {
    open: [
      { id: 1, title: 'Engineer', location: 'Remote', state: 'new', openedOn: '2026-12-16', firstSeen: '2026-12-16' },
      { id: 2, title: 'Designer', location: 'Remote', state: 'reopened', openedOn: '2026-12-15', firstSeen: '2026-10-01' },
      { id: 3, title: 'Old one', location: 'Remote', state: 'new', openedOn: '2026-12-01', firstSeen: '2026-12-01' },
    ],
    news: [{ title: 'Launch', url: 'https://example.test/n', day: '2026-12-14' }],
  } as unknown as CompanyDetail;
  const mark = { at: '2026-12-10', snap: { ...policySnap(c), conf: 'unverified' } };
  const items = changesFor(c, d, mark, { asOf: '2026-12-17', applications: [{ key: 'k1', title: 'Engineer', appliedAt: '2026-11-01T00:00:00Z' }], now: Date.parse('2026-12-17T00:00:00Z') });
  assert.deepEqual(items.map((x) => x.kind), ['new', 'reopened', 'policy', 'news', 'followup']);
  const u = unread(items, { [items[0].key]: '2026-12-17' });
  assert.equal(u.total, 4);
  assert.equal(u.counts.new, 0);
  assert.equal(u.counts.reopened, 1);
  assert.equal(Object.values(u.counts).reduce((a, b) => a + b, 0), u.list.length, 'counts agree with the list');
  const quiet = changesFor(c, { open: [], news: [] } as unknown as CompanyDetail, { at: '2026-12-10', snap: policySnap(c) }, { asOf: '2026-12-17' });
  assert.deepEqual(quiet, []);
  const broken = changesFor({ ...c, coverage: { state: 'stale', checkedAt: '2026-12-15T02:00:00Z' } }, null, mark, { asOf: '2026-12-17' });
  assert.ok(broken.some((x) => x.kind === 'coverage'));
});

// ---------- compare links (#159) ----------
test('a compare link holds public company ids only', () => {
  const known = (id: string) => ['gitlab', 'zapier', 'acme'].includes(id);
  assert.deepEqual(linkIds('gitlab,ZAPIER,../x,nope,acme,gitlab', known), ['gitlab', 'zapier', 'acme']);
  assert.equal(shareUrl('https://b.test/', ['gitlab', 'zapier']), 'https://b.test/?compare=gitlab,zapier');
});

// ---------- consistency (#160) ----------
test('month states read differently in words: partial, no scan, true zero and first read', () => {
  const m = (state: string, o = {}): any => ({ month: '2026-10', state, opened: 0, reopened: 0, closed: 0, inventory: 0, byCat: {}, observed: 20, tracked: 31, ...o });
  assert.equal(monthText(m('missing')), 'no scan');
  assert.equal(monthText(m('before')), 'not tracked');
  assert.equal(monthText(m('full')), '0');
  assert.equal(monthText(m('partial', { opened: 2 })), '+2 partial');
  assert.equal(monthText(m('first', { opened: 1, inventory: 9 })), '+1 first');
  const k = consistency({ monthly: [m('before'), m('first', { inventory: 9 }), m('missing'), m('full', { opened: 1 }), m('full')] } as unknown as CompanyHistory);
  assert.deepEqual([k.observed, k.active, k.missing, k.inventory, k.opened], [3, 1, 1, 9, 1]);
});

test('several scans a day count each posting once a month', () => {
  const ev = [
    { posting_id: 1, day: '2026-11-20', kind: 'opened', baseline: false },
    { posting_id: 1, day: '2026-11-20', kind: 'opened', baseline: false },
    { posting_id: 2, day: '2026-11-03', kind: 'opened', baseline: true },
    { posting_id: 3, day: '2026-11-05', kind: 'opened', baseline: false, truncated: true },
  ];
  const [nov] = monthCounts({ months: ['2026-11'], events: ev, catsOf: () => ['swe'] });
  assert.deepEqual([nov.opened, nov.inventory, nov.byCat.swe.opened], [1, 1, 1]);
  const s = dayStates({ days: ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04'], start: '2026-11-02', boards: 1,
    reads: [{ board_id: 1, day: '2026-11-02', status: 'ok' }, { board_id: 1, day: '2026-11-03', status: 'error' }], runs: [{ day: '2026-11-02' }, { day: '2026-11-03' }] });
  assert.deepEqual(s, ['before', 'read', 'failed', 'none']);
});

// ---------- database: one fixture, three views agree ----------
const url = process.env.DATABASE_URL;
const skip = url ? false : 'DATABASE_URL not set';
const dbName = `borderless_inteltest_${process.pid}`;
let admin: pg.Client, db: Pool, boardId: number;
const job = (id: string, extra: Partial<BoardPosting> = {}): BoardPosting => ({ externalId: id, title: `Engineer ${id}`, url: `https://x/${id}`, location: 'Remote', departments: [], workplace: 'remote', description: `Build it in Go and PostgreSQL. ${id}`, postedAt: null, raw: {}, ...extra });
async function scan(day: string, jobs: BoardPosting[]) {
  const { rows: [r] } = await db.query('INSERT INTO scan_runs (day) VALUES ($1) RETURNING id', [day]);
  const res = await tx(db, (c) => applyBoardScan(c, { boardId, jobs, day, runId: r.id }));
  await recordRead(db, boardId, r.id, day, res.status, res.seen);
  await db.query(`UPDATE scan_runs SET status = 'done', finished_at = now() WHERE id = $1`, [r.id]);
}

before(async () => {
  if (skip) return;
  admin = new pg.Client({ connectionString: url });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  const u = new URL(url!);
  u.pathname = `/${dbName}`;
  db = connect(u.toString());
  await migrate(db);
  await syncCatalog(db,
    [{ id: 'acme', name: 'Acme', website: 'https://acme.test', careers: {}, worldwide_hiring: { status: 'source_verified_worldwide', confidence: 'low', source_last_updated: '2022-01-01', evidence: [{ url: 'https://a.test/1', source_name: 'One', region_text: 'Worldwide', source_updated_at: '2022-01-01' }, { url: 'https://a.test/2', source_name: 'Two', region_text: 'Europe', source_updated_at: '2019-05-01' }] } }],
    { acme: { boards: [{ platform: 'greenhouse', token: 'acme' }] } },
  );
  boardId = (await db.query(`SELECT id FROM boards WHERE token = 'acme'`)).rows[0].id;
});
after(async () => {
  if (skip) return;
  await db.end();
  await admin.query(`DROP DATABASE ${dbName}`);
  await admin.end();
});

test('reopenings and several scans a day reconcile across Pulse, detail and history', { skip }, async () => {
  await scan('2026-11-02', [job('a'), job('b')]);                    // first read: inventory
  await scan('2026-11-02', [job('a'), job('b'), job('c')]);          // later the same day: c opens
  await scan('2026-11-03', [job('b'), job('c')]);                    // a closes
  await scan('2026-11-05', [job('a'), job('b'), job('c'), job('d', { location: 'Remote, Germany', description: 'You must be located in Germany. Services in Go.' })]); // a reopens, d opens
  await scan('2026-11-05', [job('a'), job('b'), job('c'), job('d', { location: 'Remote, Germany', description: 'You must be located in Germany. Services in Go.' })]);
  const pulse = JSON.parse((await pulseCache()(db)).body).companies.find((c: any) => c.id === 'acme');
  const detail = await companyDetail(db, 'acme');
  const hist = await companyHistory(db, 'acme', { days: 90 });
  assert.equal(pulse.new30, 3, 'c, d and the reopened a');
  assert.equal(hist!.last30!.opened, pulse.new30);
  assert.equal(hist!.last30!.closed, pulse.closed30);
  assert.equal(detail!.open.filter((j) => j.state !== 'open').length, pulse.new30);
  assert.equal(detail!.open.find((j) => j.title === 'Engineer a')!.openedOn, '2026-11-05');
  const nov = hist!.monthly.at(-1)!;
  assert.deepEqual([nov.month, nov.state, nov.opened, nov.reopened, nov.closed, nov.inventory], ['2026-11', 'first', 2, 1, 1, 2]);
  assert.deepEqual([nov.read, nov.none], [3, 1], 'Nov 4 had no scan');
  assert.equal(hist!.monthly.at(-2)!.state, 'before');
  assert.ok(hist!.roles.find((r) => r.title === 'Engineer d')!.skills.some(([k]) => k === 'go'));
  // Every source, the date of each, and the one Pulse shows marked.
  assert.deepEqual(detail!.company.evidence.map((e) => [e.source, e.main]), [['One', true], ['Two', false]]);
});

test('an office role counts in no history, no reach and no new jobs, as on Pulse and the company page (#533)', { skip }, async () => {
  const d = job('d', { location: 'Remote, Germany', description: 'You must be located in Germany. Services in Go.' }), all = [job('a'), job('b'), job('c'), d];
  const numbers = async () => {
    const pulse = JSON.parse((await pulseCache()(db)).body).companies.find((c: any) => c.id === 'acme'), h = (await companyHistory(db, 'acme', { days: 90 }))!;
    return { new30: pulse.new30, closed30: pulse.closed30, open: pulse.open, reach: pulse.reach, last30: h.last30, month: h.monthly.at(-1)!.byCat, roles: h.roles.map((r) => r.title).sort() };
  };
  const before = await numbers(), mark = (await newPostings(db)).latest;
  await scan('2026-11-05', [...all, job('office', { workplace: 'onsite' }), job('hybrid', { workplace: 'hybrid' }), job('place', { workplace: null, location: 'Hybrid - London' })]);
  const fresh = await newPostings(db, { since: mark });
  assert.ok(fresh.latest > mark, 'something happened');
  assert.deepEqual([fresh.total, fresh.postings, fresh.through], [0, [], fresh.latest], 'so the New jobs button stays quiet, and its mark moves on');
  assert.deepEqual(await numbers(), before);
  await scan('2026-11-05', all); // and when they close
  const now = await numbers();
  assert.deepEqual(now, before);
  assert.deepEqual([now.last30!.opened, now.last30!.closed], [now.new30, now.closed30]);
  assert.equal(now.reach.office, 0);
});
