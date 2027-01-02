// The personal job-search records in the browser (web/tracker.ts, stats.ts, applications.ts,
// sources.ts, focus.ts, backup.ts): dated application events (#155), the Applications
// workspace (#154), source labels (#156), Focus settings (#157) and backup checks (#158).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eventsOf, eventLabel, outcomePick, outcomeText, withOutcome, milestones, mapEvents, sameRoles, addBrowse, localDay, createTracker } from '../../web/tracker.ts';
import { summarize, applications } from '../../web/stats.ts';
import { workspace, sorted, stageOf, followUpDue, pendingAsks, dayPlus } from '../../web/applications.ts';
import { sourceInfo, cleanSourceName, pruneExpiredJobs } from '../../web/sources.ts';
import { upgradeFocus, prompt, activeSince, rollDay, breakDue } from '../../web/focus.ts';
import { ACTIVITIES, BREAK_CATS, choices, cleanHabits, ownDue, planBreak, planOf, progress } from '../../web/breaks.ts';
import { validateBackup, mergeKv, summarize as dataSummary } from '../../web/backup.ts';
import type { JobEvent } from '../../web/types.ts';
import { part, wrong } from './make.ts';
import type { Job } from '../../web/types.ts';

const at = (d: string) => `${d}T12:00:00.000Z`;

// ---------- #155 ----------
test('interview then rejection keeps one interview, one rejection and one application', () => {
  let ev: JobEvent[] = [{ type: 'submitted', at: at('2026-12-01') }];
  ev = withOutcome(ev, 'interview', at('2026-12-05'));
  ev = withOutcome(ev, 'rejected', at('2026-12-09'));
  assert.deepEqual(ev.map((e) => e.type), ['submitted', 'interview', 'rejected']);
  const m = milestones({ appliedAt: at('2026-12-01'), events: ev });
  assert.equal(m.interview, true); assert.equal(m.rejected, true); assert.equal(m.current, 'rejected'); assert.equal(m.waiting, false);
  // Picking the same outcome again adds nothing; going back to Interview corrects the rejection.
  assert.deepEqual(withOutcome(ev, 'rejected').map((e) => e.type), ['submitted', 'interview', 'rejected']);
  assert.deepEqual(withOutcome(ev, 'interview').map((e) => e.type), ['submitted', 'interview']);
  assert.deepEqual(withOutcome(ev, '').map((e) => e.type), ['submitted']);
});

test('the tracker records events, repeated edits do not inflate totals, and corrections work', () => {
  const tr = createTracker();
  const job = { key: 'url:https://x.test/1', url: 'https://x.test/1', title: 'Engineer', company: wrong<string>(7), companyName: 'Acme' };
  tr.setApplied(job, true);
  const k = job.key;
  for (const o of ['interview', 'interview', 'rejected', 'rejected'] as const) tr.setOutcome(k, o);
  const r = tr.data.jobs[k];
  assert.deepEqual(r.events!.map((e) => e.type), ['submitted', 'interview', 'rejected']);
  assert.equal(r.outcome, 'rejected');
  const t = summarize(tr.data).totals;
  assert.deepEqual([t.applied, t.interviews, t.rejected, t.replied, t.waiting], [1, 1, 1, 1, 0]);
  tr.removeEvent(k, 2);
  assert.equal(tr.data.jobs[k].outcome, 'interview');
  tr.removeEvent(k, 0); // the submission stays: undo Applied for that
  assert.equal(tr.data.jobs[k].events![0].type, 'submitted');
});

