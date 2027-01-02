// What the page's own store.ts writes for documents and the tracker, all or nothing (#381, #394).
// Apart from browser-data.test.ts, whose resets tell every store in the process to stop writing.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { data, db as fakeDb } from './fake-idb.ts';
import * as store from '../../web/store.ts';
import { exportAll } from '../../web/backup-io.ts';
import { createDocuments } from '../../web/documents.ts';
import { createTracker } from '../../web/tracker.ts';
import { limitOf } from '../../web/avoid.ts';
import { mergeKv } from '../../web/backup.ts';
import { createKeeper, keep, merge3, onTrouble, retryNow, trouble } from '../../web/keeper.ts';
import { page } from './fake-dom.ts';
import { part, until, wrong } from './make.ts';
import type { KvSchema } from '../../web/store.ts';
import type { Tracker } from '../../web/tracker.ts';
import type { JobRecord } from '../../web/types.ts';

const kv = () => data.get('kv') ?? new Map();
// Enough of a page for the dialog and the tracker's activity clock.
page({ visible: false });

// ---------- #381 ----------
test('documents: two tabs adding at once keep both, and a file never stays without its entry (#381)', async () => {
  const tracker = part<Tracker>({ data: { jobs: {} }, forgetDoc() {}, setDocs() {} });
  const a = createDocuments({ tracker }), b = createDocuments({ tracker }), txt = (name: string) => new File([`words of ${name}`], name, { type: 'text/plain' });
  await Promise.all([a.load(), b.load()]);
  const [x, y] = await Promise.all([a.addFile(txt('a.txt')), b.addFile(txt('b.txt'))]);
  assert.deepEqual(Object.keys(kv().get('documents')).sort(), [x.id, y.id].sort());
  // The list cannot be written: neither is the file.
  const before = [...kv().keys()].sort();
  await assert.rejects(store.update('kv', 'documents', (x) => x!, { put: [['docfile:z', { type: 't', data: 'd' }], ['fail-here' as 'docfile:x', { type: '', data: '' }]] }));
  assert.deepEqual([...kv().keys()].sort(), before);
  await a.remove(x.id);
  assert.equal(kv().has(`docfile:${x.id}`), false);
  assert.equal(kv().has(`docfile:${y.id}`), true);
  // One left over from before is in no backup, and goes.
  await store.put('kv', 'docfile:lost', { type: 't', data: 'd' });
  const keys = Object.keys((await exportAll()).kv);
  assert.ok(!keys.includes('docfile:lost') && keys.includes(`docfile:${y.id}`));
  await store.pruneFiles();
  assert.deepEqual([...kv().keys()].filter((k) => k.startsWith('docfile:')), [`docfile:${y.id}`]);
});

// ---------- #394, #362 ----------
test('what you do before a slow store answers is kept with what it held, not written over it (#394)', async () => {
  await store.put('kv', 'tracker', { jobs: { 1: { key: '1', title: 'Old', appliedAt: '2026-12-01T12:00:00Z', prepMs: 5 } }, opens: [], browse: {}, away: { acme: { at: 'x' } }, rev: 4, applyFix: { at: 'x', keys: [], done: true, ordered: true } });
  const t = createTracker(), loading = t.load();
  t.setSaved({ id: 1 }, true); t.setSaved({ id: 2, title: 'New' }, true); t.setAway('globex', true);
  await loading; await t.flush();
  const now = kv().get('tracker');
  assert.equal(now.jobs[1].appliedAt, '2026-12-01T12:00:00Z');
  assert.ok(now.jobs[1].savedAt && now.jobs[2].savedAt);
  assert.deepEqual(Object.keys(now.away).sort(), ['acme', 'globex']);
  // A posting two employers share goes with either one you hide (#362).
  assert.equal(t.isHidden({ id: 9, companies: ['other', 'globex'] }), true);
  assert.equal(t.isHidden({ id: 9, companies: ['other'] }), false);
});

// ---------- #459, #460 ----------
/** The next `n` transactions of this kind end in an error. */
function breakStore(mode: 'readonly' | 'readwrite', n: number) {
  const real = fakeDb.transaction;
  fakeDb.transaction = (names: string | string[], m = 'readonly') => {
    if (m === mode && n > 0) { n--; throw new Error('disk trouble'); }
    return real(names, m);
  };
  return () => { fakeDb.transaction = real; };
}

