// What keeps many visitors cheap: one question to the database for all of them (#344, #347), company
// answers kept for a while (#345), turns for the MCP tools (#340), and skills read by the scan.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import pg from 'pg';
import { connect, migrate, tx } from '../src/db.ts';
import { syncCatalog } from '../src/sync.ts';
import { applyBoardScan } from '../src/scan.ts';
import { jobFacts } from '../../web/facts.ts';
import { skillsIn } from '../../web/skillwords.ts';
import { refreshFacts, postingSkills, storedFacts, SKILLS_VERSION } from '../src/facts.ts';
import { dataWatch, newPostings, openCache, pulseCache } from '../src/api.ts';
import { answerCache, companyAnswers } from '../src/answers.ts';
import { companyHistory } from '../src/intel.ts';
import { turns } from '../src/turns.ts';
import type { QueryResult } from 'pg';
import type { BoardPosting, Pool, Queryable } from '../src/types.ts';
import { part } from './make.ts';

/** A database that answers the watch's question with what `now` says, and counts. */
function fake(now: { key: string; labels?: string; latest?: number }) {
  const db = { asked: 0, hold: null as Promise<void> | null, async query(): Promise<QueryResult<any>> { db.asked++; const row = { key: now.key, labels: now.labels ?? '0', latest: String(now.latest ?? 0) }; await db.hold; return part({ rows: [row], rowCount: 1 }); } };
  return db;
}

test('a thousand visitors ask the database once; the owner and a write made here ask again (#344)', async () => {
  const now = { key: 'a' }, db = fake(now), watch = dataWatch(60_000);
  await Promise.all(Array.from({ length: 1000 }, () => watch(db)));
  assert.equal(db.asked, 1);
  now.key = 'b';
  assert.equal((await watch(db)).scan, 'a');
  assert.equal((await watch(db, { fresh: true })).scan, 'b');
  assert.equal((await watch(db)).scan, 'b', 'what one person was told counts for everyone');
  now.key = 'c';
  watch.stale();
  assert.equal((await watch(db)).scan, 'c');
  assert.equal(db.asked, 3);
  const short = dataWatch(5);
  await short(db); now.key = 'd';
  await new Promise((ok) => setTimeout(ok, 15)); // the 5 ms an answer is kept: time itself is what is tested
  assert.equal((await short(db)).scan, 'd', 'the time is up');
});

test('a question sent before a write does not hide the write (#344)', async () => {
  const now = { key: 'old' }, db = fake(now), watch = dataWatch(60_000);
  let go!: () => void;
  db.hold = new Promise((ok) => { go = ok; });
  const before = watch(db);
  now.key = 'new'; watch.stale(); db.hold = null;
  assert.equal((await watch(db)).scan, 'new');
  go();
  assert.equal((await before).scan, 'old');
  assert.equal((await watch(db)).scan, 'new');
});

test('company answers: made once for everyone, dropped with a new scan, never more than they may be (#345)', async () => {
  const now = { key: 's1' }, db = fake(now), watch = dataWatch(0), keep = answerCache({ watch, max: 2, keepMs: 60_000 });
  let made = 0;
  const get = (name: string, opts?: { fresh: boolean }) => keep(db, name, async () => { made++; await new Promise((ok) => setTimeout(ok, 5)); return { name }; }, opts);
  const all = await Promise.all(Array.from({ length: 200 }, () => get('a')));
  assert.equal(made, 1);
  assert.deepEqual(JSON.parse(zlib.gunzipSync(all[0]!.gz).toString()), { name: 'a' });
  assert.equal(all[0]!.body, '{"name":"a"}');
  await get('a', { fresh: true });
  assert.equal(made, 2, 'the owner gets a new one');
  await get('b'); await get('a'); await get('c'); // b was asked for the longest ago
  assert.equal(made, 4);
  await get('a'); assert.equal(made, 4);
  await get('b'); assert.equal(made, 5);
  now.key = 's2';
  await get('b'); assert.equal(made, 6, 'a new scan');
  // Neither nothing nor a failure is kept.
  assert.equal(await keep(db, 'none', async () => { made++; return null; }), null);
  await keep(db, 'none', async () => { made++; return null; });
  assert.equal(made, 8);
  await assert.rejects(keep(db, 'bad', async () => { throw new Error('away'); }), /away/);
  assert.ok(await keep(db, 'bad', async () => ({ ok: true })));
  // By size too: two of these do not fit.
  const small = answerCache({ watch, maxBytes: 3000 }); let n = 0;
  const big = (name: string) => small(db, name, async () => { n++; return { text: 'x'.repeat(1000) }; });
  await big('1'); await big('2'); await big('2'); assert.equal(n, 2);
  await big('1'); assert.equal(n, 3);
  const old = answerCache({ watch, keepMs: 0 }); n = 0;
  await old(db, 'x', async () => ({ n: n++ })); await old(db, 'x', async () => ({ n: n++ })); assert.equal(n, 2, 'a minute at most');
});