test('a no with its reason is a rejection everywhere, and says why where it is shown (#407)', () => {
  const tr = createTracker();
  tr.setApplied(part({ key: 'k', title: 'Engineer', companyName: 'Acme' }), true);
  tr.setOutcome('k', 'rejected:region');
  const r = () => tr.data.jobs.k;
  assert.equal(r().outcome, 'rejected', 'the outcome other versions and the counts know');
  assert.deepEqual([outcomePick(eventsOf(r())), outcomeText(eventsOf(r()))], ['rejected:region', 'Region not allowed']);
  const t = summarize(tr.data).totals;
  assert.deepEqual([t.applied, t.rejected, t.replied, t.interviews], [1, 1, 1, 0]);
  assert.equal(milestones(r()).outside, true);
  // Another reason changes the same rejection, with its day; none takes the reason away.
  const when = r().events![1].at;
  tr.setOutcome('k', 'rejected:experience');
  assert.deepEqual(r().events!.slice(1), [{ type: 'rejected', at: when, why: 'experience' }]);
  assert.equal(milestones(r()).outside, false, 'that one may be about you');
  tr.setOutcome('k', 'rejected');
  assert.deepEqual(r().events!.slice(1), [{ type: 'rejected', at: when }]);
  // Typed in by hand, and a reason from a file this version does not know.
  const k = tr.saveManual({ title: 'Writer', companyName: 'Umbrella', appliedOn: '2026-12-31', outcome: 'rejected:filled', outcomeOn: '2026-12-31' });
  assert.equal(outcomeText(eventsOf(tr.data.jobs[k])), 'Role filled or closed');
  tr.saveManual({ title: 'Writer', companyName: 'Umbrella', appliedOn: '2026-12-31', outcome: 'rejected:region', outcomeOn: '2026-12-31' }, k);
  assert.equal(outcomePick(eventsOf(tr.data.jobs[k])), 'rejected:region', 'the reason can be changed there too');
  assert.equal(eventLabel({ type: 'rejected', why: wrong('constructor') }), 'Not a fit');
  assert.equal(outcomePick([{ type: 'rejected', at: null, why: wrong('moon') }]), 'rejected');
});

test('legacy records map to events without inventing history; unknown dates stay undated', () => {
  const T: any = { jobs: {
    a: { key: 'a', appliedAt: 'unknown' },
    b: { key: 'b', appliedAt: at('2026-12-01'), outcome: 'interview' },
    c: { key: 'c', opened: at('2026-12-02') },
  } };
  assert.equal(mapEvents(T), 2);
  assert.deepEqual(T.jobs.a.events, [{ type: 'submitted', at: null }]);
  assert.deepEqual(T.jobs.b.events, [{ type: 'submitted', at: at('2026-12-01') }, { type: 'interview', at: null }]);
  assert.equal(T.jobs.c.events, undefined);
  assert.equal(mapEvents(T), 0);
  assert.deepEqual(eventsOf({ appliedAt: at('2026-12-01'), outcome: 'offer', outcomeAt: at('2026-12-03') }).map((e) => e.at), [at('2026-12-01'), at('2026-12-03')]);
});

test('weekly, company and category totals reconcile, with waiting, no reply and replies apart', () => {
  const now = Date.parse(at('2026-12-17'));
  const T: any = { opens: [], browse: {}, jobs: {
    1: { key: '1', company: 1, companyName: 'A', cats: ['eng'], appliedAt: at('2026-12-15'), events: [{ type: 'submitted', at: at('2026-12-15') }] },
    2: { key: '2', company: 1, companyName: 'A', cats: ['eng'], appliedAt: at('2026-12-10'), events: [{ type: 'submitted', at: at('2026-12-10') }, { type: 'no_reply', at: at('2026-12-16') }] },
    3: { key: '3', company: 2, companyName: 'B', cats: ['sup'], appliedAt: 'unknown', outcome: 'interview' },
    4: { key: '4', company: 2, companyName: 'B', title: 'x', opened: at('2026-12-16') },
  } };
  const S = summarize(T, now);
  const t = S.totals;
  assert.deepEqual([t.applied, t.waiting, t.noReply, t.replied, t.undated], [3, 1, 1, 1, 2 - 1]);
  assert.equal(t.inWeeks + t.undated, t.applied);
  assert.equal(S.appliedPerWeek.reduce((a, b) => a + b, 0), t.inWeeks);
  assert.equal(S.companies.reduce((s, c) => s + c.applied, 0), t.applied);
  assert.equal(Object.values(S.byCat).reduce((s, c) => s + c.applied, 0), t.applied);
  assert.equal(t.first, '2026-12-10'); assert.equal(t.last, '2026-12-15');
});

