// Opportunities search (#150), one job model with its link looked up on demand (#152), and the
// reasons and states Matches shows (#168). Browser modules, run here without a browser or AI.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { titleMatcher, employerMatcher, indexRoles, searchRoles, groupKey } from '../../web/opportunities.js';
import { jobFrom, isOldNews } from '../../web/jobui.js';
import { jobKey } from '../../web/tracker.js';
import { loadBriefs, linkOf, briefOf, resolveLink, lookupFailed, resetBriefs } from '../../web/links.js';
import { eleveUrl, openInEleve } from '../../web/eleve.js';
import { issueDraft } from '../../web/report.js';
import { whereReason, staleFits, postingFacts, preferenceReasons, contradictions, matchState, labelSource } from '../../web/explain.js';
import { shortlistPlan, labelKey, fitKey } from '../../web/run.js';
import { DEFAULT_PROFILE } from '../../web/filters.js';

// ---------- fixture ----------
const companies = [
  { id: 'acme', name: 'Acme', aliases: ['Acme Corp'] },
  { id: 'netlify', name: 'Netlify', aliases: [] },
  { id: 'gatsby', name: 'Gatsby', aliases: [] },
  { id: 'pageco', name: 'Page Co', aliases: [] },
  { id: 'quiet', name: 'Quiet Labs', aliases: ['Hushed'] }, // no openings at all
];
const open = [
  { id: 1, title: 'Senior Backend Engineer', location: 'Remote', workplace: 'remote', firstSeen: '2026-12-10', hash: 'h1', companies: ['acme'], platform: 'greenhouse' },
  { id: 2, title: 'Customer Support Specialist', location: 'Remote - EMEA', workplace: 'remote', firstSeen: '2026-12-11', hash: 'h2', companies: ['acme'], platform: 'greenhouse' },
  { id: 3, title: 'Back-end Developer', location: 'Remote (US only)', workplace: 'remote', firstSeen: '2026-12-12', hash: 'h3', companies: ['gatsby', 'netlify'], platform: 'ashby' },
  { id: 4, title: 'Account Executive', location: 'London', workplace: 'hybrid', firstSeen: '2026-12-01', hash: 'h4', companies: ['gatsby', 'netlify'], platform: 'ashby' },
];
const pages = { pageco: [['Backend Engineer', 'https://page.test/jobs/1'], ['Content Writer', null]] };
const roles = indexRoles(open, pages, (id) => (id === 'pageco' ? 'https://page.test/careers' : null));

// ---------- #150 ----------
test('title search: word starts, any case and accents, hyphens and spaces alike', () => {
  const m = titleMatcher('backend engineer');
  assert.ok(m('Senior Backend Engineer'));
  assert.ok(m('BACKEND ENGINEERING lead'));
  assert.ok(!m('Frontend Engineer'));
  assert.ok(titleMatcher('backend')('Back-end Developer'), 'back-end is backend');
  assert.ok(titleMatcher('front end')('Front-End Developer'));
  assert.ok(!titleMatcher('ai')('Maintenance Lead'), 'a word start, not inside a word');
  assert.ok(titleMatcher('resume')('Résumé Writer'));
  assert.equal(titleMatcher('  '), null);
});

test('a title finds roles at their employers, non-engineering roles too, careers-page listings included', () => {
  const r = searchRoles({ roles, companies, q: 'backend engineer' });
  assert.deepEqual(r.groups.map((g) => [g.key, g.roles.map((x) => x.title)]), [['acme', ['Senior Backend Engineer']], ['pageco', ['Backend Engineer']]]);
  assert.equal(r.groups.find((g) => g.key === 'pageco').roles[0].kind, 'page');
  const s = searchRoles({ roles, companies, q: 'customer support' });
  assert.deepEqual(s.groups.map((g) => g.roles[0].id), [2]);
  assert.equal(s.groups[0].total, 2, 'visible and total counts are kept apart');
  assert.equal(s.roleCount, 1);
});

test('a shared board is one employer group: its roles and employers are counted once', () => {
  const r = searchRoles({ roles, companies, q: 'developer' });
  assert.equal(r.groups.length, 1);
  assert.deepEqual(r.groups[0].companies, ['gatsby', 'netlify']);
  assert.equal(r.roleCount, 1);
  assert.equal(r.employerCount, 2, 'two companies, the role counted once');
  assert.equal(r.groups[0].total, 2);
  assert.equal(groupKey(open[2]), 'gatsby|netlify');
  // Searching either name finds the same group once.
  const n = searchRoles({ roles, companies, q: 'netlify' });
  assert.equal(n.groups.length, 1);
  assert.equal(n.groups[0].roles.length, 2);
  assert.equal(n.groups[0].byName, true);
});

