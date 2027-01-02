// What a company's panel says, worked out once for the desktop and the phone (web/company-view.ts, #538). Each test here is
// a rule the two layouts had drifted apart on, or one that neither may lose.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './fake-idb.ts';
import { page, seen } from './fake-dom.ts';
import { company, part } from './make.ts';
import type { AiLabel, CompanyDetail, DetailPosting, Job, Mine, Pulse } from '../../web/types.ts';
import type { PanelContext, PanelPick } from '../../web/company-view.ts';

const d = page();
const { PAGE_TEXT, newsEmpty, noteKeeper, pageRoles, panelEvidence, panelJob, panelRoles, panelStats, undatedText } = await import('../../web/company-view.ts');
const { dailyOf, demandOf, trackMonth, watchedOf } = await import('../../web/chart-data.ts');
const { h } = await import('../../web/dom.ts');
const { createTracker } = await import('../../web/tracker.ts');

const acme = company({ id: 'acme', name: 'Acme', tracked: 'board', open: 4 });
const post = (o: Partial<DetailPosting>): DetailPosting => part<DetailPosting>({ id: 1, title: 'Engineer', url: 'https://jobs.test/1', location: 'Worldwide', workplace: 'remote', cats: ['eng'], posted: '2026-12-30', postedApprox: false, firstSeen: '2026-12-30', facts: null, state: 'open', ...o });
const labels = new Map<number, AiLabel>();
const ctx = (o: Partial<PanelContext> = {}): PanelContext => ({ asOf: '2027-01-02', profile: { where: { mode: 'worldwide', us: false, home: false, unstated: false } }, labelOf: (id) => labels.get(id), tracker: createTracker(), ...o });
const pick = (o: Partial<PanelPick> = {}): PanelPick => ({ cat: 'all', age: 'all', showReported: false, ...o });
const ids = (list: { id: number }[]) => list.map((j) => j.id);

test('a role in an office counts nowhere: not in the list, the title or the number beside it', () => {
  labels.set(3, part<AiLabel>({ scope: 'onsite_or_hybrid', regions: [] }));
  const open = [post({ id: 1 }), post({ id: 2, workplace: 'hybrid', location: 'Berlin' }), post({ id: 3, location: 'Remote' })];
  const got = panelRoles(acme, open, pick(), ctx());
  assert.deepEqual([ids(got.all), ids(got.shown)], [[1], [1]]);
  // The phone counted role 3 in the number and left it out of the list.
  assert.equal(panelStats(acme, part<CompanyDetail>({ open, daily: [] }), part<Pulse>({ depts: [] }), ctx().labelOf).open, 1);
  assert.equal(panelStats(acme, null, part<Pulse>({ depts: [] }), ctx().labelOf).open, 4, 'from the list until the roles are here');
  labels.clear();
});

test('a role you hid without its own id is known by its employer, as on the desktop', () => {
  const tracker = createTracker(), c = ctx({ tracker }), list = [post({ id: 1 }), post({ id: 2, title: 'Designer', cats: ['design'] })];
  tracker.setHidden(panelJob(list[0], acme), true);
  const got = panelRoles(acme, list, pick(), c);
  assert.deepEqual([ids(got.shown), got.reported, got.cats], [[2], 1, { design: 1 }], 'and the role types count what is listed');
  assert.deepEqual(ids(panelRoles(acme, list, pick({ showReported: true }), c).shown), [1, 2]);
  tracker.setAway('acme', true);
  const away = panelRoles(acme, list, pick(), c);
  assert.deepEqual([ids(away.shown), away.reported], [[2], 1], 'its own page still lists the roles of an employer you hid');
  assert.ok(tracker.isHidden(panelJob(list[1], acme)), 'every other list leaves them out');
});

test('the Where choice, the posting age and the role type each leave out what they say', () => {
  const list = [post({ id: 1 }), post({ id: 2, location: 'Remote (US only)', facts: { limit: { scope: 'country', where: 'US', quote: '', from: 'location' } } as never }), post({ id: 3, posted: null, firstSeen: null as never }), post({ id: 4, posted: '2026-10-01', firstSeen: '2026-10-01', cats: ['data'] })];
  const all = panelRoles(acme, list, pick(), ctx());
  assert.deepEqual([ids(all.shown), all.undated], [[1, 3, 4], 0]);
  assert.match(all.note!, /1 hidden/);
  const recent = panelRoles(acme, list, pick({ age: '7' }), ctx());
  assert.deepEqual([ids(recent.shown), recent.undated], [[1], 1]);
  assert.equal(undatedText(1), '1 role with no known date left out.');
  assert.deepEqual(ids(panelRoles(acme, list, pick({ cat: 'data' }), ctx()).shown), [4]);
  assert.equal(panelRoles(acme, list, pick({ cat: 'data', age: '7' }), ctx()).cat, 'all', 'a role type with nothing in it does not empty the list');
});