// ---------- #154 ----------
test('the workspace lists saved, preparing, submitted and follow-ups due; one entry per role', () => {
  const today = '2026-12-17';
  const T: any = { jobs: {
    s: { key: 's', savedAt: at('2026-12-16'), title: 'Saved role' },
    p: { key: 'p', savedAt: at('2026-12-16'), prepMs: 60000 },
    a: { key: 'a', appliedAt: at('2026-12-01'), followUp: { due: '2026-12-15' }, title: 'Engineer', companyName: 'Acme', url: 'https://acme.test/jobs/1' },
    // The same role found by a search provider, with a tracking parameter on its link.
    dup: { key: 'url:https://acme.test/jobs/1?utm_source=x', source: 'research:himalayas', savedAt: at('2026-12-02'), title: 'Engineer', companyName: 'Acme', url: 'https://acme.test/jobs/1?utm_source=x' },
    o: { key: 'o', opened: at('2026-12-16') },
    h: { key: 'h', savedAt: at('2026-12-16'), hiddenAt: at('2026-12-16') },
  } };
  const L = workspace(T, today);
  assert.deepEqual(L.saved.map((x) => x.r.key), ['s']);
  assert.deepEqual(L.preparing.map((x) => x.r.key), ['p']);
  assert.deepEqual(L.submitted.map((x) => x.r.key), ['a']);
  assert.equal(L.submitted[0].also.length, 1);
  assert.deepEqual(L.due.map((x) => x.r.key), ['a']);
  assert.equal(stageOf(T.jobs.o), null);
  assert.equal(followUpDue(T.jobs.a, '2026-12-14'), false);
  assert.equal(dayPlus(7, Date.parse('2026-12-17T12:00:00')), '2026-12-24');
  // Two board roles with the same title stay two.
  assert.equal(sameRoles([{ key: wrong<string>(1), title: 'Eng', companyName: 'A' }, { key: wrong<string>(2), title: 'Eng', companyName: 'A' }]).length, 2);
  // Stats count the duplicate once.
  assert.equal(applications({ jobs: { a: T.jobs.a, b: { ...T.jobs.dup, appliedAt: 'unknown', key: 'b' } } }).length, 1);
});

test('applications typed in with a general careers link stay apart by title (#463)', () => {
  const url = 'https://acme.com/careers', typed = (key: string, title: string, o = {}) => ({ key, title, companyName: 'Acme', url, source: 'you', appliedAt: '2026-12-01T12:00:00Z', prepMs: 0, ...o });
  const three = [typed('a', 'Backend Engineer'), typed('b', 'Support Lead'), typed('c', 'Designer', { about: { imported: 'x' } })];
  assert.equal(sameRoles(three).length, 3);
  assert.equal(applications({ jobs: Object.fromEntries(three.map((r) => [r.key, r])) }).length, 3);
  // The same title and link is one role, typed in twice or also found on Borderless.
  assert.equal(sameRoles([...three, typed('d', 'designer')]).length, 3);
  assert.equal(sameRoles([typed('a', 'Designer', { url: 'https://acme.com/jobs/1' }), { key: '7', id: 7, title: 'Designer', companyName: 'Acme Inc', url: 'https://acme.com/jobs/1#apply', prepMs: 0 }]).length, 1);
  // Two postings a page names after "#" are two; a place on the page is not a posting.
  const at = (key: string, hash: string) => ({ key, title: key, companyName: 'Acme', url: url + hash, prepMs: 0 });
  assert.equal(sameRoles([at('a', '#/jobs/1201'), at('b', '#/jobs/1202')]).length, 2);
  assert.equal(sameRoles([at('a', '#apply'), at('b', '#:~:text=role%20123456')]).length, 1);
});

