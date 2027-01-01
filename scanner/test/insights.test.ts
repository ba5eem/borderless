// The patterns behind the suggestions (#414): what counts, what never does, and how often one is shown.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { data, settled } from './fake-idb.ts';
import { GAP_MS, LIMITS, MAX_A_DAY, addWork, cleanInsights, decide, noteEnd, noteShown, signals, usualKinds, workStyle } from '../../web/insights.ts';
import { createInsights } from '../../web/insights-store.ts';
import { mergeKv, validateBackup } from '../../web/backup.ts';
import type { JobRecord, TrackerData } from '../../web/types.ts';
import type { Insights } from '../../web/insights.ts';

const NOW = new Date(2026, 11, 17, 15, 0).getTime(), DAY = 86_400_000;
const at = (daysAgo: number, min = 0) => new Date(NOW - daysAgo * DAY - min * 60_000).toISOString();
const job = (key: string, x: Partial<JobRecord> = {}): JobRecord => ({ key, title: `Role ${key}`, companyName: 'Globex', ...x });
const T = (jobs: JobRecord[], opens: [key: string, daysAgo: number, kind?: string][] = []): TrackerData => ({ jobs: Object.fromEntries(jobs.map((j) => [j.key, j])), opens: opens.map(([key, d, kind = 'read'], i) => ({ key, at: at(d, i), kind })), browse: {}, away: {}, limits: {} });
const fresh = (x: Partial<Insights> = {}): Insights => ({ ...cleanInsights(null, NOW), ...x });
const kinds = (t: TrackerData, h = fresh(), drafts = {}) => signals(t, h, drafts, NOW).map((s) => s.kind);
const many = (n: number, x: Partial<JobRecord> = {}) => T(Array.from({ length: n }, (_, i) => job(`r${i}`, x)), Array.from({ length: n }, (_, i) => [`r${i}`, 0]));
beforeEach(async () => { await settled(); data.get('kv')?.delete('insights'); });

test('reading many roles shows from the number set, and not once you applied today', () => {
  assert.deepEqual(kinds(many(7)), []);
  const t = many(8), [s] = signals(t, fresh(), {}, NOW);
  assert.equal(s.kind, 'browse'); assert.equal(s.n, 8); assert.equal(s.trace.length, 8);
  t.jobs.done = job('done', { appliedAt: at(0) });
  assert.deepEqual(kinds(t), []);
  t.jobs.done.appliedAt = at(1);
  assert.deepEqual(kinds(t), ['browse']);
});

test('a role you answered no to, hid, reported or applied to is progress, not reading', () => {
  for (const x of [{ decision: { reason: 'salary', at: at(0) } }, { hiddenAt: at(0) }, { reported: { reason: 'closed', at: at(0) } }, { appliedAt: 'unknown' as const }]) assert.deepEqual(kinds(many(12, x)), [], JSON.stringify(x));
  assert.deepEqual(kinds(many(8, { decision: { reason: 'planning', at: at(0) } })), ['browse'], 'planning to is not a no');
});

test('one role opened many times in a day is one visit; on three days it shows, with the days', () => {
  assert.deepEqual(kinds(T([job('a')], Array.from({ length: 20 }, () => ['a', 0] as [string, number]))), []);
  const [s] = signals(T([job('a')], [['a', 0], ['a', 2], ['a', 5]]), fresh(), {}, NOW);
  assert.equal(s.kind, 'revisit'); assert.equal(s.n, 3);
  assert.deepEqual(s.trace.flatMap((x, i) => (x ? [i] : [])), [8, 11, 13]);
  assert.deepEqual(kinds(T([job('a')], [['a', 1], ['a', 2], ['a', 5]])), [], 'not while you look at something else');
});

test('résumé sessions: half an hour apart, for one role, and today', () => {
  const h = fresh();
  assert.equal(addWork(h, 'a', 'edit', NOW - 3 * DAY), true);
  assert.equal(addWork(h, 'a', 'ats', NOW - 3 * DAY + 60_000), false);
  for (const d of [2, 1, 0]) addWork(h, 'a', 'edit', NOW - d * DAY);
  assert.equal(h.work.length, 4);
  assert.deepEqual(kinds(T([job('a')]), h), ['edits']);
  assert.deepEqual(kinds(T([job('a', { appliedAt: at(0) })]), h), []);
  assert.deepEqual(kinds(T([]), h), [], 'a role that is not there any more');
});

