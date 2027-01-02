// The owner's review queue (issues #144, #162): research finds held private until approved, and
// stale evidence, failing sources, broken culture links and reports to inspect, correct, defer
// and recheck. No provider or website is contacted: discovery and page fetches are fakes. The
// server tests need DATABASE_URL (a throwaway database is made and dropped).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import { connect, migrate } from '../src/db.ts';
import { syncCatalog } from '../src/sync.ts';
import { applyEdits, loadEdits } from '../src/catalog.ts';
import { exclusionReason, exclusions } from '../src/curate.ts';
import { createServer } from '../src/server.ts';
import { createAuth, rateLimiter } from '../src/auth.ts';
import { createAdmin, type Admin } from '../src/admin.ts';
import { companyEvidence } from '../../web/evidence.ts';
import { failureCause, candidateState, evidenceProblem } from '../src/review.ts';
import type { BoardOverride, JobBoards, Pool, SeedCompany } from '../src/types.ts';
import { until } from './make.ts';

// ---------- unit ----------

test('failures are grouped by root cause', () => {
  assert.equal(failureCause('HTTP 404 for https://x'), 'Gone (404)');
  assert.equal(failureCause('HTTP 403 for https://x'), 'Blocked (401/403)');
  assert.equal(failureCause('HTTP 429 for https://x'), 'Rate limited (429)');
  assert.equal(failureCause('getaddrinfo ENOTFOUND x.test'), 'Site unreachable');
  assert.equal(failureCause('The operation timed out'), 'Server errors or timeouts');
  assert.equal(failureCause(null, 'suspect_empty'), 'Board reads empty');
  assert.equal(failureCause('weird'), 'Other errors');
});

test('a research find is confirmed only by its own site', () => {
  assert.equal(candidateState({ boards: [{ platform: 'lever', token: 'a', found_via: 'homepage', open_jobs: 0 }] }), 'confirmed', 'zero openings still confirms');
  assert.equal(candidateState({ boards: [], careers_page: { url: 'https://a.test/careers' } }), 'confirmed');
  assert.equal(candidateState({ boards: [], careers_page: { url: 'https://a.test/' } }), 'no_source', 'a front page is not a careers page');
  assert.equal(candidateState({ boards: [{ platform: 'ashby', token: 'a', found_via: 'name_probe' }] }), 'guess');
  assert.equal(candidateState({ boards: [], errors: ['page https://a.test/: fetch failed'] }), 'unreachable');
  assert.equal(candidateState({ boards: [], errors: [] }), 'no_source');
});

test('weak worldwide evidence', () => {
  const today = '2027-01-02';
  assert.equal(evidenceProblem({ worldwide_hiring: { source_last_updated: '2021-05-01' } }, today), 'Evidence two years old or older');
  assert.equal(evidenceProblem({ worldwide_hiring: {} }, today), 'Undated evidence');
  assert.equal(evidenceProblem({ worldwide_hiring: { source_last_updated: '2026-01-01' }, data_quality_flags: ['large_enterprise_remote_roles_often_country_specific'] }, today), 'Sources disagree');
  assert.equal(evidenceProblem({ worldwide_hiring: { source_last_updated: '2026-01-01' } }, today), null);
  assert.equal(evidenceProblem({ worldwide_hiring: { owner_check: { on: '2026-12-01' } } }, today), null, 'the owner checked it');
});

test('what the site shows as stale is in the owner’s queue, whatever the year (#551)', () => {
  const day = (n: number) => new Date(Date.UTC(2023, 0, 1) + n * 86_400_000).toISOString().slice(0, 10);
  for (const today of ['2026-12-31', '2027-01-02', '2028-02-29', '2031-07-15']) {
    for (let n = 0; n < 3200; n += 1) {
      const d = day(n);
      for (const updated of d.endsWith('-01') ? [d, d.slice(0, 7)] : [d]) {
        const shown = companyEvidence({ status: 'source_verified_worldwide', updated }, today).age === 'stale';
        assert.equal(evidenceProblem({ worldwide_hiring: { source_last_updated: updated } }, today) !== null, shown, `${updated} on ${today}`);
      }
    }
  }
  const age = (updated: string) => companyEvidence({ status: 'source_verified_worldwide', updated }, '2027-01-02').age;
  assert.deepEqual(['2024-06-01', '2025-01-01', '2025-01-03', '2026-01-10'].map(age), ['stale', 'stale', 'aging', 'fresh']);
});