test('a failed read is no empty history: nothing goes over it, and it is there once a read works (#460)', async () => {
  const jobs = Object.fromEntries(Array.from({ length: 40 }, (_, i): [string, JobRecord] => [`j${i}`, { key: `j${i}`, title: `Role ${i}`, appliedAt: '2026-12-01T12:00:00Z', prepMs: 5, events: [{ type: 'submitted', at: '2026-12-01T12:00:00Z' }] }]));
  await store.put('kv', 'tracker', part({ jobs, opens: [], browse: { '2026-12-01': 50 }, rev: 9, applyFix: { at: 'x', keys: [], done: true, ordered: true } }));
  const mend = breakStore('readonly', Infinity), t = createTracker();
  await t.load();
  assert.equal(t.ready(), false);
  t.setSaved({ id: 7, title: 'New' }, true);
  await t.flush();
  assert.equal(Object.keys(kv().get('tracker').jobs).length, 40);
  assert.equal(trouble(), 'read');
  mend();
  await retryNow();
  await t.flush();
  const now = kv().get('tracker');
  assert.equal(Object.keys(now.jobs).length, 41);
  assert.ok(now.jobs[7].savedAt && now.rev > 9);
  assert.equal(Object.keys(t.data.jobs).length, 41);
  assert.equal(trouble(), null);
  // Another tab wrote, and this one could not read it: what it writes next goes on top of that all the same, and nothing counts twice.
  await store.put('kv', 'tracker', { ...now, jobs: { ...now.jobs, other: { key: 'other', title: 'From the other tab', savedAt: 'x', prepMs: 1 } }, rev: now.rev + 5, by: 'other' });
  const again = breakStore('readonly', 1);
  await t.reread();
  t.setSaved({ id: 8 }, true);
  await t.flush();
  assert.ok(kv().get('tracker').jobs[8].savedAt && kv().get('tracker').jobs.other);
  again();
  await retryNow(); await t.flush();
  const last = kv().get('tracker');
  assert.ok(last.jobs.other && last.jobs[8].savedAt);
  assert.deepEqual([last.jobs.j1.prepMs, last.jobs.j1.events.length, last.browse['2026-12-01']], [5, 1, 50]);
});

test('a failed write is told, kept and tried again until it worked (#459)', async () => {
  const seen: unknown[] = [];
  onTrouble((now) => seen.push(now));
  const t = createTracker();
  await t.load(); await t.flush();
  const mend = breakStore('readwrite', Infinity);
  t.setApplied({ id: 99, title: 'Engineer' }, true);
  await t.flush();
  assert.equal(trouble(), 'write');
  assert.equal(kv().get('tracker').jobs[99], undefined);
  mend();
  await until(() => kv().get('tracker').jobs[99]?.appliedAt); // by itself
  await until(() => trouble() === null);
  assert.deepEqual([seen[0], seen.at(-1)], ['write', null]);
});

// ---------- #535 ----------
test('two sides changed one value: both changes stay, and what was removed stays removed (#535)', () => {
  const base = { watch: { a: true, b: true }, notes: { a: 'old', b: 'bee' }, stack: ['js', 'css'] };
  const mine = { watch: { a: true, constructor: true }, notes: { a: 'mine' }, stack: ['js', 'css', 'sql'] }; // b un-starred and its note removed
  const stored = { watch: { a: true, b: true, c: true }, notes: { a: 'old', b: 'bee', c: 'sea' }, stack: ['css', 'go'] };
  assert.deepEqual(structuredClone(merge3(base, mine, stored, 2)), { watch: { a: true, constructor: true, c: true }, notes: { a: 'mine', c: 'sea' }, stack: ['css', 'sql', 'go'] });
  // The same with the sides changed over, but for the order of the list.
  assert.deepEqual(structuredClone(merge3(base, stored, mine, 2)).watch, { a: true, c: true, constructor: true });
  assert.equal(merge3(base, mine, base, 2), mine);
  assert.equal(merge3(base, base, stored, 2), stored);
  // Nothing was known of it before: both sides count.
  assert.deepEqual(structuredClone(merge3(undefined, { x: { a: 1 } }, { x: { b: 2 } }, 2)), { x: { a: 1, b: 2 } });
  // One changed it and the other removed it: what was written is not lost.
  assert.equal(merge3<{ n?: string }>({ n: 'old' }, {}, { n: 'new' }, 1).n, 'new');
  assert.equal(merge3({ n: 'old' }, { n: 'new' }, {}, 1).n, 'new');
  // Deeper than asked for it is one thing, never half of each.
  assert.deepEqual(merge3({ mark: { day: 1, s: 1 } }, { mark: { day: 2, s: 1 } }, { mark: { day: 1, s: 9 } }, 1).mark, { day: 2, s: 1 });
  // A list put in another order keeps that order.
  assert.deepEqual(merge3(['a', 'b', 'c'], ['c', 'a', 'b'], ['a', 'b', 'd'], 1), ['a', 'b', 'd']);
});