test('newest first: one typed in by hand counts from when it was typed in, not from noon (#337)', () => {
  const t = (h: number) => new Date(2027, 0, 1, h).toISOString(), manual = { source: 'you', appliedAt: t(12), prepMs: 0 };
  const order = (jobs: object, by = 'new') => { const L = workspace(part({ jobs }), '2027-01-01').submitted; return [sorted(L, by), sorted(sorted(L, by), by)].map((l) => l.map((x) => x.r.key).join(' ')); };
  // TubeScience first, then TECDATA at 11:00, before noon: TECDATA is the newer one, however often the list is sorted.
  const tube = { key: 'tube', title: 'Security', companyName: 'TubeScience', ...manual }, tec = { key: 'tec', title: 'Yocto', companyName: 'TECDATA', opened: t(9), appliedAt: t(11) };
  assert.deepEqual(order({ tube: { ...tube, addedAt: t(8) }, tec }), ['tec tube', 'tec tube']);
  assert.deepEqual(order({ tube: { ...tube, addedAt: t(8) }, tec }, 'old'), ['tube tec', 'tube tec']);
  assert.deepEqual(order({ tec, tube: { ...tube, addedAt: t(12) } }), ['tube tec', 'tube tec']);
  // One from before that time was kept: the order they were entered in says it.
  const earlier = { key: 'e', title: 'Old', companyName: 'E', opened: t(7), appliedAt: t(7) };
  assert.deepEqual(order({ earlier, tube, tec }), ['tec tube e', 'tec tube e']);
  // Two typed in, same day, neither with a time: the later one is newer.
  assert.deepEqual(order({ a: { ...tube, key: 'a', title: 'A' }, b: { ...tube, key: 'b', title: 'B' } }), ['b a', 'b a']);
  const tr = createTracker(), key = tr.saveManual({ title: 'X', companyName: 'Y' }), at1 = tr.data.jobs[key].addedAt;
  tr.saveManual({ title: 'X2', companyName: 'Y' }, key);
  assert.ok(at1); assert.equal(tr.data.jobs[key].addedAt, at1);
});

test('an abandoned Apply link never counts; only confirming does, stops prep, and undo restores', () => {
  const tr = createTracker();
  const job = { key: 'k1', title: 'Designer', url: 'https://d.test/1' };
  tr.prep(job);
  tr.open(job, 'apply');
  const r = tr.get(job)!;
  assert.ok(r.askAt); assert.equal(r.appliedAt, undefined); assert.ok(r.prepAt);
  assert.equal(summarize(tr.data).totals.applied, 0);
  assert.deepEqual(pendingAsks(tr.data).map((x) => x.key), ['k1']);
  const snap = structuredClone(r); delete snap.askAt;
  tr.setApplied(job, true);
  assert.equal(tr.get(job)!.prepAt, null); assert.equal(tr.get(job)!.askAt, undefined);
  assert.equal(summarize(tr.data).totals.applied, 1);
  tr.restore('k1', snap);
  assert.equal(tr.get(job)!.appliedAt, undefined);
  assert.equal(pendingAsks(tr.data).length, 0);
  tr.setSaved(job, true); tr.setNote('k1', ' call Sam '); tr.setFollowUp('k1', '2026-12-20'); tr.setFollowUp('k1', 'soon');
  assert.ok(tr.get(job)!.savedAt); assert.equal(tr.get(job)!.note, ' call Sam '); assert.equal(tr.get(job)!.followUp, undefined);
  tr.setApplied(job, true); tr.setFollowUp('k1', '2026-12-20'); tr.followedUp('k1');
  assert.deepEqual(tr.get(job)!.events!.map((e) => e.type), ['submitted', 'follow_up']);
  assert.equal(tr.get(job)!.followUp, undefined);
});