test('approved research finds follow curation; owner additions and unreviewed imports stay', () => {
  const none = { checked_on: '2026-12-16', boards: [], careers_page: null, errors: [] };
  assert.equal(exclusionReason({ id: 'm', added_by_owner: '2026-12-01' } as SeedCompany, none), null, 'added by hand');
  assert.equal(exclusionReason({ id: 'old', added_by_owner: '2026-11-01', added_via: 'research' } as SeedCompany, none), null, 'imported before review: kept until reviewed');
  assert.match(exclusionReason({ id: 'r', added_by_owner: '2026-12-01', added_via: 'research', research_review: { decision: 'approved' } } as SeedCompany, none)!, /No job board/);
  assert.deepEqual({ ...exclusions([{ id: 'r', added_by_owner: 'x', added_via: 'research', research_review: {} } as SeedCompany], { r: { ...none, boards: [{ platform: 'lever', token: 'r' }] } }) }, {});
});

// ---------- against a throwaway database ----------

const url = process.env.DATABASE_URL;
const skip = url ? false : 'DATABASE_URL not set';
const dbName = `borderless_reviewtest_${process.pid}`;
const OWNER = 'owner@example.test';
let pgAdmin: pg.Client, db: Pool, server: Server, base: string, mail: { to: string; code: string }[], admin: Admin, seed: SeedCompany[], jobBoards: JobBoards, sites: Record<string, any>, pages: Record<string, string>, scans: (string[] | null)[], syncFn: (d: Pool) => Promise<unknown>;

const call = async (method: string, p: string, { body, cookie }: { body?: unknown; cookie?: string } = {}) => {
  const h: Record<string, string> = { origin: base };
  if (body !== undefined) h['content-type'] = 'application/json';
  if (cookie) h.cookie = cookie;
  const r = await fetch(base + p, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, json, text };
};
async function signIn() {
  await db.query('DELETE FROM login_codes');
  await call('POST', '/api/auth/request', { body: { email: OWNER } });
  const r = await fetch(base + '/api/auth/verify', { method: 'POST', headers: { origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ email: OWNER, code: mail.at(-1)!.code }) });
  return r.headers.get('set-cookie')!.split(';')[0];
}
const publicText = async () => (await Promise.all(['/api/pulse', '/api/open', '/api/careers-pages'].map((p) => call('GET', p)))).map((r) => r.text).join('\n');

