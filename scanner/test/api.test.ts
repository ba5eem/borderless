// Tests for the public API and the web server. The unit tests need nothing; the server tests
// need DATABASE_URL (a throwaway database is made and dropped) and are skipped without it.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { unpackMeanings } from '../../web/search/meaning.ts';
import type { IncomingMessage, Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import { connect, migrate, tx } from '../src/db.ts';
import { syncCatalog } from '../src/sync.ts';
import { applyBoardScan } from '../src/scan.ts';
import { refreshFacts } from '../src/facts.ts';
import { createServer, clientIp, limitKey, CSP, webBuild } from '../src/server.ts';
import { listPostings, postedOn, monthsEnding, isOpening, boardCoverage, pageCoverage } from '../src/api.ts';
import { deptOf } from '../src/depts.ts';
import { formAnswers, type FormRef } from '../src/ats/forms.ts';
import type { BoardPosting, Pool } from '../src/types.ts';
import { buildWeb } from '../../scripts/build-web.ts';

test('posted day: board date, Workday relative text, seen after the first read, else unknown, each with its source', () => {
  assert.deepEqual(postedOn({ posted_on: '2026-03-04', first_seen: '2026-05-01' }, '2026-05-01'), { day: '2026-03-04', approx: false, source: 'board' });
  assert.deepEqual(postedOn({ posted_text: 'Posted Today', first_seen: '2026-05-10' }, '2026-05-01'), { day: '2026-05-10', approx: true, source: 'relative' });
  assert.deepEqual(postedOn({ posted_text: 'Posted Yesterday', first_seen: '2026-05-01' }, '2026-05-01'), { day: '2026-04-30', approx: true, source: 'relative' });
  assert.deepEqual(postedOn({ posted_text: 'Posted 12 Days Ago', first_seen: '2026-05-01' }, '2026-05-01'), { day: '2026-04-19', approx: true, source: 'relative' });
  assert.deepEqual(postedOn({ posted_text: 'Posted 30+ Days Ago', first_seen: '2026-05-01' }, '2026-05-01'), { day: null, approx: false, source: null });
  // Issue #242: counted from the day the text was read.
  assert.equal(postedOn({ posted_text: 'Posted 3 Days Ago', posted_read: '2026-05-20', first_seen: '2026-05-01' }).day, '2026-05-17');
  assert.deepEqual(postedOn({ first_seen: '2026-05-03' }, '2026-05-01'), { day: '2026-05-03', approx: false, source: 'first_seen' });
  assert.deepEqual(postedOn({ first_seen: '2026-05-01' }, '2026-05-01'), { day: null, approx: false, source: null });
  // Issue #135: seen on 2026-12-17 after a November baseline is a first-seen date, not a posted one.
  assert.deepEqual(postedOn({ first_seen: '2026-12-17', baseline: false }), { day: '2026-12-17', approx: false, source: 'first_seen' });
  assert.deepEqual(postedOn({ first_seen: '2026-11-02', baseline: true }), { day: null, approx: false, source: null });
  // Issue #131: the baseline flag decides, not the calendar day of the first read.
  assert.equal(postedOn({ first_seen: '2026-05-01', baseline: false }, '2026-05-01').source, 'first_seen');
});

test('openings: initial inventory and cut-short reads are not new; reopenings are', () => {
  assert.equal(isOpening({ kind: 'opened', baseline: true }), false);
  assert.equal(isOpening({ kind: 'opened', baseline: false }), true);
  assert.equal(isOpening({ kind: 'opened', baseline: false, truncated: true }), false);
  assert.equal(isOpening({ kind: 'reopened', baseline: true }), true);
  assert.equal(isOpening({ kind: 'closed' }), false);
});

test('coverage tells unchecked, failed, stale, truncated and ok apart', () => {
  const t = '2026-12-17T09:00:00.000Z', t2 = '2026-12-17T10:00:00.000Z';
  assert.equal(boardCoverage([]), null);
  assert.deepEqual(boardCoverage([{ last_status: null, last_ok_at: null }]), { state: 'unchecked', checkedAt: null });
  assert.deepEqual(boardCoverage([{ last_status: 'error', last_ok_at: null }]), { state: 'failed', checkedAt: null });
  assert.deepEqual(boardCoverage([{ last_status: 'ok', last_ok_at: t }]), { state: 'ok', checkedAt: t });
  assert.deepEqual(boardCoverage([{ last_status: 'error', last_ok_at: t }]), { state: 'stale', checkedAt: t });
  assert.deepEqual(boardCoverage([{ last_status: 'suspect_empty', last_ok_at: t }]), { state: 'stale', checkedAt: t });
  assert.deepEqual(boardCoverage([{ last_status: 'truncated', last_ok_at: t2 }, { last_status: 'ok', last_ok_at: t }]), { state: 'truncated', checkedAt: t });
  assert.deepEqual(boardCoverage([{ last_status: 'ok', last_ok_at: t }, { last_status: null, last_ok_at: null }]), { state: 'stale', checkedAt: t });
  assert.deepEqual(pageCoverage({ last_status: 'error', last_ok_at: null }), { state: 'failed', checkedAt: null });
  assert.deepEqual(pageCoverage({ last_status: 'error', last_ok_at: t }), { state: 'stale', checkedAt: t });
  assert.deepEqual(pageCoverage({ last_status: 'ok', last_ok_at: t }), { state: 'ok', checkedAt: t });
  assert.deepEqual(pageCoverage({ last_status: null, last_ok_at: null }), { state: 'unchecked', checkedAt: null });
});

test('the visitor address is read from the proxy only where there is one', () => {
  const req = (peer: string, xff?: string) => ({ socket: { remoteAddress: peer }, headers: xff ? { 'x-forwarded-for': xff } : {} }) as unknown as IncomingMessage;
  assert.equal(clientIp(req('127.0.0.1', '6.6.6.6, 9.9.9.9'), false), '9.9.9.9', 'the address the proxy added, not the ones the visitor sent');
  assert.equal(clientIp(req('::ffff:127.0.0.1', '9.9.9.9'), false), '9.9.9.9');
  assert.equal(clientIp(req('172.18.0.5', '9.9.9.9'), false), '172.18.0.5');
  assert.equal(clientIp(req('::ffff:172.18.0.5', '9.9.9.9'), true), '9.9.9.9', 'Docker: the proxy is another container');
  assert.equal(clientIp(req('8.8.8.8', '9.9.9.9'), true), '8.8.8.8', 'a public peer is never the proxy');
  assert.equal(clientIp(req('172.18.0.5'), true), '172.18.0.5');
  for (const junk of ['unknown', '9.9.9.9:80', '<script>', '9.9.9.9, ']) assert.equal(clientIp(req('127.0.0.1', junk), true), '127.0.0.1', `${junk} is not an address (#342)`);
  // A CDN before the proxy (#349): the last address is the CDN's.
  assert.equal(clientIp(req('172.18.0.5', '6.6.6.6, 9.9.9.9, 104.16.0.1'), 2), '9.9.9.9');
  assert.equal(clientIp(req('172.18.0.5', '9.9.9.9'), 2), '9.9.9.9', 'a shorter list than expected: the address the nearest proxy saw');
});

test('a line of IPv6 counts as one visitor, as an IPv4 address does (#342)', () => {
  assert.equal(limitKey('9.9.9.9'), '9.9.9.9');
  assert.equal(limitKey('::ffff:9.9.9.9'), '9.9.9.9');
  assert.equal(limitKey('2606:4700:0010:1::5'), limitKey('2606:4700:10:1:ffff:1:2:3'));
  assert.notEqual(limitKey('2606:4700:10:1::5'), limitKey('2606:4700:10:2::5'));
  assert.equal(limitKey('2606::1'), '2606:0:0:0');
});

test('every public page has a link preview, and robots.txt and the sitemap list them (#251)', () => {
  const web = new URL('../../web/', import.meta.url);
  const map = fs.readFileSync(new URL('sitemap.xml', web), 'utf8');
  assert.match(fs.readFileSync(new URL('robots.txt', web), 'utf8'), /^Sitemap: https:/m);
  for (const f of fs.readdirSync(web).filter((x) => x.endsWith('.html') && x !== '404.html')) {
    const html = fs.readFileSync(new URL(f, web), 'utf8');
    const url = `https://borderless.cyclebyte.dev/${f === 'index.html' ? '' : f.replace('.html', '')}`;
    assert.ok(html.includes(`<link rel="canonical" href="${url}">`), f);
    for (const p of ['og:title', 'og:description', 'og:url', 'og:image']) assert.ok(html.includes(`property="${p}"`), `${f} ${p}`);
    assert.ok(map.includes(`<loc>${url}</loc>`), f);
  }
  assert.ok(fs.existsSync(new URL('og.png', web)));
});

test('months ending with a day cross the year', () => {
  assert.deepEqual(monthsEnding('2026-02-15', 4), ['2025-11', '2025-12', '2026-01', '2026-02']);
  assert.equal(monthsEnding('2026-12-15').length, 12);
});

test('departments come from the title first, then the board department', () => {
  assert.equal(deptOf('Senior Backend Engineer'), 'eng');
  assert.equal(deptOf('Support Engineer'), 'sup');
  assert.equal(deptOf('Sales Engineer'), 'gtm');
  assert.equal(deptOf('Data Engineer'), 'dat');
  assert.equal(deptOf('Senior Product Designer'), 'pd');
  assert.equal(deptOf('Product Marketing Manager'), 'gtm');
  assert.equal(deptOf('Chief of Staff', ['Operations']), 'oth');
  assert.equal(deptOf('Associate', ['Engineering']), 'eng');
});

// ---------- server against a throwaway database ----------
const url = process.env.DATABASE_URL;
const skip = url ? false : 'DATABASE_URL not set';
const dbName = `borderless_apitest_${process.pid}`;
let admin: pg.Client, db: Pool, server: Server, base: string, webDir: string;
const formReads: FormRef[] = [];

const job = (id: string, extra: Partial<BoardPosting> = {}): BoardPosting => ({ externalId: id, title: `Backend Engineer ${id}`, url: `https://jobs.test/${id}`, location: 'Remote', departments: ['Engineering'], workplace: 'remote', description: `About ${id}`, postedAt: null, raw: {}, ...extra });
const get = async (p: string, headers: Record<string, string> = {}) => {
  const r = await fetch(base + p, { headers });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, headers: r.headers, text, json };
};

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
    [{ id: 'acme', name: 'Acme', website: 'https://acme.test', careers: { careers_url: 'https://acme.test/jobs' }, worldwide_hiring: { status: 'source_verified_worldwide', confidence: 'medium' }, tech_stack: { values: ['javascript'] }, company_size: { band: '51-250' } },
     { id: 'pageonly', name: 'Page Only', website: 'https://page.test', careers: { careers_url: 'https://page.test/careers' }, worldwide_hiring: { status: 'requires_verification' } }],
    { acme: { boards: [{ platform: 'greenhouse', token: 'acme', found_via: 'jobs_url' }] },
      pageonly: { boards: [], careers_page: { url: 'https://page.test/careers' } } },
  );
  const boardId = (await db.query('SELECT id FROM boards')).rows[0].id;
  const run = async (day: string, jobs: BoardPosting[]) => {
    const { rows: [r] } = await db.query(`INSERT INTO scan_runs (day, status, finished_at) VALUES ($1, 'running', null) RETURNING id`, [day]);
    await tx(db, (c) => applyBoardScan(c, { boardId, jobs, day, runId: r.id }));
    await db.query(`UPDATE scan_runs SET status = 'done', finished_at = now() WHERE id = $1`, [r.id]);
  };
  // Night 1 is the baseline; night 2 adds one role and closes another.
  await run('2026-03-01', [job('a', { postedAt: '2026-01-20T10:00:00Z' }), job('b'), job('c', { title: 'Account Executive' })]);
  await run('2026-03-02', [job('a', { postedAt: '2026-01-20T10:00:00Z' }), job('c', { title: 'Account Executive' }), job('d', { title: '<img src=x onerror=alert(1)>' })]);

  // A careers page read on the second night.
  await db.query(`INSERT INTO page_snapshots (company_id, day, content_hash, text) VALUES ('pageonly', '2026-03-02', 'abcdef0123456789abcdef', 'We hire anywhere: Staff Engineer')`);
  await db.query(`UPDATE careers_pages SET current_hash = 'abcdef0123456789abcdef', changed_on = '2026-03-02', last_status = 'ok' WHERE company_id = 'pageonly'`);

  webDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-web-'));
  await buildWeb({ to: path.join(webDir, 'built') });
  fs.writeFileSync(path.join(webDir, 'index.html'), '<!doctype html><title>t</title>');
  for (const page of ['about', 'privacy', 'features']) fs.writeFileSync(path.join(webDir, page + '.html'), `<!doctype html><title>${page}</title>`);
  fs.writeFileSync(path.join(webDir, 'manifest.webmanifest'), '{"name":"t"}');
  fs.mkdirSync(path.join(webDir, 'shots'));
  fs.writeFileSync(path.join(webDir, 'shots', 'a.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  // The employer's hiring system is not asked in a test: this stands in for it.
  const forms = formAnswers({ readers: { greenhouse: { from: 'feed', applyUrl: (r) => r.url, read: async (r) => { formReads.push(r); return [{ name: 'first_name', label: 'First Name', type: 'text', required: true, group: 'main' }]; } } } });
  server = createServer(db, { webDir, watchMs: 0, forms }); // the tests change the tables behind its back
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  if (skip) return;
  await new Promise((r) => server.close(r));
  await db.end();
  await admin.query(`DROP DATABASE ${dbName}`);
  await admin.end();
  fs.rmSync(webDir, { recursive: true, force: true });
});

