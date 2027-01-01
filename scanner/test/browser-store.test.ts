// What the page's own store.ts writes for documents and the tracker, all or nothing (#381, #394).
// Apart from browser-data.test.ts, whose resets tell every store in the process to stop writing.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { data } from './fake-idb.ts';
import * as store from '../../web/store.ts';
import { createDocuments } from '../../web/documents.ts';
import { createTracker } from '../../web/tracker.ts';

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