before(async () => {
  if (skip) return;
  pgAdmin = new pg.Client({ connectionString: url });
  await pgAdmin.connect();
  await pgAdmin.query(`CREATE DATABASE ${dbName}`);
  const u = new URL(url!); u.pathname = `/${dbName}`;
  db = connect(u.toString());
  await migrate(db);
  seed = [
    { id: 'acme', name: 'Acme', website: 'https://acme.test', worldwide_hiring: { status: 'source_verified_worldwide', confidence: 'low', source_last_updated: '2021-03-01', evidence: [{ url: 'https://list.test/acme', source_name: 'A list' }] } },
    { id: 'beta', name: 'Beta', website: 'https://beta.test', worldwide_hiring: { status: 'requires_verification', confidence: 'medium', source_last_updated: new Date(Date.now() - 400 * 86_400_000).toISOString().slice(0, 10) } },
  ];
  jobBoards = { acme: { checked_on: '2026-12-15', boards: [{ platform: 'greenhouse', token: 'acme' }] }, beta: { checked_on: '2026-12-15', boards: [{ platform: 'lever', token: 'beta' }] } };
  // What each employer's own site shows, by host; a missing host cannot be reached.
  sites = {
    'remotely.test': { boards: [{ platform: 'ashby', token: 'remotely', foundVia: 'homepage', jobs: 0 }], page: { url: 'https://remotely.test/careers', finalUrl: 'https://remotely.test/careers' }, guesses: [], errors: [] },
    'beta.test': { boards: [], page: null, guesses: [], errors: ['page https://beta.test/: fetch failed'] },
  };
  const discover = async (c: SeedCompany) => {
    const host = new URL(c.website!).hostname;
    return structuredClone(sites[host] ?? { boards: [], page: null, guesses: [], errors: [`page ${c.website}: fetch failed`] });
  };
  pages = {};
  const fetchPage = async (u: string) => { if (pages[u]) throw new Error(pages[u]); return { html: '', finalUrl: u }; };
  const sync = async (d: Pool) => {
    const m = applyEdits(seed, jobBoards, await loadEdits(d));
    const excluded = exclusions(m.companies, m.jobBoards);
    return syncCatalog(d, m.companies, m.jobBoards, { removed: [...m.removed, ...Object.keys(excluded)], excluded, links: { acme: { culture: 'https://acme.test/culture' }, ...m.links } });
  };
  await sync(db);
  syncFn = sync;
  mail = []; scans = [];
  const auth = createAuth(db, { ownerEmail: OWNER, mailer: async (m) => { mail.push(m); }, log: () => {} });
  admin = createAdmin(db, { seed: () => seed, jobBoards: () => jobBoards, sync, discover, fetchPage, log: () => {}, scan: async (_d, o) => { scans.push(o.only); return {}; } });
  server = createServer(db, { webDir: '/nonexistent', auth, admin, authLimit: rateLimiter({ limit: 1000, windowMs: 60_000 }) });
  await new Promise<void>((res) => server.listen(0, '127.0.0.1', res));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  if (skip) return;
  await new Promise((r) => server.close(r));
  await db.end();
  await pgAdmin.query(`DROP DATABASE ${dbName}`);
  await pgAdmin.end();
});