test('employers stay searchable by name and alias, including those with no openings', () => {
  assert.ok(employerMatcher('acme corp')(companies[0]));
  const q = searchRoles({ roles, companies, q: 'hushed' });
  assert.deepEqual(q.groups, []);
  assert.deepEqual(q.empty.map((c) => c.id), ['quiet']);
  const a = searchRoles({ roles, companies, q: 'Acme' });
  assert.deepEqual(a.groups.map((g) => g.key), ['acme']);
  assert.equal(a.groups[0].roles.length, 2, 'an employer found by name lists its roles');
  // The company filters still apply to employers with no openings.
  assert.deepEqual(searchRoles({ roles, companies, allowed: [companies[0]], q: 'quiet' }).empty, []);
});

test('empty results, role filters and the company filters', () => {
  const none = searchRoles({ roles, companies, q: 'astronaut' });
  assert.deepEqual([none.groups.length, none.empty.length, none.roleCount, none.employerCount], [0, 0, 0, 0]);
  const remote = searchRoles({ roles, companies, q: '', keep: (r) => r.workplace !== 'hybrid' });
  assert.ok(!remote.groups.some((g) => g.roles.some((r) => r.id === 4)));
  assert.equal(remote.total, 6, 'the total counts every listed role, filtered or not');
  const onlyAcme = searchRoles({ roles, companies, allowed: [companies[0]], q: 'e' });
  assert.deepEqual(onlyAcme.groups.map((g) => g.key), ['acme']);
});

test('the reason for location fit and its evidence, read from the location line when unchecked', () => {
  const de = { ...DEFAULT_PROFILE, livesIn: 'Germany' };
  const emea = whereReason(null, de, open[1]);
  assert.equal(emea.e, 'yes');
  assert.match(emea.text, /EMEA.*Germany/);
  assert.equal(emea.evidence, 'Location: “Remote - EMEA”');
  assert.equal(emea.src, 'text');
  assert.match(emea.srcText, /location line only/);
  const us = whereReason(null, de, open[2]);
  assert.equal(us.e, 'no');
  const nowhere = whereReason(null, DEFAULT_PROFILE, open[2]);
  assert.equal(nowhere.e, 'maybe', 'no country set: nothing ruled out by place');
  const claude = whereReason({ scope: 'worldwide', regions: [], evidence: 'Work from anywhere', model: 'haiku', confidence: 'high' }, de, open[2]);
  assert.deepEqual([claude.e, claude.evidence, claude.src], ['yes', '“Work from anywhere”', 'claude']);
});

// ---------- #152 ----------
test('one posting has the same key, official link and job system in every view', async () => {
  resetBriefs();
  const url = 'https://boards.greenhouse.io/acme/jobs/1';
  // The company panel row (/api/companies/:id) carries its link.
  const detail = jobFrom({ id: 1, title: 'Senior Backend Engineer', url, platform: 'greenhouse', cats: ['swe'] }, { company: 'acme', companyName: 'Acme' });
  // A new-jobs row (/api/postings/new) carries it too, with its companies.
  const fresh = jobFrom({ id: 1, title: 'Senior Backend Engineer', url, platform: 'greenhouse', companies: ['acme'] }, { companyName: 'Acme' });
  // Matches and Opportunities rows come from /api/open without a link: it is looked up.
  const before = jobFrom(open[0], { companyName: 'Acme' });
  assert.equal(before.url, null, 'not looked up yet');
  const calls = [];
  const fetcher = async (u) => { calls.push(u); return { ok: true, json: async () => ({ postings: [{ id: 1, url, platform: 'greenhouse', facts: { v: 1, limit: null } }] }) }; };
  assert.equal(await loadBriefs([1, 1], { fetcher }), 1);
  assert.deepEqual(calls, ['/api/postings/brief?ids=1']);
  const after = jobFrom(open[0], { companyName: 'Acme' });
  for (const j of [detail, fresh, after]) {
    assert.equal(jobKey(j), '1', 'the same tracker record, so the same application status');
    assert.equal(j.url, url);
    assert.equal(j.platform, 'greenhouse');
    assert.equal(j.company, 'acme');
  }
  // Known now: no second request.
  assert.equal(await resolveLink(1, { fetcher }), url);
  assert.equal(calls.length, 1);
});