// ---------- #156 ----------
test('source labels: providers by name, legacy HiringCafe, removed providers, none for board roles', () => {
  assert.equal(sourceInfo({ source: 'research:jobicy', sourceName: 'Jobicy', sourceLabel: 'via Jobicy' })!.name, 'Jobicy');
  assert.equal(sourceInfo({ source: 'research:himalayas' })!.name, 'Himalayas');
  assert.equal(sourceInfo({ source: 'hiringcafe' })!.name, 'HiringCafe');
  assert.equal(sourceInfo({ source: wrong(true) })!.name, 'HiringCafe');
  assert.equal(sourceInfo({ source: 'research:c_81' })!.name, 'External search');
  assert.equal(sourceInfo({ source: 'research:c_81', sourceName: 'https://mcp.example.com/?key=abc' })!.name, 'External search');
  assert.equal(sourceInfo({ id: 5, platform: 'greenhouse' } as Job), null);
  assert.equal(cleanSourceName('sk-ant-api03-aaaaaaaaaaaaaaaaaaaaaaaaaaaa'), null);
  const tr = createTracker();
  tr.open({ key: 'url:https://j.test/1', url: 'https://j.test/1', source: 'research:jobicy', sourceName: 'Jobicy', sourceLabel: 'token=abc' });
  assert.equal(tr.data.jobs['url:https://j.test/1'].sourceName, 'Jobicy');
  assert.equal(tr.data.jobs['url:https://j.test/1'].sourceLabel, undefined);
});

test('tracked provider roles you never acted on go at expiry; your applications stay', () => {
  const past = new Date(Date.now() - 1000).toISOString();
  const T: any = { jobs: {
    seen: { key: 'seen', source: 'research:jobicy', expiresAt: past, opened: past, title: 't' },
    mine: { key: 'mine', source: 'research:jobicy', expiresAt: past, appliedAt: past },
    board: { key: 'board', expiresAt: past, opened: past },
  }, opens: [{ key: 'seen', at: past }] };
  assert.equal(pruneExpiredJobs(T), 1);
  assert.deepEqual(Object.keys(T.jobs).sort(), ['board', 'mine']);
  assert.equal(T.opens[0].key, 'expired');
});

// ---------- #157 ----------
test('Focus keeps earlier preferences, and a disabled goal or quiet mode never prompts', () => {
  assert.deepEqual([upgradeFocus({ on: false, goal: 3 }).breaks, upgradeFocus({ on: false, goal: 3 }).goalOn, upgradeFocus({ on: false, goal: 3 }).goal], [false, false, 3]);
  assert.equal(upgradeFocus({ on: true, goal: 5 }).goalOn, true);
  assert.equal(upgradeFocus({ on: true, goal: 0 }).goalOn, false);
  assert.equal(upgradeFocus(null).goalOn, false);
  const base = { ...upgradeFocus(null), mark: { day: '2026-12-17', s: 0 } };
  const day = '2026-12-17';
  assert.equal(prompt({ ...base, goal: 1 }, { since: 0, applied: 3, sessionS: 0, day }), null);
  assert.equal(prompt({ ...base, goalOn: true, goal: 1 }, { since: 0, applied: 3, sessionS: 0, day }), 'goal');
  assert.equal(prompt({ ...base, quiet: true, goalOn: true, goal: 1 }, { since: 9999, applied: 3, sessionS: 0, day }), null);
  assert.equal(prompt({ ...base }, { since: 1500, applied: 0, sessionS: 0, day }), 'work');
  assert.equal(prompt({ ...base, breaks: false }, { since: 1500, applied: 0, sessionS: 0, day }), null);
  assert.equal(prompt({ ...base, session: part({ kind: 'research', minutes: 30 }) }, { since: 0, applied: 0, sessionS: 1800, day }), 'session');
  const F = { mark: { day: '2026-12-16', s: 10 } };
  assert.equal(rollDay(F, day), true);
});