test('research finds stay private until approved; finding one again makes no second row (#144)', { skip }, async () => {
  const before = await publicText();
  const counts = (await db.query('SELECT count(*)::int AS n FROM companies')).rows[0].n;
  const a = await admin.queueCandidate({ name: 'Remotely', website: 'https://remotely.test/jobs/1' });
  assert.equal(a.state, 'queued');
  assert.equal(await a.done, 'confirmed');
  const again = await admin.queueCandidate({ name: 'Remotely Inc', website: 'https://www.remotely.test' });
  assert.deepEqual([again.id, again.state], ['remotely', 'pending'], 'same website, other name: one employer');
  const dead = await admin.queueCandidate({ name: 'Ghost Co', website: 'https://ghost.test' });
  assert.equal(await dead.done, 'unreachable');

  const { rows } = await db.query('SELECT id, seen, website, check_state FROM employer_candidates ORDER BY id');
  assert.deepEqual(rows.map((r) => [r.id, r.seen, r.check_state]), [['ghost-co', 1, 'unreachable'], ['remotely', 2, 'confirmed']]);
  assert.equal(rows[1].website, 'https://remotely.test/', 'only the site root is kept');
  // Nothing public changed: Pulse, open roles, careers pages, the company count.
  assert.equal((await db.query('SELECT count(*)::int AS n FROM companies')).rows[0].n, counts);
  const after = await publicText();
  assert.equal(after, before);
  assert.doesNotMatch(after, /remotely|ghost/i);
  assert.equal((await call('GET', '/api/companies/remotely')).status, 404);
  assert.equal((await call('GET', '/api/admin/review')).status, 401, 'the queue is owner-only');

  const owner = await signIn();
  const q = (await call('GET', '/api/admin/review', { cookie: owner })).json;
  const employers = q.groups.filter((g: any) => g.kind === 'employer').flatMap((g: any) => g.items);
  assert.deepEqual(employers.map((i: any) => [i.candidateId, i.canApprove]).sort(), [['ghost-co', false], ['remotely', true]]);

  // Unreachable: cannot be approved, stays pending with a retry date; recovers once the site answers.
  assert.equal((await call('POST', '/api/admin/candidates/ghost-co/approve', { cookie: owner, body: {} })).status, 400);
  const g = (await db.query(`SELECT status, next_check_at > now() AS later FROM employer_candidates WHERE id = 'ghost-co'`)).rows[0];
  assert.deepEqual([g.status, g.later], ['pending', true]);
  sites['ghost.test'] = { boards: [], page: { url: 'https://ghost.test/careers', finalUrl: 'https://ghost.test/careers' }, guesses: [], errors: [] };
  await db.query(`UPDATE employer_candidates SET next_check_at = now() - interval '1 minute' WHERE id = 'ghost-co'`);
  assert.deepEqual(await admin.review.retryDue(), { checked: 1, confirmed: 1 });

  // Approval: a confirmed employer with zero openings goes on the list, once.
  const [ok1, ok2] = await Promise.all([
    call('POST', '/api/admin/candidates/remotely/approve', { cookie: owner, body: { reason: 'Own careers page' } }),
    call('POST', '/api/admin/candidates/remotely/approve', { cookie: owner, body: {} }),
  ]);
  assert.deepEqual([ok1.status, ok2.status], [200, 200]);
  assert.equal([ok1, ok2].filter((r) => r.json.already).length, 1);
  await admin.queueCandidate({ name: 'Remotely', website: 'https://remotely.test' });
  const { rows: list } = await db.query(`SELECT id, seed FROM companies WHERE id = 'remotely' AND removed_at IS NULL`);
  assert.equal(list.length, 1);
  assert.equal(list[0].seed.added_via, 'research');
  assert.equal(list[0].seed.research_review.decision, 'approved');
  assert.deepEqual(list[0].seed.worldwide_hiring.evidence, [], 'no research result becomes evidence');
  assert.equal((await db.query(`SELECT count(*)::int AS n FROM board_companies WHERE company_id = 'remotely'`)).rows[0].n, 1);
  assert.ok(scans.some((s) => s?.[0] === 'remotely'), 'scanned at once');

  // Rejection needs a reason, keeps it private, and a later find stays rejected until reopened.
  assert.equal((await call('POST', '/api/admin/candidates/ghost-co/reject', { cookie: owner, body: {} })).status, 400);
  assert.equal((await call('POST', '/api/admin/candidates/ghost-co/reject', { cookie: owner, body: { reason: 'Agency, not an employer' } })).status, 200);
  assert.equal((await admin.queueCandidate({ name: 'Ghost Co', website: 'https://ghost.test' })).state, 'rejected');
  assert.doesNotMatch(await publicText(), /ghost/i);
  const q2 = (await call('GET', '/api/admin/review', { cookie: owner })).json;
  assert.deepEqual(q2.rejected.map((r: any) => [r.id, r.reason]), [['ghost-co', 'Agency, not an employer']]);
  const re = await call('POST', '/api/admin/candidates/ghost-co/reopen', { cookie: owner, body: {} });
  assert.equal(re.status, 200);
  await admin.idle(); // reopening starts a check
  assert.equal((await db.query(`SELECT status FROM employer_candidates WHERE id = 'ghost-co'`)).rows[0].status, 'pending');

  // The owner adding the same employer by hand settles the find: one company.
  await admin.addCompany({ name: 'Ghost', website: 'https://ghost.test' }).then((r) => r.done);
  const gh = (await db.query(`SELECT status, company_id, reason FROM employer_candidates WHERE id = 'ghost-co'`)).rows[0];
  assert.deepEqual([gh.status, gh.company_id, gh.reason], ['approved', 'ghost', 'Added by hand']);
});

test('research imports from before the queue are kept until reviewed', { skip }, async () => {
  const owner = await signIn();
  const rec = { id: 'oldfind', name: 'Old Find', website: 'https://oldfind.test', added_by_owner: '2026-11-01', added_via: 'research', worldwide_hiring: {}, careers: {} };
  await db.query(`INSERT INTO company_edits (company_id, added, discovery) VALUES ('oldfind', $1, $2)`, [rec, { checked_on: '2026-11-01', boards: [], careers_page: null, errors: [] }]);
  await syncFn(db);
  const listed = async () => (await db.query(`SELECT removed_at IS NULL AS shown FROM companies WHERE id = 'oldfind'`)).rows[0]?.shown;
  assert.equal(await listed(), true, 'kept while unreviewed, though it has no board');
  const q = (await call('GET', '/api/admin/review', { cookie: owner })).json;
  assert.ok(q.groups.some((g: any) => g.kind === 'import' && g.items.some((i: any) => i.companyId === 'oldfind')));
  assert.equal((await call('POST', '/api/admin/companies/oldfind/confirm-import', { cookie: owner, body: {} })).status, 200);
  assert.equal(await listed(), false, 'once reviewed, it follows curation: no board, no careers page');
  assert.equal((await call('POST', '/api/admin/companies/acme/confirm-import', { cookie: owner, body: {} })).status, 404);
});