test('an application started and left: from the draft, the timer or a résumé made; not one with a reminder', () => {
  assert.deepEqual(kinds(T([job('a')]), fresh(), { a: { at: at(4) } }), ['stalled']);
  assert.deepEqual(kinds(T([job('a', { prepStartedAt: at(3) })])), ['stalled']);
  assert.deepEqual(kinds(T([job('a')], [['a', 5, 'resume']])), ['stalled']);
  for (const [x, d] of [[{ prepStartedAt: at(2) }, {}], [{ prepStartedAt: at(31) }, {}], [{ prepStartedAt: at(5), followUp: { due: '2026-12-20' } }, {}], [{ savedAt: at(5) }, {}]] as [Partial<JobRecord>, object][]) assert.deepEqual(kinds(T([job('a', x)]), fresh(), d), [], JSON.stringify(x));
  const [s] = signals(T([job('a', { prepStartedAt: at(20) })]), fresh(), {}, NOW);
  assert.equal(s.trace.length, 21); assert.equal(s.trace[0], true);
});

test('one at a time, two a day, the same one not again for a while, and off means off', () => {
  const t = many(9), h = fresh();
  t.jobs.a = job('a', { prepStartedAt: at(4) }); t.jobs.b = job('b', { prepStartedAt: at(5) });
  const one = decide(t, h, {}, NOW)!;
  assert.equal(one.kind, 'browse');
  assert.equal(noteShown(h, one, NOW), true);
  assert.equal(noteShown(h, one, NOW), false, 'another tab shows the same one');
  assert.equal(decide(t, h, {}, NOW + 60_000)!.kind, 'browse', 'it stays until answered');
  noteEnd(h, one, 'later', NOW);
  assert.equal(decide(t, h, {}, NOW + 10 * 60_000), null, 'nothing new right after an answer');
  const later = NOW + GAP_MS, two = decide(t, h, {}, later)!;
  assert.equal(two.key, 'a');
  noteShown(h, two, later); noteEnd(h, two, 'acted', later);
  assert.equal(h.shown.length, MAX_A_DAY);
  assert.equal(decide(t, h, {}, NOW + 3 * GAP_MS), null);
  assert.equal(decide(t, h, {}, NOW + DAY)!.key, 'b', 'the next day, one not shown yet');
  assert.equal(decide(t, { ...h, on: false }, {}, NOW + DAY), null);
});

test('“Not now” twice in a row gives a pattern two weeks of rest; taking one up starts over', () => {
  const t = T([job('a', { prepStartedAt: at(4) }), job('b', { prepStartedAt: at(5) }), job('c', { prepStartedAt: at(6) })]), h = fresh();
  for (const [i, key] of ['a', 'b'].entries()) { const when = NOW + i * GAP_MS, s = decide(t, h, {}, when)!; assert.equal(s.key, key); noteShown(h, s, when); noteEnd(h, s, 'later', when); }
  assert.ok(h.rest.stalled!.until);
  assert.equal(decide(t, h, {}, NOW + DAY), null);
  assert.equal(decide(t, h, {}, NOW + 15 * DAY)!.key, 'a');
  noteShown(h, { kind: 'stalled', key: 'c' }, NOW); noteEnd(h, { kind: 'stalled', key: 'c' }, 'acted', NOW);
  assert.equal(h.rest.stalled, undefined);
});

test('saved data that is damaged, old or out of range is put right', () => {
  const h = cleanInsights({ on: 'yes', set: { browse: { n: 9999 }, edits: { on: false, n: 'x' }, stalled: null }, work: [null, { at: 'never', key: 'a', kind: 'edit' }, { at: at(0), key: 'a', kind: 'edit' }, { at: at(200), key: 'a', kind: 'edit' }], shown: 'no', rest: { browse: { n: 'x', until: 'soon' }, other: {} } }, NOW);
  assert.equal(h.on, true); assert.equal(h.set.browse.n, LIMITS.browse.max); assert.deepEqual(h.set.edits, { on: false, n: 4 }); assert.equal(h.work.length, 1);
  assert.deepEqual(h.shown, []); assert.deepEqual(h.rest, { browse: { n: 0 } });
  assert.equal(cleanInsights({ on: false }).on, false);
});