// ---------- #413 ----------
test('a break is due by time, applications, time at a résumé or your own reminder', () => {
  const day = '2026-12-17', F = { ...upgradeFocus(null), work: 45 }, now = { since: 900, applied: 0, day };
  assert.equal(breakDue(F, now), null);
  for (const work of [45, 60, 90]) {
    assert.equal(breakDue({ ...F, work }, { ...now, since: work * 60 }), 'time');
    assert.equal(breakDue({ ...F, work }, { ...now, since: work * 60 - 1 }), null);
  }
  assert.equal(breakDue(F, { ...now, applied: 5 }), 'apps');
  assert.equal(breakDue(F, { ...now, applied: 5, since: 500 }), null, 'ten minutes between two breaks at least');
  assert.equal(breakDue({ ...F, appsMark: { day, n: 3 } }, { ...now, applied: 5 }), null, 'counted from the last break');
  assert.equal(breakDue({ ...F, appsMark: { day: '2026-12-16', n: 9 } }, { ...now, applied: 5 }), 'apps', 'a new day counts from none');
  assert.equal(breakDue({ ...F, apps: 0 }, { ...now, applied: 50 }), null);
  assert.equal(breakDue(F, { ...now, editing: 1200 }), 'edit');
  assert.equal(breakDue({ ...F, edit: 0 }, { ...now, editing: 9000 }), null);
  assert.equal(breakDue(F, { ...now, own: true }), 'own');
  for (const off of [{ quiet: true }, { breaks: false }]) assert.equal(breakDue({ ...F, ...off }, { ...now, since: 9999, applied: 9, own: true }), null);
  // Saved before #516, when a break could be put off or skipped: none of it holds one back now.
  const old = upgradeFocus(wrong({ work: 45, level: 'line', snoozeTo: 9999, skips: { day, n: 9 } }));
  assert.equal(breakDue(old, { ...now, since: 2700 }), 'time');
  assert.deepEqual(['level', 'snoozeTo', 'skips'].filter((k) => k in old), []);
  // A break under way comes before every other message, a goal reached too.
  assert.equal(prompt({ ...F, goalOn: true, goal: 1, breakUntil: 2000 }, { ...now, applied: 3, sessionS: 0, now: 1000 }), 'rest');
  assert.equal(prompt({ ...F, breakUntil: 2000 }, { ...now, sessionS: 0, now: 2000 }), 'back');
});

test('a break: a minute of breathing, a stretch, then other kinds in turn; what you turned off stays away (#516)', () => {
  assert.equal(new Set(ACTIVITIES.map((a) => a.id)).size, ACTIVITIES.length);
  for (const c of Object.keys(BREAK_CATS)) if (c !== 'mine') assert.ok(ACTIVITIES.filter((a) => a.cat === c).length >= 5, c);
  const H = cleanHabits({ mine: [{ id: 'my:1', title: 'Water the plants', every: 30 }], off: ['hug'], offCats: ['space'] });
  let r = 0;
  const random = () => (r = (r * 7 + 0.13) % 1), seen = new Set<string>();
  for (let i = 0; i < 100; i++) {
    const p = planBreak(H, 5, { random });
    assert.equal(p.length, 5);
    assert.ok(p[0].breathe && p[1].stretch);
    assert.equal(new Set(p.map((a) => a.id)).size, 5, 'nothing twice');
    for (const [j, a] of p.entries()) { assert.ok(a.cat !== 'space' && a.id !== 'hug'); if (j > 1) assert.notEqual(a.cat, p[j - 1].cat); seen.add(a.id); }
    for (const a of p) H.recent = [a.id, ...H.recent.filter((x) => x !== a.id)];
  }
  assert.equal(seen.size, choices(H).length, 'each has its turn');
  assert.equal(planBreak(H, 5, { id: 'my:1' })[2].title, 'Water the plants');
  assert.equal(planBreak(H, 1, { id: 'my:1' })[0].title, 'Water the plants');
  const long = planBreak(H, 60, { random });
  assert.equal(long.length, 60);
  assert.ok(long.every((a, i) => !i || a !== long[i - 1]), 'never twice in a row');
  assert.ok(!planBreak(cleanHabits({ off: ['breathe', 'chin', 'shoulders', 'hips'] }), 5).some((a) => a.breathe || a.stretch));
  assert.deepEqual(planBreak(cleanHabits({ offCats: Object.keys(BREAK_CATS) }), 5), []);
  assert.deepEqual(planBreak(cleanHabits({ offCats: ['body', 'people', 'mind', 'space'], mine: H.mine }), 2).map((a) => a.id), ['my:1', 'my:1']);
  assert.deepEqual(planOf(H, ['eyes', 'gone', 'my:1']).map((a) => a.id), ['eyes', 'my:1'], 'the same after a reload');
  const day = '2026-12-17';
  assert.equal(ownDue(H, day, 1799), null);
  assert.equal(ownDue(H, day, 1800)!.id, 'my:1');
  assert.equal(ownDue({ ...H, marks: { 'my:1': { day, s: 600 } } }, day, 1800), null);
  assert.equal(ownDue({ ...H, off: ['my:1'] }, day, 9000), null);
});