test('/api/build names the deployed code, never cached', { skip }, async () => {
  const r = await get('/api/build');
  assert.equal(r.status, 200);
  assert.match(r.json.build, /^[\w-]{12}$/);
  assert.equal(r.headers.get('cache-control'), 'no-store');
});

test('pulse lists every company; baseline roles are not counted as new', { skip }, async () => {
  const r = await get('/api/pulse');
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-security-policy'), CSP);
  const P = r.json;
  assert.equal(P.asOf, '2026-03-02');
  assert.equal(P.trackingSince, '2026-03-01');
  assert.equal(P.months.at(-1), '2026-03');
  const acme = P.companies.find((c: any) => c.id === 'acme');
  assert.equal(acme.tracked, 'board');
  assert.equal(acme.open, 3);
  assert.equal(acme.new30, 1, 'only d is new; a, b and c were open on the first night');
  assert.equal(acme.closed30, 1);
  assert.deepEqual(acme.daily.at(-1), [1, 1]);
  const total = (ym: string) => acme.months[P.months.indexOf(ym)].reduce((x: any, y: any) => x + y, 0);
  assert.equal(total('2026-01'), 1, 'a is dated by its board');
  assert.equal(total('2026-03'), 1, 'd is dated by the night it appeared');
  assert.equal(Object.values<number>(acme.reach).reduce((a, b) => a + b, 0), acme.open, 'every open role is counted in one place (#410)');
  assert.equal(acme.undated, 1, 'c has no date and was there on the first night');
  const page = P.companies.find((c: any) => c.id === 'pageonly');
  assert.equal(page.tracked, 'page');
  assert.equal(page.open, null, 'unknown, not zero');
  assert.equal(page.months, null);
  assert.equal(page.reach, null, 'no board: where its roles can be done from is not known');
});