test('a culture link that worked again and breaks once more is back in the queue; so is evidence whose correction was undone (#491)', { skip }, async () => {
  const owner = await signIn();
  const queued = async (key: string) => (await call('GET', '/api/admin/review', { cookie: owner })).json.groups.some((g: any) => g.items.some((i: any) => i.key === key));
  const link = 'https://acme.test/culture';
  for (let round = 0; round < 2; round++) {
    pages[link] = `HTTP 404 for ${link}`;
    await admin.review.checkCultureLinks().done;
    assert.equal(await queued('culture:acme'), true, `broken, round ${round + 1}`);
    delete pages[link];
    await admin.review.checkCultureLinks().done;
    assert.equal(await queued('culture:acme'), false);
  }
  // One the owner has settled stays settled while the link is the same.
  pages[link] = `HTTP 404 for ${link}`;
  await admin.review.checkCultureLinks().done;
  assert.equal((await call('POST', '/api/admin/review/resolve', { cookie: owner, body: { key: 'culture:acme', resolution: 'wont_fix' } })).status, 200);
  await admin.review.checkCultureLinks().done;
  assert.equal(await queued('culture:acme'), false);

  const check = { key: 'evidence:acme', status: 'source_verified_worldwide', confidence: 'high', evidence_url: 'https://acme.test/careers' };
  assert.equal((await call('POST', '/api/admin/review/correct', { cookie: owner, body: check })).status, 200);
  assert.equal(await queued('evidence:acme'), false);
  assert.equal((await call('POST', '/api/admin/companies/acme/worldwide-clear', { cookie: owner, body: {} })).status, 200);
  assert.equal(await queued('evidence:acme'), true, 'the old evidence is back, and so is its item');
  // Evidence the owner called fine is not asked about again.
  assert.equal((await call('POST', '/api/admin/review/resolve', { cookie: owner, body: { key: 'evidence:acme', resolution: 'verified' } })).status, 200);
  assert.equal((await call('POST', '/api/admin/companies/acme/worldwide', { cookie: owner, body: check })).status, 200);
  assert.equal((await call('POST', '/api/admin/companies/acme/worldwide-clear', { cookie: owner, body: {} })).status, 200);
  assert.equal(await queued('evidence:acme'), false);

  delete pages[link];
  await db.query(`DELETE FROM review_items WHERE key IN ('culture:acme', 'evidence:acme')`);
});

