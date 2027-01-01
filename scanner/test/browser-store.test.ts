// What the page's own store.ts writes for documents and the tracker, all or nothing (#381, #394).
// Apart from browser-data.test.ts, whose resets tell every store in the process to stop writing.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { data, db as fakeDb } from './fake-idb.ts';
import * as store from '../../web/store.ts';
import { createDocuments } from '../../web/documents.ts';
import { createTracker } from '../../web/tracker.ts';
import { limitOf } from '../../web/avoid.ts';
import { mergeKv } from '../../web/backup.ts';
import { createKeeper, keep, onTrouble, retryNow, trouble } from '../../web/keeper.ts';

const kv = () => data.get('kv') ?? new Map();
// Enough of a page for the dialog and the tracker's activity clock.
globalThis.addEventListener ??= () => {};
globalThis.Node ??= class {} as any;
const element = () => ({ append() {}, setAttribute() {}, addEventListener() {}, classList: { add() {} }, style: {}, dataset: {} });
globalThis.document ??= { visibilityState: 'hidden', hasFocus: () => false, addEventListener() {}, createElement: element, createTextNode: () => ({}) } as any;

// ---------- #381 ----------
test('documents: two tabs adding at once keep both, and a file never stays without its entry (#381)', async () => {
  const tracker = { data: { jobs: {} }, forgetDoc() {}, setDocs() {} } as any;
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
  const keys = Object.keys((await store.exportAll()).kv);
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
const until = async (fn: () => unknown) => { for (let i = 0; i < 400; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 10)); } assert.fail('never happened'); };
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
  const jobs = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`j${i}`, { key: `j${i}`, title: `Role ${i}`, appliedAt: '2026-12-01T12:00:00Z', prepMs: 5, events: [{ type: 'submitted', at: '2026-12-01T12:00:00Z' }] }]));
  await store.put('kv', 'tracker', { jobs, opens: [], browse: { '2026-12-01': 50 }, rev: 9, applyFix: { at: 'x', keys: [], done: true, ordered: true } } as any);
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
  // Another tab wrote, and this one could not read it: read first, then write, and nothing counts twice.
  await store.put('kv', 'tracker', { ...now, jobs: { ...now.jobs, other: { key: 'other', title: 'From the other tab', savedAt: 'x', prepMs: 1 } }, rev: now.rev + 5, by: 'other' });
  const again = breakStore('readonly', 1);
  await t.reread();
  t.setSaved({ id: 8 }, true);
  await t.flush();
  assert.equal(kv().get('tracker').jobs[8], undefined);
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

test('what has no keeper of its own is told and tried again too, in order, and each change counts once (#459)', async () => {
  const mend = breakStore('readwrite', Infinity);
  const list: string[] = [];
  const add = (x: string) => keep('notes', () => store.update('kv', 'notes' as 'focus', ((was: string[] | undefined) => [...(was ?? []), x]) as any));
  await Promise.all([add('a'), add('b'), keep('focus', () => store.put('kv', 'focus', { n: 1 } as any), { whole: true }), keep('focus', () => store.put('kv', 'focus', { n: 2 } as any), { whole: true })]);
  assert.equal(trouble(), 'write');
  mend();
  await add('c');
  await retryNow();
  assert.deepEqual(kv().get('notes'), ['a', 'b', 'c']);
  assert.deepEqual(kv().get('focus'), { n: 2 });
  assert.equal(trouble(), null);
  // A change that is itself wrong is dropped: it must not hold up the next ones.
  const log = console.error; console.error = (e) => { list.push(String((e as Error).name)); };
  try { await keep('notes', () => store.update('kv', 'notes' as 'focus', () => { throw new Error('wrong'); })); await add('d'); } finally { console.error = log; }
  assert.deepEqual(list, ['ChangeError']);
  assert.deepEqual(kv().get('notes'), ['a', 'b', 'c', 'd']);
  assert.equal(trouble(), null);
});

test('no store at all: the page goes on, and is told only when something would be kept (#459)', async () => {
  const idb = globalThis.indexedDB;
  try {
    (globalThis as any).indexedDB = undefined;
    let took = 0;
    const k = createKeeper('mine', { take: () => { took++; }, value: () => ({}) });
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
  t.viewCompany(id);
  assert.equal(t.data.usage!.cos[id].n, 1);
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
