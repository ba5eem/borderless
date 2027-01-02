// ✦ Matches: which roles, in which state and order (web/matches.ts). Worked out once, for the desktop's view and the
// phone's (#538); the phone had its own filters, defaults and order before.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import './fake-idb.ts';
import { page, seen } from './fake-dom.ts';
import { company, part, role } from './make.ts';
import type { MatchesContext, MatchesState } from '../../web/matches.ts';
import type { AiLabel, Fit, Mine, OpenRole, OpenRoles, PageRead } from '../../web/types.ts';

page();
globalThis.fetch = async () => Response.json({ postings: [] });
const { createMatches } = await import('../../web/matches.ts');
const { createTracker } = await import('../../web/tracker.ts');
const { DEFAULT_PROFILE } = await import('../../web/filters.ts');
const { fitKey, labelKey } = await import('../../web/run.ts');
const { h } = await import('../../web/dom.ts');

const roles = [
  role({ id: 1, hash: 'a', title: 'Backend Engineer', location: 'Worldwide', companies: ['acme'], firstSeen: '2026-12-01' }),
  role({ id: 2, hash: 'b', title: 'Data Engineer', location: 'Worldwide', companies: ['beta'], firstSeen: '2026-12-20' }),
  role({ id: 3, hash: 'c', title: 'Platform Engineer', location: 'Worldwide', companies: ['acme'], firstSeen: '2026-12-25' }),
  role({ id: 4, hash: 'd', title: 'Site Engineer', location: 'Remote (US only)', companies: ['acme'], firstSeen: '2026-12-26' }),
];
const fit = (score: number): Fit => part<Fit>({ score, verdict: 'ok', summary: 's', strengths: [], gaps: [], model: 'm' });
let A: MatchesState, tracker: ReturnType<typeof createTracker>, mine: Mine, shown: string[], since: string | null, drawn: number;
beforeEach(() => {
  tracker = createTracker(); mine = { watch: {}, notes: {}, hidden: {} }; shown = ['acme', 'beta']; since = '2026-12-10'; drawn = 0;
  A = { open: Object.assign([...roles], { pages: {} }) as unknown as OpenRoles, candidates: roles, labels: new Map(), fits: new Map(), profile: { ...DEFAULT_PROFILE, where: { mode: 'anywhere', us: false, home: false, unstated: false } }, profHash: 'now', byId: new Map(roles.map((p) => [p.id, p])), pages: new Map(), lastVisit: null, apiKey: '', status: 'idle' };
});
const make = () => createMatches(part<MatchesContext>({ state: () => A, shown: () => shown.map((id) => company({ id })), trackingSince: () => since, companyName: (id) => id, selectCompany: () => {}, openPosting: () => {}, openSettings: () => {}, whereBadge: () => null, updateProfile: async () => {}, tracker, mine: () => mine, saveMine: () => {}, onChange: () => { drawn++; }, onTracked: () => {}, summary: () => '' }));
const ids = (m: ReturnType<typeof make>) => m.results()!.rows.map((r) => r.p.id);

test('roles at the companies the filters show, on both layouts, and the count says so', () => {
  const m = make();
  assert.deepEqual(ids(m), [4, 3, 2, 1]);
  shown = ['beta'];
  assert.deepEqual(ids(m), [2]);
  const text = seen(h('div', null, m.view())).textContent;
  assert.match(text, /4 open → 4 pass your title filters → 1 at the companies shown/);
  shown = [];
  assert.match(seen(h('div', null, m.view())).textContent, /Your company filters leave them out/);
});

test('once something has a score, the good ones are shown first, on the phone too; the rest is a press away', () => {
  A.fits = new Map([[fitKey(roles[0], 'now'), fit(91)], [fitKey(roles[1], 'now'), fit(40)]]);
  const m = make();
  assert.deepEqual([ids(m), m.results()!.tier, m.results()!.scored], [[1], 'good', 2]);
  m.pick({ tier: 'scored' });
  assert.deepEqual([ids(m), drawn], [[1, 2], 1]);
  m.pick({ tier: 'all' });
  assert.deepEqual(ids(m), [1, 4, 3, 2], 'a low fit comes after what has no score');
});

test('a score given for an older profile is shown as out of date, and never as a score', () => {
  A.fits = new Map([[fitKey(roles[0], 'before'), fit(91)]]);
  const row = make().results()!.rows.find((r) => r.p.id === 1)!;
  assert.deepEqual([row.state, row.fit, row.old?.fit.score], ['stale', null, 91]);
});

test('a role that is not open to you is left out until you ask for it', () => {
  A.labels = new Map([[labelKey(roles[3]), part<AiLabel>({ scope: 'single_country', regions: ['United States'] })]]);
  A.profile = { ...A.profile, citizenship: 'Philippines', livesIn: 'Philippines' };
  const m = make();
  assert.deepEqual([ids(m), m.results()!.counts.ineligible], [[3, 2, 1], 1]);
  m.pick({ showInel: true });
  assert.deepEqual(ids(m), [3, 2, 1, 4]);
});

test('what is applied for or hidden is left out; Show hidden brings it back, a hidden employer too', () => {
  tracker.setApplied({ id: 1 }, true); mine.hidden[2] = true;
  const m = make();
  assert.deepEqual([ids(m), m.results()!.hidden], [[4, 3], 1]);
  tracker.setAway('acme', true); shown = ['beta']; // a list of companies never has an employer you hid
  m.pick({ showHidden: true });
  assert.deepEqual(ids(m), [4, 3, 2]);
  m.toggleHidden(roles[2]);
  assert.equal(tracker.data.away.acme, undefined);
  m.toggleHidden(roles[1]); m.pick({ showHidden: false }); shown = ['acme', 'beta'];
  assert.deepEqual(ids(m), [4, 3, 2]);
});

test('New: since your last visit, and on a first one since tracking began, not everything', () => {
  const m = make();
  m.pick({ newOnly: true });
  assert.deepEqual(ids(m), [4, 3, 2]);
  A.lastVisit = '2026-12-25';
  assert.deepEqual(ids(m), [4, 3]);
  A.lastVisit = null; since = null;
  assert.deepEqual(ids(m), [], 'not known is not new');
});

test('the order asked for on the phone: newest, or by company', () => {
  const m = make();
  m.pick({ first: 'company' });
  assert.deepEqual(ids(m).at(-1), 2);
  m.pick({ first: 'new' });
  assert.deepEqual(ids(m), [4, 3, 2, 1]);
});

test('roles Claude read from careers pages are in both, for the page as it is now', () => {
  A.pages = new Map([['beta:h1', part<PageRead>({ url: 'https://beta.test/careers', roles: [{ title: 'Writer', scope: 'worldwide', regions: [] } as never] })], ['acme:old', part<PageRead>({ url: 'https://acme.test', roles: [{ title: 'Editor', scope: 'worldwide', regions: [] } as never] })]]);
  A.currentPageHash = () => 'h1';
  const m = make();
  assert.deepEqual(m.results()!.pages.map((x) => x.r.title), ['Writer']);
  shown = ['acme'];
  assert.deepEqual(m.results()!.pages, []);
});