test('pulse answers 304 to a matching ETag and gzips when asked', { skip }, async () => {
  const first = await get('/api/pulse', { 'accept-encoding': 'gzip' });
  assert.equal(first.headers.get('content-encoding'), 'gzip');
  const etag = first.headers.get('etag');
  assert.ok(etag);
  assert.ok(etag.includes(webBuild(webDir)), 'a release changes the ETag (#248)');
  const again = await fetch(base + '/api/pulse', { headers: { 'if-none-match': etag } });
  assert.equal(again.status, 304);
});

test('company detail has open roles with states, closed roles and 30 days', { skip }, async () => {
  const r = await get('/api/companies/acme');
  assert.equal(r.status, 200);
  const d = r.json;
  assert.deepEqual(d.open.map((j: any) => [j.title.slice(0, 12), j.state]).sort(), [['<img src=x o', 'new'], ['Account Exec', 'open'], ['Backend Engi', 'open']]);
  assert.equal(d.open.find((j: any) => j.state === 'new').dept, 'eng', 'an odd title falls back to the board department');
  assert.equal(d.closed.length, 1);
  assert.equal(d.closed[0].closedOn, '2026-03-02');
  assert.equal(d.daily.length, 30);
  assert.equal(d.boards[0].trackedSince, '2026-03-01');
  assert.ok(d.open.every((j: any) => j.platform === 'greenhouse'), 'each role says which system it is read from');
  assert.ok(d.open.every((j: any) => j.facts && j.facts.v >= 1), 'facts read from the description');
  // A row from before facts were stored has them read from its text. Visiting writes nothing: the scanner stores them (#361).
  await db.query('UPDATE postings SET facts = NULL, skills = NULL, skills_key = NULL');
  await db.query(`UPDATE scan_runs SET finished_at = finished_at + interval '1 second'`); // a new scan: nothing kept from before
  const again = (await get('/api/companies/acme')).json;
  assert.deepEqual(again.open.map((j: any) => j.facts), d.open.map((j: any) => j.facts), 'the same as the stored ones');
  assert.ok(again.open.every((j: any) => j.facts && j.facts.v >= 1));
  const stored = async () => (await db.query('SELECT count(*)::int AS n FROM postings WHERE facts IS NOT NULL OR skills IS NOT NULL')).rows[0].n;
  for (const p of ['/api/open', '/api/postings/new?since=0', `/api/postings/${d.open[0].id}`, `/api/postings/brief?ids=${d.open[0].id}`, '/api/companies/acme/history']) assert.equal((await get(p)).status, 200, p);
  const mcp = await fetch(base + '/mcp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'search_open_roles', arguments: { scope: 'any', stack: ['python'] } } }) });
  assert.equal((await mcp.json()).result.isError, false);
  assert.equal(await stored(), 0);
  await refreshFacts(db);
  assert.ok(await stored() >= 3);
  assert.equal((await get('/api/companies/nope')).status, 404);
  assert.equal((await get('/api/companies/..%2Fetc')).status, 404);
});

test('postings list pages by id and a posting has its description and history', { skip }, async () => {
  const one = await get('/api/postings?company=acme&limit=2');
  assert.equal(one.json.postings.length, 2);
  assert.ok(one.json.next);
  const two = await get(`/api/postings?company=acme&limit=2&before=${one.json.next}`);
  assert.equal(two.json.postings.length, 1);
  assert.equal(two.json.next, null);
  const since = await get('/api/postings?since=2026-03-02&state=all');
  assert.deepEqual(since.json.postings.map((p: any) => p.url), ['https://jobs.test/d']);
  const p = await get(`/api/postings/${one.json.postings[0].id}`);
  assert.equal(p.status, 200);
  assert.match(p.json.description, /^About /);
  assert.equal(p.json.events[0].kind, 'opened');
  assert.equal((await get('/api/postings?since=yesterday')).status, 400);
  assert.equal((await get('/api/postings?state=deleted')).status, 400);
  for (const limit of ['1.5', '-1', 'x', '1e3']) assert.equal((await get(`/api/postings?limit=${limit}`)).status, 400, limit);
  assert.equal((await listPostings(db, { limit: 1.5 })).postings.length, 1);
  assert.equal((await get('/api/postings/999999')).status, 404);
});

test('the application form of a posting: read once from its board, and never for a closed role', { skip }, async () => {
  const { rows } = await db.query<{ id: string; external_id: string; closed: boolean }>('SELECT id, external_id, closed_on IS NOT NULL AS closed FROM postings ORDER BY external_id');
  const open = rows.find((r) => r.external_id === 'a')!, closed = rows.find((r) => r.closed)!;
  const r = await get(`/api/postings/${open.id}/form`);
  assert.equal(r.status, 200);
  assert.deepEqual({ ...r.json, form: { ...r.json.form, readAt: null } }, { id: Number(open.id), platform: 'greenhouse', url: 'https://jobs.test/a', closed: false, why: null,
    form: { platform: 'greenhouse', applyUrl: 'https://jobs.test/a', from: 'feed', readAt: null, board: 'acme', job: 'a', fields: [{ name: 'first_name', label: 'First Name', type: 'text', required: true, group: 'main' }] } });
  assert.match(r.headers.get('cache-control') ?? '', /public/);
  await get(`/api/postings/${open.id}/form`);
  assert.deepEqual(formReads.map((x) => [x.externalId, x.token, x.platform]), [['a', 'acme', 'greenhouse']]);
  const c = await get(`/api/postings/${closed.id}/form`);
  assert.deepEqual([c.status, c.json.form, c.json.why, c.json.closed], [200, null, 'closed', true]);
  assert.equal(formReads.length, 1);
  assert.equal((await get('/api/postings/999999/form')).status, 404);
  assert.equal((await get('/api/postings/abc/form')).status, 404);
  assert.equal((await fetch(`${base}/api/postings/${open.id}/form`, { method: 'POST' })).status, 405);
});

test('new postings: latest mark on a first visit, then open roles opened after it', { skip }, async () => {
  const first = await get('/api/postings/new');
  assert.equal(first.status, 200);
  assert.deepEqual(first.json.postings, []);
  const { rows: [ev] } = await db.query('SELECT max(id)::int AS max FROM posting_events');
  assert.equal(first.json.latest, ev.max, 'the mark is an event id');
  // An old mark (a posting id) after the baseline night's last posting: only d, still open (b closed on night 2).
  const ids = (await get('/api/postings?state=all')).json.postings.map((p: any) => p.id);
  const baselineMax = Math.min(...ids) + 2;
  const r = await get(`/api/postings/new?after=${baselineMax}`);
  assert.equal(r.json.total, 1);
  assert.deepEqual(r.json.postings.map((p: any) => p.url), ['https://jobs.test/d']);
  assert.deepEqual(r.json.postings[0].companies, ['acme']);
  assert.equal(r.json.postings[0].reopened, false);
  assert.ok(r.json.postings[0].facts, 'new postings carry their facts');
  assert.equal(r.json.postings[0].fact_text, undefined, 'the description is not sent');
  assert.equal(r.json.through, r.json.latest, 'all of it was sent');
  // From the very start: the baseline night is initial inventory, so still only d.
  assert.deepEqual((await get('/api/postings/new?since=0')).json.postings.map((p: any) => p.url), ['https://jobs.test/d']);
  assert.equal((await get(`/api/postings/new?since=${first.json.latest}`)).json.total, 0);
  assert.equal((await get('/api/postings/new?after=x')).status, 400);
  assert.equal((await get('/api/postings/new?since=1&limit=x')).status, 400);
});

test('GET /api/meaning: a row for each open role with a text, the same for everyone, and a 304 the next time (#588)', { skip }, async () => {
  const r = await fetch(`${base}/api/meaning`), m = unpackMeanings(await r.arrayBuffer());
  assert.deepEqual([r.status, r.headers.get('content-type'), r.headers.get('cache-control')], [200, 'application/octet-stream', 'public, no-cache']);
  const open = new Set((await get('/api/open')).json.rows.map((x: [number]) => x[0]));
  assert.ok(m.ids.length > 0 && m.dim === 128 && [...m.ids].every((id) => open.has(id)), 'only roles that /api/open has');
  const again = await fetch(`${base}/api/meaning?q=what+I+typed`, { headers: { 'if-none-match': r.headers.get('etag')! } });
  assert.equal(again.status, 304, 'nothing in the address changes the answer');
  assert.ok((await fetch(`${base}/api/meaning`, { method: 'POST' })).status >= 400);
});

test('GET /api/demand: one answer for everyone, whatever is asked, and a 304 the next time', async () => {
  const r = await get('/api/demand');
  assert.equal(r.status, 200);
  assert.match(r.json.day, /^\d{4}-\d\d-\d\d$/);
  assert.ok(Array.isArray(r.json.kinds) && typeof r.json.roles === 'number');
  assert.deepEqual((await get('/api/demand?kind=software&q=me')).json, r.json);
  const again = await fetch(base + '/api/demand', { headers: { 'if-none-match': r.headers.get('etag')! } });
  assert.equal(again.status, 304);
});

test('open list is compact rows with board to company map and an ETag', { skip }, async () => {
  const r = await get('/api/open');
  assert.equal(r.status, 200);
  const O = r.json;
  assert.deepEqual(O.fields, ['id', 'board', 'title', 'location', 'workplace', 'firstSeen', 'hash', 'limit', 'asks', 'posted']);
  assert.equal(O.rows.length, 3, 'b closed on night 2');
  const at = (row: any, f: any) => row[O.fields.indexOf(f)];
  assert.ok(O.rows.every((row: any) => O.boards[at(row, 'board')]?.includes('acme')));
  assert.ok(O.rows.every((row: any) => /^[0-9a-f]{16}$/.test(at(row, 'hash'))));
  assert.equal(O.rows.find((row: any) => at(row, 'title').startsWith('<img')).length, O.fields.length);
  const again = await fetch(base + '/api/open', { headers: { 'if-none-match': r.headers.get('etag')! } });
  assert.equal(again.status, 304);
});

test('postings by ids return descriptions; bad id lists are refused', { skip }, async () => {
  const { rows } = await db.query('SELECT id FROM postings ORDER BY id LIMIT 2');
  const ids = rows.map((x) => Number(x.id));
  const r = await get(`/api/postings?ids=${ids.join(',')}`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.postings.map((p: any) => p.id).sort((a: any, b: any) => a - b), ids);
  assert.ok(r.json.postings.every((p: any) => /^About /.test(p.description) && p.companies.includes('acme')));
  assert.equal((await get('/api/postings?ids=')).status, 400);
  assert.equal((await get('/api/postings?ids=1,x')).status, 400);
  assert.equal((await get(`/api/postings?ids=${Array.from({ length: 101 }, (_, i) => i + 1).join(',')}`)).status, 400);
});

test('posting briefs carry the official link, job system, dates and facts, without descriptions (#152, #168)', { skip }, async () => {
  const { rows } = await db.query(`SELECT id, url FROM postings WHERE closed_on IS NULL ORDER BY id`);
  const r = await get(`/api/postings/brief?ids=${rows.map((x) => x.id).join(',')}`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.postings.map((p: any) => [p.id, p.url]).sort((a: any, b: any) => a[0] - b[0]), rows.map((x) => [Number(x.id), x.url]));
  for (const p of r.json.postings) {
    assert.equal(p.platform, 'greenhouse');
    assert.equal(p.description, undefined, 'no description in a brief');
    assert.ok(p.facts && typeof p.facts === 'object');
    assert.ok('postedSource' in p && 'firstSeen' in p);
  }
  assert.equal((await get('/api/postings/brief')).status, 400);
  assert.equal((await get('/api/postings/brief?ids=1,x')).status, 400);
});

test('open list has job systems per board and careers-page roles only for companies without a board (#150)', { skip }, async () => {
  await db.query(`UPDATE careers_pages SET roles = $1 WHERE company_id = 'pageonly'`, [JSON.stringify([{ title: 'Support Lead', url: 'https://page.test/careers/1' }, { title: 'Writer', url: null }])]);
  await db.query(`UPDATE companies SET updated_at = now() WHERE id = 'pageonly'`);
  const O = (await get('/api/open')).json;
  assert.ok(Object.values(O.platforms).every((x) => x === 'greenhouse'));
  assert.deepEqual(O.pages, { pageonly: [['Support Lead', 'https://page.test/careers/1'], ['Writer', null]] });
  assert.ok(!JSON.stringify(O).includes('description'), 'no descriptions in the index');
});

test('careers pages list their text hash; one page returns its text', { skip }, async () => {
  const list = await get('/api/careers-pages');
  assert.deepEqual(list.json.pages.map((x: any) => [x.company, x.hash, x.changedOn, x.chars]), [['pageonly', 'abcdef0123456789', '2026-03-02', 32]]);
  const one = await get('/api/careers-pages/pageonly');
  assert.equal(one.status, 200);
  assert.equal(one.json.text, 'We hire anywhere: Staff Engineer');
  assert.equal(one.json.hash, 'abcdef0123456789');
  assert.equal((await get('/api/careers-pages/acme')).status, 404);
  assert.equal((await get('/api/careers-pages/..%2Fx')).status, 404);
  const pulse = (await get('/api/pulse')).json.companies.find((c: any) => c.id === 'pageonly');
  assert.equal(pulse.page.hash, 'abcdef0123456789');
});

test('page roles, culture, headquarters, news and role categories reach pulse and detail (#54, #62, #64, #66, #67)', { skip }, async () => {
  await db.query(`UPDATE careers_pages SET roles = $1, roles_none = false, roles_method = 'apply-links' WHERE company_id = 'pageonly'`,
    [JSON.stringify([{ title: 'Customer Support Specialist', url: 'https://page.test/careers#support' }, { title: 'Content Writer', url: null }])]);
  await db.query(`UPDATE companies SET links = $1, updated_at = now() WHERE id = 'pageonly'`,
    [{ culture: 'https://page.test/culture', feeds: ['https://page.test/feed'], hq: { city: 'Lisbon', country: 'Portugal', lat: 38.7, lon: -9.1, wikidata: 'Q1' } }]);
  await db.query(`INSERT INTO company_news (company_id, url, title, published_on, feed, first_seen) VALUES ('pageonly', 'https://page.test/blog/v5', 'Released v5.0', '2026-02-28', 'https://page.test/feed', '2026-03-02')`);
  const pulse = (await get('/api/pulse')).json;
  const pc = pulse.companies.find((c: any) => c.id === 'pageonly');
  assert.equal(pc.tracked, 'page');
  assert.equal(pc.open, 2, 'roles read off the careers page count as open');
  assert.equal(pc.page.roles, 2);
  assert.equal(pc.culture, 'https://page.test/culture');
  assert.equal(pc.hq.country, 'Portugal');
  assert.equal(pc.newsOn, '2026-02-28');
  assert.equal(pc.cats.csup, 1);
  assert.ok(pulse.categories.some((c: any) => c.key === 'csup' && c.label === 'Customer Support'));
  assert.equal(pulse.companies.find((c: any) => c.id === 'acme').cats.sales, 1, 'Account Executive is a sales role');
  const d = (await get('/api/companies/pageonly')).json;
  assert.deepEqual(d.page.roles.map((r: any) => r.title), ['Customer Support Specialist', 'Content Writer']);
  assert.ok(d.page.roles[0].cats.includes('csup'));
  assert.equal(d.page.method, 'apply-links');
  assert.deepEqual(d.news.map((n: any) => [n.title, n.day, n.approx]), [['Released v5.0', '2026-02-28', false]]);
  assert.deepEqual(d.feeds, ['https://page.test/feed']);
  // The latest articles of everyone, for a break (#411): two of each employer at most, newest first.
  await db.query(`INSERT INTO company_news (company_id, url, title, published_on, feed, first_seen) VALUES
    ('acme', 'https://acme.test/1', 'One', '2026-02-25', 'f', '2026-03-02'), ('acme', 'https://acme.test/2', 'Two', NULL, 'f', '2026-03-01'), ('acme', 'https://acme.test/3', 'Three', '2026-02-26', 'f', '2026-03-02'),
    ('acme', 'https://acme.test/4', 'Dated far ahead', '2999-01-01', 'f', '2026-03-02')`);
  assert.deepEqual((await get('/api/news')).json.articles.map((a: any) => [a.company, a.title, a.day, a.approx]),
    [['acme', 'Two', '2026-03-01', true], ['pageonly', 'Released v5.0', '2026-02-28', false], ['acme', 'Three', '2026-02-26', false]]);
  const acme = (await get('/api/companies/acme')).json;
  assert.ok(acme.open.every((j: any) => Array.isArray(j.cats)));
});

test('first load: the app’s modules are a few files that may be kept for good, and big API answers go out gzipped', { skip }, async () => {
  const web = path.join(webDir, 'built'); // built in before(): a build blocks this process for seconds, and idle connections die meanwhile
  const html = fs.readFileSync(path.join(web, 'index.html'), 'utf8');
  assert.match(html, /<link rel="preload" href="\/api\/pulse" as="fetch" crossorigin>/, 'Pulse starts loading with the page, not after the modules');
  const files = [...html.matchAll(/(?:href|src)="(js\/[^"]+)"/g)].map((m) => m[1]);
  assert.ok(files.length > 1 && files.length < 30, `${files.length} files instead of 77 modules (#346)`);
  for (const f of files) {
    const r = await fetch(`${base}/built/${f}`);
    assert.equal(r.status, 200, f);
    await r.arrayBuffer();
  }
  const own = createServer(db, { webDir: web, readOnce: true });
  await new Promise<void>((r) => own.listen(0, '127.0.0.1', r));
  const at = `http://127.0.0.1:${(own.address() as AddressInfo).port}`;
  try {
    const kept = async (p: string) => { const r = await fetch(at + p); await r.arrayBuffer(); return `${r.status} ${r.headers.get('cache-control')}`; };
    assert.equal(await kept(`/${files[0]}`), '200 public, max-age=31536000, immutable');
    assert.equal(await kept('/version.js'), '200 no-cache', 'a name without a hash is asked for again');
    assert.equal(await kept('/about'), '200 no-cache');
    const [review] = fs.readdirSync(path.join(web, 'js', 'owner'));
    assert.match(review, /^review-\w+\.js$/);
    assert.equal(await kept(`/js/owner/${review}`), '404 no-store', 'the owner’s tools are for the owner in this form too');
  } finally { own.closeAllConnections(); await new Promise((r) => own.close(r)); }

  const zipped = await fetch(base + '/api/companies/acme', { headers: { 'accept-encoding': 'gzip' } });
  assert.equal(zipped.headers.get('content-encoding'), 'gzip');
  assert.equal(zipped.headers.get('vary'), 'accept-encoding, cookie');
  assert.ok(Array.isArray((await zipped.json()).open));
  const plain = await fetch(base + '/api/companies/acme', { headers: { 'accept-encoding': 'identity' } });
  assert.equal(plain.headers.get('content-encoding'), null);
  assert.ok(Array.isArray((await plain.json()).open));
  const small = await fetch(base + '/api/companies/nope', { headers: { 'accept-encoding': 'gzip' } });
  assert.equal(small.headers.get('content-encoding'), null, 'a short answer is not worth compressing');
});

test('static files are served from web/ only; writes are refused', { skip }, async () => {
  const idx = await get('/');
  assert.equal(idx.status, 200);
  assert.match(idx.headers.get('content-type')!, /text\/html/);
  assert.equal(idx.headers.get('x-frame-options'), 'DENY');
  assert.match(idx.headers.get('content-security-policy')!, /frame-ancestors 'none'/);
  for (const page of ['/about', '/about/', '/privacy', '/about.html', '/features']) {
    const r = await get(page);
    assert.equal(r.status, 200, page);
    assert.match(r.headers.get('content-type')!, /text\/html/);
  }
  assert.equal((await get('/shots/a.jpg')).headers.get('content-type'), 'image/jpeg', 'screenshots on Features are JPEGs');
  const man = await get('/manifest.webmanifest');
  assert.equal(man.status, 200);
  assert.match(man.headers.get('content-type')!, /^application\/manifest\+json/, 'the PWA manifest has its own type');
  assert.equal((await get('/nope')).status, 404);
  assert.equal((await get('/..%2Fscanner%2Fpackage')).status, 404);
  assert.equal((await get('/..%2F..%2Fetc%2Fpasswd')).status, 404);
  assert.equal((await get('/%E0%A4%A')).status, 404);
  assert.equal((await get('/api/postings?since=2026-02-31')).status, 400);
  assert.equal((await get('/api/postings?since=2026-13-45')).status, 400);
  assert.equal((await get('/api/nothing')).status, 404);
  assert.equal((await fetch(base + '/api/pulse', { method: 'POST' })).status, 405);
});