test('the queue: inspect, correct, defer, recheck; a failed recheck keeps the last good board (#162)', { skip }, async () => {
  const owner = await signIn();
  const q = (await call('GET', '/api/admin/review', { cookie: owner })).json;
  const ev = q.groups.find((g: any) => g.kind === 'evidence' && g.cause === 'Evidence two years old or older');
  assert.ok(ev.items.some((i: any) => i.key === 'evidence:acme'));
  assert.ok(!q.groups.some((g: any) => g.items.some((i: any) => i.key === 'evidence:beta')), 'dated evidence is fine');
  assert.ok(q.measures.active >= 2 && q.measures.dated >= 1);
  assert.ok(q.measures.oldest);

  // Correct: the owner's check replaces the old evidence, and the old evidence is kept with the item.
  const c = await call('POST', '/api/admin/review/correct', { cookie: owner, body: { key: 'evidence:acme', status: 'source_verified_worldwide', confidence: 'high', evidence_url: 'https://acme.test/careers', quote: 'anywhere' } });
  assert.equal(c.status, 200);
  const it = (await db.query(`SELECT state, resolution, previous FROM review_items WHERE key = 'evidence:acme'`)).rows[0];
  assert.deepEqual([it.state, it.resolution, it.previous.source_last_updated, it.previous.evidence[0].url], ['resolved', 'corrected', '2021-03-01', 'https://list.test/acme']);
  const pulse = (await call('GET', '/api/companies/acme')).text;
  assert.match(pulse, /acme\.test\/careers/, 'the correction shows publicly');
  assert.doesNotMatch(pulse, /review_items|resolution/, 'visitors see verification facts only');

  // Defer: out of the queue until the date.
  const b = await call('POST', '/api/admin/review/defer', { cookie: owner, body: { key: 'import:oldfind', days: 7 } });
  assert.equal(b.status, 404, 'a reviewed import is no longer in the queue');

  // Culture links: a broken one is queued, corrected, and the correction reaches the company.
  pages['https://acme.test/culture'] = 'HTTP 404 for https://acme.test/culture';
  await admin.review.checkCultureLinks().done;
  const q2 = (await call('GET', '/api/admin/review', { cookie: owner })).json;
  const cul = q2.groups.find((g: any) => g.kind === 'culture');
  assert.equal(cul.cause, 'Link is gone');
  const d = await call('POST', '/api/admin/review/defer', { cookie: owner, body: { key: 'culture:acme', days: 3, note: 'ask them' } });
  assert.equal(d.status, 200);
  const q3 = (await call('GET', '/api/admin/review', { cookie: owner })).json;
  assert.ok(q3.deferred.some((i: any) => i.key === 'culture:acme'));
  assert.ok(!q3.groups.some((g: any) => g.kind === 'culture'));
  await call('POST', '/api/admin/review/reopen', { cookie: owner, body: { key: 'culture:acme' } });
  assert.equal((await call('POST', '/api/admin/review/correct', { cookie: owner, body: { key: 'culture:acme', culture: 'https://acme.test/values' } })).status, 200);
  assert.equal((await db.query(`SELECT links->>'culture' AS c FROM companies WHERE id = 'acme'`)).rows[0].c, 'https://acme.test/values');

  // Correcting one link keeps the owner's others (#385).
  await db.query(`UPDATE company_edits SET links = links || '{"hq": "Cebu"}' WHERE company_id = 'acme'`);
  pages['https://acme.test/values'] = 'HTTP 404 for https://acme.test/values';
  await admin.review.checkCultureLinks().done;
  assert.equal((await call('POST', '/api/admin/review/correct', { cookie: owner, body: { key: 'culture:acme', culture: 'https://acme.test/people' } })).status, 200);
  assert.deepEqual((await db.query(`SELECT links FROM company_edits WHERE company_id = 'acme'`)).rows[0].links, { culture: 'https://acme.test/people', hq: 'Cebu' });

  // A failed re-check keeps the last good board, says so, and lists it.
  sites['acme.test'] = { boards: [], page: null, guesses: [], errors: ['greenhouse/acme: HTTP 503 for https://x'] };
  const r = await call('POST', '/api/admin/review/recheck', { cookie: owner, body: { key: 'board:none' } });
  assert.equal(r.status, 404);
  const { done } = await admin.recheck('acme');
  await done;
  const e = (await db.query(`SELECT discovery FROM company_edits WHERE company_id = 'acme'`)).rows[0].discovery;
  assert.deepEqual(e.boards.map((x: any) => x.token), ['acme'], 'last good board kept');
  assert.ok(e.failed_check.errors[0].includes('503'));
  assert.equal((await db.query(`SELECT count(*)::int AS n FROM board_companies WHERE company_id = 'acme'`)).rows[0].n, 1);
  const q4 = (await call('GET', '/api/admin/review', { cookie: owner })).json;
  const rc = q4.groups.flatMap((g: any) => g.items).find((i: any) => i.key === 'recheck:acme');
  assert.match(rc.warning, /last worked is still used/);

  // Reports show what the role is now, link the issue, and are verified without touching GitHub.
  const { rows: [bd] } = await db.query(`SELECT id FROM boards WHERE token = 'acme'`);
  const { rows: [p] } = await db.query(`INSERT INTO postings (board_id, external_id, title, content_hash, first_seen, last_seen, workplace) VALUES ($1, 'x1', 'Engineer', 'h', current_date, current_date, 'hybrid') RETURNING id`, [bd.id]);
  await db.query(`INSERT INTO listing_reports (job_key, posting_id, reason, issue_number, issue_url, status) VALUES ($1, $2, 'hybrid', 7, 'https://github.com/o/r/issues/7', 'filed')`, [`p:${p.id}`, p.id]);
  const q5 = (await call('GET', '/api/admin/review', { cookie: owner })).json;
  const rep = q5.groups.flatMap((g: any) => g.items).find((i: any) => i.kind === 'report');
  assert.equal(rep.issue.number, 7);
  assert.match(rep.detail, /board says hybrid/);
  assert.equal((await call('POST', '/api/admin/review/resolve', { cookie: owner, body: { key: rep.key, resolution: 'verified', note: 'Label fixed' } })).status, 200);
  const q6 = (await call('GET', '/api/admin/review', { cookie: owner })).json;
  assert.ok(!q6.groups.some((g: any) => g.kind === 'report'));
  assert.ok(q6.measures.resolved90 >= 2);
  // A change to the role brings the report back for another look.
  await db.query(`UPDATE postings SET closed_on = current_date WHERE id = $1`, [p.id]);
  const q7 = (await call('GET', '/api/admin/review', { cookie: owner })).json;
  assert.match(q7.groups.find((g: any) => g.kind === 'report').items[0].detail, /closed on/);
});