test('habits: days in a row count the days you searched, and damaged data is left out', () => {
  const H = cleanHabits({ done: { '2026-12-10': { water: 1 }, '2026-12-14': { water: 2, hips: 1 }, '2026-12-16': { eyes: 1 }, '2026-10-01': { eyes: 5 } } });
  const searched = ['2026-12-10', '2026-12-14', '2026-12-16', '2026-12-17'];
  assert.deepEqual(progress(H, null, searched, '2026-12-17'), { row: 4, times: 5 }, 'days off are no gap, and today is not one yet');
  assert.deepEqual(progress(H, 'body', searched, '2026-12-17'), { row: 2, times: 2 });
  assert.deepEqual(progress(H, null, [...searched, '2026-12-15'], '2026-12-17'), { row: 1, times: 5 });
  assert.deepEqual(progress(cleanHabits(null), 'mind', searched, '2026-12-17'), { row: 0, times: 0 });
  assert.deepEqual(cleanHabits({ done: { x: { a: 1 }, '2026-12-10': { a: 'no', b: -1 } }, mine: [{ id: 1 }, { id: 'my:a', title: 'Stretch', every: 7 }], off: 'x', offCats: ['nope'], marks: { a: 3 }, recent: [4, 'eyes'] }),
    { done: {}, recent: ['eyes'], off: [], offCats: [], mine: [{ id: 'my:a', title: 'Stretch', every: 0 }], marks: {} });
});

test('a restore keeps the breaks of both sides, and your own reminders', () => {
  const here = { done: { '2026-12-16': { eyes: 1 } }, mine: [{ id: 'my:a', title: 'Here', every: 0 }], off: ['hug'] };
  const file = { done: { '2026-12-16': { eyes: 3, water: 1 }, '2026-12-15': { tidy: 1 } }, mine: [{ id: 'my:a', title: 'File', every: 30 }, { id: 'my:b', title: 'Other', every: 0 }], off: [] };
  const got = (p: 'local' | 'backup') => mergeKv({ habits: here }, { habits: file }, p).kv.habits;
  assert.deepEqual(got('local').done, { '2026-12-16': { eyes: 3, water: 1 }, '2026-12-15': { tidy: 1 } });
  assert.deepEqual([got('local').mine.map((m: any) => m.title), got('local').off], [['Here', 'Other'], ['hug']]);
  assert.deepEqual([got('backup').mine.map((m: any) => m.title), got('backup').off], [['File', 'Other'], []]);
  assert.equal(validateBackup({ format: 'borderless-backup', version: 1, kv: { habits: [] } }).ok, false);
});

test('active time counts once, splits at midnight, and sessions run across it', () => {
  const b: Record<string, number> = {};
  const midnight = new Date(2026, 11, 18, 0, 0, 0).getTime();
  addBrowse(b, midnight - 10_000, midnight + 5_000);
  assert.equal(b[localDay(midnight - 1)], 10);
  assert.equal(b[localDay(midnight)], 5);
  // A tab that comes back after an hour counts at most two ticks, not the hour.
  const c: Record<string, number> = {};
  addBrowse(c, midnight + 60_000, midnight + 3_660_000);
  assert.equal(c[localDay(midnight)], 30);
  addBrowse(c, 100, 100);
  assert.equal(activeSince({ day: '2026-12-17', s: 100 }, { '2026-12-17': 400, '2026-12-18': 50 }, '2026-12-18'), 350);
});