test('MCP tools take turns, and too many are sent away (#340)', async () => {
  const turn = turns(2, 3, () => new Error('too many questions'));
  let busy = 0, most = 0;
  const jobs = Array.from({ length: 6 }, (_, i) => turn(async () => { most = Math.max(most, ++busy); await new Promise((ok) => setTimeout(ok, 5)); busy--; if (i === 0) throw new Error('broke'); return i; }));
  const r = await Promise.allSettled(jobs);
  assert.equal(most, 2);
  assert.deepEqual(r.map((x) => x.status), ['rejected', 'fulfilled', 'fulfilled', 'fulfilled', 'fulfilled', 'rejected']);
  assert.match(String((r[5] as PromiseRejectedResult).reason.message), /too many questions/);
  assert.equal(await turn(async () => 'free'), 'free');
});

// ---------- database ----------
const url = process.env.DATABASE_URL;
const skip = url ? false : 'DATABASE_URL not set';
const dbName = `borderless_loadtest_${process.pid}`;
let admin: pg.Client, db: Pool, boardId: number;
const job = (id: string, extra: Partial<BoardPosting> = {}): BoardPosting => ({ externalId: id, title: `Engineer ${id}`, url: `https://x/${id}`, location: 'Remote', departments: [], workplace: 'remote', description: '5+ years of experience with TypeScript. We use PostgreSQL.', postedAt: null, raw: {}, ...extra });
const counted = () => { const q = { n: 0, query: (text: string, values?: unknown[]) => { q.n++; return db.query(text, values); } }; return q as unknown as Queryable & { n: number }; };
async function scan(day: string, jobs: BoardPosting[]) {
  const { rows: [r] } = await db.query('INSERT INTO scan_runs (day) VALUES ($1) RETURNING id', [day]);
  await tx(db, (c) => applyBoardScan(c, { boardId, jobs, day, runId: r.id }));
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
  await syncCatalog(db, [{ id: 'acme', name: 'Acme', website: 'https://acme.test', careers: {}, worldwide_hiring: {} }], { acme: { boards: [{ platform: 'greenhouse', token: 'acme' }] } });
  boardId = (await db.query('SELECT id FROM boards')).rows[0].id;
  await scan('2026-11-02', [job('a'), job('b')]);
});
after(async () => {
  if (skip) return;
  await db.end();
  await admin.query(`DROP DATABASE ${dbName}`);
  await admin.end();
});

test('a quote cut in the middle of an emoji is still stored: half of one is not JSON to PostgreSQL (#345)', { skip }, async () => {
  let cut = 0;
  // Every place the cut can fall, before the words and after them, for the skills and for the facts.
  for (let n = 80; n <= 170; n++) {
    for (const d of [`\u{1F680}${'a'.repeat(n)} Python `, `Python ${'a'.repeat(n)}\u{1F680} b`, `\u{1F680}${'a'.repeat(n)} must be based in Germany`, `must be based in Germany ${'a'.repeat(n)}\u{1F680} b`]) {
      if (/\\ud[89a-f]/.test(JSON.stringify([skillsIn('Engineer', d), jobFacts({ title: 'Engineer', description: d })]))) cut++;
      const [facts, skills] = storedFacts({ title: 'Engineer', location: 'Remote', workplace: 'remote', description: d }, 'x');
      await db.query('SELECT $1::jsonb, $2::jsonb', [facts, skills]);
    }
  }
  assert.ok(cut > 0, 'the rules do cut an emoji in half here');
});

