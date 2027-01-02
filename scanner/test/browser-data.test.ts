// Personal data kept in the browser (web/store.ts, vault.ts, tracker.ts, focus.ts, stats.ts):
// reset across tabs, the vault key, backups, expiry, applied marks and the Focus clock. Run
// against a small in-memory IndexedDB, with each "tab" a separate copy of the modules.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { data, settled } from './fake-idb.ts';

// A tab's backup-io.ts works on the same copy of store.ts as the rest of that tab.
registerHooks({ resolve: (name, from, next) => { const r = next(name, from), t = /backup-io\.ts(\?tab=\d+)$/.exec(from.parentURL ?? ''); return t && name === './store.ts' ? { ...r, url: r.url + t[1] } : r; } });

const memStorage = (): Storage => { const m = new Map(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: unknown) => m.set(k, String(v)), removeItem: (k: string) => m.delete(k), clear: () => m.clear() } as any; };
globalThis.sessionStorage = memStorage();
globalThis.localStorage = memStorage();
// Enough of a page for the tracker's activity clock.
globalThis.addEventListener ??= () => {};
globalThis.document ??= { visibilityState: 'hidden', hasFocus: () => false, addEventListener: () => {} } as any;

let tabs = 0;
/** A fresh copy of a web module, as a newly opened tab would load it. */
const tab = (file: string): Promise<any> => import(`../../web/${file}?tab=${++tabs}`);
/** The same, with what ⇅ Your data loads. */
const tabWithBackup = async (): Promise<any> => { const store = await tab('store.ts'); return { ...store, ...await import(`../../web/backup-io.ts?tab=${tabs}`) }; };
const kv = () => data.get('kv') ?? new Map();

beforeEach(async () => {
  await settled();
  // Everything but the database generation, which the copies already loaded are working in.
  for (const n of data.keys()) data.set(n, new Map(n === 'kv' && kv().has('dbGeneration') ? [['dbGeneration', kv().get('dbGeneration')]] : []));
  globalThis.sessionStorage = memStorage();
});

// ---------- #118 ----------
test('after Reset everything, a tab opened before it cannot write the old data back', async () => {
  const [old, other] = [await tab('store.ts'), await tab('store.ts')];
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
  const fresh = await tab('store.ts');
  await fresh.put('kv', 'tracker', { jobs: {} });
  assert.deepEqual(kv().get('tracker'), { jobs: {} });
  await assert.rejects(old.put('kv', 'tracker', { jobs: { 1: {} } }));
});

// ---------- #122 ----------
test('two tabs making the vault key at once agree on one, so both sealed values open later', async () => {
  const [a, b] = [await tab('vault.ts'), await tab('vault.ts')];
  const [sa, sb] = await Promise.all([a.seal('token-a'), b.seal('token-b')]);
  const reloaded = await tab('vault.ts');
  assert.equal(await reloaded.unseal(sa), 'token-a');
  assert.equal(await reloaded.unseal(sb), 'token-b');
});

// ---------- #120 ----------
test('backups leave out research results past their retention', async () => {
  const store = await tabWithBackup();
  const past = new Date(Date.now() - 60_000).toISOString(), future = new Date(Date.now() + 86400000).toISOString();
  await store.put('kv', 'newJobsRecent', [{ url: 'a', expiresAt: past }, { url: 'b', expiresAt: future }, { id: 3 }]);
  const out = await store.exportAll();
  assert.deepEqual(out.kv.newJobsRecent.map((p: any) => p.url ?? p.id), ['b', 3]);
  assert.equal(out.kv.dbGeneration, undefined);
  assert.equal(store.notExpired({ expiresAt: past }), false);
  assert.equal(store.notExpired({ expiresAt: future }, Date.parse(future) + 1), false);
  assert.equal(store.notExpired({}), true);
});