// ---------- #158 ----------
test('backups are checked before restoring, and merging keeps what is here', () => {
  assert.equal(validateBackup({}).ok, false);
  assert.equal(validateBackup({ format: 'borderless-backup', version: 99 }).ok, false);
  assert.equal(validateBackup({ format: 'borderless-backup', version: 1, kv: { tracker: { jobs: [] } } }).ok, false);
  assert.equal(validateBackup({ format: 'borderless-backup', kv: { tracker: { jobs: { a: { events: 'x' } } } } }).ok, false);
  const ok = validateBackup({ format: 'borderless-backup', version: 1, kv: { tracker: { jobs: {} }, settings: { keyMode: 'device' } } });
  assert.equal(ok.ok, true);
  assert.ok(ok.warnings.some((w) => /no Claude API key/.test(w)));
  const local = { tracker: { jobs: { a: { key: 'a', appliedAt: 'x' }, b: { key: 'b', note: 'here' } }, browse: { d1: 10 }, opens: [] }, mine: { watch: { 1: true }, notes: { 1: 'mine' } }, layout: { w: 1 } };
  const file = { tracker: { jobs: { b: { key: 'b', note: 'file' }, c: { key: 'c', savedAt: 'y' } }, browse: { d1: 5, d2: 7 }, opens: [] }, mine: { watch: { 2: true }, notes: { 1: 'file' } }, layout: { w: 2 }, vaultKey: 'no' };
  const m = mergeKv(local, file, 'local');
  assert.deepEqual(Object.keys(m.kv.tracker.jobs).sort(), ['a', 'b', 'c']);
  assert.equal(m.kv.tracker.jobs.b.note, 'here');
  assert.deepEqual(m.kv.tracker.browse, { d1: 10, d2: 7 });
  assert.deepEqual(m.kv.mine.watch, { 1: true, 2: true });
  assert.equal(m.kv.mine.notes[1], 'mine');
  assert.equal(m.kv.layout, undefined);
  assert.equal(m.kv.vaultKey, undefined);
  assert.deepEqual(m.conflicts, { applications: 1, notes: 1, layout: 1 });
  assert.equal(mergeKv(local, file, 'backup').kv.tracker.jobs.b.note, 'file');
  const S = Object.fromEntries(dataSummary({ kv: local }).map(([k, , n]) => [k, n]));
  assert.deepEqual([S.applied, S.watch, S.appNotes, S.layout], [1, 1, 1, 1]);
});

test('an application made elsewhere: added, counted, changed and removed, with no dates made up (#284)', () => {
  const tr = createTracker();
  const key = tr.saveManual({ title: ' Staff  Engineer ', companyName: 'Umbrella', url: 'https://umbrella.test/1', appliedOn: '2026-11-03', outcome: 'interview', outcomeOn: '2026-11-20', note: 'via a friend' });
  const r = tr.data.jobs[key];
  assert.equal(r.title, 'Staff Engineer');
  assert.equal(localDay(r.appliedAt), '2026-11-03');
  assert.deepEqual(r.events!.map((e) => [e.type, localDay(e.at!)]), [['submitted', '2026-11-03'], ['interview', '2026-11-20']]);
  assert.equal(r.opened, undefined, 'it was never opened from Borderless');
  assert.equal(sourceInfo(r)!.name, 'Added by you');
  assert.equal(applications(tr.data)[0].m.interview, true);
  // The same title at the same company again, months later, is another application.
  const second = tr.saveManual({ title: 'Staff Engineer', companyName: 'Umbrella', appliedOn: '' });
  assert.equal(tr.data.jobs[second].appliedAt, 'unknown');
  assert.equal(tr.data.jobs[second].events![0].at, null);
  assert.equal(applications(tr.data).length, 2);
  // Changing it keeps what came back and its day.
  assert.equal(tr.saveManual({ title: 'Principal Engineer', companyName: 'Umbrella', appliedOn: '2026-11-04', outcome: 'interview' }, key), key);
  assert.deepEqual(tr.data.jobs[key].events!.map((e) => localDay(e.at!)), ['2026-11-04', '2026-11-20']);
  assert.equal(tr.data.jobs[key].note, undefined);
  assert.throws(() => tr.saveManual({ title: '', companyName: 'X' }), /company and the job title/);
  // Only yours can be removed this way.
  tr.setApplied({ key: 'board', title: 'B' }, true);
  tr.removeManual('board'); tr.removeManual(second);
  assert.deepEqual(Object.keys(tr.data.jobs), [key, 'board']);
});
