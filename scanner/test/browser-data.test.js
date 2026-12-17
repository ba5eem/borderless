// Personal data kept in the browser (web/store.js, vault.js, tracker.js, focus.js, stats.js):
// reset across tabs, the vault key, backups, expiry, applied marks and the Focus snooze. Run
// against a small in-memory IndexedDB, with each "tab" a separate copy of the modules.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// ---------- an in-memory IndexedDB: transactions run one at a time, writes land on commit ----------
const data = new Map();
let turn = Promise.resolve();
const clone = (v) => { try { return structuredClone(v); } catch { return v; } };
const later = (fn) => setImmediate(fn);

function transaction(names, mode = 'readonly') {
  names = [].concat(names);
  const ops = [];
  let stage = null, aborted = false;
  const tx = { error: null, oncomplete: null, onerror: null, onabort: null, abort: () => { aborted = true; } };
  const request = (fn) => {
    const r = { result: undefined, error: null, onsuccess: null, onerror: null };
    ops.push(() => {
      try { r.result = fn(); } catch (err) { r.error = err; aborted = true; r.onerror?.(); return; }
      r.onsuccess?.();
    });
    return r;
  };
  const write = () => { if (mode !== 'readwrite') throw new Error('ReadOnlyError'); };
  tx.objectStore = (n) => ({
    get: (k) => request(() => clone(stage.get(n).get(k))),
    put: (v, k) => request(() => { write(); stage.get(n).set(k, clone(v)); return k; }),
    delete: (k) => request(() => { write(); stage.get(n).delete(k); }),
    clear: () => request(() => { write(); stage.get(n).clear(); }),
    getAll: () => request(() => [...stage.get(n).values()].map(clone)),
    getAllKeys: () => request(() => [...stage.get(n).keys()]),
  });
  turn = turn.then(() => new Promise((resolve) => {
    stage = new Map(names.map((n) => [n, new Map(data.get(n))]));
    const step = () => {
      if (aborted) { tx.error ??= new Error('AbortError'); tx.onabort?.(); return resolve(); }
      if (!ops.length) { if (mode === 'readwrite') for (const [n, m] of stage) data.set(n, m); tx.oncomplete?.(); return resolve(); }
      ops.shift()();
      later(step);
    };
    later(step);
  }));
  return tx;
}

const db = { objectStoreNames: { contains: (n) => data.has(n) }, createObjectStore: (n) => data.set(n, new Map()), transaction };
globalThis.indexedDB = {
  open() {
    const req = { result: db, onupgradeneeded: null, onsuccess: null, onerror: null };
    later(() => { req.onupgradeneeded?.(); req.onsuccess?.(); });
    return req;
  },
};
const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear() }; };
globalThis.sessionStorage = memStorage();
globalThis.localStorage = memStorage();

let tabs = 0;
/** A fresh copy of a web module, as a newly opened tab would load it. */
const tab = (file) => import(`../../web/${file}?tab=${++tabs}`);
const kv = () => data.get('kv') ?? new Map();

beforeEach(async () => {
  await turn;
  // Everything but the database generation, which the copies already loaded are working in.
  for (const n of data.keys()) data.set(n, new Map(n === 'kv' && kv().has('dbGeneration') ? [['dbGeneration', kv().get('dbGeneration')]] : []));
  globalThis.sessionStorage = memStorage();
});

// ---------- #118 ----------
test('after Reset everything, a tab opened before it cannot write the old data back', async () => {
  const [old, other] = [await tab('store.js'), await tab('store.js')];
  let told = 0;
  old.onReset(() => told++);
  await old.put('kv', 'tracker', { jobs: { 1: { appliedAt: '2026-12-01T00:00:00Z' } } });
  await other.get('kv', 'tracker');
  await other.clearAll();
  assert.equal(kv().has('tracker'), false);
  // The stale tab's next browse-clock save is refused, and it is told to reload.
  await assert.rejects(old.put('kv', 'tracker', { jobs: { 1: { appliedAt: '2026-12-01T00:00:00Z' } }, browse: { d: 15 } }));
  assert.equal(kv().has('tracker'), false);
  assert.equal(told, 1);
  await assert.rejects(old.putMany('labels', [['a', 1]]));
  // So is the tab that ran the reset, until it reloads; the reloaded tab writes as usual.
  await assert.rejects(other.put('kv', 'x', 1));
  const fresh = await tab('store.js');
  await fresh.put('kv', 'tracker', { jobs: {} });
  assert.deepEqual(kv().get('tracker'), { jobs: {} });
  await assert.rejects(old.put('kv', 'tracker', { jobs: { 1: {} } }));
});