test('skills and years come from the scan; an old or foreign row is read from its text (#345, #340)', { skip }, async () => {
  const read = async () => (await companyHistory(db, 'acme', { days: 90 }))!.roles.map((r) => [r.title, r.years, r.skills.map(([k]) => k), r.skills[0]?.[1]]);
  const first = await read();
  assert.deepEqual(first[0].slice(1), [5, ['typescript', 'postgres'], '5+ years of experience with TypeScript.']);
  const ids = (await db.query('SELECT id FROM postings ORDER BY id')).rows.map((r) => Number(r.id));
  assert.deepEqual((await postingSkills(db, ids)).get(ids[0]), ['typescript', 'postgres']);
  // Not read from the text again.
  await db.query(`UPDATE postings SET description = 'Nothing'`);
  assert.deepEqual(await read(), first);
  assert.deepEqual((await postingSkills(db, ids)).get(ids[0]), ['typescript', 'postgres']);
  // The version before this one changes the text and its hash, and knows nothing of the skills.
  await db.query(`UPDATE postings SET description = 'We write Python.', content_hash = 'feed' || content_hash, facts = jsonb_set(facts, '{v}', '1') WHERE id = $1`, [ids[0]]);
  const seen = () => read().then((x) => x.find((r) => r[0] === 'Engineer a')!.slice(1, 3));
  assert.deepEqual(await seen(), [null, ['python']]);
  assert.deepEqual((await postingSkills(db, ids)).get(ids[0]), ['python']);
  assert.match((await db.query('SELECT skills::text AS s FROM postings WHERE id = $1', [ids[0]])).rows[0].s, /typescript/, 'reading wrote nothing');
  assert.equal(await refreshFacts(db), 1);
  const { rows: [p] } = await db.query('SELECT skills, skills_key, left(content_hash, 16) AS hash FROM postings WHERE id = $1', [ids[0]]);
  assert.deepEqual(p.skills.map((s: string[]) => s[0]), ['python']);
  assert.equal(p.skills_key, `${SKILLS_VERSION}:${p.hash}`);
  assert.deepEqual(await seen(), [null, ['python']]);
  assert.equal(await refreshFacts(db), 0);
});

test('open tabs cost nothing while nothing happens, and hear of a new job after (#347)', { skip }, async () => {
  const q = counted(), watch = dataWatch(60_000);
  const { latest } = await newPostings(q, {}, watch);
  assert.equal(q.n, 1);
  const polls = await Promise.all(Array.from({ length: 300 }, () => newPostings(q, { since: latest, limit: 50 }, watch)));
  assert.equal(q.n, 1);
  assert.deepEqual(polls[0], { latest, since: latest, through: latest, total: 0, postings: [] });
  assert.deepEqual(polls[0], await newPostings(db, { since: latest, limit: 50 }), 'the same without the shortcut');
  await scan('2026-11-03', [job('a'), job('b'), job('c')]);
  watch.stale();
  const n = await newPostings(q, { since: latest }, watch);
  assert.deepEqual(n.postings.map((p) => p.title), ['Engineer c']);
  // A mark another process gave out a moment ago, not yet known here: it must not go back.
  const behind = dataWatch(60_000), mark = (await newPostings(q, {}, behind)).latest;
  await scan('2026-11-04', [job('a'), job('b'), job('c'), job('d')]);
  const ahead = (await newPostings(db)).latest;
  assert.ok(ahead > mark);
  assert.equal((await newPostings(q, { since: ahead }, behind)).through, ahead);
});

test('with everything kept, the lists and a company are answered without the database', { skip }, async () => {
  const q = counted(), watch = dataWatch(60_000), pulse = pulseCache(watch), open = openCache(watch), company = companyAnswers(watch);
  const all = () => Promise.all([pulse(q), open(q), company.detail(q, 'acme'), company.history(q, 'acme', 90)]);
  const [p, , d] = await all();
  const n = q.n;
  for (let i = 0; i < 20; i++) await all();
  assert.equal(q.n, n);
  assert.equal(JSON.parse(d!.body).open.length, 4);
  // The owner's change, seen from another process: at once for the owner, and then for everyone.
  await db.query(`UPDATE companies SET name = 'Acme Two', updated_at = now()`);
  assert.equal((await pulse(q)).key, p.key);
  assert.match((await pulse(q, { fresh: true })).body, /Acme Two/);
  assert.match((await pulse(q)).body, /Acme Two/);
  assert.match((await company.detail(q, 'acme'))!.body, /Acme Two/);
});