// ---------- #124 ----------
test('restoring a backup never stores the Claude key in plain text', async () => {
  const store = await tabWithBackup();
  const vault = await import(`../../web/vault.ts?tab=${tabs}`);
  const restoreKey = async (key: string, keyMode: string) => {
    if (keyMode === 'session') { sessionStorage.setItem('borderless.apiKey', key); return {}; }
    return { apiKeySealed: await vault.seal(key) };
  };
  const backup = (settings: object) => ({ format: 'borderless-backup', version: 1, kv: { settings } });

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

// ---------- #99 ----------
test('applications with no date sort last and do not count as the latest', async () => {
  const { appliedTime, createTracker } = await import('../../web/tracker.ts');
  const { summarize } = await import('../../web/stats.ts');
  const now = Date.now();
  const recent = new Date(now - 3600_000).toISOString();
  const T: any = { jobs: { 1: { key: '1', company: 9, appliedAt: 'unknown' }, 2: { key: '2', company: 9, appliedAt: recent } }, opens: [], browse: {} };
  assert.equal(appliedTime(T.jobs[1]), '');
  const co = summarize(T, now).companies[0];
  assert.equal(co.last, recent);
  const tr = createTracker();
  Object.assign(tr.data.jobs, T.jobs);
  assert.deepEqual(tr.forCompany(9 as any).map((r) => r.key), ['2', '1']);
});

// ---------- #133 ----------
test('the Apply clean-up keeps marks made before the click, and running it again changes nothing', async () => {
  const { autoApplied, fixApplyMarks } = await import('../../web/tracker.ts');
  const click = '2026-12-10T00:00:01.000Z';
  const T: any = {
    jobs: {
      a: { key: 'a', appliedAt: '2026-12-10T00:00:00.000Z' },                     // marked by hand, then Apply
      b: { key: 'b', appliedAt: '2026-12-10T00:00:01.003Z' },                     // made by the click
      c: { key: 'c', appliedAt: '2026-12-10T00:00:01.003Z', outcome: 'rejected' }, // has an outcome
      d: { key: 'd', appliedAt: 'unknown' },
    },
    opens: ['a', 'b', 'c', 'd'].map((key) => ({ at: click, key, kind: 'apply' })),
  };
  assert.deepEqual(autoApplied(T), ['b']);
  assert.equal(fixApplyMarks(T), true);
  assert.equal(T.jobs.a.appliedAt, '2026-12-10T00:00:00.000Z');
  assert.equal(T.jobs.b.appliedAt, undefined);
  assert.equal(T.jobs.b.autoAppliedAt, '2026-12-10T00:00:01.003Z');
  assert.equal(T.jobs.c.appliedAt, '2026-12-10T00:00:01.003Z');
  assert.equal(T.jobs.d.appliedAt, 'unknown');
  assert.deepEqual(T.applyFix.keys, ['b']);
  const before = JSON.stringify(T);
  assert.equal(fixApplyMarks(T), false);
  assert.equal(JSON.stringify(T), before);
});

test('a clean-up that already ran is redone: marks made before the click go back', async () => {
  const { fixApplyMarks } = await import('../../web/tracker.ts');
  const click = '2026-12-10T00:00:01.000Z';
  const T: any = {
    jobs: {
      a: { key: 'a', autoAppliedAt: '2026-12-10T00:00:00.000Z' }, // removed by the old check, made before the click
      b: { key: 'b', autoAppliedAt: '2026-12-10T00:00:01.003Z' }, // really made by the click
      c: { key: 'c', autoAppliedAt: '2026-12-10T00:00:00.000Z' }, // its click fell out of the log: left to review
    },
    opens: [{ at: click, key: 'a', kind: 'apply' }, { at: click, key: 'b', kind: 'apply' }],
    applyFix: { at: click, keys: ['a', 'b', 'c'], done: false },
  };
  assert.equal(fixApplyMarks(T), true);
  assert.equal(T.jobs.a.appliedAt, '2026-12-10T00:00:00.000Z');
  assert.equal(T.jobs.a.autoAppliedAt, undefined);
  assert.deepEqual(T.applyFix.keys, ['b', 'c']);
  assert.equal(T.applyFix.done, false);
  const before = JSON.stringify(T);
  assert.equal(fixApplyMarks(T), false);
  assert.equal(JSON.stringify(T), before);
});

test('removed marks are reviewed one by one; opening a link is not applying, and marking counts once', async () => {
  const { createTracker } = await import('../../web/tracker.ts');
  const tr = createTracker();
  const T = tr.data;
  Object.assign(T.jobs, { b: { key: 'b', autoAppliedAt: '2026-12-10T00:00:01.003Z' }, c: { key: 'c', autoAppliedAt: '2026-12-10T00:00:02.000Z' } });
  T.applyFix = { at: '2026-12-10T00:00:00Z', keys: ['b', 'c'], done: false, ordered: true };
  tr.reviewApplyFix('b', true);
  assert.equal(T.jobs.b.appliedAt, '2026-12-10T00:00:01.003Z');
  assert.deepEqual(T.applyFix.keys, ['c']);
  tr.reviewApplyFix('c', false);
  assert.equal(T.jobs.c.appliedAt, undefined);
  assert.equal(T.jobs.c.autoAppliedAt, undefined);
  assert.equal(T.applyFix.done, true);

  const job = { key: 'url:https://example.com/j', url: 'https://example.com/j', title: 'Engineer' };
  tr.open(job, 'apply');
  assert.equal(tr.isApplied(job), false);
  tr.setApplied(job, true);
  const at = tr.get(job)!.appliedAt;
  tr.setApplied(job, true);
  assert.equal(tr.get(job)!.appliedAt, at);
  const today = Object.values(T.jobs).filter((r) => r.appliedAt && r.appliedAt !== 'unknown' && Date.now() - Date.parse(r.appliedAt) < 60_000);
  assert.equal(today.length, 1);
  await new Promise((r) => setTimeout(r, 450)); // let the tracker's delayed save finish
});

// ---------- #119 ----------
test('the searching time starts again at the new day; a break under way is kept', async () => {
  const { rollDay } = await import('../../web/focus.ts');
  const F = { work: 25, mark: { day: '2026-12-16', s: 3000 }, breakUntil: 123 };
  assert.equal(rollDay(F, '2026-12-17'), true);
  assert.deepEqual(F.mark, { day: '2026-12-17', s: 0 });
  assert.equal(F.breakUntil, 123);
  // 1,500 active seconds today: the 25-minute break is due again.
  assert.ok(1500 - F.mark.s >= F.work * 60);
  assert.equal(rollDay(F, '2026-12-17'), false);
});

// ---------- #158 ----------
test('a pre-upgrade and a current backup round-trip with watchlist, layout, searches, reminders and history', async () => {
  const store = await tabWithBackup();
  const old = { format: 'borderless-backup', version: 1, kv: {
    mine: { watch: { 4: true }, notes: { 4: 'nice team' } }, layout: { order: ['a'] }, layoutViews: { mine: { order: ['b'] } }, research: { searches: ['support'] },
    tracker: { jobs: { 9: { key: '9', id: 9, appliedAt: 'unknown', outcome: 'interview' } }, opens: [], browse: { '2026-12-01': 60 } },
  } };
  await store.importAll(old);
  const T = kv().get('tracker');
  assert.equal(T.jobs[9].appliedAt, 'unknown');
  const { createTracker } = await import(`../../web/tracker.ts?tab=${tabs}`);
  const tr = createTracker();
  await tr.load();
  assert.deepEqual(tr.data.jobs[9].events, [{ type: 'submitted', at: null }, { type: 'interview', at: null }]);
  tr.setFollowUp('9', '2026-12-30');
  await tr.flush();
  const out = await store.exportAll();
  assert.equal(out.version, 2);
  assert.deepEqual(out.kv.tracker.jobs[9].followUp, { due: '2026-12-30' });
  // Into an empty browser, and back out again unchanged.
  for (const n of data.keys()) data.set(n, new Map(n === 'kv' ? [['dbGeneration', kv().get('dbGeneration')]] : []));
  await store.importAll(out);
  const again = await store.exportAll();
  for (const k of ['mine', 'layout', 'layoutViews', 'research']) assert.deepEqual(again.kv[k], out.kv[k]);
  assert.deepEqual(again.kv.tracker.jobs, out.kv.tracker.jobs);
});

test('costs that arrive together all count in this month’s spend (#317)', async () => {
  const { recordSpend } = await import('../../web/run.ts');
  const now = new Date('2026-12-31T00:00:00Z');
  const got = await Promise.all([1, 2, 4].map((n) => recordSpend(n, now)));
  assert.deepEqual(kv().get('spend'), { '2026-12': 7 });
  assert.deepEqual(got.map((s) => s['2026-12']).sort(), [1, 3, 7], 'each one hears the total so far');
  await recordSpend(1, new Date('2027-01-01T00:00:00Z'));
  assert.deepEqual(kv().get('spend'), { '2026-12': 7, '2027-01': 1 });
});

test('an AI run ends: it returns its state, saves lastRun, and counts what batches that overlap skipped', async () => {
  const { run } = await import('../../web/run.ts');
  const { TooLong } = await import('../../web/claude.ts');
  const real = globalThis.fetch;
  // Two careers pages are read at once. Each gives no usable answer, the second one later.
  let n = 0;
  globalThis.fetch = async () => { await new Promise((r) => setTimeout(r, ++n * 5)); throw new TooLong('cut off'); };
  try {
    const plan: any = { needLabel: [], candidates: [], needPage: [{ company: 'a', hash: '1' }, { company: 'b', hash: '2' }] };
    const end = await run(plan, { client: {} as any, profile: {} as any, profHash: 'p', labels: new Map(), fits: new Map(), pages: new Map(), companyName: (id: string) => id });
    assert.equal(end.stopped, null);
    assert.equal(end.skipped, 2);
    assert.equal(kv().get('lastRun').skipped, 2);
  } finally { globalThis.fetch = real; }
});

test('a damaged backup, or one that fails while writing, leaves everything as it was', async () => {
  const store = await tabWithBackup();
  await store.put('kv', 'mine', { watch: { 1: true } });
  await store.put('labels', 'x', { scope: 'worldwide' });
  const before = JSON.stringify([...data.entries()].map(([n, m]) => [n, [...m]]));
  await assert.rejects(store.importAll({ format: 'borderless-backup', version: 2, kv: { mine: { watch: { 2: true } }, tracker: { jobs: { a: 'broken' } } } }));
  await assert.rejects(store.importAll({ format: 'borderless-backup', version: 2, kv: { mine: { watch: { 2: true } } }, labels: [] }));
  // A write that fails half way (here: a value the store cannot keep) is undone in full.
  await assert.rejects(store.importAll({ format: 'borderless-backup', version: 2, kv: { mine: { watch: { 3: true } } }, labels: { y: {}, 'fail-here': {} } }, { mode: 'replace' }));
  assert.equal(JSON.stringify([...data.entries()].map(([n, m]) => [n, [...m]])), before);
});

test('replace keeps this browser’s own keys and its Claude key when the file has none', async () => {
  const store = await tabWithBackup();
  await store.put('kv', 'vaultKey', 'K');
  await store.put('kv', 'settings', { keyMode: 'device', apiKeySealed: 'SEALED' });
  await store.put('kv', 'layout', { a: 1 });
  await store.importAll({ format: 'borderless-backup', version: 2, kv: { profile: { about: 'x' } } }, { mode: 'replace' });
  assert.equal(kv().get('vaultKey'), 'K');
  assert.equal(kv().get('settings').apiKeySealed, 'SEALED');
  assert.equal(kv().get('layout'), undefined);
  assert.deepEqual(kv().get('profile'), { about: 'x' });
});

test('merging a backup merges the usage record, and doing it twice changes nothing (#249)', async () => {
  const { mergeUsage } = await import('../../web/backup.ts');
  const here = { hours: { '2026-12-01T09': 5, '2026-12-01T10': 2 }, sessions: [{ s: 10, e: 20 }, { s: 50, e: 60 }], feat: { map: 1 }, cos: { a: { n: 2, at: 5 } }, search: { n: 3, toView: 1, at: 9, days: { '2026-12-01': 3 } } };
  const file = { hours: { '2026-12-01T09': 3, '2026-12-02T09': 7 }, sessions: [{ s: 15, e: 30 }, { s: 100, e: 110 }], feat: { map: 4, days: 1 }, cos: { a: { n: 1, at: 8 }, b: { n: 1, at: 1 } }, search: { n: 1, toView: 2, at: 12, days: { '2026-12-02': 1 } } };
  const m = mergeUsage(here, file)!;
  assert.deepEqual(m.hours, { '2026-12-01T09': 5, '2026-12-01T10': 2, '2026-12-02T09': 7 });
  assert.deepEqual(m.sessions, [{ s: 10, e: 30 }, { s: 50, e: 60 }, { s: 100, e: 110 }]);
  assert.deepEqual(m.feat, { map: 4, days: 1 });
  assert.deepEqual([m.cos.a.n, m.cos.a.at, m.cos.b.n], [2, 8, 1]);
  assert.deepEqual(m.search.days, { '2026-12-01': 3, '2026-12-02': 1 });
  assert.deepEqual(mergeUsage(m, file), m);
  assert.deepEqual(mergeUsage(null, file), file);
  assert.deepEqual(mergeUsage(here, undefined), here);
});

// ---------- #272 ----------
test('drafts edited in two tabs are both kept, and clearing one leaves the other', async () => {
  const [a, b] = [await tab('store.ts'), await tab('store.ts')];
  const { saveDraft, MAX_DRAFTS } = await import('../../web/workspace.ts');
  const draft = (text: string, at: string) => ({ resume: { base: null, text }, cover: { base: null, text: '' }, at });
  await a.get('kv', 'workspace'); await b.get('kv', 'workspace'); // both tabs have looked before either saves
  await Promise.all([saveDraft(a, 'one', draft('from a', '2026-12-31T01:00:00Z')), saveDraft(b, 'two', draft('from b', '2026-12-31T01:00:01Z'))]);
  await saveDraft(a, 'one', draft('from a, again', '2026-12-31T01:00:02Z'));
  assert.equal(kv().get('workspace').one.resume.text, 'from a, again');
  assert.equal(kv().get('workspace').two.resume.text, 'from b');
  await saveDraft(a, 'one', null);
  assert.deepEqual(Object.keys(kv().get('workspace')), ['two']);
  // Only the newest are kept.
  for (let i = 0; i < MAX_DRAFTS; i++) await saveDraft(a, `k${i}`, draft('x', `2026-12-31T02:00:${String(i).padStart(2, '0')}Z`));
  assert.equal(Object.keys(kv().get('workspace')).length, MAX_DRAFTS);
  assert.ok(!kv().get('workspace').two, 'the oldest goes first');
  // A damaged value does not stop a save.
  await a.put('kv', 'workspace', 'nonsense');
  await saveDraft(a, 'one', draft('ok', '2026-12-31T03:00:00Z'));
  assert.deepEqual(Object.keys(kv().get('workspace')), ['one']);
});

// ---------- #274 ----------
test('Reset everything names the files and drafts it deletes', async () => {
  const { RESETS } = await import('../../web/data-ui.ts');
  assert.match(RESETS, /résumés and cover letters/);
  assert.match(RESETS, /“Work on it” drafts/);
  const store = await tab('store.ts');
  for (const k of ['documents', 'docfile:1', 'workspace']) await store.put('kv', k, { x: 1 });
  await store.clearAll();
  for (const k of ['documents', 'docfile:1', 'workspace']) assert.equal(kv().has(k), false, k);
});

// ---------- #363, #395 ----------
const file = (kv: object) => ({ format: 'borderless-backup', version: 2, kv });
test('keeping this browser’s entries still takes the Claude key from the file when there is none here (#363)', async () => {
  const store = await tabWithBackup();
  const restoreKey = async (key: string) => ({ apiKeySealed: `sealed ${key}` });
  await store.put('kv', 'settings', { keyMode: 'device', theme: 'mine' });
  await store.importAll(file({ settings: { keyMode: 'device', theme: 'file', apiKey: 'sk-file' } }), { restoreKey, prefer: 'local' });
  assert.deepEqual(kv().get('settings'), { keyMode: 'device', theme: 'mine', apiKeySealed: 'sealed sk-file' });
  // One that is here stays, in storage or in this tab.
  await store.importAll(file({ settings: { keyMode: 'device', apiKey: 'sk-other' } }), { restoreKey, prefer: 'local' });
  assert.equal(kv().get('settings').apiKeySealed, 'sealed sk-file');
  await store.put('kv', 'settings', { keyMode: 'session' });
  await store.importAll(file({ settings: { keyMode: 'device', apiKey: 'sk-other' } }), { restoreKey: () => assert.fail('the key of this tab is kept'), prefer: 'local', tabKey: true });
  assert.deepEqual([kv().get('settings').keyMode, kv().get('settings').apiKeySealed], ['session', undefined]);
});

test('a backup holds the AI service, models and prices, and no key of any kind (#395)', async () => {
  const store = await tabWithBackup();
  const llm = { provider: 'openrouter', services: { openrouter: { sealed: 'SEALED', key: 'sk-or-plain', fast: 'a/b', prices: { fast: { in: 1, out: 2 } } }, openai: { sealed: 'SEALED2' } } };
  await store.put('kv', 'llm', llm);
  await store.put('kv', 'settings', { keyMode: 'device', apiKeySealed: 'SEALED3' });
  const out = await store.exportAll();
  assert.deepEqual(out.kv.llm, { provider: 'openrouter', services: { openrouter: { fast: 'a/b', prices: { fast: { in: 1, out: 2 } } }, openai: {} } });
  assert.doesNotMatch(JSON.stringify(out), /SEALED|sk-or/);
  // In another browser: the choice comes, its own keys stay, and a key put in the file is not taken.
  for (const mode of ['merge', 'replace']) {
    await store.put('kv', 'llm', { provider: 'gemini', services: { gemini: { sealed: 'G' }, openrouter: { sealed: 'MINE', strong: 'x' } } });
    await store.importAll(file({ llm }), { mode });
    const now = kv().get('llm');
    assert.equal(now.provider, 'openrouter', mode);
    assert.deepEqual(now.services.openrouter, { sealed: 'MINE', fast: 'a/b', prices: { fast: { in: 1, out: 2 } } }, mode);
    assert.equal(now.services.gemini.sealed, 'G', mode);
    assert.equal(now.services.openai.sealed, undefined, mode);
  }
  // Kept: what is here. A file from before, without it, changes nothing.
  await store.importAll(file({ llm: { provider: 'openai', services: {} } }), { prefer: 'local' });
  await store.importAll(file({ profile: { about: 'x' } }), { mode: 'replace' });
  assert.equal(kv().get('llm').provider, 'openrouter');
  assert.equal(kv().get('llm').services.openrouter.sealed, 'MINE');
});

test('marks of the Watchlist and interview preps merge one by one, and the preview counts them (#363)', async () => {
  const { mergeKv, summarize } = await import('../../web/backup.ts');
  const here = { watchlist: { v: 1, marks: { a: { at: '2026-12-10' }, b: { at: '2026-12-10' } }, dismissed: { x: '2026-12-01' } }, interviewPrep: { j1: { at: '1' }, j2: { at: 'here' } } };
  const there = { watchlist: { v: 1, marks: { b: { at: '2026-12-01' }, c: { at: '2026-12-01' } }, dismissed: { y: '2026-12-02' } }, interviewPrep: { j2: { at: 'file' }, j3: { at: '3' } }, 'docfile:1': {}, 'docfile:2': {} };
  const local = mergeKv(here, there, 'local'), backup = mergeKv(here, there);
  assert.deepEqual(Object.keys(local.kv.watchlist.marks).sort(), ['a', 'b', 'c']);
  assert.deepEqual([local.kv.watchlist.marks.b.at, backup.kv.watchlist.marks.b.at], ['2026-12-10', '2026-12-01']);
  assert.deepEqual(Object.keys(local.kv.watchlist.dismissed).sort(), ['x', 'y']);
  assert.deepEqual([Object.keys(local.kv.interviewPrep).sort(), local.kv.interviewPrep.j2.at, backup.kv.interviewPrep.j2.at], [['j1', 'j2', 'j3'], 'here', 'file']);
  assert.deepEqual([local.conflicts.watchlist, local.conflicts.interviewPrep], [1, 1]);
  const count = (k: string) => summarize({ kv: there }).find(([x]) => x === k)![2];
  assert.deepEqual(['watchlist', 'interviewPrep', 'files'].map(count), [2, 2, 2]);
});