test('how you work: nothing is said before there is enough, then the hours, the path and where it stops', () => {
  const none = workStyle(T([]), fresh(), {}, NOW);
  assert.deepEqual([none.rhythm.best, none.toApply, none.finish, none.stops, none.kind], [null, null, null, [], null]);
  const t = T([...[1, 2, 3].map((i) => job(`s${i}`, { title: 'Backend Engineer', opened: at(20), prepStartedAt: at(20), appliedAt: new Date(Date.parse(at(20)) + i * DAY).toISOString(), ...(i === 1 ? { outcome: 'interview' as const } : {}) })),
    ...[1, 2, 3].map((i) => job(`l${i}`, { opened: at(30), prepStartedAt: at(30) })), job('r', { opened: at(1) }), job('m', { source: 'you', appliedAt: at(3) })], [['l1', 30, 'apply']]);
  t.usage = { hours: {}, sessions: [], feat: {}, cos: {}, search: { n: 0, toView: 0, at: 0 } };
  // Tuesday evenings, mostly: December 15, 8 and 1 of 2026 were Tuesdays.
  for (const d of ['2026-12-15', '2026-12-08', '2026-12-01']) t.usage.hours[`${d}T20`] = 3000;
  for (const d of ['2026-12-16', '2026-12-17']) t.usage.hours[`${d}T09`] = 600;
  const s = workStyle(t, fresh(), {}, NOW);
  assert.deepEqual(s.rhythm.best, { day: 1, block: 10 });
  assert.deepEqual(s.path, { read: 7, picked: 6, applied: 3, answered: 1 }, 'one made elsewhere is not on the path');
  assert.equal(s.toApply!.ms, 2 * DAY);
  assert.deepEqual(s.finish, { done: 3, of: 6 });
  assert.deepEqual(s.stops, [{ at: 'start', n: 2 }, { at: 'site', n: 1 }]);
  assert.ok(Object.values(usualKinds(t))[0] > 0.7);
});

test('kept once for two tabs, nothing while it is off, and deleted without losing your settings', async () => {
  const a = createInsights(), b = createInsights(), tracker = { touch: () => job('5') }, role = { id: 5, title: 'X' };
  await Promise.all([a.load(), b.load()]);
  await Promise.all([a.note(tracker, role, 'edit'), b.note(tracker, role, 'edit')]);
  const saved = () => data.get('kv')!.get('insights') as Insights;
  assert.equal(saved().work.length, 1);
  await a.shown({ kind: 'edits', key: '5' }); await b.shown({ kind: 'edits', key: '5' }); await b.end({ kind: 'edits', key: '5' }, 'later');
  assert.equal(saved().shown.length, 1); assert.equal(saved().shown[0].end, 'later');
  await a.set('browse', { n: 12 }); await a.turn(false);
  await b.reload(); await b.note(tracker, { id: 6, title: 'Y' }, 'edit');
  assert.equal(saved().work.length, 1);
  await a.forget();
  assert.deepEqual([saved().work, saved().shown, saved().set.browse.n, saved().on], [[], [], 12, false]);
});

test('a backup brings what was noted from both sides, and does not turn it on again', () => {
  const mine = fresh({ on: false, work: [{ at: at(1), key: 'a', kind: 'edit' }] }), file = fresh({ work: [{ at: at(1), key: 'a', kind: 'edit' }, { at: at(2), key: 'b', kind: 'ats' }], shown: [{ at: at(2), kind: 'browse', key: '' }] });
  const { kv, conflicts } = mergeKv({ insights: mine }, { insights: file });
  assert.equal(kv.insights.on, false); assert.equal(kv.insights.work.length, 2); assert.equal(kv.insights.shown.length, 1); assert.equal(conflicts.insights, 1);
  assert.equal(validateBackup({ format: 'borderless-backup', version: 2, kv: { insights: 'x' } }).ok, false);
});