test('a role of the open list, which carries its limit itself, is judged as one of the detail', () => {
  const row = { id: 9, title: 'Engineer', location: 'Remote', workplace: 'remote', firstSeen: '2027-01-01', limit: { where: 'US' } };
  assert.equal(panelRoles(acme, [row], pick(), ctx()).shown.length, 0);
});

test('a careers page: what it lists, what you hid of it, and words for each way it can say nothing', () => {
  const at = (p: unknown) => part<CompanyDetail>({ page: p as CompanyDetail['page'] }), tracker = createTracker();
  const two = at({ url: 'https://acme.test/careers', finalUrl: null, status: 'ok', none: false, fetchedAt: null, roles: [{ title: 'Writer', url: null, cats: [] }, { title: 'Editor', url: 'https://acme.test/e', cats: [] }] });
  const got = pageRoles(acme, two, tracker);
  assert.deepEqual([got.state, got.shown.map((x) => [x.job.url, x.job.sharedUrl])], ['listed', [['https://acme.test/careers', true], ['https://acme.test/e', false]]]);
  tracker.setHidden(got.jobs[1].job as Job, true);
  // The phone listed them all the same.
  assert.deepEqual([pageRoles(acme, two, tracker).shown.length, pageRoles(acme, two, tracker).reported, pageRoles(acme, two, tracker, { showReported: true }).shown.length], [1, 1, 2]);
  assert.deepEqual([at({ status: 'gone' }), at({ none: true }), at({ roles: [] }), at({}), null].map((x) => pageRoles(acme, x, tracker).state), ['gone', 'none', 'empty', 'unread', 'loading']);
  assert.match(PAGE_TEXT.gone, /front page/);
});

test('the evidence names every job system, and who shares a board', () => {
  const c = company({ boards: [], ats: [], src: null, flags: ['company_size_unknown', 'new_flag'] });
  const got = panelEvidence(c, part<CompanyDetail>({ boards: [{ platform: 'icims', token: 'x', status: 'ok', jobCount: 3, error: null, sharedWith: ['Beta'] } as never] }));
  assert.deepEqual([got.boards[0].name, got.boards[0].shared, got.boards[0].state], ['iCIMS', ' (shared with Beta)', '3 jobs']);
  assert.deepEqual([got.flags, got.line], [['Company size is unknown in the source list', 'new_flag'], 'Where the facts come from']);
  assert.match(newsEmpty({ feeds: [] }), /No news feed/);
});

test('the note keeps its box while you write in it, and no longer', () => {
  const mine = { notes: {} as Record<string, string> } satisfies Pick<Mine, 'notes'>;
  let saved = 0;
  const note = noteKeeper(mine, () => { saved++; });
  const make = (id: string, still?: boolean) => note(id, { id: 'note', placeholder: '' }, (box) => h('section', null, h('h2', null, 'Private note'), box), { still });
  const first = make('acme'), box = seen(first).querySelector('textarea')!;
  d.body.append(seen(first)); box.value = 'Ask Ana'; box.focus(); box.fire('input');
  assert.deepEqual([mine.notes.acme, saved], ['Ask Ana', 1]);
  assert.equal(make('acme'), first);
  assert.notEqual(make('acme', false), first, 'while the layout is edited');
  assert.notEqual(make('beta'), first);
  seen(first).remove();
});

test('the charts add up the same numbers for both layouts', () => {
  const P = part<Pulse>({ months: ['2026-11', '2026-12'], days: ['2027-01-01', '2027-01-02'], depts: [{ key: 'eng', label: 'Engineering' }, { key: 'ops', label: 'Operations' }], trackingSince: '2026-12-10' });
  const a = company({ id: 'a', name: 'A', open: 90, new7: 0, months: [[1, 0], [2, 3]], daily: [[1, 0], [2, 1]] }), b = company({ id: 'b', name: 'B', open: 1, new7: 1, months: null, daily: null });
  assert.deepEqual(demandOf(P, [a, b]), { by: [[1, 0], [2, 3]], totals: [1, 5], max: 5, boards: 1 });
  assert.deepEqual(dailyOf(P, [a, b]), { by: [[1, 0], [2, 1]], max: 2, opened: 3, closed: 1 });
  assert.equal(trackMonth(P), '2026-12');
  // A small employer's first vacancy before a big one with nothing new (#153); the phone had the big one first.
  assert.deepEqual(watchedOf([a, b], { watch: { a: true, b: true } }).map((c) => c.id), ['b', 'a']);
});