test('a tab still on the version before 1.21.4 hears of every save, and never takes it for its own (#535)', async () => {
  await store.put('kv', 'tracker', { jobs: {}, opens: [], browse: {}, rev: 3, by: 'before' } as unknown as KvSchema['tracker']);
  const t = createTracker(), heard: { rev: number; by: string }[] = [], older = new BroadcastChannel('borderless-tracker');
  older.onmessage = (e: MessageEvent) => { heard.push(e.data); };
  try {
    await t.load();
    // The older tab writes all it has under its name, and this one marks a role before it has read that.
    await store.put('kv', 'tracker', { ...kv().get('tracker'), rev: 9, by: 'older tab' });
    t.setApplied(part<Parameters<Tracker['setApplied']>[0]>({ id: 41, title: 'Engineer' }), true);
    await until(() => heard.some((m) => m.rev > 9));
    const now = kv().get('tracker');
    assert.ok(now.jobs[41]?.appliedAt);
    assert.ok(now.rev > 9 && now.by !== 'older tab', `${now.rev} by ${now.by}`);
    assert.deepEqual(heard.at(-1), { rev: now.rev, by: now.by });
  } finally { older.close(); }
});
test('two tabs with one watchlist: each keeps what the other did, at once and after a while (#535)', async () => {
  type M = { watch: Record<string, boolean>; notes: Record<string, string> };
  const tab = () => {
    const t = { m: { watch: {}, notes: {} } as M, told: 0, k: null as unknown as ReturnType<typeof createKeeper> };
    t.k = createKeeper('mine', { take: (x) => { t.m = { watch: { ...x?.watch }, notes: { ...x?.notes } }; }, value: () => t.m as KvSchema['mine'], waits: [5], sync: { depth: 2, adopt: (x) => { t.told++; t.m = { watch: { ...x.watch }, notes: { ...x.notes } }; } } });
    return t;
  };
  await store.put('kv', 'mine', { watch: { acme: true, globex: true }, notes: { acme: 'call Ann' } });
  const a = tab(), b = tab();
  await Promise.all([a.k.load(), b.k.load()]);
  // At the same moment, neither having heard of the other.
  a.m.watch.initech = true; delete a.m.watch.acme;
  b.m.watch.umbrella = true; b.m.notes.globex = 'next week'; delete b.m.notes.acme;
  await Promise.all([a.k.save(), b.k.save()]);
  const both = { watch: { globex: true, initech: true, umbrella: true }, notes: { globex: 'next week' } };
  assert.deepEqual(kv().get('mine'), both);
  await until(() => a.told && b.told);
  assert.deepEqual(structuredClone([a.m, b.m]), [both, both]);
  // Not saved here yet when the other tab's change arrives: it stays.
  b.m.notes.hooli = 'typing';
  delete a.m.watch.globex; await a.k.save();
  await until(() => !b.m.watch.globex);
  assert.equal(b.m.notes.hooli, 'typing');
  await b.k.save();
  assert.deepEqual(kv().get('mine'), { watch: { initech: true, umbrella: true }, notes: { globex: 'next week', hooli: 'typing' } });
  // Both change while one of them cannot write: its change is not lost, and takes nothing back.
  const mend = breakStore('readwrite', 1);
  a.m.notes.initech = 'kept'; const waits = a.k.save();
  await waits; mend();
  delete b.m.notes.hooli; await b.k.save();
  await until(() => !a.k.dirty);
  assert.deepEqual(kv().get('mine').notes, { globex: 'next week', initech: 'kept' });
  // Nothing changed: nobody is told.
  await until(() => a.m.notes.hooli === undefined && b.m.notes.initech);
  const told = [a.told, b.told];
  await a.k.save(); await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual([a.told, b.told], told);
});

test('what has no keeper of its own is told and tried again too, in order, and each change counts once (#459)', async () => {
  const mend = breakStore('readwrite', Infinity);
  const list: string[] = [];
  const add = (x: string) => keep('notes', () => store.update('kv', 'hiringcafeSeen', (was) => [...(was ?? []), x]));
  await Promise.all([add('a'), add('b'), keep('focus', () => store.put('kv', 'focus', part({ work: 1 })), { whole: true }), keep('focus', () => store.put('kv', 'focus', part({ work: 2 })), { whole: true })]);
  assert.equal(trouble(), 'write');
  mend();
  await add('c');
  await retryNow();
  assert.deepEqual(kv().get('hiringcafeSeen'), ['a', 'b', 'c']);
  assert.deepEqual(kv().get('focus'), { work: 2 });
  assert.equal(trouble(), null);
  // A change that is itself wrong is dropped: it must not hold up the next ones.
  const log = console.error; console.error = (e) => { list.push(String((e as Error).name)); };
  try { await keep('notes', () => store.update('kv', 'notes' as 'focus', () => { throw new Error('wrong'); })); await add('d'); } finally { console.error = log; }
  assert.deepEqual(list, ['ChangeError']);
  assert.deepEqual(kv().get('hiringcafeSeen'), ['a', 'b', 'c', 'd']);
  assert.equal(trouble(), null);
});