// ---------- #122 ----------
test('two tabs making the vault key at once agree on one, so both sealed values open later', async () => {
  const [a, b] = [await tab('vault.js'), await tab('vault.js')];
  const [sa, sb] = await Promise.all([a.seal('token-a'), b.seal('token-b')]);
  const reloaded = await tab('vault.js');
  assert.equal(await reloaded.unseal(sa), 'token-a');
  assert.equal(await reloaded.unseal(sb), 'token-b');
});

// ---------- #120 ----------
test('backups leave out research results past their retention', async () => {
  const store = await tab('store.js');
  const past = new Date(Date.now() - 60_000).toISOString(), future = new Date(Date.now() + 86400000).toISOString();
  await store.put('kv', 'newJobsRecent', [{ url: 'a', expiresAt: past }, { url: 'b', expiresAt: future }, { id: 3 }]);
  const out = await store.exportAll();
  assert.deepEqual(out.kv.newJobsRecent.map((p) => p.url ?? p.id), ['b', 3]);
  assert.equal(out.kv.dbGeneration, undefined);
  assert.equal(store.notExpired({ expiresAt: past }), false);
  assert.equal(store.notExpired({ expiresAt: future }, Date.parse(future) + 1), false);
  assert.equal(store.notExpired({}), true);
});

// ---------- #124 ----------
test('restoring a backup never stores the Claude key in plain text', async () => {
  const store = await tab('store.js');
  const vault = await import(`../../web/vault.js?tab=${tabs}`);
  const restoreKey = async (key, keyMode) => {
    if (keyMode === 'session') { sessionStorage.setItem('borderless.apiKey', key); return {}; }
    return { apiKeySealed: await vault.seal(key) };
  };
  const backup = (settings) => ({ format: 'borderless-backup', version: 1, kv: { settings } });

  // "This tab only": the key goes to this tab, not to IndexedDB.
  await store.importAll(backup({ keyMode: 'session', apiKey: 'sk-ant-session' }), { restoreKey });
  assert.equal(sessionStorage.getItem('borderless.apiKey'), 'sk-ant-session');
  assert.equal(kv().get('settings').apiKey, undefined);
  assert.equal(kv().get('settings').apiKeySealed, undefined);
  assert.equal(kv().get('settings').keyMode, 'session');

  // "Remember on this device": sealed before it is stored.
  await store.importAll(backup({ keyMode: 'device', apiKey: 'sk-ant-device' }), { restoreKey });
  const s = kv().get('settings');
  assert.equal(s.apiKey, undefined);
  assert.ok(vault.isSealed(s.apiKeySealed));
  assert.equal(await vault.unseal(s.apiKeySealed), 'sk-ant-device');
  assert.ok(!JSON.stringify([...kv().values()], (k, v) => (v instanceof ArrayBuffer ? null : v)).includes('sk-ant-device'));

  // A backup without a key keeps the one saved here, and how it is kept.
  await store.importAll(backup({ keyMode: 'session', theme: 'dark' }), { restoreKey });
  const kept = kv().get('settings');
  assert.equal(kept.keyMode, 'device');
  assert.equal(kept.theme, 'dark');
  assert.equal(await vault.unseal(kept.apiKeySealed), 'sk-ant-device');

  // Without restoreKey a key in the file is dropped, not stored.
  await store.importAll(backup({ keyMode: 'device', apiKey: 'sk-ant-dropped' }));
  assert.equal(kv().get('settings').apiKey, undefined);
});
