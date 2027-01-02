// What job boards and careers pages can answer with, and what a scan makes of it: a reply that is cut short (#455),
// one that is no list at all (#457), a place that is only a number of places (#456), and half an emoji (#454).
// The adapters run as they are; only the connection is replaced. The scans need DATABASE_URL.

import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import { fetchJobs, PLATFORMS } from '../src/ats/index.ts';
import { FORM_READERS } from '../src/ats/forms.ts';
import { createAdmin } from '../src/admin.ts';
import { companyDetail, postingDetail, postingFormRef, untrackedRoles } from '../src/api.ts';
import { connect, migrate } from '../src/db.ts';
import { safeJson } from '../src/facts.ts';
import { getHtml } from '../src/http.ts';
import { issueFor } from '../src/reports.ts';
import { runScan } from '../src/scan.ts';
import { syncCatalog } from '../src/sync.ts';
import type { JobBoards, Pool, SeedCompany } from '../src/types.ts';

// ---------- an internet of one server ----------
type Reply = { body: string; type?: string };
let answer: (u: URL) => Reply = () => ({ body: '' });
const json = (v: unknown): Reply => ({ body: JSON.stringify(v), type: 'application/json' });
const html = (body: string): Reply => ({ body, type: 'text/html' });
const rss = (body: string): Reply => ({ body: `<?xml version="1.0"?><rss version="2.0"><channel>${body}</channel></rss>`, type: 'application/rss+xml' });
const server = http.createServer((req, res) => { const a = answer(new URL(String(req.headers['x-real']))); res.writeHead(200, { 'content-type': a.type ?? 'text/html' }); res.end(a.body); });

const url = process.env.DATABASE_URL;
const skip = url ? false : 'DATABASE_URL not set';
const dbName = `borderless_replies_${process.pid}`;
let admin: pg.Client, db: Pool;