test('no store at all: the page goes on, and is told only when something would be kept (#459)', async () => {
  const idb = globalThis.indexedDB;
  try {
    globalThis.indexedDB = wrong(undefined);
    let took = 0;
    const k = createKeeper('mine', { take: () => { took++; }, value: () => ({}), sync: { depth: 2, adopt() {} } });
    await k.load();
    assert.deepEqual([took, k.ready, trouble()], [1, true, null]);
    await k.save();
    assert.equal(trouble(), 'none');
  } finally { globalThis.indexedDB = idb; }
});

// ---------- #471 ----------
test('an employer called "constructor" is hidden, limited and counted only when you did that (#471)', async () => {
  const t = createTracker(), id = 'constructor', job = { id: 501, company: id };
  const plain = () => { assert.equal(t.data.away[id], undefined); assert.equal(t.data.limits[id], undefined); assert.equal(t.isHidden(job), false); assert.equal(limitOf(t, id), null); };
  plain();
  await t.load();
  plain(); // and as the store gives it back
  assert.equal(t.viewedToday(id), false);
  t.viewCompany(id);
  assert.equal(t.data.usage!.cos[id].n, 1);
  assert.equal(t.viewedToday(id), true);
  t.data.usage!.cos[id].at = new Date(Date.now() - 864e5).toISOString();
  assert.equal(t.viewedToday(id), false, 'yesterday is over (#569)');
  t.setAway(id, true); t.setLimit(id, { max: 2, days: 30 });
  await t.flush();
  const again = createTracker();
  await again.load();
  assert.ok(again.isHidden(job) && again.data.limits[id].max === 2);
  again.setAway(id, false); again.setLimit(id, null);
  assert.equal(again.isHidden(job), false);
});

test('a backup with an employer called "constructor" is merged without a made-up conflict (#471)', () => {
  const key = 'constructor', usage = { hours: {}, sessions: [], feat: {}, cos: { [key]: { n: 2, at: 'x' } }, search: { n: 0, toView: 0, at: 0 } };
  const local = { mine: { watch: {}, notes: {} }, watchlist: { marks: {} }, tracker: { jobs: {}, usage: { ...usage, cos: {} } } };
  const file = { mine: { watch: { [key]: true }, notes: { [key]: 'Ask' } }, watchlist: { marks: { [key]: { at: 'x' } } }, tracker: { jobs: {}, away: { [key]: { at: 'x' } }, usage } };
  const { kv: out, conflicts } = mergeKv(local, file);
  assert.deepEqual(conflicts, {});
  assert.deepEqual(out.tracker.usage.cos[key], { n: 2, at: 'x' });
  assert.ok(out.mine.watch[key] && out.tracker.away[key] && out.watchlist.marks[key]);
});

test('two trackers: a save that was still waiting does not go over an application marked in the other tab (#535)', async () => {
  const [a, b] = [createTracker(), createTracker()];
  await Promise.all([a.load(), b.load()]);
  const job = (id: number, title: string) => ({ id, title, company: 'acme', companyName: 'Acme', url: null, location: '' });
  a.setApplied(job(7001, 'First'), true);
  await until(() => b.isApplied({ id: 7001 }));
  // Both at the same moment, and a note on the role the other one has just un-marked.
  a.setApplied(job(7002, 'Second'), true); a.setApplied(job(7001, 'First'), false);
  b.setApplied(job(7003, 'Third'), true); b.setNote('7001', 'Ann knows them');
  await until(() => a.isApplied({ id: 7003 }) && b.isApplied({ id: 7002 }) && !b.isApplied({ id: 7001 }));
  const { jobs } = kv().get('tracker');
  assert.deepEqual([7001, 7002, 7003].map((id) => !!jobs[id].appliedAt), [false, true, true]);
  assert.equal(jobs[7001].note, 'Ann knows them');
  // Removed stays removed, whatever the other tab saves next.
  a.setNote('7002', 'x');
  await until(() => kv().get('tracker').jobs[7002].note === 'x');
  assert.equal(a.isApplied({ id: 7001 }), false);
  assert.equal(!!kv().get('tracker').jobs[7001].appliedAt, false);
});