test('a failed or empty lookup gives no link and can be retried; a careers-page role keeps its own key', async () => {
  resetBriefs();
  const down = async () => ({ ok: false, status: 503, json: async () => ({}) });
  assert.equal(await resolveLink(7, { fetcher: down }), null);
  assert.equal(lookupFailed(7), false, 'a server error is not "gone": it can be tried again');
  const gone = async () => ({ ok: true, json: async () => ({ postings: [] }) });
  assert.equal(await resolveLink(7, { fetcher: gone }), null);
  assert.equal(lookupFailed(7), true);
  const bad = async () => ({ ok: true, json: async () => ({ postings: [{ id: 8, url: 'javascript:alert(1)' }] }) });
  assert.equal(await resolveLink(8, { fetcher: bad }), null, 'only http(s) links');
  assert.ok(briefOf(8));
  assert.equal(linkOf(8), null);
  const pageRole = roles.find((r) => r.title === 'Content Writer');
  const j = jobFrom(pageRole, { companyName: 'Page Co', page: pageRole.page });
  assert.equal(j.url, 'https://page.test/careers');
  assert.equal(j.sharedUrl, true);
  assert.match(jobKey(j), /^page:pageco:content writer:/);
});

test('Éleve gets the role and its description only when asked, cut to size, and nothing private', async () => {
  const long = 'x'.repeat(25000);
  const u = new URL(eleveUrl({ title: 'Backend Engineer', company: 'Acme', url: 'https://jobs.test/1', jd: long }));
  const frag = new URLSearchParams(u.hash.slice(1));
  assert.equal(frag.get('jd').length, 20000);
  assert.equal(u.searchParams.get('jd'), null, 'the description never goes in the query a server sees');
  assert.equal(u.searchParams.get('title'), 'Backend Engineer at Acme');
  const nolink = new URL(eleveUrl({ title: 'Writer', company: 'Page Co' }));
  assert.equal(nolink.searchParams.get('url'), null);
  // Opening it: the description is fetched from this site for a tracked posting, never for one from elsewhere.
  const fetched = [], opened = [];
  const win = { location: { href: '' }, opener: 'x' };
  globalThis.window = { open: (...a) => { opened.push(a); return win; }, location: { href: '' } };
  globalThis.fetch = async (url) => { fetched.push(url); return { ok: true, json: async () => ({ description: 'About the role', url: 'https://jobs.test/1' }) }; };
  try {
    await openInEleve({ id: 1, title: 'Backend Engineer', company: 'Acme', url: null });
    assert.deepEqual(fetched, ['/api/postings/1']);
    assert.match(win.location.href, /^https:\/\/eleve\.cyclebyte\.dev\/app\//);
    assert.equal(new URLSearchParams(new URL(win.location.href).hash.slice(1)).get('jd'), 'About the role');
    assert.equal(win.opener, null);
    await openInEleve({ id: null, title: 'Found elsewhere', company: 'X', url: 'https://x.test/1' });
    assert.equal(fetched.length, 1, 'a private search result is not looked up here');
  } finally { delete globalThis.window; delete globalThis.fetch; }
});

// ---------- #168 ----------
const de = { ...DEFAULT_PROFILE, livesIn: 'Germany', categories: ['swe'], about: 'Private résumé text: 8 years Go at Initech' };
const fit = (score, extra = {}) => ({ score, verdict: score >= 80 ? 'apply' : 'maybe', summary: 'Synthetic', strengths: ['Go'], gaps: [], model: 'claude-sonnet-5-5', at: '2026-12-15T10:00:00Z', ...extra });

test('each role is in one visible state: ineligible, scored (good, ok, low), stale, unknown or unscored', () => {
  const p = open[0];
  const checked = { scope: 'worldwide', regions: [], evidence: 'Anywhere', model: 'haiku', confidence: 'high' };
  assert.equal(matchState({ label: checked, fit: fit(91), profile: de, p }), 'good');
  assert.equal(matchState({ label: checked, fit: fit(70), profile: de, p }), 'ok');
  assert.equal(matchState({ label: checked, fit: fit(30), profile: de, p }), 'low');
  assert.equal(matchState({ label: checked, fit: null, stale: { fit: fit(88), why: 'profile' }, profile: de, p }), 'stale');
  assert.equal(matchState({ label: checked, fit: null, profile: de, p }), 'unscored');
  assert.equal(matchState({ label: null, fit: null, profile: de, p }), 'unknown', 'only the location line: not checked');
  assert.equal(matchState({ label: { scope: 'regions', regions: ['United States'], model: 'haiku' }, fit: fit(95), profile: de, p }), 'ineligible', 'a high score does not make it open to you');
  assert.equal(matchState({ label: null, profile: de, p: open[2] }), 'ineligible', 'a US-only location line rules it out too');
  assert.equal(labelSource({ source: 'owner' }), 'owner');
});

test('a changed posting or profile makes a score stale, with the reason, never current', () => {
  const byId = new Map(open.map((p) => [p.id, p]));
  const fits = new Map([
    ['1:h1:prof2', fit(90)],                     // current
    ['1:h1:prof1', fit(40)],                     // an older profile, but a current one exists
    ['2:old:prof2', fit(85)],                    // the posting changed
    ['3:h3:prof1', fit(75)],                     // the profile changed
    ['4:old:prof1', fit(60, { at: '2026-12-01T00:00:00Z' })], ['4:h4:prof0', fit(65, { at: '2026-12-14T00:00:00Z' })],
    ['99:x:prof2', fit(50)],                     // no longer open
  ]);
  const st = staleFits(fits, byId, 'prof2');
  assert.deepEqual([...st.keys()].sort(), [2, 3, 4]);
  assert.equal(st.get(2).why, 'posting');
  assert.equal(st.get(3).why, 'profile');
  assert.equal(st.get(4).fit.score, 65, 'the latest stale score');
  assert.equal(fits.get(fitKey(open[0], 'prof2')).score, 90);
});

test('reasons kept apart: posting facts and what is missing, your preferences, contradictions with their source', () => {
  const brief = { posted: '2026-12-09', postedSource: 'board', facts: { v: 1, years: 5, seniority: 'senior', salary: null, type: null, limit: { scope: 'country', where: 'United States', quote: 'Remote within the US', from: 'description' } } };
  const f = postingFacts(open[0], brief);
  assert.deepEqual(f.known, ['Posted 2026-12-09', 'Remote limited to United States', 'Senior', '5+ years asked']);
  assert.deepEqual(f.missing, ['pay', 'employment type']);
  assert.equal(postingFacts(open[0], null).loaded, false);
  assert.deepEqual(postingFacts(open[0], null).known, ['First seen 2026-12-10']);
  assert.deepEqual(preferenceReasons(open[0], de), ['Role type you want: Software Engineering']);
  assert.match(preferenceReasons(open[1], de)[0], /Not one of the role types/);
  const c = contradictions({ scope: 'worldwide', regions: [], model: 'haiku' }, open[0], brief);
  assert.equal(c.length, 1);
  assert.match(c[0].text, /Claude read it as open worldwide/);
  assert.match(c[0].source, /description: “Remote within the US”/);
  assert.equal(c[0].reason, 'country_limited');
  assert.deepEqual(contradictions(null, open[0], brief), [], 'the location line alone is no contradiction');
  const office = contradictions({ scope: 'worldwide', regions: [], source: 'owner' }, open[3], null);
  assert.deepEqual(office.map((x) => x.reason), ['hybrid']);
  assert.match(office[0].text, /^The owner/);
});

test('scoring a shortlist shows its models and cost first and covers only those roles', () => {
  const labels = new Map([[labelKey(open[0]), { scope: 'worldwide', regions: [] }], [labelKey(open[1]), { scope: 'regions', regions: ['EMEA'] }]]);
  const fits = new Map([[fitKey(open[1], 'pf'), fit(80)]]);
  const p = shortlistPlan({ list: open.slice(0, 3), profile: de, profHash: 'pf', labels, fits });
  assert.deepEqual(p.needLabel.map((x) => x.id), [3]);
  assert.deepEqual(p.needFit.map((x) => x.id), [1]);
  assert.deepEqual(p.needPage, []);
  assert.equal(p.needsConfirm, true);
  assert.deepEqual(p.models, { labels: 'claude-haiku-5-5', fits: 'claude-sonnet-5-5' });
  assert.ok(p.est.total > 0 && p.est.fits > 0);
});

test('no résumé, profile or model output goes into a public report or the server lookups', async () => {
  resetBriefs();
  const job = jobFrom(open[0], { companyName: 'Acme' });
  const d = issueDraft({ ...job, url: 'https://jobs.test/1' }, 'country_limited', 'Says US only');
  const text = JSON.stringify(d);
  for (const s of [de.about, 'Germany', 'Synthetic', 'claude-sonnet']) assert.ok(!text.includes(s), s);
  const calls = [];
  await loadBriefs([1, 2], { fetcher: async (u) => { calls.push(u); return { ok: true, json: async () => ({ postings: [] }) }; } });
  assert.deepEqual(calls, ['/api/postings/brief?ids=1,2'], 'only posting ids are sent');
});

test('old news: a role kept in this browser that was posted long before it turned up (#265)', () => {
  assert.ok(isOldNews({ posted_on: '2024-10-01', first_seen: '2026-12-16' }));
  assert.ok(isOldNews({ posted_on: '2024-10-01', first_seen: '2024-10-01', reopened: true, seenAt: '2026-12-20T10:00:00Z' }), 'reopened long after');
  assert.ok(!isOldNews({ posted_on: '2026-12-01', first_seen: '2026-12-16' }));
  assert.ok(!isOldNews({ posted_on: null, first_seen: '2026-12-16' }), 'no date: nothing to go by');
});