test('two additions of one company at once add it once; an approval that cannot load is undone (#356)', { skip }, async () => {
  const both = await Promise.allSettled(['First', 'Second'].map((note) => admin.addCompany({ name: 'Twice', website: 'https://twice.test', note })));
  assert.deepEqual(both.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
  const won = both.find((r) => r.status === 'fulfilled') as PromiseFulfilledResult<{ record: SeedCompany; done: Promise<void> }>;
  await won.value.done;
  assert.deepEqual((await db.query(`SELECT added FROM company_edits WHERE company_id = 'twice'`)).rows[0].added, JSON.parse(JSON.stringify(won.value.record)), 'the first is not overwritten');

  sites['undone.test'] = { boards: [], page: { url: 'https://undone.test/careers', finalUrl: 'https://undone.test/careers' }, guesses: [], errors: [] };
  const broken = createAdmin(db, { seed: () => seed, jobBoards: () => jobBoards, sync: async () => { throw new Error('sync failed'); }, log: () => {} });
  await (await admin.queueCandidate({ name: 'Undone', website: 'https://undone.test' })).done;
  await assert.rejects(broken.review.approve('undone', { reason: 'Looks good' }), /sync failed/);
  assert.equal((await db.query(`SELECT 1 FROM company_edits WHERE company_id = 'undone'`)).rowCount, 0);
  assert.deepEqual((await db.query(`SELECT status, company_id, reason FROM employer_candidates WHERE id = 'undone'`)).rows[0], { status: 'pending', company_id: null, reason: null });
  assert.equal((await admin.review.approve('undone')).companyId, 'undone', 'and it can be approved again');
});

test('a re-check by the owner looks past a board ruled out by hand (#391)', { skip }, async () => {
  const bad = { platform: 'greenhouse', token: 'not-theirs', foundVia: 'homepage', evidence: null, jobs: 9 }, good = { platform: 'lever', token: 'theirs', foundVia: 'homepage', evidence: null, jobs: 2 };
  const told: unknown[] = [];
  // Like discoverCompany, it stops at the first board with openings that was not ruled out.
  const discover = async (_c: SeedCompany, o: BoardOverride | null) => {
    told.push(o);
    const out = new Set([...(o?.remove ?? []), ...(o?.reject ?? [])]);
    return { boards: [[bad, good].find((b) => !out.has(`${b.platform}:${b.token}`))!], page: null, guesses: [], errors: [] };
  };
  const overrides = { beta: { remove: ['greenhouse:not-theirs'] }, 'far-co': { reject: ['greenhouse:not-theirs'] } };
  const a = createAdmin(db, { seed: () => seed, jobBoards: () => jobBoards, overrides: () => overrides, sync: syncFn, discover, log: () => {}, scan: async () => ({}) });
  const boards = async (id: string) => (await db.query(`SELECT discovery->'boards' AS b FROM company_edits WHERE company_id = $1`, [id])).rows[0].b.map((b: any) => b.token);
  await (await a.recheck('beta')).done;
  assert.deepEqual(await boards('beta'), ['theirs']);
  const far = await a.queueCandidate({ name: 'Far Co', website: 'https://far.test' }) as { done?: Promise<string> };
  assert.equal(await far.done, 'confirmed');
  assert.equal((await db.query(`SELECT discovery->'boards'->0->>'token' AS t FROM employer_candidates WHERE id = 'far-co'`)).rows[0].t, 'theirs');
  await (await a.recheck('acme')).done;
  assert.deepEqual([told.at(-1), await boards('acme')], [null, ['not-theirs']], 'without a correction nothing changes');
});

test('a check cut off by a restart is made again; one that is running is left alone (#379)', { skip }, async () => {
  const at = (when: string | null) => db.query(`UPDATE employer_candidates SET next_check_at = ${when ?? 'NULL'} WHERE id = 'slow-co'`);
  const state = async () => (await db.query(`SELECT check_state AS s, checks FROM employer_candidates WHERE id = 'slow-co'`)).rows[0];
  const page = { boards: [], page: { url: 'https://slow.test/careers', finalUrl: 'https://slow.test/careers' }, guesses: [], errors: [] };
  let finish = () => {};
  const held = new Promise<void>((r) => { finish = r; });
  const options = { seed: () => seed, jobBoards: () => jobBoards, sync: syncFn, log: () => {}, scan: async () => ({}) };
  // Two servers side by side, as in a deploy.
  let calls = 0;
  const old = createAdmin(db, { ...options, discover: async () => { await held; return page; } });
  const fresh = createAdmin(db, { ...options, discover: async () => { calls++; return page; } });
  const first = await old.queueCandidate({ name: 'Slow Co', website: 'https://slow.test' }) as { done?: Promise<string> };
  await until(async () => (await state()).s === 'checking', 'the check starts');

  await db.query(`UPDATE employer_candidates SET next_check_at = now() + interval '9 days' WHERE id <> 'slow-co'`);
  assert.deepEqual(await fresh.review.retryDue(), { checked: 0, confirmed: 0 });
  await assert.rejects(fresh.review.recheckCandidate('slow-co'), /Already checking/);
  assert.equal(calls, 0, 'the other server is still at it');

  // Its time is long over: the server that made the check is gone.
  await at(`now() - interval '1 minute'`);
  assert.deepEqual(await fresh.review.retryDue(), { checked: 1, confirmed: 1 });
  assert.deepEqual(await state(), { s: 'confirmed', checks: 1 });
  finish(); await first.done;
  assert.deepEqual(await state(), { s: 'confirmed', checks: 1 }, 'an answer that comes too late changes nothing');
  // One left behind by a version that did not write the time.
  await db.query(`UPDATE employer_candidates SET check_state = 'checking' WHERE id = 'slow-co'`); await at(null);
  assert.deepEqual(await fresh.review.retryDue(), { checked: 1, confirmed: 1 });
});

test('the finished checks kept for the admin page are limited (#347)', { skip }, async () => {
  let open = () => {};
  const gate = new Promise<void>((ok) => { open = ok; }); // both checks run until it opens
  const a = createAdmin(db, { seed: () => seed, jobBoards: () => jobBoards, maxChecks: 1, sync: async () => {}, log: () => {}, scan: async () => ({}), discover: async () => { await gate; return { boards: [], page: null, guesses: [], errors: [] }; } });
  const one = await a.recheck('acme'), two = await a.recheck('beta');
  assert.deepEqual(Object.keys((await a.overview()).checks), ['acme', 'beta'], 'a running one is never dropped');
  open();
  await one.done; await two.done;
  await (await a.recheck('acme')).done;
  assert.deepEqual(Object.keys((await a.overview()).checks), ['acme']);
});