before(async () => {
  await new Promise<void>((ok) => { server.listen(0, '127.0.0.1', ok); });
  const port = (server.address() as AddressInfo).port;
  mock.method(dns, 'lookup', async () => [{ address: '93.184.216.34', family: 4 }]);
  mock.method(https, 'request', (u: URL, o: http.RequestOptions, cb: (res: http.IncomingMessage) => void) => http.request({ host: '127.0.0.1', port, method: o.method, headers: { ...o.headers as http.OutgoingHttpHeaders, 'x-real': u.href }, signal: o.signal }, cb));
  if (skip) return;
  admin = new pg.Client({ connectionString: url });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${dbName}`);
  const u = new URL(url!);
  u.pathname = `/${dbName}`;
  db = connect(u.toString());
  await migrate(db);
});
after(async () => {
  mock.restoreAll();
  server.close();
  if (skip) return;
  await db.end();
  await admin.query(`DROP DATABASE ${dbName}`);
  await admin.end();
});

const items = (n: number, pad = 0) => Array.from({ length: n }, (_, i) => `<item><title>Role ${i}</title><guid>${i}</guid><link>https://a.test/${i}</link><description>${'x'.repeat(pad)}</description></item>`).join('');
const read = (platform: string, a: Reply) => { answer = () => a; return fetchJobs(platform, platform === 'workday' ? 'acme.wd1/Careers' : 'acme', { pause: 0 }); };

// ---------- cut short ----------
test('a Teamtailor feed of exactly a hundred roles is taken as cut short, as is one longer than is read (#455)', async () => {
  const of = async (a: Reply): Promise<[number, boolean]> => { const r = await read('teamtailor', a); return [r.length, r.truncated]; };
  assert.deepEqual(await of(rss(items(99))), [99, false]);
  assert.deepEqual(await of(rss(items(100))), [100, true]);
  assert.deepEqual(await of(rss(items(101))), [101, false], 'more than a hundred: then a hundred is not its limit');
  const [n, cut] = await of(rss(items(60, 80_000)));
  assert.ok(n < 60);
  assert.equal(cut, true);
});

test('what reads a page is told when it was cut, and does not take a part for the whole (#455)', async () => {
  answer = () => html('x'.repeat(1000));
  assert.deepEqual([(await getHtml('https://a.test/', { maxBytes: 1000 })).cut, (await getHtml('https://a.test/', { maxBytes: 999 })).cut], [false, true]);
  const entry = (i: number, pad: number) => `<entry><id>${i}</id><title>Role ${i}</title><link href="https://a.test/${i}"/><content>${'x'.repeat(pad)}</content></entry>`;
  const atom = (n: number, pad: number): Reply => ({ body: `<feed xmlns="http://www.w3.org/2005/Atom">${Array.from({ length: n }, (_, i) => entry(i, pad)).join('')}</feed>`, type: 'application/atom+xml' });
  const few = await read('homerun', atom(2, 10)), many = await read('homerun', atom(40, 100_000));
  assert.deepEqual([few.map((j) => [j.externalId, j.title, j.url]), few.truncated], [[['0', 'Role 0', 'https://a.test/0'], ['1', 'Role 1', 'https://a.test/1']], false]);
  assert.ok(many.length < 40 && many.truncated);
  answer = () => html(`<form id="application-form"><li class="application-question"><div class="application-label">Name</div><div class="application-field"><input name="name"></div></li>${' '.repeat(3_000_001)}`);
  const ref = { id: 1, url: 'https://jobs.lever.co/acme/abc', externalId: 'abc', platform: 'lever', token: 'acme', closed: false };
  await assert.rejects(FORM_READERS.lever.read(ref), /longer than is read/, 'half a form is not the form');
});

// ---------- not a list ----------
/** What each system sends when it has no openings. */
const EMPTY: Record<string, Reply> = {
  greenhouse: json({ jobs: [], meta: { total: 0 } }), lever: json([]), ashby: json({ jobs: [], apiVersion: '1' }), workable: json({ name: 'Acme', description: null, jobs: [] }),
  recruitee: json({ offers: [] }), smartrecruiters: json({ offset: 0, limit: 100, totalFound: 0, content: [] }), breezy: json([]), teamtailor: rss('<title>Acme</title>'),
  workday: json({ total: 0, jobPostings: [], facets: [] }), rippling: json([]), bamboohr: json({ meta: { totalCount: 0 }, result: [] }), pinpoint: json({ data: [] }), gem: json([]),
  homerun: { body: '<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Acme</title></feed>', type: 'application/atom+xml' },
};
test('every system: an empty board is empty, and a maintenance page or an error sent as 200 is a failed read (#457)', async () => {
  assert.deepEqual(Object.keys(EMPTY).sort(), Object.keys(PLATFORMS).sort(), 'every system is here');
  for (const [platform, empty] of Object.entries(EMPTY)) {
    const r = await read(platform, empty);
    assert.deepEqual([r.length, r.total, r.truncated], [0, 0, false], platform);
    const bad = [html('<html><body>We are down for maintenance</body></html>'), json({ error: 'maintenance' }), json({ jobs: null, offers: null, content: null, result: null, data: null, jobPostings: null }), json(null), { body: '', type: 'text/html' }];
    for (const b of bad) await assert.rejects(read(platform, b), `${platform} given ${b.body.slice(0, 40) || 'nothing'}`);
  }
  await assert.rejects(read('greenhouse', json({ jobs: [{ headline: 'Engineer' }, { headline: 'Designer' }] })), /not a list of jobs/, 'rows that are no jobs are not an empty board');
});

test('every system: jobs whose id is gone are not a list, and never one job called "undefined" (#550)', async () => {
  const no = [{}, { id: null, uuid: null, shortcode: null }, { id: '', uuid: '', shortcode: '' }], title = { title: 'Engineer', text: 'Engineer', name: 'Engineer', jobOpeningName: 'Engineer' };
  const list = (rows: object[]): Record<string, unknown> => ({ greenhouse: { jobs: rows }, lever: rows, ashby: { jobs: rows }, workable: { jobs: rows }, recruitee: { offers: rows }, smartrecruiters: { totalFound: rows.length, content: rows }, breezy: rows,
    workday: { total: rows.length, jobPostings: rows }, rippling: rows, bamboohr: { result: rows }, pinpoint: { data: rows }, gem: rows });
  for (const platform of Object.keys(EMPTY).filter((p) => p !== 'teamtailor' && p !== 'homerun')) {
    const rows = (ids: object[]) => json(list(ids.map((x) => ({ ...title, ...x })))[platform]);
    for (const x of no) await assert.rejects(read(platform, rows([x, x])), /not a list of jobs/, `${platform} ${JSON.stringify(x)}`);
    const some = await read(platform, rows([{ id: 0, uuid: 0, externalPath: '0' }, ...no]));
    assert.deepEqual(some.map((j) => j.externalId), ['0'], `${platform}: a number is an id, also 0`);
  }
});

test('Workday: a number of places is not an office (#456)', async () => {
  const of = async (locationsText: string | null, remoteType?: string) => (await read('workday', json({ total: 1, jobPostings: [{ title: 'Engineer', externalPath: '/job/1', locationsText, remoteType }] })))[0].workplace;
  for (const [place, remoteType, want] of [[null, undefined, null], ['3 Locations', undefined, null], ['1 location', undefined, null], ['Multiple Locations', undefined, null], ['3 Locations', 'Remote', 'remote'], ['3 Locations', 'Hybrid', 'hybrid'], ['Berlin', undefined, 'onsite'], ['Remote - US', undefined, 'remote'], ['100 Locations Drive, Austin', undefined, 'onsite']] as const) {
    assert.equal(await of(place, remoteType), want, `${place} / ${remoteType}`);
  }
});

// ---------- what a scan makes of them ----------
const co = (id: string): SeedCompany => ({ id, name: id, website: `https://${id}.example` });
const board = (platform: string, token: string) => ({ boards: [{ platform, token }] });
const quiet = { log: () => {} };

test('a maintenance page on a board of two roles closes nothing and is an error on that board (#457)', { skip }, async () => {
  await syncCatalog(db, [co('small')], { small: board('teamtailor', 'careers.small.example') });
  answer = () => rss(items(2));
  assert.equal((await runScan(db, quiet)).opened, 2);
  answer = () => html('<html>Scheduled maintenance</html>');
  const s = await runScan(db, quiet), c = (await companyDetail(db, 'small'))!;
  assert.deepEqual([s.closed, s.board_errors, c.open.length, c.coverage?.state], [0, 1, 2, 'stale']);
});

test('a role whose address no visitor can open keeps its place, without the address (#577)', { skip }, async () => {
  await syncCatalog(db, [co('links')], { links: board('greenhouse', 'links') });
  const urls = ['https://x.test/1', 'javascript:alert(1)', 'data:text/html,hi', '/jobs/4', 'https://', ' HTTP://x.test/6 ', null, 'mailto:jobs@x.test'];
  const feed = (of: (string | null)[]) => () => json({ jobs: of.map((u, i) => ({ id: i + 1, title: `Role ${i + 1}`, absolute_url: u, location: { name: 'Remote' } })) });
  const only = { ...quiet, only: ['links'] }, stored = async () => (await db.query(`SELECT p.url, p.closed_on FROM postings p JOIN boards b ON b.id = p.board_id WHERE b.token = 'links' ORDER BY p.external_id::int`)).rows;
  answer = feed(urls);
  const s = await runScan(db, only);
  assert.deepEqual([s.opened, s.closed, s.board_errors], [8, 0, 0]);
  assert.deepEqual((await stored()).map((r) => r.url), ['https://x.test/1', null, null, null, null, 'HTTP://x.test/6', null, null]);
  // An address that was good and is not any more goes; the role does not.
  answer = feed(['data:text/html,hi', ...urls.slice(1)]);
  const again = await runScan(db, only);
  assert.deepEqual([again.opened, again.closed, again.changed], [0, 0, 0]);
  assert.ok((await stored()).every((r) => r.closed_on === null));
  assert.equal((await stored())[0].url, null);
  assert.equal((await companyDetail(db, 'links'))!.open.length, 8);
});

test('one careers page that cannot be saved costs that page, not the scan (#454)', { skip }, async () => {
  const page = (id: string): JobBoards[string] => ({ boards: [], careers_page: { url: `https://${id}.example/careers` } });
  await syncCatalog(db, [co('emoji'), co('broken'), co('fine'), co('feed')], { emoji: page('emoji'), broken: page('broken'), fine: page('fine'), feed: page('feed') }, { links: { feed: { feeds: ['https://feed.example/rss'] } } });
  await db.query(`ALTER TABLE page_snapshots ADD CONSTRAINT refuses CHECK (company_id <> 'broken')`);
  answer = (u) => (u.pathname === '/rss' ? rss(`<item><title>News</title><link>https://feed.example/1</link><pubDate>${new Date(Date.now() - 86_400_000).toUTCString()}</pubDate></item>`)
    : html(`<script type="application/ld+json">{"@type":"JobPosting","title":"Senior Engineer ${u.hostname === 'emoji.example' ? '\\ud83d' : ''}","url":"/jobs/1"}</script><h1>Careers at ${u.hostname}</h1>`));
  const s = await runScan(db, quiet);
  assert.deepEqual([s.pages, s.page_errors, s.news], [4, 1, 1], 'the steps after the pages ran too');
  const { rows } = await db.query('SELECT company_id AS id, last_status AS status, roles FROM careers_pages ORDER BY 1');
  assert.deepEqual(rows.map((r) => [r.id, r.status]), [['broken', 'error'], ['emoji', 'ok'], ['feed', 'ok'], ['fine', 'ok']]);
  assert.deepEqual(rows[1].roles, [{ title: 'Senior Engineer', url: 'https://emoji.example/jobs/1' }], 'half an emoji is left out, the role is not');
  assert.equal((await db.query('SELECT status FROM scan_runs ORDER BY id DESC LIMIT 1')).rows[0].status, 'done');
  await db.query('ALTER TABLE page_snapshots DROP CONSTRAINT refuses');
});

test('the day of each Zoho role is read once from its own page, and one opened over a year ago is not listed (#503)', { skip }, async () => {
  const at = 'https://acme.zohorecruit.com/jobs/Careers', ids = ['687437000017888001', '687437000017888002', '687437000017888003'], day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
  const jobs = ids.map((id, i) => ({ Remote_Job: true, Posting_Title: `Engineer ${'ABC'[i]}`, id, Publish: true })), opened: Record<string, string> = { [ids[0]]: day(900), [ids[1]]: day(5) };
  const asked: string[] = [];
  answer = (u) => { const id = ids.find((x) => u.pathname.endsWith(x)); if (id) asked.push(id); return html(id ? (opened[id] ? `\\x22Date_Opened\\x22:\\x22${opened[id].replaceAll('-', '\\-')}\\x22` : '') : `<input value="${JSON.stringify(jobs).replaceAll('"', '&#34;')}" id="jobs">`); };
  await syncCatalog(db, [co('zoho')], { zoho: { boards: [], careers_page: { url: at } } });
  await runScan(db, { ...quiet, only: ['zoho'] });
  assert.deepEqual([...asked].sort(), ids);
  assert.deepEqual((await companyDetail(db, 'zoho'))!.page!.roles!.map((r) => [r.title, r.posted]), [['Engineer B', day(5)], ['Engineer C', null]], 'no day found is not old');
  await runScan(db, { ...quiet, only: ['zoho'] });
  assert.equal(asked.length, 3, 'not read again');
});

test('what the employer’s own page says about the office fills in where its postings say nothing (#508)', { skip }, async () => {
  await syncCatalog(db, [co('stripe'), co('other')], { stripe: board('greenhouse', 'stripe'), other: board('greenhouse', 'other') });
  const job = (id: number, title: string, place: string) => ({ id, title, absolute_url: `https://x.test/${id}`, location: { name: place } });
  answer = () => json({ jobs: [job(1, 'Frontend Engineer', 'N/A'), job(2, 'Support Agent', 'Remote in Ireland'), job(3, 'Engineer (Remote)', 'N/A')] });
  await runScan(db, { ...quiet, only: ['stripe', 'other'] });
  const { rows } = await db.query(`SELECT b.token, p.external_id AS id, p.workplace FROM postings p JOIN boards b ON b.id = p.board_id WHERE b.token IN ('stripe', 'other') ORDER BY 1, 2`);
  const of = (t: string) => rows.filter((r) => r.token === t).map((r) => r.workplace);
  assert.deepEqual([of('stripe')[0], of('other')[0]], ['hybrid', null], 'only for the board that was checked');
  assert.ok(of('stripe').slice(1).every((w) => w !== 'hybrid'), 'one that says remote stays remote');
  assert.deepEqual((await companyDetail(db, 'stripe'))!.open.map((j) => j.title).sort(), ['Engineer (Remote)', 'Support Agent'], 'an office role is in no list (#511)');
});

test('a careers page longer than is read does not say there are no openings (#455)', { skip }, async () => {
  await syncCatalog(db, [co('long'), co('short')], { long: { boards: [], careers_page: { url: 'https://long.example/careers' } }, short: { boards: [], careers_page: { url: 'https://short.example/careers' } } });
  answer = (u) => html(`<p>There are currently no open positions in sales.</p>${u.hostname === 'long.example' ? '<i></i>'.repeat(450_000) : ''}`);
  await runScan(db, quiet);
  assert.deepEqual((await db.query(`SELECT company_id AS id, roles, roles_none AS none FROM careers_pages WHERE company_id IN ('long', 'short') ORDER BY 1`)).rows, [{ id: 'long', roles: null, none: false }, { id: 'short', roles: [], none: true }]);
});

test('half an emoji anywhere in a posting, a change or a saved label is stored without it (#454)', { skip }, async () => {
  assert.deepEqual(JSON.parse(safeJson({ 'a\ud83d': 'x \ud83d', ok: '😀', nul: 'a\u0000b', path: 'c:\\ud83d \\u0000' })), { a: 'x', ok: '😀', nul: 'ab', path: 'c:\\ud83d \\u0000' });
  await syncCatalog(db, [co('half')], { half: board('greenhouse', 'half') });
  const job = (title: string, more = {}) => json({ jobs: [{ id: 1, title, absolute_url: 'https://x.test/1', location: { name: 'Remote' }, ...more }] });
  answer = () => job('Dev', { metadata: [{ 'na\ud83dme': 'Team \ud83d' }] });
  assert.equal((await runScan(db, quiet)).board_errors, 0);
  answer = () => job('Dev \ud83d two');
  assert.deepEqual((({ board_errors, changed }) => [board_errors, changed])(await runScan(db, quiet)), [0, 1]);
  const { rows: [p] } = await db.query(`SELECT p.id, p.content_hash, p.raw, (SELECT e.detail FROM posting_events e WHERE e.posting_id = p.id AND e.kind = 'changed') AS detail FROM postings p JOIN boards b ON b.id = p.board_id WHERE b.token = 'half'`);
  assert.deepEqual([p.raw.title, p.detail.title], ['Dev  two', { from: 'Dev', to: 'Dev  two' }]);

  const a = createAdmin(db, { seed: () => [], jobBoards: () => ({}), sync: async () => undefined as never });
  const label = { scope: 'worldwide', evidence: 'Work from anywhere \ud83c', regions: ['EU \ud83c'] };
  assert.deepEqual(await a.saveLabels([{ id: p.id, hash: p.content_hash.slice(0, 16), promptVersion: 'v1', model: 'm', result: label }]), { received: 1, saved: 1 });
  await a.labelPosting(p.id, label);
  assert.deepEqual((await db.query('SELECT result FROM labels WHERE posting_id = $1', [p.id])).rows.map((r) => [r.result.evidence, r.result.regions]), [['Work from anywhere', ['EU']], ['Work from anywhere', ['EU']]]);
});

// ---------- a board nobody reads any more ----------
test('a role on a board the employer left is not said to be open: the last day it was seen is (#487)', { skip }, async () => {
  const job = (id: number) => ({ id, title: `Dev ${id}`, absolute_url: `https://x.test/${id}`, location: { name: 'Remote' } });
  await syncCatalog(db, [co('moved')], { moved: board('greenhouse', 'moved') });
  answer = () => json({ jobs: [job(1), job(2)] });
  await runScan(db, quiet);
  answer = () => json({ jobs: [job(1)] });
  await runScan(db, quiet);
  const ids = (await db.query<{ id: string }>(`SELECT p.id FROM postings p JOIN boards b ON b.id = p.board_id WHERE b.token = 'moved' ORDER BY p.external_id`)).rows.map((r) => r.id);
  await db.query(`UPDATE postings SET first_seen = '2026-12-01', last_seen = '2026-12-20' WHERE id = ANY($1)`, [ids]);
  const said = async () => {
    const listed = (await untrackedRoles(db)).roles.filter(([id]) => ids.includes(String(id))).map(([id, seen]) => [ids.indexOf(String(id)), seen]);
    return [listed, (await postingDetail(db, ids[0]))?.tracked_until, (await postingFormRef(db, ids[0]))?.trackedUntil];
  };
  assert.deepEqual(await said(), [[], null, null]);
  await syncCatalog(db, [co('moved')], { moved: board('ashby', 'moved') });
  assert.deepEqual(await said(), [[[0, '2026-12-20']], '2026-12-20', '2026-12-20'], 'one that closed before the move stays closed');
  await db.query(`UPDATE postings SET last_seen = current_date - 365 WHERE id = $1`, [ids[0]]);
  const [listed, alone] = await said();
  assert.deepEqual([listed, typeof alone], [[], 'string'], 'after a year it leaves the list, and its own page still says it');
  await syncCatalog(db, [co('moved')], { moved: board('greenhouse', 'moved') });
  assert.deepEqual(await said(), [[], null, null], 'its old board is read again');
  const report = (trackedUntil: string | null) => issueFor({ id: 1, title: 'Dev', url: 'https://x.test/1', closedOn: null, trackedUntil }, 'closed', '').body;
  assert.match(report('2026-12-20'), /Closed on \| not known: its board is not read any more, last seen `2026-12-20`/);
  assert.match(report(null), /Closed on \| still open/);
});
