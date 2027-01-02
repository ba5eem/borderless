// Borderless Pulse: company × month hiring matrix on real job-board data (milestone 4), with
// the Claude layer in ai-ui.ts (milestone 5). Public data comes from this server's read-only
// API. Personal things (watchlist, applied marks, notes, profile, API key, Claude results)
// stay in this browser's IndexedDB and are never sent to the server.

import { motivationLine } from './motivation.ts';
import { createFocus } from './focus.ts';
import type { Nudge } from './nudge.ts';
import type { WorkKind } from './insights.ts';
import { createGoals } from './goals.ts';
import { flagEl } from './flags.ts';
import { startupEl, startupLine, STARTUP_LABEL, STARTUP_TIP } from './startup.ts';
import { h, safeUrl, ext, host, fmtDay, mountDialog } from './dom.ts';
import { confirmAction } from './ask.ts';
import { createLast } from './last.ts';
import { localDay } from './browser-safe.ts';
import { VERSION, RELEASED } from './version.js';
import { safeToReload, watchBuild } from './build.ts';
import { currentId, mergeMine } from './merged.ts';
import { fetchPulse, keptPulse, markDrawn, trimOldest } from './pulse.ts';
import { usLine, ABROAD_LABEL, ABROAD_TIP } from './uscitizen.ts';
import * as store from './store.ts';
import { createKeeper } from './keeper.ts';
import { keepNotice } from './keep-notice.ts';
import { createCloseness } from './semantic/closeness.ts';
import { beginsInChat, createChatHost } from './chat/host.ts';
import { createAI } from './ai-ui.ts';
import { createOwner } from './admin.ts';
import { installTips } from './tips.ts';
import { createGlobe } from './globe.ts';
import { createLayout } from './layout.ts';
import { createNewJobs } from './newjobs.ts';
import { growthEl } from './growth.ts';
import { CATEGORIES } from './categories.ts';
import { createTracker } from './tracker.ts';
import { jobFrom, PLATFORM, companyAts, freshClass, ageText, factChips, jobActions, appliedBefore, ageSelect, isRemoteRole, postedLabel, coverageText, setCustomizer, setQuickApply } from './jobui.ts';
import { FOR_ME_LABEL, listedShows, nothingToList, whereTally, whereControl, whereNote, panelWhere } from './where.ts';
import { AGE_NAME, AGE_TIP, AGES, ageShows, daysOld } from './age.ts';
import { createThemes } from './themes.ts';
import { createStats } from './stats.ts';
import { createApplications, workspace } from './applications.ts';
import { createViews, VIEWS, postedGlow } from './views.ts';
import { summaryControl } from './summary.ts';
import { createOpportunities } from './opportunities.ts';
import { createIntel, INTEL_VIEWS } from './intel.ts';
import { hiringNote, identify, sharedBefore } from './platforms.ts';
import { activityKey, foldSection, newsKey, profileKey, rolesTitle, signalsKey } from './fold.ts';
import { projectBlock, projectBrief, projectKey } from './project.ts';
import { createDocuments } from './documents.ts';
import { onDemand } from './ondemand.ts';
import { createAhead, hiringKey, whenTheyHire } from './season.ts';
import { prepareBlock } from './prepare.ts';
import { companyEvidence, evidenceShort } from './evidence.ts';
import { activeEl, keepFocus, putChildren, returnFromDialogs } from './keepfocus.ts';
import { createNav, areaOf, viewFor, loadPrefs, popover, keepHandoff, takeHandoff, filtersFrom, AREA_VIEWS } from './nav.ts';
import { createSetup, startingWatch } from './setup.ts';
import { createPrefs } from './prefs.ts';
import { createLanding } from './landing.ts';
import { createHelpMode } from './helpmode.ts';
import { modes } from './modes.ts';
import { createIssueForm, toast } from './issue.ts';
import { setReportsAllowed } from './report.ts';
import { createSearches } from './searches.ts';
import { appliesDirect, hiringShows, bySize, SORTS } from './listing.ts';
import { byScore, EFFORT_FILTERS, EFFORT_SORTS, filtersOn, METRICS, rolePasses } from './effort.ts';
import { createEffortUI } from './effort-ui.ts';
import { companyChoices, hiddenList } from './avoid.ts';
import type { Kid } from './dom.ts';
import type { EffortSelect } from './effort.ts';
import type { LonLat } from './globe.ts';
import type { IntelView } from './intel.ts';
import type { startMobile } from './mobile.ts';
import type { createResearch } from './research/research.ts';
import type { createTour } from './tour.ts';
import type { Handoff } from './nav.ts';
import type { HandsFree } from './handsfree.ts';
import { BABY_SHORTCUT, isBabyShortcut, startsInBabyMode } from './babymode.ts';
import type { LookupSource } from './copilot-tools.ts';
import type { Job, AppState, Company, CompanyDetail, DetailPosting, Filters, JobRecord, LegacyMine, Mine, PostingText, Pulse, PulseCompany } from './types.ts';

type InputEv = Event & { target: HTMLInputElement };
type SelectEv = Event & { target: HTMLSelectElement };
/** The keys of S that are on or off. */
type Toggle = 'fWatch' | 'fHiring' | 'fListed' | 'fAbroad' | 'fStartup' | 'fDirect' | 'hideApplied';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SIZES = ['1-10', '11-50', '51-250', '251-1000', '1001-5000', '5001-10000', '10000+', 'unknown'];
const STATUS: Record<string, { label: string; tiny: string; sk: string }> = {
  source_verified_worldwide: { label: 'Source-verified worldwide', tiny: 'Sourced', sk: 'ok' },
  requires_verification: { label: 'Requires verification', tiny: 'Unproven', sk: 'req' },
  likely_region_restricted: { label: 'Likely region-restricted', tiny: 'Regional', sk: 'reg' },
};
// Borderless is remote-only: hybrid companies are left out by the scanner (curate.ts, issue #63).
// Remote-friendly companies stay, labelled, because some of their roles are remote; their
// office and hybrid roles are hidden by the "Remote only" toggle on the roles list.
const REMOTE: Record<string, string> = { fully_remote: 'Fully remote', remote_first: 'Remote-first', remote_friendly: 'Remote-friendly (some roles remote)', hybrid: 'Hybrid' };
const REMOTE_FILTER: [string, string][] = [['all', 'Any remote model'], ['remote', 'Fully remote or remote-first'], ['remote_friendly', 'Remote-friendly (some roles)'], ['unknown', 'Model not stated']];
const CAT_LABEL: Record<string, string> = Object.fromEntries(CATEGORIES.map((c) => [c.key, c.label]));
const FLAGS: Record<string, string> = {
  worldwide_evidence_older_than_2024: 'Worldwide evidence is older than 2024; policy may have changed',
  worldwide_region_but_source_policy_is_hybrid_review_needed: 'Source says region "worldwide" but policy "hybrid": contradictory, review needed',
  worldwide_region_but_source_policy_is_remote_friendly_review_needed: 'Region "worldwide" but only "remote-friendly"; worldwide roles may be the exception',
  large_enterprise_remote_roles_often_country_specific: 'Large enterprise with list-only evidence; remote roles are usually tied to a country',
  company_size_unknown: 'Company size is unknown in the source list',
  jobs_url_is_homepage_no_careers_page_found: 'Jobs URL is the homepage; no careers page found',
  no_direct_careers_page_jobs_url_is_third_party_platform: 'No direct careers page; jobs URL is a third-party platform',
  merged_duplicate_rows: 'Merged from duplicate rows in the source list',
  website_uses_http: 'Website uses a legacy http:// URL',
};

// ---------- personal state, this browser only ----------
const LEGACY = 'borderless.pulse.v1'; // milestone 4 kept these in localStorage
// Maps without a prototype, so a company id like "constructor" is never found by accident.
const dict = <T>(o: Record<string, T> = {}): Record<string, T> => Object.assign(Object.create(null), o);
// Nothing is watched for you: sample employers are suggestions until chosen (setup.ts, #148).
const mine: Mine = { watch: dict(), notes: dict(), hidden: dict() };
// Your applications are in the tracker and your skills in the profile, and nowhere else (#553). What an older version
// or a backup kept of them here stays stored until it is safely over there.
let legacy: LegacyMine = {};
// An unread store is no empty one: nothing is written over it, and a failed write is tried again (#459, #460).
// Another tab's stars, notes and hidden roles are kept and shown here as well (#535).
const mineKeeper = createKeeper('mine', { take: takeMine, value: () => ({ ...mine, ...legacy }), sync: { depth: 2, adopt: adoptMine } });
function adoptMine(now: Partial<Mine> & LegacyMine) {
  mine.watch = dict(now.watch); mine.notes = dict(now.notes); mine.hidden = dict(now.hidden);
  legacy = { ...(now.applied && { applied: now.applied }), ...(now.stack && { stack: now.stack }) };
  if (!P) return;
  if (drawn) render();
}
async function takeMine(saved: (Partial<Mine> & LegacyMine) | null | undefined) {
  if (!saved) {
    try { saved = JSON.parse(localStorage.getItem(LEGACY)!); } catch { saved = null; }
    if (saved) mineKeeper.save().then(() => { if (!mineKeeper.dirty) localStorage.removeItem(LEGACY); });
  }
  if (!saved) {
    // Before #148 a first visit watched three examples without saving them; keep them for anyone who came before.
    const returning = !!((await store.get('kv', 'lastVisit').catch(() => null)) || (await store.get('kv', 'tourSeen').catch(() => null)));
    const ids = startingWatch({ returning });
    if (ids.length) { mine.watch = dict({ ...Object.fromEntries(ids.map((id) => [id, true as boolean])), ...mine.watch }); mineKeeper.save(); }
  }
  if (saved && typeof saved === 'object') {
    // What you did before a slow store answered goes on top of what it holds (#394).
    if (saved.watch && typeof saved.watch === 'object') mine.watch = dict({ ...saved.watch, ...mine.watch });
    if (saved.applied && typeof saved.applied === 'object') legacy.applied = dict(saved.applied);
    if (saved.notes && typeof saved.notes === 'object') mine.notes = dict({ ...saved.notes, ...mine.notes });
    if (saved.hidden && typeof saved.hidden === 'object') mine.hidden = dict({ ...saved.hidden, ...mine.hidden });
    if (Array.isArray(saved.stack)) legacy.stack = saved.stack;
    mergeMine(mine);
  }
}
async function loadMine() {
  await mineKeeper.load();
  const old = legacy.stack ?? [];
  try {
    firstStack = (await store.get('kv', 'profile'))?.stack ?? [];
    if (!firstStack.length && old.length) { firstStack = old; await store.update('kv', 'profile', (p) => (p?.stack?.length ? p : { ...p, stack: old })); }
    delete legacy.stack;
    if (old.length) void mineKeeper.save(); // or skills you clear later would come back from here
  } catch { if (!firstStack.length) firstStack = old; } // tried again on the next visit
}
/** Your skills, from the profile. Until the AI layer has read that, as they were when the page opened (#394). */
let firstStack: string[] = [];
const stack = () => ai?.stack ?? firstStack;
const tracker = createTracker();
const isApplied = (id: number | null | undefined) => tracker.isApplied({ id });
/** The applied marks kept here before the tracker: let go once the tracker has stored them, so none comes back after you remove it there (#553). */
async function moveApplied() {
  if (!legacy.applied || !tracker.ready()) return;
  const some = Object.values(legacy.applied).some(Boolean);
  if (some) { await tracker.flush(); if (!tracker.stored()) return; }
  delete legacy.applied;
  if (some) await mineKeeper.save();
}
/** What this browser keeps: read once at the start, before the first company is chosen (#394). */
let localReady: Promise<unknown> = Promise.resolve();
const loadLocal = () => (localReady = loadMine().catch(() => {}).then(() => tracker.load(legacy.applied)).catch(() => {}).then(moveApplied).catch(() => {}));
let saveTimer: ReturnType<typeof setTimeout> | null = null;
// Never before the saved copy is read: an almost empty one would go over it.
const writeMine = () => { clearTimeout(saveTimer!); saveTimer = null; return localReady.then(() => mineKeeper.save()); };
/** Saves `mine` after 300 ms (typing a note), or at once with { now: true } (Watch), so a reload right after a click keeps it. */
const save = (opts?: { now?: boolean }) => { if (opts?.now) { writeMine(); return; } clearTimeout(saveTimer!); saveTimer = setTimeout(writeMine, 300); };
addEventListener('pagehide', () => { if (saveTimer) writeMine(); });
/** Reads your settings and results. When the store failed, it is done again once that works (#460). */
let aiFailed = false;
const startAI = () => { aiFailed = false; ai!.init(mine, save, () => { C = C.map((c) => derive(c)); }).catch((e) => { aiFailed = true; if (!store.isReset(e)) console.error(e); }); };
// What this browser keeps could be read after all: the page is drawn again with it.
keepNotice(() => { void moveApplied(); if (aiFailed) startAI(); if (!P) return; C = P.companies.map(derive); if (drawn) render(); });

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const monLabel = (ym: string) => `${MON[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;
const bucket = (n: number) => (n <= 0 ? 0 : n === 1 ? 1 : n === 2 ? 2 : n <= 4 ? 3 : n <= 8 ? 4 : n <= 16 ? 5 : n <= 32 ? 6 : n <= 64 ? 7 : 8);
const GREY_TIP = 'Only companies with a role listed for you. Leaves out the grey ones: none of their open roles is listed with your Where choice (office or hybrid, or limited to places you did not ask for). A search and your watchlist still find them.';
const REAL_TIP = 'Real: counted from the companies’ own job boards, read every hour, not estimated';
const RAMP_TEXT = ['0', '1', '2', '3–4', '5–8', '9–16', '17–32', '33–64', '65+'];

// ---------- data ----------
let P: Pulse = null!; // set in start(), before anything is drawn: /api/pulse payload
let C: Company[] = []; // companies with derived fields
// By id, made once for each C: lists ask for a name for every one of tens of thousands of roles (#477).
let byId: { C: Company[]; map: Map<string, Company> } = { C: [], map: new Map() };
function companyOf(id: string | null | undefined): Company | null {
  if (byId.C !== C) byId = { C, map: new Map(C.map((c) => [c.id, c])) };
  return byId.map.get(id!) ?? null;
}
const companyName = (id: string) => companyOf(id)?.name ?? id;
const details = new Map<string, CompanyDetail | null>(); // null while it loads
let pulseGen = 0; // goes up with each new Pulse: what was asked for before it is not put back (#536)
const DETAILS = 50; // how many companies' roles stay in memory (#555); some have more than a thousand
/** Lets go of the companies opened longest ago, but of none a view is showing: it would ask for them again at once. */
const trimDetails = (newest: string) => trimOldest(details, DETAILS, (id, d) => !d || id === newest || id === S.sel || id === mobile?.company() || !!mine.watch[id] || !!intel?.compare.has(id));
const detailFailed = new Set<string>(); // ids whose detail fetch failed: shown with Retry, not refetched on every render (#102)
const FILTERS: Filters = { q: '', fStatus: 'all', fCat: 'all', fTech: 'all', fSize: 'all', fRemote: 'all', fAts: 'all', fWatch: false, fHiring: true, fListed: false, fAbroad: false, fStartup: false, fDiff: 'all', fDegree: 'all', fYears: 'all', fLetter: 'all', fTest: 'all', fTime: 'all', fMatch: 'all', fPlace: 'all', fAge: 'all', fDirect: false, sort: 'open' };
const S: AppState = { ...FILTERS, view: 'matrix', sel: null, lim: 60, dem: 'shown', hideApplied: false, showClosed: false, roleCat: 'all', roleAge: null, showReported: false };
// Views that list roles rather than companies: the company panel follows your clicks there.
const jobsView = () => S.view === 'matches' || S.view === 'opportunities' || S.view === 'applications';
const activeFilters = () => (Object.keys(FILTERS) as (keyof Filters)[]).filter((k) => S[k] !== FILTERS[k]);

function derive(c: PulseCompany): Company {
  const sizeIdx = SIZES.indexOf(c.size);
  const overlap = c.tech.filter((t) => stack().includes(t));
  const fit = c.tech.length && stack().length ? Math.min(100, 30 + overlap.length * 25 + (c.remote === 'fully_remote' || c.remote === 'remote_first' ? 15 : 0)) : null;
  const monthTotals = c.months ? c.months.map(sum) : null;
  return { ...c, sizeIdx: sizeIdx < 0 ? 7 : sizeIdx, overlap, fit, monthTotals, recent3: monthTotals ? sum(monthTotals.slice(-3)) : -1, ats: companyAts(c) };
}

function remoteMatches(c: Company) {
  if (S.fRemote === 'all') return true;
  if (S.fRemote === 'remote') return c.remote === 'fully_remote' || c.remote === 'remote_first';
  if (S.fRemote === 'unknown') return !c.remote;
  return c.remote === S.fRemote;
}

/** An employer you hid (avoid.ts, #296) is in no list. */
const away = (id: string | null) => !!tracker.data.away?.[id!];
/**
 * With the grey ones left out (#421). An employer that turns grey only once its own roles are here stays while it is
 * open, so the company you just clicked does not vanish under you.
 */
const listed = (c: Company) => !S.fListed || (c.id === S.sel && !nothingToList(c.reach, ai?.profile)) || listedShows(nothing(c), S);
// Is it worth applying? (#501) Worked out from the open roles, in this browser.
const effort = createEffortUI({ ai: () => ai, today: () => P.asOf, companies: () => C, cat: () => S.fCat, detail: (id) => details.get(id), openPrefs: () => prefs.open(), redraw: () => { if (drawn) render(); } });
/** One of its roles passes every filter about applying. Until the roles are here nobody is left out, and the page says so. */
function rolesPass(c: Company) {
  const x = effort.index.of(c);
  return !x || x.roles.some((r) => rolePasses(r.role, r.score, S));
}
/** The employers the filters show, sorted. hiring: false leaves Hiring now out of it (Look ahead). */
function filtered({ hiring = true } = {}) {
  const q = S.q.trim().toLowerCase(), byRoles = filtersOn(S).length > 0;
  const L = C.filter((c) => !away(c.id) && (!q || c.name.toLowerCase().includes(q) || c.id.includes(q) || c.aliases.some((a) => a.toLowerCase().includes(q)))
    && (S.fStatus === 'all' || c.status === S.fStatus) && (S.fTech === 'all' || c.tech.includes(S.fTech))
    && (S.fSize === 'all' || c.size === S.fSize) && remoteMatches(c) && (S.fCat === 'all' || (c.cats?.[S.fCat] ?? 0) > 0)
    && (S.fAts === 'all' || (S.fAts === 'none' ? !c.ats.length : c.ats.includes(S.fAts)))
    && (!S.fWatch || mine.watch[c.id]) && (!hiring || hiringShows(c, S)) && listed(c) && (!S.fAbroad || c.us?.abroad) && (!S.fStartup || c.startup) && (!S.fDirect || appliesDirect(c)) && (!byRoles || rolesPass(c)));
  const score = EFFORT_SORTS[S.sort];
  if (score) return L.sort((a, b) => byScore(effort.index.of(a)?.[score.by] ?? null, effort.index.of(b)?.[score.by] ?? null, score.high) || a.name.localeCompare(b.name));
  const num = (v: number | null | undefined) => (v === null || v === undefined ? -1 : v);
  const by = ({
    open: (a, b) => num(b.open) - num(a.open),
    new: (a, b) => num(b.new30) - num(a.new30) || num(b.open) - num(a.open),
    recent: (a, b) => b.recent3 - a.recent3,
    fit: (a, b) => num(b.fit) - num(a.fit) || num(b.open) - num(a.open),
    updated: (a, b) => (b.updated || '').localeCompare(a.updated || ''),
    size: (a, b) => bySize(a, b),
    sizeUp: (a, b) => bySize(a, b, { smallest: true }),
    name: () => 0,
  } as Record<string, (a: Company, b: Company) => number>)[S.sort];
  return L.sort((a, b) => by(a, b) || a.name.localeCompare(b.name));
}

// ---------- header ----------
/** The parts of the header that change. */
interface Header {
  segs: HTMLDivElement; togs: HTMLDivElement; clear: HTMLButtonElement; count: HTMLSpanElement; growth: HTMLSpanElement; moreN: HTMLSpanElement;
  sels: [el: HTMLSelectElement, key: FilterSelect][];
  more: ReturnType<typeof popover>;
  direct: HTMLInputElement;
}
type FilterSelect = 'fTech' | 'fSize' | 'fRemote' | 'fAts' | 'fCat' | EffortSelect;
let hdr: Header, headerEl: HTMLElement;
function buildHeader() {
  const sels: Header['sels'] = [];
  const sel = (label: string, key: FilterSelect, opts: [value: string, label: string][]) => {
    const el = h('select', { class: 'se', 'aria-label': label, onchange: (e: SelectEv) => set({ [key]: e.target.value, lim: 60 }) },
      opts.map(([v, t]) => h('option', { value: v, selected: S[key] === v }, t)));
    sels.push([el, key]);
    return el;
  };
  const techCount: Record<string, number> = {};
  C.forEach((c) => c.tech.forEach((t) => { techCount[t] = (techCount[t] || 0) + 1; }));
  const techs = Object.keys(techCount).sort((a, b) => techCount[b] - techCount[a]).slice(0, 16);
  const catCount: Record<string, number> = {};
  C.forEach((c) => Object.keys(c.cats ?? {}).forEach((k) => { catCount[k] = (catCount[k] || 0) + 1; }));
  const atsCount: Record<string, number> = {};
  C.forEach((c) => c.ats.forEach((k) => { atsCount[k] = (atsCount[k] || 0) + 1; }));
  hdr = {
    segs: h('div', { class: 'segs', role: 'group', 'aria-label': 'Worldwide status' }),
    togs: h('div', { class: 'segs', 'data-tour': 'toggles' }),
    clear: h('button', { class: 'sg clear', type: 'button', onclick: () => searches.clearAll() }),
    sels,
    count: h('span', { class: 'm mut asof' }),
    growth: h('span', { class: 'growth-slot' }),
    moreN: h('span', { class: 'm n' }),
    direct: h('input', { type: 'checkbox', checked: S.fDirect, onchange: (e: InputEv) => set({ fDirect: e.target.checked, lim: 60 }) }),
  } as Header;
  // Stack, size, remote model and job system fold into "Filters" (#147); the note under the
  // header still names every filter that is on.
  hdr.more = popover(['Filters', hdr.moreN], [
    h('span', { title: 'Tech tags on the company list' }, sel('Tech stack', 'fTech', [['all', 'Any stack'], ...techs.map((t): [string, string] => [t, t])])),
    h('span', { title: 'Company size band (employees)' }, sel('Company size', 'fSize', [['all', 'Any size'], ...SIZES.map((s): [string, string] => [s, s])])),
    h('span', { title: 'How the company says it works. Hybrid companies are not listed: Borderless is remote-only.' }, sel('Remote model', 'fRemote', REMOTE_FILTER)),
    h('span', { title: 'The job system applications go through (Greenhouse, Lever, Ashby…), from the board Borderless reads or the careers link' },
      sel('Job system', 'fAts', [['all', 'Any job system'], ...Object.keys(atsCount).sort((a, b) => atsCount[b] - atsCount[a]).map((k): [string, string] => [k, `${PLATFORM[k] ?? k} · ${atsCount[k]}`]), ['none', 'Careers page only']])),
    h('label', { class: 'chk', title: 'You apply on the employer’s own job board or careers page, not through somebody else’s platform' }, hdr.direct, ' Applies direct to the employer'),
    h('div', { class: 'lbl', title: 'An employer shows when one of its roles passes all of these. Read from the postings with fixed rules; the company’s “Is it worth applying?” shows how.' }, 'Has a role with'),
    ...EFFORT_FILTERS.filter(([key]) => key !== 'fAge').map(([key, name, opts]) => h('span', { title: name }, sel(name, key, opts))),
  ], { cls: 'morefilt', label: 'More filters: stack, size, remote model, job system, and what applying asks' });
  return (headerEl = h('header', null,
    h('a', { class: 'brand', href: '/', title: 'Back to the first view', onclick: (e: MouseEvent) => { if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return; e.preventDefault(); goHome(); } }, 'BORDERLESS ', h('span', null, 'PULSE')),
    hdr.growth,
    h('input', { type: 'search', class: 'search', 'aria-label': 'Search companies', placeholder: `Search ${C.length} companies`, value: S.q, oninput: (e: InputEv) => searchFor(e.target.value), onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' && !e.isComposing && typed) drawSearch(); } }),
    hdr.segs,
    h('span', { title: 'Companies with open roles of this kind right now. Read from job titles, no AI.' },
      sel('Role type', 'fCat', [['all', 'Any role type'], ...CATEGORIES.filter((c) => catCount[c.key]).map((c): [string, string] => [c.key, `${c.label} · ${catCount[c.key]}`])])),
    // How new a role must be, in view: an old posting is the first thing to leave out (#512).
    h('span', { class: 'hage', title: AGE_TIP }, sel(AGE_NAME, 'fAge', AGES)),
    hdr.more,
    hdr.togs,
    hdr.clear,
    searches.menu,
    hdr.count));
}
function renderHeader(list: Company[]) {
  const pool = C.filter((c) => hiringShows(c, S) && listed(c) && !away(c.id));
  const n = (k: string) => pool.filter((c) => c.status === k).length;
  hdr.segs.replaceChildren(...([['all', 'All', pool.length], ...Object.entries(STATUS).map(([k, v]): [string, string, number] => [k, v.tiny, n(k)])] as [string, string, number][]).map(([k, t, cnt]) =>
    h('button', { class: 'sg' + (S.fStatus === k ? ' on' : ''), 'aria-pressed': String(S.fStatus === k), title: STATUS[k]?.label ?? 'All companies', onclick: () => set({ fStatus: k, lim: 60 }) }, t, ' ', h('span', { class: 'm n' }, cnt))));
  const tog = (key: Toggle, label: string, title: string) => h('button', { class: 'sg' + (S[key] ? ' on' : ''), 'aria-pressed': String(S[key]), title, onclick: () => set({ [key]: !S[key], lim: 60 }) }, label);
  hdr.togs.replaceChildren(tog('fWatch', '★ Watchlist', 'Only companies you watch'), tog('fHiring', 'Hiring now', 'On: only companies with open roles right now, on their job board or read off their careers page. Off: also the ones with none, or none that could be read. A search and your watchlist always look at every company.'), tog('fListed', FOR_ME_LABEL, GREY_TIP), tog('fAbroad', ABROAD_LABEL, ABROAD_TIP), tog('fStartup', STARTUP_LABEL, STARTUP_TIP));
  for (const [el, key] of hdr.sels) if (el.value !== S[key]) el.value = S[key];
  const search = document.querySelector<HTMLInputElement>('header .search');
  if (search && search.value !== S.q) search.value = S.q;
  const act = activeFilters();
  hdr.direct.checked = S.fDirect;
  const adv = (['fTech', 'fSize', 'fRemote', 'fAts', 'fDirect', ...EFFORT_FILTERS.map(([k]) => k).filter((k) => k !== 'fAge')] as const).filter((k) => S[k] !== FILTERS[k]).length;
  hdr.moreN.textContent = adv ? ` ${adv}` : '';
  hdr.more.summaryEl.classList.toggle('on', adv > 0);
  hdr.clear.textContent = act.length ? `✕ Clear ${act.length} filter${act.length === 1 ? '' : 's'}` : 'No filters';
  hdr.clear.disabled = !act.length;
  hdr.clear.title = act.length ? 'Reset search, status, role type, posting age, stack, size, remote model, job system, what applying asks, toggles and sort' : 'Nothing to clear';
  hdr.growth.replaceChildren(growthEl(P.catalog, C.length));
  hdr.count.textContent = `as of ${fmtDay(P.asOf)} ${P.asOf.slice(0, 4)}`;
  hdr.count.title = P.lastScan ? `Last scan finished ${new Date(P.lastScan.finishedAt!).toLocaleString()}` : 'No scan has finished yet';
}

// ---------- top band ----------
const trackMonth = () => (P.trackingSince ? P.trackingSince.slice(0, 7) : P.months.at(-1)!);

function demandPanel(list: Company[]) {
  const rows = S.dem === 'watch' ? C.filter((c) => mine.watch[c.id]) : list;
  const agg = P.months.map(() => P.depts.map(() => 0));
  let boards = 0;
  rows.forEach((c) => { if (!c.months) return; boards++; c.months.forEach((m, i) => m.forEach((n, k) => { agg[i][k] += n; })); });
  const tot = agg.map(sum), max = Math.max(1, ...tot), tm = trackMonth();
  return h('section', { 'aria-label': 'Roles posted per month', 'data-sec': 'demand' },
    h('div', { class: 'ph' }, h('h2', { class: 'h' }, 'Roles posted per month · by department'),
      h('span', { class: 'r' }, h('span', { class: 'segs' }, ([['watch', 'Watchlist'], ['shown', 'All shown']] as const).map(([k, t]) =>
        h('button', { class: 'sg sm' + (S.dem === k ? ' on' : ''), 'aria-pressed': String(S.dem === k), title: k === 'watch' ? 'Only companies on your watchlist' : 'Every company the filters show', onclick: () => set({ dem: k }) }, t))), h('span', { class: 'tag real', title: REAL_TIP }, 'Real'))),
    h('div', { class: 'dem' }, P.months.map((ym, i) => {
      const partial = ym < tm;
      return h('div', { class: 'col' + (partial ? ' partial' : ''), title: `${monLabel(ym)}: ${tot[i]} roles posted` + P.depts.map((d, k) => (agg[i][k] ? `\n${d.label}: ${agg[i][k]}` : '')).join('') + (partial ? `\nOnly roles still open on ${P.trackingSince ? fmtDay(P.trackingSince) : 'the first scan'} are known for this month.` : '') },
        h('span', { class: 'm t' }, tot[i] || ''),
        h('div', { class: 'stack', style: { height: Math.round(tot[i] / max * 82) + '%' } }, P.depts.map((d, k) => h('span', { class: d.key, style: { height: tot[i] ? (agg[i][k] / tot[i] * 100).toFixed(1) + '%' : '0' } }))));
    })),
    h('div', { class: 'm mut axis' }, P.months.map((ym) => h('span', null, MON[+ym.slice(5, 7) - 1][0]))),
    h('div', { class: 'legend' }, P.depts.map((d) => h('span', { title: `${d.label}: sorted by job title, then the board’s department` }, h('span', { class: 'sw ' + d.key }), d.label)),
      h('span', { class: 'mut' }, `${boards} job boards · faded = only roles still open when tracking began`)));
}

function watchPanel() {
  // New roles first, so a small employer's first vacancy is not hidden behind big ones (#153).
  const all = C.filter((c) => mine.watch[c.id]).sort((a, b) => (b.new7 ?? 0) - (a.new7 ?? 0) || (b.open ?? -1) - (a.open ?? -1) || a.name.localeCompare(b.name));
  const rows = all.slice(0, 8);
  const max = Math.max(1, ...rows.map((c) => c.open ?? 0));
  return h('section', { 'aria-label': 'Watchlist', 'data-sec': 'watch' },
    h('div', { class: 'ph' }, h('h2', { class: 'h' }, 'Watchlist · open roles now'), h('span', { class: 'r' },
      Object.keys(mine.watch).length ? h('button', { class: 'lk sm', type: 'button', title: 'Un-star every company on your watchlist', onclick: async () => {
        const ids = Object.keys(mine.watch);
        if (!await confirmAction(`Remove all ${ids.length} companies from your watchlist?`, { yes: 'Remove all', danger: true })) return;
        for (const id of ids) delete mine.watch[id];
        save(); render();
      } }, 'Clear') : null,
      h('span', { class: 'tag real', title: REAL_TIP }, 'Real'))),
    rows.length ? h('div', { class: 'wl' },
      rows.map((c) => h('button', { onclick: () => select(c.id), title: c.open === null ? `${c.name}: open roles not known (no readable job board)` : c.tracked === 'page' ? `${c.name}: ${c.open} open, read off the careers page` : `${c.name}: ${c.open} open, ${c.new7} new in 7 days` },
        h('span', { class: 'nm' }, c.name, startupEl(c), flagEl(c.hq)),
        h('span', { class: 'track' }, h('span', { style: { width: c.open ? Math.max(2, c.open / max * 100) + '%' : '0' } })),
        h('span', { class: 'm n' }, c.open ?? '?'),
        h('span', { class: 'm n nw' }, c.new7 ? '+' + c.new7 : '')))) : setup!.suggest(),
    h('div', { class: 'mut note' }, 'Open roles on each company’s own job board; green = new this week. Saved in this browser only. ',
      all.length ? h('button', { class: 'lk', type: 'button', onclick: () => set({ view: 'watchlist' }) }, all.length > rows.length ? `All ${all.length} and what changed →` : 'What changed →') : null));
}

function daysPanel(list: Company[]) {
  const D = P.days.map(() => [0, 0]);
  list.forEach((c) => c.daily && c.daily.forEach(([n, x], i) => { D[i][0] += n; D[i][1] += x; }));
  const max = Math.max(1, ...D.map(([n, x]) => Math.max(n, x)));
  const nw = sum(D.map((d) => d[0])), rm = sum(D.map((d) => d[1]));
  return h('section', { 'aria-label': 'Daily changes', 'data-sec': 'days' },
    h('div', { class: 'ph' }, h('h2', { class: 'h' }, 'Daily changes · 14 days'), h('span', { class: 'tag real', title: REAL_TIP }, 'Real')),
    h('div', { class: 'days' }, P.days.map((d, i) => {
      const before = P.trackingSince && d < P.trackingSince, base = d === P.trackingSince;
      const tip = before ? `${fmtDay(d)}: before tracking began` : base ? `${fmtDay(d)}: first scan, ${D[i][1]} closed (roles open on the first scan are not counted as new)` : `${fmtDay(d)}: ${D[i][0]} new, ${D[i][1]} closed`;
      return h('div', { class: 'd' + (before ? ' before' : '') + (base ? ' base' : ''), title: tip },
        h('div', { class: 'up' }, h('span', { class: 'm' }, D[i][0] || ''), h('span', { class: 'b', style: { height: Math.round(D[i][0] / max * 82) + '%' } })),
        h('div', { class: 'zero' }),
        h('div', { class: 'dn' }, h('span', { class: 'b', style: { height: Math.round(D[i][1] / max * 70) + '%' } }), h('span', { class: 'm' }, D[i][1] || '')));
    })),
    h('div', { class: 'm mut ends' }, h('span', null, fmtDay(P.days[0])), h('span', null, 'today')),
    h('div', { class: 'note' }, h('span', { style: { color: 'var(--green2)' } }, `▲ new roles ${nw}`), ' · ', h('span', { style: { color: 'var(--red2)' } }, `▼ closed ${rm}`), ' ',
      h('span', { class: 'mut' }, P.trackingSince && P.trackingSince > P.days[0] ? `· tracking began ${fmtDay(P.trackingSince)}` : 'across companies shown')));
}

// ---------- matrix ----------
function freshness(c: Company) {
  if (!c.updated) return { w: 0, cls: '', tip: 'No dated worldwide evidence' };
  const y = +c.updated.slice(0, 4) + (+c.updated.slice(5, 7) - 1) / 12, now = +P.asOf.slice(0, 4) + (+P.asOf.slice(5, 7) - 1) / 12;
  const age = now - y;
  return { w: Math.min(100, Math.max(5, Math.round(100 - age / 9 * 100))), cls: age < 1 ? 'fresh' : age < 3 ? 'mid' : 'old', tip: `Worldwide evidence last updated ${c.updated}` };
}
const pips = (on: number, n: number, cls = '') => Array.from({ length: n }, (_, i) => h('span', { class: `pp ${cls} ${i < on ? 'on' : ''}` }));
const statusCls = (c: Company) => `k-${c.conf} s-${STATUS[c.status!]?.sk ?? 'req'}`;

// The month squares (.mc) keep their hover text even with hover tips off (tips.ts, #263).
/**
 * Why none of a company's open roles would be listed for you, or null (#410): its row is grey, so you can pass it by.
 * From the counts in the list; from its own roles once they are here.
 */
let checkedWorldwide = new Set<string>(); // employers with a role a check found open worldwide, read once per drawing
let noneFor: Map<Company, string | null> | null = null; // while the page is drawn, which asks several times for each row (#537)
function nothing(c: Company): string | null {
  if (!noneFor) return worthNothing(c);
  let none = noneFor.get(c);
  if (none === undefined) noneFor.set(c, none = worthNothing(c));
  return none;
}
function worthNothing(c: Company): string | null {
  const d = details.get(c.id);
  if (d?.open?.length && c.tracked === 'board') {
    const t = whereTally(ai?.profile);
    if (d.open.some((j) => isRemoteRole(j) && t.keep({ label: ai?.labelOf(j.id) ?? null, location: j.location, workplace: j.workplace, limit: j.facts?.limit ?? null }))) return null;
    return nothingToList(c.reach, ai?.profile) ?? 'None of its open roles is listed with your Where choice.';
  }
  return checkedWorldwide.has(c.id) ? null : nothingToList(c.reach, ai?.profile);
}
/** How hard it is to apply there, or the estimate you sort by (#501). */
function effortCell(c: Company) {
  const x = effort.cell(c, S.sort);
  return h('td', { class: 'c ef-td', title: x.tip, 'aria-label': x.tip }, x.value === null ? h('span', { class: 'mut m' }, x.text) : [h('i', { class: `ef-dot g${x.good}` }), h('b', { class: 'm' }, x.text), h('span', { class: 'mut' }, ` ${x.word}`)]);
}
function matrix(list: Company[]) {
  const tm = trackMonth(), maxOpen = 40;
  const unknownTip = (c: Company) => (c.tracked === 'page' ? 'No readable job board: only a careers page, checked every hour. Roles per month are not known.' : c.tracked === 'board' ? coverageText(c.coverage) : 'No job board or careers page could be reached');
  const openTip = (c: Company) => (c.tracked === 'page'
    ? (c.open === null ? 'No readable job board, and the careers page could not be read into a list of roles' : c.page?.none ? 'The careers page says there are no openings right now' : `${c.open} role${c.open === 1 ? '' : 's'} listed on the careers page (read without AI; no history)`)
    : c.open === null ? unknownTip(c) : `${c.open} open now` + (c.undated ? `, ${c.undated} with no posted date` : '') + (c.new30 ? `, ${c.new30} new in 30 days` : ''))
    + (c.open !== null && c.coverage ? ` · ${coverageText(c.coverage)}` : '');
  const rows = list.slice(0, S.lim).map((c) => {
    const f = freshness(c);
    // The whole row opens the company (issue #59); the name stays a real button for keyboards.
    const none = nothing(c), glow = none ? null : postedGlow(c);
    return h('tr', { 'data-co': c.id, class: (none ? 'none ' : '') + (c.id === S.sel ? 'sel ' : '') + (mine.watch[c.id] ? 'w ' : '') + (glow ? glow.cls + ' ' : '') + statusCls(c), title: none ?? glow?.tip, onclick: (e: MouseEvent & { target: Element }) => { if (!e.target.closest('button, a')) select(c.id); } },
      h('th', { scope: 'row' }, h('button', { class: 'rn', 'data-co-open': '', onclick: () => select(c.id), title: `${c.name} · ${STATUS[c.status!]?.label ?? 'status unknown'}${c.conf ? `, ${c.conf} confidence` : ''}. ${none ? `${none} ` : ''}Click for details.` }, h('span', { class: 'cg' }), h('span', { class: 't', 'data-co-name': c.name }, c.name), startupEl(c), flagEl(c.hq))),
      h('td', { class: 'pad', title: `${f.tip}. A longer bar is more recent. ${companyEvidence(c, P.asOf).notes.join(' ')}` }, h('div', { class: 'fr ' + f.cls }, h('span', { style: { width: f.w + '%' } }))),
      h('td', { class: 'c', title: c.size === 'unknown' ? 'Company size not known' : `Size: ${c.size} employees` }, pips(c.sizeIdx === 7 ? 0 : c.sizeIdx + 1, 7)),
      h('td', { class: 'c', title: !stack().length ? 'Add your skills in ⚙ Preferences to see the overlap' : c.tech.length ? `${c.overlap.length} of your stack tags: ${c.overlap.join(', ') || 'none'}` : 'No stack data for this company' }, pips(c.overlap.length, 4, 'op')),
      effortCell(c),
      P.months.map((ym, i) => {
        if (!c.months) return h('td', { class: 'mc', title: `${monLabel(ym)}: unknown. ${unknownTip(c)}` }, h('span', { class: 'hc unk' }));
        const n = c.monthTotals![i];
        return h('td', { class: 'mc', title: `${monLabel(ym)}: ${n} role${n === 1 ? '' : 's'} posted (by the board's date; estimated from "posted N days ago" or the day first seen when it gives none)` + (ym < tm ? ` (only roles still open on ${P.trackingSince ? fmtDay(P.trackingSince) : 'the first scan'})` : '') },
          h('span', { class: 'hc r' + bucket(n) }));
      }),
      h('td', { class: 'pad', title: openTip(c) + (none ? `. ${none}` : '') },
        c.open === null ? h('div', { class: 'opn' }, h('span', { class: 'q m' }, '?')) :
          h('div', { class: 'opn' + (c.tracked === 'page' ? ' pg' : '') + (c.coverage?.state === 'stale' ? ' stale' : '') }, h('span', { class: 'track' }, h('span', { style: { width: Math.min(100, c.open / maxOpen * 100) + '%' } })), h('span', { class: 'm' }, c.open))));
  });
  const metric = METRICS[effort.shown(S.sort)];
  const head = h('tr', null,
    h('th', { scope: 'col', class: 'co' }, h('span', { class: 'coh' }, `Company · ${list.length}`,
      h('select', { class: 'se sm', 'aria-label': 'Sort rows', onchange: (e: SelectEv) => set({ sort: e.target.value }) },
        SORTS.map(([v, t]) => h('option', { value: v, selected: S.sort === v }, `by ${t}`))))),
    h('th', { scope: 'col', class: 'w8', title: 'How recent the evidence that the company hires worldwide is. Full bar = this year; short bar = years old.' }, 'Evidence'),
    h('th', { scope: 'col', class: 'w7', title: 'Company size: one pip per band, from 1–10 up to 10,000+ employees' }, 'Size'),
    h('th', { scope: 'col', class: 'w6', title: 'How many of your skills (⚙ Preferences) the company uses, up to 4 pips' }, 'Your stack'),
    h('th', { scope: 'col', class: 'w10', title: `${metric.tip} Made with fixed rules; open a company to see why.` }, metric.col),
    P.months.map((ym) => h('th', { scope: 'col', class: 'w3' + (ym === tm ? ' track-start' : ''), title: `${monLabel(ym)}: each square is roles posted that month. Brighter = more.` + (ym === tm ? ' Tracking began this month.' : '') }, MON[+ym.slice(5, 7) - 1][0])),
    h('th', { scope: 'col', class: 'w8', title: 'Open roles right now: on the job board, or read off the careers page (dimmer bar)' }, 'Open'));
  return [
    h('table', { class: 'mx', 'aria-label': 'Company hiring matrix' }, h('thead', null, head), h('tbody', null, rows)),
    hiddenList(tracker, companyName, () => render()),
    list.length ? null : h('p', { class: 'empty' }, 'No companies match. ', activeFilters().length ? h('button', { class: 'lk', type: 'button', onclick: () => set({ ...FILTERS, lim: 60 }) }, 'Clear all filters') : null),
    h('div', { class: 'mfoot' },
      list.length > S.lim ? h('button', { class: 'sg', onclick: () => set({ lim: S.lim + 60 }) }, `Show 60 more of ${list.length - S.lim}`) : null,
      h('span', { class: 'ramp', title: 'Roles posted in the month' }, 'Roles posted per month: ', RAMP_TEXT.map((t, i) => h('i', { class: 'r' + i, title: t })), ' 0 → 65+'),
      h('span', { class: 'ramp', title: 'Companies without a readable job board: the months are not known' }, h('i', { class: 'hc unk' }), ' unknown (no readable job board)'),
      h('span', null, 'Grey row: open roles, but none to list for you with your Where choice. Point at it to see why.'),
      h('span', null, `Months before ${monLabel(tm)} count only roles still open when tracking began.`)),
  ];
}

// ---------- detail ----------
/** What is known about how the company is remote, instead of where the row came from (issue #81). */
function profileTag(c: Company) {
  const how = c.remote === 'fully_remote' ? 'Fully remote' : c.remote === 'remote_first' ? 'Remote-first' : c.remote === 'remote_friendly' ? 'Some roles remote' : 'Remote';
  const [where, cls, tip] = c.status === 'source_verified_worldwide' ? ['worldwide', 'real', `A source says it hires worldwide${c.updated ? ` (${c.updated})` : ''}. See Evidence below.`]
    : c.status === 'likely_region_restricted' ? ['some regions only', 'unk', 'Evidence suggests it hires only in some regions. See Evidence below.']
      : ['worldwide unverified', 'part', 'A list of remote companies says it hires worldwide; no source checked yet. Read each role’s location before applying.'];
  return h('span', { class: 'tag ' + cls, title: tip }, `${how} · ${where}`);
}

function signal(label: string, val: number | null, w: number | null, how: string, what: string) {
  const known = val !== null && val !== undefined;
  return h('div', { title: `${what}. ${known ? how : 'Unknown: not filled with a guess.'}` },
    h('span', { style: { fontSize: '12.5px' } }, label),
    h('div', { class: 'dl' }, h('span', { class: 'ln' }), h('span', { class: 'sd' + (known ? '' : ' unk'), style: known ? { left: Math.max(0, Math.min(100, w!)) + '%' } : {} })),
    h('span', { class: 'm v' }, known ? val : 'n/a'));
}

const catChips = (cats: string[] | null | undefined) => (cats?.length ? h('span', { class: 'cats' }, cats.slice(0, 3).map((k) => h('span', { class: 'cat', title: `Role type: ${CAT_LABEL[k]} (read from the title)` }, CAT_LABEL[k]))) : null);
const jobOf = (j: DetailPosting, c: Company) => jobFrom(j, { company: c.id, companyName: c.name });
const onTracked = () => { renderAside(); newJobs?.rerender(); };

function jobRow(j: DetailPosting, c: Company) {
  const job = jobOf(j, c);
  const ap = tracker.isApplied(job);
  const fr = j.state === 'closed' ? { cls: 'f5', tip: 'Closed', age: null } : freshClass(j);
  const where = [j.location, j.workplace && j.workplace !== 'remote' && !(j.location || '').toLowerCase().includes(j.workplace) ? j.workplace : j.workplace === 'remote' && !/remote/i.test(j.location || '') ? 'remote' : null].filter(Boolean).join(' · ');
  return h('div', { class: `job ${fr.cls}` + (ap ? ' ap' : ''), 'data-job': String(j.id) },
    h('div', null,
      h('div', { class: 'jt', 'data-job-title': j.title, title: fr.tip }, ext(j.url, j.title) ?? j.title, ai ? ai.jobBadges(j.id) : null),
      h('div', { class: 'meta mut' },
        where || 'Location not given',
        (() => { const pl = postedLabel(j); return pl.source ? [' · ', h('span', { class: 'm age', title: `${pl.tip} ${fr.tip}` }, pl.text, ' · ', ageText(fr.age))] : [' · ', h('span', { class: 'm', title: pl.tip }, pl.text)]; })(),
        j.state !== 'open' ? [' ', h('span', { class: 'st ' + j.state, title: j.state === 'new' ? 'Appeared in the last 30 days' : j.state === 'reopened' ? 'Closed, then posted again' : 'No longer on the board' }, j.state === 'closed' ? 'closed ' + fmtDay(j.closedOn) : j.state)] : null,
        ' ', catChips(j.cats), ' ', intel?.reach(j, c)),
      h('div', { class: 'ef-line' }, factChips(j.facts, { profile: ai?.profile }), j.state === 'closed' ? null : effort.roleLine(j.id, c))),
    h('div', { class: 'jbs' },
      j.state === 'closed' ? null : jobActions(job, { tracker, openPosting: (id) => ai!.openPosting(id), onChange: onTracked })));
}

/** Roles on a careers page: read on every hourly scan without AI (issue #54), or by Claude if you ran it. */
function pageRolesBlock(c: Company, d: CompanyDetail | null | undefined) {
  const page = d?.page;
  const free = page?.roles;
  const pr = ai?.pageRoles(c);
  const out: Kid[] = [];
  if (page?.status === 'gone') {
    out.push(h('p', { class: 'warn' }, 'The careers address now leads to the front page, so this company has no careers page to watch.'));
  } else if (page?.none) {
    out.push(h('p', { class: 'none-note', title: 'The careers page itself says so; checked every hour' }, h('strong', null, 'No open roles right now.'), ' The careers page says it has no openings',
      page.fetchedAt ? ` (checked ${fmtDay(page.fetchedAt)})` : '', '.'));
  } else if (free?.length) {
    // A role without its own link gets the page's, shared with the page's other roles (#141).
    const jobs = free.map((r) => ({ r, job: { id: null, title: r.title, company: c.id, companyName: c.name, url: r.url || page!.finalUrl || page!.url, sharedUrl: !r.url, cats: r.cats ?? [] } }));
    const hidden = jobs.filter((x) => tracker.isHidden(x.job)).length;
    out.push(h('div', { class: 'lbl', style: { marginTop: '6px' }, title: 'Read from the page’s links and headings every hour, no AI. Titles only: open the page for details.' }, `${free.length} role${free.length === 1 ? '' : 's'} listed on the careers page`),
      jobs.filter((x) => S.showReported || !tracker.isHidden(x.job)).map(({ r, job }) => h('div', { class: 'job', 'data-job': `${r.title} ${r.url ?? ''}` }, h('div', null, h('div', { class: 'jt', 'data-job-title': r.title }, ext(job.url, r.title) ?? r.title), h('div', { class: 'meta mut' }, r.posted ? `posted ${fmtDay(r.posted)} ` : null, catChips(r.cats))),
        h('div', { class: 'jbs' }, jobActions(job, { tracker, onChange: onTracked })))),
      reportedNote(hidden));
  } else if (free) {
    out.push(h('p', { class: 'none-note' }, 'No open remote roles on its careers page right now. Ones in an office, and ones posted over a year ago, are left out.'));
  } else if (d) {
    out.push(h('p', { class: 'mut note' }, 'The roles on this page could not be read without AI (they may load with JavaScript). Open the page to see them.'));
  }
  if (pr) {
    out.push(h('div', { class: 'lbl', style: { marginTop: '6px' } }, `Roles Claude read from the page on ${fmtDay(pr.at)}`),
      pr.roles.length ? pr.roles.map((r) => h('div', { class: 'job', 'data-job': `${r.title} ${pr.url ?? ''}` }, h('div', null, h('div', { class: 'jt', 'data-job-title': r.title }, ext(pr.url, r.title) ?? r.title, ' ', ai!.whereBadge({ ...r, timezone: '', confidence: 'page', model: pr.model })),
        h('div', { class: 'meta mut' }, r.location || 'Location not given', r.team ? ` · ${r.team}` : '')))) : h('p', { class: 'mut' }, pr.note || 'No open roles on the page.'));
  } else if (!free?.length && !page?.none && ai?.hasKey?.()) {
    out.push(h('p', { class: 'mut note' }, 'Claude has not read this page yet. It reads changed careers pages when you run it (Opportunities → ✦ Matches).'));
  }
  return out;
}

/** "2 roles you reported hidden. Show them": the way back to roles you reported or hid. */
function reportedNote(n: number) {
  if (!n) return null;
  return h('p', { class: 'mut note' }, S.showReported ? `Showing ${n} role${n === 1 ? '' : 's'} you reported or hid. ` : `${n} role${n === 1 ? '' : 's'} you reported or hid, hidden. `,
    h('button', { class: 'lk', type: 'button', onclick: () => { S.showReported = !S.showReported; renderAside(); } }, S.showReported ? 'Hide them' : 'Show them'));
}

const ago = (day: string) => {
  const n = Math.round((Date.parse(P.asOf) - Date.parse(day)) / 86400000);
  return n <= 0 ? 'today' : n === 1 ? 'yesterday' : n < 14 ? `${n} days ago` : n < 60 ? `${Math.round(n / 7)} weeks ago` : `${Math.round(n / 30)} months ago`;
};
const NEWS_FRESH_DAYS = 14;

/** The Where choice made in the company panel (#510). */
const panelPick = panelWhere();
let asideEl: HTMLElement, globe: ReturnType<typeof createGlobe>;
/** Beside the list of employers the panel is the one you picked. Elsewhere that is so only once you open one there (#434). */
let companyHere = false;
/** What the side panel holds: a company; what to do next, in Career and Applications (#403); or nothing, and the page has the whole width. */
function panelOf(): 'company' | 'next' | 'none' {
  const area = areaOf(S.view);
  return area === 'discover' || companyHere || layout?.editing ? 'company' : area === 'career' || area === 'applications' ? 'next' : 'none';
}
/** Puts away a company opened outside Discover. */
function closeCompany() {
  companyHere = false;
  renderAside();
  nav!.el.querySelector<HTMLElement>('[aria-current="page"]')?.focus({ preventScroll: true });
}
/** Draws the side panel again; the control you are on keeps the focus (#473). */
const renderAside = () => keepFocus([asideEl], drawAside);
/** The open company's note: left in its place while you write in it. */
let noteSec: { id: string; el: HTMLElement } | null = null;
function drawAside() {
  const panel = panelOf(), own = panel === 'next';
  asideEl.hidden = layout!.splitter.hidden = panel === 'none';
  if (panel === 'none') { asideEl.replaceChildren(); return; }
  asideEl.setAttribute('aria-label', own ? 'What to do next' : 'Company detail');
  layout!.splitter.setAttribute('aria-label', own ? 'Resize the side panel' : 'Resize the company panel');
  layout!.splitter.title = `Drag to resize the ${own ? 'side' : 'company'} panel (or use ← →)`;
  if (own) {
    asideEl.replaceChildren(...intel?.careerAside(areaOf(S.view) === 'career') ?? [h('div', { class: 'loading' }, 'Loading…')]);
    return;
  }
  const c = companyOf(S.sel);
  if (!c) {
    const none = !jobsView() && !filtered().length;
    asideEl.replaceChildren(h('div', { class: 'loading' }, none ? 'No company matches these filters.' : 'Pick a company.',
      none ? [' ', h('button', { class: 'lk', type: 'button', onclick: () => set({ ...FILTERS, sort: S.sort, lim: 60 }) }, 'Clear filters')] : null));
    return;
  }
  const d = details.get(c.id);
  const failed = !d && detailFailed.has(c.id);
  const held = !d && !failed && !details.has(c.id) && heldBack(c);
  const wait = failed ? 'Could not load' : held ? 'Not loaded yet' : 'Loading…';
  const watched = !!mine.watch[c.id], f = freshness(c);
  const dept = c.depts ? P.depts.map((x, k) => ({ ...x, n: c.depts![k] })).filter((x) => x.n) : [];
  const dTot = sum(dept.map((x) => x.n));
  globe.focus(c.hq as Partial<LonLat> | null, c.hq ? [c.hq.city, c.hq.country].filter(Boolean).join(', ') : '');

  // News alert at the top (issue #67): something from the last two weeks.
  const fresh = d?.news?.find((n) => !n.approx && safeUrl(n.url) && Date.parse(P.asOf) - Date.parse(n.day) <= NEWS_FRESH_DAYS * 86400000);
  const alert = fresh ? h('a', { class: 'news-alert', href: fresh.url, target: '_blank', rel: 'noopener noreferrer', title: `From ${host(fresh.url).split('/')[0]}, ${fresh.day}` },
    h('span', { class: 'na' }, 'News'), h('span', { class: 'nt' }, fresh.title), h('span', { class: 'nd m' }, ago(fresh.day))) : null;
  const sumKey = { getKey: () => ai?.claudeKey ?? '', addSpend };
  const alertSum = fresh ? summaryControl({ url: fresh.url, title: fresh.title, company: c.name }, sumKey) : null;

  const choices = companyChoices(c, tracker, { redraw: () => render() });
  const outside = c.id === pinned && !away(c.id) && !jobsView() && !filtered().some((x) => x.id === c.id);
  const header = h('div', { class: 'hdr' },
    companyHere ? h('p', { class: 'note' }, h('button', { class: 'lk', type: 'button', onclick: closeCompany }, ['career', 'applications'].includes(areaOf(S.view)) ? '← What to do next' : '✕ Close this company')) : null,
    outside && !companyHere ? h('p', { class: 'mut note', role: 'status' }, `${c.name} is outside your current filters. `,
      h('button', { class: 'lk', type: 'button', onclick: goBack }, back?.id ? `← Back to ${companyOf(back.id)?.name ?? 'the list'}` : '← Back to the list')) : null,
    failed ? h('p', { class: 'mut note', role: 'alert' }, 'This company’s details could not be loaded. ', h('button', { class: 'lk', type: 'button', onclick: () => { loadDetail(c.id, { retry: true }); renderAside(); } }, 'Retry')) : null,
    held ? h('p', { class: 'mut note', role: 'status' }, `Its ${c.open!.toLocaleString('en-US')} open roles are a large download, so they wait until you ask. `, loadRolesBtn(c)) : null,
    h('div', { class: 'row' },
      h('div', { class: 'who' },
        h('h1', null, c.name, startupEl(c), flagEl(c.hq)),
        h('div', { class: 'links' }, ext(c.site, host(c.site)), ext(c.careers, 'Careers'),
          safeUrl(c.culture) ? h('a', { href: safeUrl(c.culture), target: '_blank', rel: 'noopener noreferrer', title: 'How the company says it works: its culture, values or about page' }, 'Culture') : null,
          c.aliases.length ? h('span', { class: 'mut' }, 'aka ' + c.aliases.join(', ')) : null),
        h('div', { class: 'hq mut', title: c.hq ? `Headquarters, from Wikidata (${c.hq.wikidata}). Where the company is registered, not where it hires.` : 'Headquarters not known' }, c.hq ? `HQ · ${[c.hq.city, c.hq.country].filter(Boolean).join(', ')} · context only` : 'HQ · not known'),
        h('span', { class: 'wbtns' }, h('button', { class: 'jb', 'data-act': 'watch', 'aria-pressed': String(watched), title: watched ? 'Remove from your watchlist' : 'Add to your watchlist (this browser only)', onclick: () => { if (watched) delete mine.watch[c.id]; else mine.watch[c.id] = true; save({ now: true }); render(); } }, `★ ${watched ? 'Watching' : 'Watch'}`), intel?.compare.toggleButton(c.id), choices.button)),
      globe.el),
    choices.note,
    // Company hiring policy with its dated source, next to Watch; each role says its own reach (#143).
    h('div', { class: 'stat ' + statusCls(c) }, h('span', { class: 'cg' }), intel?.evidence(c, d)),
    h('div', { class: 'applyvia' },
      c.ats.length ? h('span', { class: 'fx ats', title: c.tracked === 'board' ? 'Read every hour from this job system; you apply through it' : 'Seen in the careers link' }, 'Applies via ', c.ats.map((k) => PLATFORM[k] ?? k).join(', '))
        : h('span', { class: 'fx', title: 'No known job system: applications go through the company’s own careers page' }, 'Applies on its careers page'),
      appliedBefore(tracker, c.id)),
    sharedHiring(c.id));
  // The roles come straight after the name and how to apply (#439); what else there is to say about the company follows them.
  const about = [alert, alertSum, startupLine(c), usLine(c), c.atsWarning ? h('div', { class: 'warn' }, 'ATS warning · applications go through a third-party platform') : null].filter(Boolean);
  const aboutEl = about.length ? h('div', { class: 'about-co' }, about) : null;

  const news = h('section', { 'data-sec': 'news' },
    h('div', { class: 'ph' }, h('h2', { class: 'h' }, 'News and releases'), h('span', { class: 'tag real', title: 'From the company’s own blog, news or release feeds, read every hour' }, 'Feeds')),
    !d ? h('div', { class: 'loading' }, wait)
      : d.news?.length ? [h('ul', { class: 'news' }, d.news.slice(0, S.newsAll ? 8 : 3).map((n) => h('li', null, ext(n.url, n.title), ' ', h('span', { class: 'm mut', title: n.approx ? 'Date first seen; the feed gives none' : `Published ${n.day}, ${ago(n.day)}` }, fmtDay(n.day)), ' ', n === fresh ? null : summaryControl({ url: safeUrl(n.url), title: n.title, company: c.name }, sumKey)))),
        d.news.length > 3 ? h('button', { class: 'lk sm', type: 'button', onclick: () => { S.newsAll = !S.newsAll; renderAside(); } }, S.newsAll ? 'Show fewer' : `Show ${Math.min(8, d.news.length) - 3} more`) : null]
        : h('p', { class: 'mut note' }, d.feeds?.length ? 'Nothing posted in the last six months.' : 'No news feed found on this company’s site.'));

  const profile = h('section', { 'data-sec': 'profile' },
    h('div', { class: 'ph' }, h('h2', { class: 'h' }, 'Profile'), profileTag(c)),
    h('div', { class: 'grid3' },
      h('div', { title: `${f.tip}. A longer bar is more recent.` }, h('div', { class: 'lbl' }, 'Evidence'), h('div', { class: 'm val' }, c.updated || 'no date'), h('div', { class: 'fr ' + f.cls, style: { marginTop: '3px' } }, h('span', { style: { width: f.w + '%' } }))),
      h('div', { title: 'Company size band (employees)' }, h('div', { class: 'lbl' }, 'Size'), h('div', { class: 'm val' }, c.size), h('div', { style: { marginTop: '2px' } }, pips(c.sizeIdx === 7 ? 0 : c.sizeIdx + 1, 7))),
      h('div', { title: 'How the company says it works. Remote-friendly: some roles are remote, others are not.' }, h('div', { class: 'lbl' }, 'Remote model'), h('div', { class: 'val' }, REMOTE[c.remote!] ?? 'Not collected'))),
    h('div', { class: 'line' }, h('span', { class: 'mut' }, 'Stack '), h('span', { class: 'm' }, c.tech.length ? c.tech.map((t, i) => [i ? ', ' : '', h('span', { class: stack().includes(t) ? 'mine' : '', title: stack().includes(t) ? 'In your stack' : null }, t)]) : 'Not collected')),
    h('div', { class: 'line' }, h('span', { class: 'mut' }, 'Overlap with you '), !stack().length ? h('button', { class: 'lk', type: 'button', onclick: () => prefs.open() }, 'add your skills in ⚙ Preferences') : c.tech.length ? (c.overlap.join(', ') || 'none') : 'unknown, no stack data'));

  // Activity
  let activity: HTMLElement | null = null, roles: HTMLElement | null = null;
  if (c.tracked !== 'board') {
    roles = h('section', { 'data-sec': 'roles', 'data-tour': 'roles' },
      h('div', { class: 'ph' }, h('h2', { class: 'h' }, rolesTitle(null, c.tracked === 'page' ? c.open : null)), h('span', { class: 'tag unk', title: 'No job board, so there is no history of roles opening and closing' }, 'No history')),
      c.tracked === 'page' ? (d ? pageRolesBlock(c, d) : h('div', { class: 'loading' }, wait)) : null,
      h('p', { class: 'src' }, c.tracked === 'page'
        ? ['No readable job board was found. The careers page ', ext(c.page?.url, host(c.page?.url)), ' is checked every hour',
          c.page?.changedOn ? `; it last changed on ${fmtDay(c.page.changedOn)}` : '', '. ', coverageText(c.coverage)]
        : 'Neither a job board nor a careers page could be reached for this company.'));
  } else {
    const daily = d?.daily;
    const dmax = daily ? Math.max(1, ...daily.map((x) => Math.max(x.opened, x.closed))) : 1;
    activity = h('section', { 'data-sec': 'activity' },
      h('div', { class: 'ph' }, h('h2', { class: 'h' }, 'Last 30 days · new vs closed'), h('span', { class: 'tag real', title: REAL_TIP }, 'Real')),
      daily?.length ? h('div', { class: 'd30' }, daily.map((x) => {
        const before = P.trackingSince && x.day < P.trackingSince;
        return h('div', { class: 'd' + (before ? ' before' : ''), title: before ? `${fmtDay(x.day)}: before tracking began` : `${fmtDay(x.day)}: ${x.opened} new (green, up), ${x.closed} closed (red, down)` },
          h('div', { class: 'up' }, h('span', { style: { height: Math.round(x.opened / dmax * 100) + '%' } })), h('div', { class: 'zero' }),
          h('div', { class: 'dn' }, h('span', { style: { height: Math.round(x.closed / dmax * 100) + '%' } })));
      })) : h('div', { class: 'loading d30-wait' }, daily ? 'No activity yet' : wait),
      // While loading, the chart's place is kept so the panel does not jump when it arrives (#208).
      h('div', { class: 'm mut ends', style: daily?.length ? null : { visibility: 'hidden' } }, h('span', null, daily?.length ? fmtDay(daily[0].day) : '·'), h('span', null, 'today')),
      dTot ? [h('div', { style: { marginTop: '8px', fontSize: '11.5px' }, class: 'mut' }, 'Open roles by department'),
        h('div', { class: 'mix' }, dept.map((x) => h('span', { class: x.key, title: `${x.label}: ${x.n} open (${Math.round(x.n / dTot * 100)}%)`, style: { width: (x.n / dTot * 100) + '%' } }))),
        h('div', { class: 'mixl' }, dept.map((x) => h('span', null, `${x.label} `, h('span', { class: 'm' }, Math.round(x.n / dTot * 100) + '%'))))] : null,
      c.coverage ? h('div', { class: 'mut cov' + (c.coverage.state === 'ok' ? '' : ' warn'), style: { fontSize: '11.5px' } }, coverageText(c.coverage)) : null,
      h('div', { class: 'big' },
        h('span', { title: c.open === null ? coverageText(c.coverage) : 'Remote roles open on the job board now' }, h('strong', { class: 'm' }, d?.open ? d.open.filter(isRemoteRole).length : c.open ?? '?'), ' open'),
        h('span', { class: 'mut', title: 'Appeared in the last 30 days' }, h('strong', { class: 'm', style: { color: 'var(--green2)' } }, c.new30 ?? '?'), ' new · 30d'),
        h('span', { class: 'mut', title: 'Taken down in the last 30 days' }, h('strong', { class: 'm', style: { color: 'var(--red2)' } }, c.closed30 ?? '?'), ' closed · 30d')));
  }

  const hasBoard = c.tracked === 'board';
  // Hiring consistency from observed months replaces the eligibility score and the placeholders (#143, #160).
  const signals = intel!.consistency(c, { sec: 'signals', title: 'Signals', before: h('div', { class: 'sig' },
    signal('Open roles now', hasBoard ? c.open : null, Math.min(100, Math.log2(1 + c.open!) / Math.log2(65) * 100), 'Open on the job board at the last check.', 'How many roles are open'),
    signal('New roles, 30 days', hasBoard ? c.new30 : null, Math.min(100, Math.log2(1 + c.new30!) / Math.log2(33) * 100), 'Appeared after tracking began.', 'How fast it is adding roles'),
    signal('Stack fit', c.fit, c.fit, 'Stack tags vs. yours.', 'How well its tech matches yours')) });

  if (hasBoard) {
    // Remote roles only (#511): one in an office, on-site or hybrid is not counted either.
    const all = d ? d.open.filter((j) => isRemoteRole(j) && ai?.labelOf(j.id)?.scope !== 'onsite_or_hybrid') : [];
    // Worldwide first (where.ts): starts as in Opportunities and Matches, and what you pick here stays here (#510).
    const pf = panelPick.profile(ai?.profile), where = whereTally(pf), age = S.roleAge ?? S.fAge;
    const whereOk = new Map(all.map((j) => [j, where.keep({ label: ai?.labelOf(j.id) ?? null, location: j.location, workplace: j.workplace, limit: j.facts?.limit ?? null })]));
    const limitedOut = (j: DetailPosting) => !whereOk.get(j);
    const isReported = (j: DetailPosting) => tracker.isHidden(jobOf(j, c));
    const hiddenReported = all.filter(isReported).length;
    const ofAge = all.filter((j) => !limitedOut(j) && (S.showReported || !isReported(j)) && (!S.hideApplied || !isApplied(j.id)) && ageShows(j, age, P.asOf));
    // The role types count what the list would show, so none of them says 5 over an empty list.
    const roleCats: Record<string, number> = {};
    ofAge.forEach((j) => (j.cats ?? []).forEach((k) => { roleCats[k] = (roleCats[k] || 0) + 1; }));
    const cat = S.roleCat !== 'all' && roleCats[S.roleCat] ? S.roleCat : 'all';
    const open = ofAge.filter((j) => cat === 'all' || (j.cats ?? []).includes(cat));
    const undated = age === 'all' ? 0 : all.filter((j) => !limitedOut(j) && daysOld(j, P.asOf) === null).length;
    const wNote = whereNote(pf, where.hidden);
    const closed = d ? d.closed : [];
    const tog = (key: Toggle, label: string, title: string) => h('button', { class: 'sg sm' + (S[key] ? ' on' : ''), 'aria-pressed': String(S[key]), title, onclick: () => { S[key] = !S[key]; renderAside(); } }, label);
    roles = h('section', { 'data-sec': 'roles', 'data-tour': 'roles' },
      h('div', { class: 'ph' }, h('h2', { class: 'h' }, rolesTitle(d ? open.length : null, d ? all.length : c.open)), h('div', { class: 'segs' },
        tog('hideApplied', 'Hide applied', 'Hide roles you marked as applied'))),
      all.length ? h('div', { class: 'rpick' }, Object.keys(roleCats).length > 1 || cat !== 'all' ? h('select', { class: 'se sm rcat', 'aria-label': 'Role type', title: 'Show one kind of role', onchange: (e: SelectEv) => { S.roleCat = e.target.value; renderAside(); } },
        h('option', { value: 'all' }, `Every role type · ${ofAge.length}`),
        CATEGORIES.filter((k) => roleCats[k.key]).map((k) => h('option', { value: k.key, selected: cat === k.key }, `${k.label} · ${roleCats[k.key]}`))) : null, ageSelect(age, (v) => { S.roleAge = v; renderAside(); })) : null,
      d ? [
        // Above the roles: it says why there are so many or so few (#441).
        all.length ? h('div', { class: 'mut note where-top', title: 'Read from the location line and the description, no AI: e.g. “Remote within the United States”.' },
          whereControl(pf, (patch) => { panelPick.set(ai?.profile, patch.where); renderAside(); }, where.hidden, { compact: true }), wNote ? h('span', { class: 'wnote' }, wNote) : null,
          panelPick.own() ? h('span', { class: 'wown' }, 'For this panel only. ', h('button', { class: 'lk', type: 'button', onclick: () => { const own = panelPick.own(); panelPick.clear(); if (own) void ai?.updateProfile({ where: own }).then(() => render()); } }, 'Use it in every list')) : null) : null,
        open.slice(0, S.roleLim ?? ROLES_FIRST).map((j) => jobRow(j, c)),
        open.length > (S.roleLim ?? ROLES_FIRST) ? h('button', { class: 'sg more', onclick: () => { S.roleLim = (S.roleLim ?? ROLES_FIRST) + 50; renderAside(); } }, `Show more (${open.length - (S.roleLim ?? ROLES_FIRST)})`) : null,
        open.length ? null : h('p', { class: 'mut' }, all.length ? 'No roles match these filters.' : 'No remote roles open right now.'),
        undated ? h('p', { class: 'mut note' }, `${undated} role${undated === 1 ? '' : 's'} with no known date left out.`) : null,
        reportedNote(hiddenReported),
        closed.length ? h('button', { class: 'sg sm more', onclick: () => { S.showClosed = !S.showClosed; renderAside(); } }, `${S.showClosed ? '▾' : '▸'} Closed in the last 30 days (${closed.length})`) : null,
        S.showClosed ? closed.map((j) => jobRow(j, c)) : null,
        h('p', { class: 'mut note' }, 'Whether each role is truly open worldwide can be checked by Claude in your browser (Opportunities → ✦ Matches). Applied marks stay in this browser.'),
      ] : h('div', { class: 'loading' }, failed ? wait : held ? loadRolesBtn(c) : 'Loading roles…'));
  }

  // When they hire and what to prepare (#263).
  const season = whenTheyHire(c, C, P);
  const prepare = h('section', { 'data-sec': 'prepare' },
    h('div', { class: 'ph' }, h('h2', { class: 'h' }, 'When they hire, and what to prepare')),
    season ?? h('p', { class: 'mut note' }, 'Too few dated roles in the last 12 months to say when it hires.'),
    h('div', { class: 'lbl', style: { marginTop: '10px' } }, 'Ideas to prepare'),
    prepareBlock(c, d, { profile: ai?.profile, getKey: () => (ai?.hasKey() ? ai.apiKey : ''), addSpend }));

  const worth = foldSection(h('section', { 'data-sec': 'effort' }, h('h2', { class: 'h' }, 'Is it worth applying?'), effort.section(c)), effort.keyLine(c));

  const evidence = h('section', { 'data-sec': 'evidence' },
    h('h2', { class: 'h' }, 'Evidence'),
    h('p', { class: 'src' }, c.basis ?? '', ' ', ext(c.ev, 'Open source')),
    c.flags.map((k) => h('div', { class: 'flag' }, h('span', null, '▲'), h('span', null, FLAGS[k] ?? k))),
    d?.boards?.length ? h('div', { class: 'boards' }, h('div', { class: 'lbl' }, 'Read every hour from'), d.boards.map((b) =>
      h('div', null, h('span', null, `${PLATFORM[b.platform] ?? b.platform} · `, h('span', { class: 'm' }, b.token), b.sharedWith.length ? h('span', { class: 'mut' }, ` (shared with ${b.sharedWith.join(', ')})`) : null),
        h('span', { class: 'm mut', title: b.error ?? 'Last read fine' }, b.status === 'ok' ? `${b.jobCount} jobs` : b.status)))) : null);
  const writing = !layout!.editing && noteSec?.id === c.id && noteSec.el.contains(activeEl());
  const note = writing ? noteSec!.el : h('section', { 'data-sec': 'note' },
    h('h2', { class: 'h' }, 'Private note'),
    h('textarea', { id: 'note', 'aria-label': 'Private note', rows: '2', placeholder: 'Who you know there, when to check back (stays in this browser)', value: mine.notes[c.id] ?? '', oninput: (e: InputEv) => { if (e.target.value) mine.notes[c.id] = e.target.value; else delete mine.notes[c.id]; save(); } }));

  const brief = projectBrief(c, d, ai?.profile, P.asOf, (j) => isRemoteRole(j) && !tracker.isHidden(jobOf(j, c)));
  const project = d || c.tracked !== 'board' ? foldSection(h('section', { 'data-sec': 'project' }, h('h2', { class: 'h' }, 'A project to show them'),
    projectBlock(c, d, brief, { profile: ai?.profile, getKey: () => (ai?.hasKey() ? ai.apiKey : ''), addSpend })), projectKey(brief, c)) : null;

  // Everything but the roles is one line until you open it (#436, #437, #438).
  foldSection(news, newsKey(d, wait));
  foldSection(profile, profileKey(c, REMOTE[c.remote!], stack().length > 0));
  if (activity) foldSection(activity, activityKey(c));
  foldSection(signals, signalsKey(c, intel!.months(c)));
  foldSection(prepare, hiringKey(c, C, P));
  foldSection(evidence, c.boards?.length ? `Read from ${c.ats.map((k) => PLATFORM[k] ?? k).join(', ')}` : c.src ?? 'Where the facts come from');
  if (!writing) foldSection(note, mine.notes[c.id]?.trim() || 'Add one: only you see it');
  noteSec = { id: c.id, el: note };
  const placed = layout!.arrange('aside', { news, profile, activity, signals, roles, effort: worth, prepare, project, evidence, note });
  const sections = placed.map(([, el]) => el);
  if (aboutEl) sections.splice(placed[0]?.[0] === 'roles' ? 1 : 0, 0, aboutEl);
  putChildren(asideEl, [header, ...sections, owner?.companyTools(c)].filter(Boolean) as Node[]);
  layout!.decorate(asideEl, 'aside');
  if (!d && !failed && !held) loadDetail(c.id, { idle: !picked });
}

// First open: the panel shows the company the list starts on, which nobody picked. Its roles load
// once the page is idle, so they never hold up the matrix, and a company with more than
// HELD_ROLES open roles (the biggest are tens of megabytes) waits for a click on Load roles.
// A company you pick loads at once, whatever its size.
const HELD_ROLES = 1000;
/** Roles shown before “Show more”: the rest of the panel stays within reach below them. */
const ROLES_FIRST = 15;
const heldBack = (c: Company) => !picked && c.tracked === 'board' && c.open! > HELD_ROLES;
const loadRolesBtn = (c: Company) => h('button', { class: 'sg sm', type: 'button', onclick: () => { picked = true; renderAside(); } }, `Load ${c.open!.toLocaleString('en-US')} roles`);
const whenIdle = () => new Promise<void>((ok) => ((window as Partial<Window>).requestIdleCallback ? requestIdleCallback(() => ok(), { timeout: 2000 }) : setTimeout(ok, 300)));

/** The owner may have just corrected it: not the copy the browser kept, perhaps from before signing in (#485). */
const keptOrNot = (): RequestInit => (owner?.signedIn ? { cache: 'no-cache' } : {});
async function loadDetail(id: string, { retry = false, idle = false } = {}): Promise<void> {
  const had = details.get(id);
  if (had) { details.delete(id); details.set(id, had); } // opened again: the last to go
  if (details.has(id) || (detailFailed.has(id) && !retry)) return;
  detailFailed.delete(id);
  details.set(id, null);
  const gen = pulseGen;
  // Whoever waits for it gets what goes with the Pulse that came meanwhile.
  const overtaken = () => (idle ? undefined : loadDetail(id, { retry }));
  if (idle) await whenIdle();
  if (gen !== pulseGen) return overtaken();
  try {
    const r = await fetch(`/api/companies/${encodeURIComponent(id)}`, keptOrNot());
    if (!r.ok) throw new Error(r.status as unknown as string);
    const d: CompanyDetail = await r.json();
    if (gen !== pulseGen) return overtaken();
    details.set(id, d);
    trimDetails(id);
  } catch {
    if (gen !== pulseGen) return overtaken();
    details.delete(id);
    detailFailed.add(id);
  }
  if (mobile) mobile.onDetail(id);
  else if (S.sel === id) renderAside();
}

// ---------- app ----------
let opps: ReturnType<typeof createOpportunities> | null = null;
let topEl: HTMLElement, mainEl: HTMLElement, noteEl: HTMLElement, nav: ReturnType<typeof createDesktopNav> | null = null, apps: ReturnType<typeof createApplications> | null = null, themes: ReturnType<typeof createThemes> | null = null,
  intel: ReturnType<typeof createIntel> | null = null, ai: ReturnType<typeof createAI> | null = null, owner: ReturnType<typeof createOwner> | null = null, tour: ReturnType<typeof lazyTour> | null = null, layout: ReturnType<typeof createLayout> | null = null,
  newJobs: ReturnType<typeof createNewJobs> | null = null, stats: ReturnType<typeof createStats> | null = null, focus: ReturnType<typeof createFocus> | null = null, research: ReturnType<typeof createResearch> | null = null, mobile: Awaited<ReturnType<typeof startMobile>> | null = null;
// Saved searches and applied-filter chips (searches.ts, #151), free preferences (prefs.ts) and the
// first-visit setup with Help (setup.ts, #148): self-contained, mounted where the toolbar has room.
const searches = createSearches({ S, FILTERS, set, filtered, companies: () => C, labelOf: filterLabel as (key: string, value: unknown) => string, layout: () => layout });
// Start page (#181): the desktop views by name, for the prompt and Preferences.
const viewName = (v: string): string => (({ watchlist: 'Watchlist', opportunities: 'Opportunities', matches: '✦ Matches', applications: 'Applications' } as Record<string, string>)[v]
  ?? [...VIEWS, ...INTEL_VIEWS].find(([k]) => k === v)?.[1] ?? v);
const START_PAGES = Object.values(AREA_VIEWS).flat().map((v): [view: string, name: string] => [v, viewName(v)]);
const landing = createLanding({ kind: 'desktop', label: viewName, valid: (v) => START_PAGES.some(([k]) => k === v) });
// "How is this worked out?" (#175): ? then click any chart.
const helpMode = createHelpMode({ view: () => (mobile ? mobile.view() : S.view), roots: () => (mobile ? [mobile.root] : []), guide: () => setup?.openHelp() });
// Baby mode (#447): say a number or a name instead of pressing. Loaded when it is first turned on.
let hands: Promise<HandsFree> | null = null, handsNow: HandsFree | null = null, babyBack: Handoff['baby'];
const babyMode = (on?: boolean, { listen = false } = {}) => { (hands ??= import('./handsfree.ts').then((m) => m.createHandsFree({ roots: () => (mobile ? [mobile.root] : []) }))).then((x) => { handsNow = x; x.toggle(on); if (listen) x.listen(); }).catch((err) => { hands = null; console.warn('Baby mode:', err); toast('Baby mode could not be loaded. Check your connection and try again.', { ms: 6000 }); }); };
/** At the start: when you set it so, or when it was on before the page loaded itself again (#544). */
const startBaby = () => { if (startsInBabyMode() || babyBack) babyMode(true, { listen: babyBack === 'listening' }); };
// Before the box for what you say, which keeps its keys to itself.
document.addEventListener('keydown', (e) => { if (!isBabyShortcut(e) || e.repeat) return; e.preventDefault(); e.stopPropagation(); babyMode(); }, true);
const prefs = createPrefs({ profile: () => ai?.profile, update: (p) => ai!.updateProfile(p), startField: () => landing.field(START_PAGES) });
let setup: ReturnType<typeof createSetup> | null = null;
// New issue (#176): only while signed in; filed by the server.
const issueForm = createIssueForm({ signedIn: () => !!owner?.signedIn, page: () => (mobile ? mobile.view() : S.view) + (S.sel ? ` · ${S.sel}` : ''),
  getKey: () => ai?.claudeKey ?? '', addSpend: (usd) => addSpend(usd) });
// Parts most visits never open load the first time they are opened (#279).
const arcade = onDemand(() => import('./arcade.ts').then((m) => m.createArcade({ company: companyOf, nothing: (id) => { const c = companyOf(id); return c ? nothing(c) : null; }, openCompany: (id) => { if (mobile) mobile.open(id); else select(id); } })));
const personalDialogs = () => [searches.dialog, prefs.dialog, setup!.dialog, setup!.help, issueForm.dialog, issueForm.keys, docs.dialog];
// Résumés and letters, and the job workspace (#264, #267): kept in this browser.
const claudeKey = () => (ai?.hasKey() ? ai.apiKey : '');
const docs = createDocuments({ tracker, getKey: () => ai?.claudeKey ?? '', addSpend: (usd) => addSpend(usd),
  // A résumé with new text is read again for the Career page (#398): fixed rules, in this browser.
  onText: (d) => { import('./disc-store.ts').then(({ disc }) => disc.scanDoc(d)).catch((err) => { if (!store.isReset(err)) console.warn('DISC reading:', err); }); } });
const work = onDemand(() => import('./workspace.ts').then((m) => m.createWorkspace({ onEdit: (job) => noteWork(job, 'edit'), openPrep: (job) => prep.open(job), openCover: (job) => cover.open(job), docs, tracker, getKey: claudeKey, addSpend: (usd) => addSpend(usd), companyName })));
// A résumé for one posting, from all the ones you have saved (#288), from the button on every role.
const customize = onDemand(() => Promise.all([import('./customize.ts'), import('./career.ts')]).then(([m, { career }]) => m.createCustomize({ onWork: noteWork, career, openCover: (job) => cover.open(job), docs, tracker, getKey: claudeKey, addSpend: (usd) => addSpend(usd), openKey: () => ai!.openSettings('key'), openWork: (job) => work.open(job), companyName })));
setCustomizer((job) => customize.open(job));
setQuickApply((job) => apps?.openQuick(job));
const pastedPosting = async (key: string) => (await store.get('kv', 'workspace').catch(() => null))?.[key]?.posting ?? '';
// The words of a posting are kept when you apply to it (#416): it may be closed and gone when you look back.
// Only for applications of the last two days; Insights reads the older ones when it is opened.
const keptPostings = () => import('./apps-insight-store.ts').then(async (m) => { await m.insightStore.load(); return m; });
let keepTimer: ReturnType<typeof setTimeout> | undefined, keeper: { run(records: JobRecord[], o: { since: number }): Promise<number> } | null = null;
function keepPostings() {
  const since = Date.now() - 2 * 86400000;
  if (!Object.values(tracker.data.jobs).some((r) => r.appliedAt && r.appliedAt !== 'unknown' && Date.parse(r.appliedAt) >= since)) return;
  clearTimeout(keepTimer);
  keepTimer = setTimeout(() => keptPostings().then((m) => (keeper ??= m.createCapture(m.insightStore, { pasted: pastedPosting, posting: m.postingText })).run(Object.values(tracker.data.jobs), { since })).catch(() => {}), 2500);
}
tracker.onChange(keepPostings);
/** What a posting said: the copy kept when you applied, or what you pasted for it. */
const postingWords = async (key: string) => (await keptPostings().then((m) => m.insightStore.text(key), () => '')) || pastedPosting(key);
// The cover letter that goes with it (#335).
const cover = onDemand(() => Promise.all([import('./cover.ts'), import('./career.ts')]).then(([m, { career }]) => m.createCover({ career, docs, tracker, getKey: claudeKey, addSpend: (usd) => addSpend(usd), openKey: () => ai!.openSettings('key'), postingOf: pastedPosting })));
// Quick apply (#415): saved roles made ready for their application forms. Loaded with its tab in Applications.
const quickApply = (redraw: () => void) => Promise.all([import('./apply/ui.ts'), import('./apply/store.ts')]).then(([ui, s]) => ui.createQuickApply({ store: s.applyStore(), tracker, docs, profile: () => ai?.profile ?? null,
  companyName, openCover: (job) => cover.open(job), postingOf: pastedPosting, redraw }));
// Getting ready for an interview (#301), from an application or the workspace.
const prep = onDemand(() => import('./interview.ts').then((m) => m.createInterview({ docs, tracker, getKey: claudeKey, addSpend: (usd) => addSpend(usd), openKey: () => ai!.openSettings('key'),
  companyOf, fitOf: (id) => ai?.fitOf(id) ?? null, postingOf: pastedPosting })));
// Patterns in your own activity, and a next step when a search is stuck (#414): insights.ts, nudge.ts, choose.ts.
const drafts = () => store.get('kv', 'workspace').then((x) => x ?? {});
const insightsStore = () => import('./insights-store.ts').then((m) => m.insights);
const noteWork = (job: Job, kind: WorkKind) => { insightsStore().then((x) => x.note(tracker, job, kind)).catch((err) => console.warn('Suggestions:', err)); };
const openRoles = () => { if (mobile) mobile.go('opportunities'); else goView('opportunities'); };
const chooser = onDemand(() => Promise.all([import('./choose-ui.ts'), insightsStore()]).then(([m, insights]) => m.createChooser({ ai: ai!, places: (roles) => closeness.order(roles), tracker, docs, insights, drafts, hiddenHere: (id) => !!mine.hidden[id],
  companyName, openWork: (job) => work.open(job), openCover: (job) => cover.open(job), openPrefs: () => prefs.open(), openRoles })));
/** The part of Career that shows and sets what is noticed. */
function openInsights() {
  intel!.focusCareer('hw-ctl');
  if (mobile) mobile.go('career'); else goView('profile');
}
let nudge: Nudge | null = null;
/** After the page is up: nothing here is needed to show it. */
async function startNudge() {
  const [m, insights] = await Promise.all([import('./nudge.ts'), insightsStore()]);
  nudge = m.createNudge({ insights, tracker, drafts, asking: () => !apps!.banner.hidden, covered: () => !!document.querySelector('dialog[open]') || chat.isOpen || modeOn(),
    choose: () => chooser.open(), stand: (job) => chooser.open(job), work: (job) => work.open(job), saved: () => apps!.open('saved'), settings: openInsights, changed: () => focus!.look() });
  nudge.init();
}
// Roles in order of how close they are to you, worked out here (#299).
const closeness = createCloseness({ profile: () => ai!.profile, resume: () => docs.load().then(() => docs.sources().use[0]?.text ?? ''), onChange: () => { if (ai) render(); } });
/** What an AI may look up when you ask it something: ✦ Ask and Chat. */
const lookupSource: LookupSource = { get asOf() { return P.asOf; }, companies: () => C, user: () => ({ profile: ai!.profile, tracker: tracker.data, mine }),
    roles: () => (ai!.data.open ?? []).map((r) => ({ ...r, label: ai!.labelOf(r.id) ?? null })),
    detail: (id) => (details.get(id) ? Promise.resolve(details.get(id)) : fetch(`/api/companies/${encodeURIComponent(id)}`, keptOrNot()).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })),
  // For Chat only: postings are public, and the résumé never leaves this browser but to the AI you chose.
  postings: async (ids) => { const r = await fetch(`/api/postings?ids=${ids.join(',')}`); if (!r.ok) throw new Error(`HTTP ${r.status}`); return ((await r.json()) as { postings: PostingText[] }).postings; },
  resume: async () => { await docs.load(); const use = docs.sources().use; return use.length ? { name: use.map((d) => d.name).join(', '), text: use.map((d) => d.text).join('\n\n') } : null; } };
// Questions about the page, answered from its own data (#304). The button shows only with an AI key.
const copilot = onDemand(() => import('./copilot.ts').then((m) => m.createCopilot({
  getKey: claudeKey, addSpend: (usd) => addSpend(usd), area: () => (mobile ? mobile.area() : areaOf(S.view)), selected: () => companyOf(mobile ? mobile.company() : panelOf() === 'company' ? S.sel : null),
  openCompany: (id) => (mobile ? mobile.open(id) : select(id)), openPosting: (id) => ai!.openPosting(id),
  src: lookupSource,
})));
// Chat (#418): the jobs as conversations, over the same data. Loads when it is first opened.
const loadChat = () => Promise.all([import('./chat/ui.ts'), import('./apply/store.ts'), insightsStore()]).then(([m, s, insights]) => m.createChat({
  ai: ai!, tracker, docs, insights, applyStore: s.applyStore(), src: lookupSource, drafts, places: (roles) => closeness.order(roles), hiddenHere: (id) => !!mine.hidden[id],
  companyName, asOf: () => P.asOf, getKey: claudeKey, addSpend: (usd) => addSpend(usd), openPrefs: () => prefs.open(),
  openPrep: (job) => prep.open(job), openCover: (job) => cover.open(job), customize: (job) => customize.open(job), openThemes: themes ? () => themes!.open() : null, leave: () => chat.leave(),
}));
const chat = createChatHost({ load: loadChat, redraw: () => render(), failed: () => toast('Chat could not be loaded. Check your connection and try again.', { ms: 6000 }) });
if (beginsInChat) { import('./chat/ui.ts').catch(() => {}); }
const chatBtn = h('button', { class: 'sg sm chat-btn', type: 'button', title: 'The simple way: every job is a conversation. What you keep and send shows in both.', onclick: () => chat.enter() }, 'Chat');
const askBtn = h('button', { class: 'sg sm ask-btn', type: 'button', hidden: true, title: 'Ask about companies, roles and your own search. Uses your AI key.', onclick: () => copilot.open() }, '✦ Ask');
// The notices at the bottom (app.css .bars, #539, #540): floats above, the banners under them. --bars is their height, for a page that scrolls behind them.
const floats = h('div', { class: 'floats' });
function notices(...banners: HTMLElement[]) {
  const el = h('div', { class: 'bars' }, floats, ...banners);
  new ResizeObserver(() => document.documentElement.style.setProperty('--bars', `${el.offsetHeight}px`)).observe(el);
  return el;
}
const showAsk = () => { askBtn.hidden = !ai?.hasKey(); };
const views = createViews({ select: (id) => select(id), isWatched: (id) => !!mine.watch[id], selected: () => S.sel, more: () => render(), nothing, monthLabel: (i) => monLabel(P.months[i]), evidence: (c) => evidenceShort(companyEvidence(c, P.asOf)) });
/** Look ahead (#262): over the employers the filters show, open roles now or not. */
const ahead = createAhead({ companies: () => C, pulse: () => P, pool: () => filtered({ hiring: false }), select: (id) => (mobile ? mobile.open(id) : select(id)),
  watched: (id) => !!mine.watch[id], toggleWatch: (id) => { if (mine.watch[id]) delete mine.watch[id]; else mine.watch[id] = true; save({ now: true }); }, rerender: () => render() });
views.ahead = () => [ahead.view()];
/** Watchlist, Compare, Trends, Skills and the panel's evidence and consistency (intel.ts). */
function startIntel(rerender: () => void) {
  intel = createIntel({ companies: () => C, pulse: () => P, mine, save, details, loadDetail, tracker, profile: () => ai?.profile, select: (id) => (mobile ? mobile.open(id) : select(id)), rerender, keptOrNot,
    careerView: (redraw) => Promise.all([import('./career-ui.ts'), import('./career.ts'), import('./disc-store.ts'), insightsStore()]).then(([m, { career }, { disc }, insights]) => m.createCareerView({ career, disc, insights, drafts, choose: () => chooser.open(), docs, tracker, getKey: claudeKey, addSpend: (usd) => addSpend(usd), openKey: () => ai!.openSettings('key'), postingOf: postingWords, rerender: redraw,
      side: { companyName, openApps: (tab) => apps!.open(tab), openRoles } })) });
  // A shared comparison link carries public company ids only (#159); it opens Compare.
  const q = new URLSearchParams(location.search);
  if (q.has('compare')) {
    if (intel.compare.fromLink(q.get('compare'))) S.view = 'compare';
    q.delete('compare');
    const rest = q.toString();
    history.replaceState(null, '', location.pathname + (rest ? `?${rest}` : '') + location.hash);
  }
  return intel.load();
}
// Phones and small tablets get the mobile layout (mobile.ts) over the same state. Crossing the
// breakpoint (#149) saves what is pending, then reloads the page in the other layout with the
// filters, area, opened company, scroll and focus of this tab (nav.ts).
const MOBILE_Q = window.matchMedia('(max-width: 820px)');
// Only phones load the phone layout (index.html preloads it there).
let phoneCode = MOBILE_Q.matches ? import('./mobile.ts') : null;
phoneCode?.catch(() => {}); // start() waits for it and says so if it failed
/** The tour, loaded when it starts: from Help, or a /?tour link. */
function lazyTour(ctx: () => Parameters<typeof createTour>[0]) {
  let t: ReturnType<typeof createTour> | null = null;
  const get = async () => (t ??= (await import('./tour.ts')).createTour(ctx()));
  return {
    start: async () => (await get()).start(),
    maybeAutoStart: async () => (new URLSearchParams(location.search).has('tour') ? (await get()).maybeAutoStart() : false),
    get open() { return !!t?.open; },
  };
}
const KEEP = [...Object.keys(FILTERS), 'dem'] as (keyof Filters | 'dem')[];
let handoff: Handoff | null = null, picked = false, build: ReturnType<typeof watchBuild> | null = null;
async function flushSaves() {
  await Promise.race([Promise.all([writeMine(), tracker.flush?.()]).catch(() => {}), new Promise((r) => setTimeout(r, LOCAL_MS))]);
}
/** Loads the page again with this tab's filters, view and place: in the other layout after a crossing, or onto a new build. */
async function crossBreakpoint() {
  // A note being typed is in `mine` already; a debounced save would be lost by the reload.
  (document.activeElement as HTMLElement | null)?.blur?.();
  const state = mobile ? mobile.handoff() : desktopHandoff();
  keepHandoff({ f: Object.fromEntries(KEEP.map((k) => [k, S[k]])), ...state, ...(handsNow?.on() ? { baby: handsNow.listening() ? 'listening' : 'on' } : {}) });
  await flushSaves();
  location.reload();
}
// What is under way is not thrown away because the window changed its size (#544): then a bar offers the other layout, and
// this one stays as long as you like. It waits under an open dialog, so what you do there comes first.
let phoneHere = false;
const layoutBar = h('div', { class: 'build-bar', role: 'status' }, h('span'),
  h('button', { class: 'jb', type: 'button', onclick: () => { crossBreakpoint(); } }, 'Switch layout'), h('button', { class: 'lk', type: 'button', onclick: () => { layoutBar.remove(); } }, 'Not now'));
/** A field that loses nothing: the search goes along, and a choice was taken when it was made. */
const carried = (el: HTMLElement) => el.matches('select, [type=search], header .search, [type=checkbox], [type=radio], [type=range]');
function breakpointCrossed() {
  layoutBar.remove();
  if (MOBILE_Q.matches === phoneHere) return; // back to the width this layout is for
  if (safeToReload(document, carried) && !layout?.editing) { crossBreakpoint(); return; }
  layoutBar.firstElementChild!.textContent = `The window is ${phoneHere ? 'wide enough for the full layout' : 'narrow enough for the phone layout'}. Switching loads the page again, which ends what is open or under way.`;
  floats.prepend(layoutBar);
}
/** What the desktop was showing: the company only if you opened it, the first row in view. */
function desktopHandoff() {
  const top = mainEl?.getBoundingClientRect().top ?? 0;
  const anchor = [...(mainEl?.querySelectorAll<HTMLElement>('[data-co]') ?? [])].find((r) => r.getBoundingClientRect().bottom > top + 30)?.dataset.co ?? null;
  const a = document.activeElement as HTMLElement | null;
  const focus = a?.matches?.('header .search') ? 'search' : a?.closest?.('[data-co]') ? `co:${a.closest<HTMLElement>('[data-co]')!.dataset.co}` : a?.dataset?.area ? `area:${a.dataset.area}` : null;
  return { view: S.view, area: areaOf(S.view), sel: picked || pinned ? S.sel : null, anchor, focus, lim: S.lim };
}
function restoreFilters() {
  handoff = takeHandoff();
  babyBack = handoff?.baby;
  // Before areas the handoff was the filters alone.
  const f = handoff?.f ?? handoff;
  Object.assign(S, filtersFrom(f, S, KEEP));
}
// Opening a company the filters hide (from the Watchlist, New jobs, Stats...) is a visit on
// purpose (issue #136): it stays open with a way back to the list as it was, until the filters
// change. Browser Back returns too.
let pinned: string | null = null, back: { id: string | null; scroll: number } | null = null;
function select(id: string, { push = true } = {}) {
  chat.leave(); // it was asked for from Chat
  if (S.sel !== id) { asideEl.scrollTop = 0; tracker.viewCompany(id); }
  const outside = !jobsView() && !filtered().some((c) => c.id === id);
  if (outside && id !== pinned) {
    if (pinned === null) back = { id: S.sel, scroll: mainEl?.scrollTop ?? 0 };
    pinned = id;
  } else if (!outside) { pinned = null; back = null; }
  companyHere = areaOf(S.view) !== 'discover';
  S.sel = id; S.roleLim = ROLES_FIRST; S.showClosed = false; picked = true;
  if (outside && push) history.pushState({ view: S.view }, '', '#' + encodeURIComponent(id));
  else history.replaceState(history.state, '', '#' + encodeURIComponent(id));
  render();
  if (window.matchMedia('(max-width: 1100px)').matches) asideEl.scrollIntoView({ behavior: 'smooth' });
}
/** Back to the list and the company that was open before an out-of-filter visit. */
function goBack() {
  const b = back;
  pinned = null; back = null; companyHere = false;
  S.sel = b?.id ?? null; S.roleLim = ROLES_FIRST; S.showClosed = false;
  history.replaceState(history.state, '', S.sel ? '#' + encodeURIComponent(S.sel) : location.pathname + location.search);
  render();
  if (b) mainEl.scrollTop = b.scroll;
  mainEl.querySelector<HTMLElement>('tr.sel .rn')?.focus({ preventScroll: true });
}
/**
 * Switches view or area (#147). Filters, the open company and its panel stay; each view keeps
 * its own scroll, and browser Back returns to the view before.
 */
const viewScroll: Record<string, number> = {};
function goView(view: string, { push = true } = {}) {
  chat.leave(); // it was asked for from Chat
  if (view === S.view) return;
  if (push) landing.noteFirst(view);
  viewScroll[S.view] = mainEl?.scrollTop ?? 0;
  nav?.remember(view);
  if (push) history.pushState({ view }, '', location.href);
  set({ view });
  if (mainEl) mainEl.scrollTop = viewScroll[view] ?? 0;
}
/** The hiring system's tips (#442), with the note that you applied to another employer through it (#330), or null. */
function sharedHiring(id: string, platform: string | null = null) {
  const c = companyOf(id);
  if (!c) return null;
  const systems = platform ? [platform].filter((k) => k !== 'hiringcafe' && PLATFORM[k]).map((key) => ({ key, name: PLATFORM[key] })) : identify(c);
  return hiringNote(systems, sharedBefore(c, tracker.data.jobs, companyOf, platform), () => {
    document.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach((d) => d.close());
    if (mobile) mobile.openIntel('platforms'); else goView('platforms');
  });
}
/** The tour, explaining a chart, picking parts for an issue, or a sheet of the phone layout is over the page (#545). */
const modeOn = () => modes.on('tour', 'help', 'pick') || !!mobile?.root.querySelector('.sheet.open');
/**
 * In the middle of a conversation in Chat. Chat can be open all day, so it alone does not hold a break back for ever: a
 * break waits until you have not pressed or typed anything there for a minute.
 */
let touchedAt = 0;
for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, () => { touchedAt = Date.now(); }, { capture: true, passive: true });
const chatting = () => chat.isOpen && Date.now() - touchedAt < 60_000;
/** When a break must wait (#413): a dialog, a mode or a question is open, you are in a conversation, the layout is being changed, or you typed just now. */
let typedAt = 0;
// What stays in sight in a popup stays right under its header, however tall a narrow screen or a long title makes it (#557).
// The popup itself is what scrolls: a box of its own inside would lose its place each time the popup is drawn again.
document.addEventListener('scroll', (e) => {
  const head = e.target instanceof HTMLDialogElement ? e.target.querySelector<HTMLElement>('.shead') : null;
  if (head) (e.target as HTMLElement).style.setProperty('--shead', `${head.offsetHeight}px`);
}, { capture: true, passive: true });
document.addEventListener('input', (e) => { if (!(e.target instanceof HTMLInputElement && /^(?:checkbox|radio|range)$/.test(e.target.type))) typedAt = Date.now(); }, true);
const underWay = () => !!document.querySelector('dialog[open]') || modeOn() || chatting() || !!layout?.editing || !!build?.stale || apps?.banner.hidden === false || typing();
/** You are writing: nothing may open by itself now and take what you type (#475). */
const typing = () => Date.now() - typedAt < 20_000;
/** The first-visit setup, once no one is typing and nothing else is open. */
async function offerSetup() {
  if (chat.isOpen || !await setup!.shouldOffer()) return;
  const go = () => { if (typing() || document.querySelector('dialog[open]')) { setTimeout(go, 1000); return; } if (!chat.isOpen) setup!.open({ ways: true }); };
  go();
}
/** A résumé or letter is open for work. */
const atResume = () => !!document.querySelector('dialog[open]:is(.docs-dlg, .workspace, .customize)');
const goalsOf = (f: ReturnType<typeof createFocus>) => createGoals({ jobs: () => tracker.data.jobs, goals: f.goals, setGoals: f.setGoals, quiet: f.quiet });
/** The name at the top left (#338): the view the app opens on, from its top. Filters stay as you set them. */
function goHome() {
  goView(landing.start() ?? AREA_VIEWS.discover[0]);
  if (mainEl) mainEl.scrollTop = 0;
}
function set(patch: Partial<AppState>) {
  if (Object.keys(patch).some((k) => k in FILTERS)) { pinned = null; back = null; }
  // The tour and links set a view directly; remember it as if chosen (#147).
  if (patch.view && patch.view !== S.view) nav?.remember(patch.view);
  if ('fAge' in patch) S.roleAge = null; // and so does the posting age
  if ('fCat' in patch) S.roleCat = patch.fCat!; // the role type you filter by carries into the company panel (#150)
  if (patch.view && patch.view !== S.view) { companyHere = false; if (asideEl) asideEl.scrollTop = 0; }
  Object.assign(S, patch); render();
}

/** How a filter reads in the applied-filter chips and saved searches. */
function filterLabel(k: string, v: string): string {
  const asked = EFFORT_FILTERS.find(([key]) => key === k);
  if (asked) return `${asked[1]}: ${asked[2].find(([o]) => o === v)?.[1] ?? v}`;
  return ({
    q: () => `“${String(v).trim()}”`, fStatus: () => STATUS[v]?.label ?? v, fCat: () => CAT_LABEL[v] ?? v, fTech: () => `Stack: ${v}`, fSize: () => `${v} employees`,
    fRemote: () => REMOTE_FILTER.find(([k2]) => k2 === v)?.[1] ?? v, fAts: () => (v === 'none' ? 'Careers page only' : PLATFORM[v] ?? v), fWatch: () => 'Watchlist', fHiring: () => (v ? 'Hiring now' : 'Including employers with nothing open'), fListed: () => FOR_ME_LABEL, fAbroad: () => ABROAD_LABEL, fStartup: () => STARTUP_LABEL, fDirect: () => 'Applies direct',
    sort: () => `Sorted by ${SORTS.find(([k2]) => k2 === v)?.[1] ?? v}`,
  } as Record<string, (() => string) | undefined>)[k]?.() ?? `${k}: ${v}`;
}
/** Said while a filter or sort needs the open roles and they are not here. */
const effortWait = () => ((filtersOn(S).length || EFFORT_SORTS[S.sort]) && effort.state() !== 'ready' ? h('span', { class: 'mut' }, effort.waitText()) : null);
/** "Showing 41 of 569 companies" and each applied filter with × under the header (#151). */
function renderNote(list: Company[]) {
  const act = activeFilters();
  // The bar is always there, one line high, so adding a filter never pushes the page down (#194).
  noteEl.hidden = false;
  // The grey rows, and the way to leave them out (#421).
  const grey = S.fListed || jobsView() ? 0 : list.filter(nothing).length;
  const hide = grey ? h('span', null, h('span', { class: 'mut' }, `${grey} in grey ${grey === 1 ? 'has' : 'have'} no role for you. `), h('button', { class: 'lk', type: 'button', title: GREY_TIP, onclick: () => set({ fListed: true, lim: 60 }) }, 'Hide them')) : null;
  if (!act.length) {
    // Employers with nothing open are left out from the start (#261): say how many, and the way to them.
    const quiet = C.filter((c) => !away(c.id)).length - list.length;
    noteEl.replaceChildren(h('span', { class: 'mut' }, `Showing ${list.length} companies with open roles`, quiet ? ` · ${quiet} more have none, or none that could be read. ` : ''),
      ...(quiet ? [h('button', { class: 'lk', type: 'button', onclick: () => set({ fHiring: false, lim: 60 }) }, 'Show them too')] : []), ...(hide ? [hide] : []));
    return;
  }
  // The search box finds companies; a role title finds its roles in Opportunities (#150).
  const roles = S.q.trim() && S.view !== 'opportunities' ? opps?.count(S.q) : null;
  noteEl.replaceChildren(...[h('strong', null, `Showing ${list.length} of ${C.length} companies`), searches.chips(),
    roles?.roles ? h('button', { class: 'lk', type: 'button', title: 'Search open roles by this title across every employer', onclick: () => { opps!.search(S.q.trim()); set({ q: '', view: 'opportunities', lim: 60 }); } },
      `${roles.roles} role${roles.roles === 1 ? '' : 's'} titled “${S.q.trim()}” at ${roles.employers} employer${roles.employers === 1 ? '' : 's'} →`) : null, effortWait(), hide].filter(Boolean) as Node[]);
}
function render() {
  searches.track();
  issueForm.sync();
  setReportsAllowed(!!owner?.signedIn);
  checkedWorldwide = ai?.worldwideAt() ?? new Set();
  showAsk();
  clearTimeout(typed); typed = undefined; // this drawing has the search in it
  if (chat.isOpen) { chat.refresh(); return; }
  if (mobile) { mobile.update(); return; }
  keepFocus([headerEl, noteEl, nav?.el, topEl, mainEl, asideEl], () => { noneFor = new Map(); try { drawPage(); } finally { noneFor = null; } });
}
// ---------- searching (#529) ----------
/** How long the search box rests before the list is drawn, as in Opportunities. */
const TYPING_MS = 150;
let typed: ReturnType<typeof setTimeout> | undefined;
/** What is typed counts at once, for a reload and for anything else that draws the page; only the drawing waits for a pause. */
function searchFor(q: string) {
  pinned = null; back = null; // a filter changed, as in set()
  S.q = q; S.lim = 60;
  searches.track();
  clearTimeout(typed); typed = setTimeout(drawSearch, TYPING_MS);
}
/** Only what a search changes: the header's numbers, the note and the list; the charts and the company beside it when they are about others now. */
function drawSearch() {
  if (chat.isOpen || mobile) { render(); return; }
  clearTimeout(typed); typed = undefined;
  keepFocus([headerEl, noteEl, topEl, mainEl, asideEl], () => {
    const list = filtered(), before = S.sel;
    openShown(list);
    renderHeader(list);
    renderNote(list);
    if (charted && !(list.length === charted.length && list.every((c, i) => c === charted![i]))) renderCharts(list);
    renderMain(list);
    if (S.sel !== before || !S.sel) drawAside();
  });
}

/** Every part of the desktop page, for the state as it is. */
function drawPage() {
  const list = filtered();
  openShown(list);
  renderHeader(list);
  renderNote(list);
  renderCharts(list);
  nav!.render();
  renderMain(list);
  drawAside();
}
function openShown(list: Company[]) {
  // A filter that hides the open company opens the first one it shows instead, so the
  // panel never describes a company the list no longer has (issues #68, #69).
  // With no match at all the panel says so rather than keep the last company (#136).
  // One you just hid stays open, so you can note its limit or take it back (#296).
  if (!jobsView() && S.sel !== pinned && !list.some((c) => c.id === S.sel) && !(away(S.sel) && picked)) {
    S.sel = list[0]?.id ?? null; S.roleLim = ROLES_FIRST; S.showClosed = false;
    history.replaceState(history.state, '', S.sel ? '#' + encodeURIComponent(S.sel) : location.pathname + location.search);
    asideEl.scrollTop = 0;
  }
}
/** The companies the charts above the list are about, while they are shown. */
let charted: Company[] | null = null;
function renderCharts(list: Company[]) {
  // The charts belong to Discover and fold away there; folding never changes the saved layout.
  const charts = areaOf(S.view) === 'discover' && (nav!.prefs.charts || layout!.editing);
  const panels = charts ? layout!.arrange('top', { demand: () => demandPanel(list), watch: watchPanel, days: () => daysPanel(list) }) : [];
  charted = panels.length ? list : null;
  topEl.hidden = !panels.length;
  // A variable, not an inline grid, so the narrow-screen rule can still stack the panels (#101).
  topEl.style.setProperty('--top-cols', panels.map(([id]) => (id === 'demand' ? 'minmax(0, 1.35fr)' : 'minmax(0, 1fr)')).join(' '));
  topEl.replaceChildren(...panels.map(([, make]) => make()));
  layout!.decorate(topEl, 'top');
}
function renderMain(list: Company[]) {
  mainEl.setAttribute('aria-label', S.view === 'matches' ? 'Roles matched to your profile' : S.view === 'opportunities' ? 'Open roles across employers' : S.view === 'applications' ? 'Your applications' : [...VIEWS, ...INTEL_VIEWS].find(([k]) => k === S.view)?.[2] ?? 'Company hiring matrix');
  const body = S.view === 'matches' && ai ? ai.matchesView() : S.view === 'opportunities' && opps ? opps.view() : S.view === 'applications' && apps ? appsView()
    : intel?.views[S.view as IntelView] ? intel.views[S.view as IntelView](list) : views[S.view] ? views[S.view]!(list) : matrix(list);
  // The Claude key prompt and run status sit with the roles they are about, not above every view.
  const runbar = areaOf(S.view) === 'opportunities' && ai ? ai.bar : null;
  putChildren(mainEl, ([runbar, body] as unknown[]).flat(Infinity).filter(Boolean) as Node[]);
}

/** The Applications area: the workspace (applications.ts) with Stats and Focus in the bar. */
function appsView() {
  apps!.render();
  return h('div', { class: 'apps-view' },
    h('div', { class: 'vhead' }, h('strong', null, 'Applications'), h('span', { class: 'mut' }, ' · kept in this browser only. Only roles you confirm count as applied; opening or saving one never does.')),
    apps!.el);
}

/** Loads Pulse again after the owner changed something (milestone 6). */
const reloadPulse = async () => { const { pulse } = await fetchPulse(); intel?.history.clear(); usePulse(pulse); };
/** start: the page was drawn from an older copy. The company it opened on by itself is chosen again. */
function usePulse(next: Pulse, { start = false } = {}) {
  P = next;
  C = P.companies.map(derive);
  pulseGen++;
  details.clear();
  detailFailed.clear();
  if (!C.some((c) => c.id === S.sel) || (start && !picked && !mobile)) {
    S.sel = filtered()[0]?.id ?? null;
    if (start && !mobile) history.replaceState(history.state, '', S.sel ? '#' + encodeURIComponent(S.sel) : location.pathname + location.search);
  }
  render();
}

/**
 * Waits for what this browser keeps, all of it together for at most LOCAL_MS: a slow or blocked
 * store must not leave the page blank (#394). What comes later than that is drawn when it comes.
 */
const LOCAL_MS = 2500;
let tooLong: Promise<void> | null = null, drawn = false;
function inTime(p: Promise<unknown>): Promise<unknown> {
  let late = false;
  tooLong ??= new Promise((r) => setTimeout(r, LOCAL_MS));
  return Promise.race([p.catch(() => {}).then(() => { if (late && P) { C = P.companies.map(derive); if (drawn) render(); } }), tooLong.then(() => { late = true; })]);
}

async function start() {
  const app = document.getElementById('app')!;
  returnFromDialogs();
  const local = loadLocal(); // while Pulse is on its way
  // Coming back to the app draws from the copy this browser kept, and the server's answer replaces it (#405).
  const fresh = fetchPulse();
  fresh.catch(() => {}); // looked at below
  const kept = await keptPulse();
  // Meanwhile a thin bar at the top says that newer data is on its way (#432).
  const getting = h('div', { class: 'getting', role: 'progressbar', 'aria-label': 'Checking for newer hiring data' });
  const catchUp = () => { if (!kept) return; document.body.append(getting); fresh.finally(() => getting.remove()).then((d) => { if (d.text !== kept.text) usePulse(d.pulse, { start: true }); }, () => toast(`Could not check for newer hiring data. This is from ${fmtDay(P.asOf)}.`, { ms: 6000 })); };
  try {
    P = (kept ?? await fresh).pulse;
    if (MOBILE_Q.matches) phoneCode ??= import('./mobile.ts'); // the window got narrow while Pulse loaded
    await phoneCode;
  } catch (e) {
    app.replaceChildren(h('div', { class: 'boot' }, h('p', null, 'Could not load hiring data.'), h('p', { class: 'mut' }, String((e as Error).message || e)), h('button', { class: 'sg', onclick: () => location.reload() }, 'Try again')));
    return;
  }
  // Your watchlist, stack and hidden employers decide which company opens first (#394).
  await inTime(local);
  C = P.companies.map(derive);
  searches.restore(); // the filters in use when the page was last left (#151)
  restoreFilters();
  // Desktop opens on employer data, in the Discover view you used last (#147).
  S.view = viewFor('discover', loadPrefs());
  phoneHere = MOBILE_Q.matches;
  MOBILE_Q.addEventListener('change', breakpointCrossed);
  // A tab left open across a deploy reloads onto the new code, the same way (build.ts).
  build = watchBuild({ reload: crossBreakpoint });
  floats.prepend(build.bar);
  if (phoneHere) { await startPhone(app); catchUp(); return; }
  if (handoff?.view) S.view = handoff.view;
  else if (landing.start() && S.view !== 'compare') S.view = landing.start()!;
  installTips();
  layout = createLayout({ onChange: () => render(), onShowTop: () => { if (nav && !nav.prefs.charts) nav.setCharts(true); } });
  await inTime(layout.load());
  globe = createGlobe();
  let fromHash = '';
  try { fromHash = decodeURIComponent(location.hash.slice(1)); } catch { fromHash = ''; }
  if (handoff?.sel) fromHash = handoff.sel;
  fromHash = currentId(fromHash);
  S.sel = companyOf(fromHash)?.id ?? filtered()[0]?.id ?? null;
  picked = S.sel === fromHash;
  companyHere = !!handoff?.sel && areaOf(S.view) !== 'discover';
  history.replaceState({ view: S.view }, '', S.sel ? '#' + encodeURIComponent(S.sel) : location.pathname + location.search);
  if (S.sel && !filtered().some((c) => c.id === S.sel)) pinned = S.sel; // a shared link opens that company
  window.addEventListener('popstate', (e) => {
    if (e.state?.view && e.state.view !== S.view) goView(e.state.view, { push: false });
    let id = '';
    try { id = decodeURIComponent(location.hash.slice(1)); } catch { /* ignore */ }
    if (pinned !== null && (!id || id === back?.id)) goBack();
    else if (C.some((c) => c.id === id) && id !== S.sel) select(id, { push: false });
  });
  tracker.onChange(() => { if (drawn && panelOf() === 'next') renderAside(); });
  owner = createOwner({ companyName, selectCompany: (id) => select(id), reloadPulse, uploadLabels: () => ai!.uploadLabels(), onChange: () => { render(); ownerTools(); }, openResearch: () => openResearch() });
  ai = createAI({ closeness, companyName, selectCompany: (id) => select(id), onChange: () => render(), owner, tracker, openPrefs: (o) => prefs.open(o), openWork: (job) => work.open(job), sharedHiring });
  ai.setPageHashLookup((id) => companyOf(id)?.page?.hash);
  opps = createOpportunities({
    closeness, choose: () => chooser.open(),
    ai, tracker, mine, save, companies: () => C, allowed: () => filtered(), companyName, outside: () => newJobs?.found() ?? [], outsideRow: (p) => newJobs!.row(p), openResearch: () => openResearch(), getCat: () => S.fCat, setCat: (k) => set({ fCat: k, lim: 60 }), getAge: () => S.fAge, setAge: (k) => set({ fAge: k, lim: 60 }),
    openCompany: (id, cat) => { if (cat && cat !== 'all') S.roleCat = cat; select(id); }, openPosting: (id) => ai!.openPosting(id), onTracked,
  });
  await inTime(startIntel(() => render()));
  topEl = h('div', { class: 'top' });
  noteEl = h('div', { class: 'fnote', role: 'status' });
  mainEl = h('section', { class: 'main', 'data-pane': 'list', 'aria-label': 'Company hiring matrix' });
  asideEl = h('aside', { 'data-pane': 'panel', 'aria-label': 'Company detail' });
  tour = lazyTour(() => ({ S, set, select, companies: () => C, isWatched: (id) => !!mine.watch[id] }));
  setup = createSetup({ companies: () => C, profile: () => ai!.profile, updateProfile: (p) => ai!.updateProfile(p), mine, save, set, select, startTour: () => tour!.start(), openPrefs: (o) => prefs.open(o), openChat: () => chat.enter() });
  newJobs = createNewJobs({
    busy: () => build?.stale || chat.isOpen || modeOn() || [...document.querySelectorAll('dialog[open]')].some((d) => d !== newJobs!.dialog),
    typing, companyName, selectCompany: (id) => select(id), isWatched: (id) => !!mine.watch[id],
    openPosting: (id) => ai!.openPosting(id), tracker, profile: () => ai?.profile, labelOf: (id) => ai?.labelOf(id) ?? null, updateProfile: (p) => ai!.updateProfile(p), onChange: () => renderAside(),
  });
  stats = createStats({ tracker, companyName, selectCompany: (id) => select(id), companyOf });
  // Applications (#154) is its own area (#147); its reminders open it there.
  focus = createFocus({ tracker, motive, busy: underWay, editing: atResume, hint: () => nudge?.el() ?? null });
  const goals = goalsOf(focus);
  apps = createApplications({ tracker, companyName, selectCompany: (id) => select(id), openPosting: (id) => ai!.openPosting(id), openView: () => { goView('applications'); return true; }, docs, openWork: (job) => work.open(job), openPrep: (job) => prep.open(job), openCover: (job) => cover.open(job), goals, companies: () => C, publishCompany: () => (owner?.signedIn ? owner.addCompany : null), postingOf: pastedPosting, ai: { getKey: claudeKey, addSpend: (usd) => addSpend(usd), openKey: () => ai!.openSettings('key') }, quick: quickApply });
  themes = createThemes({ onChange: () => globe?.redraw() });
  focus.onChange(goals.draw);
  nav = createDesktopNav();
  app.replaceChildren(buildHeader(), noteEl, nav.el, layout.editBar, topEl, h('div', { class: 'body' }, mainEl, layout.splitter, asideEl), notices(apps.banner, focus.banner), footer());
  mountDialog(newJobs.dialog, apps.dialog, stats.dialog, focus.dialog, ai.dialog, ai.postingDialog, owner.dialog, layout.dialog, themes.dialog, ...personalDialogs());
  drawn = true;
  markDrawn();
  startBaby();
  if (beginsInChat) chat.enter({ push: false });
  render();
  restoreView();
  catchUp();
  await owner.init().catch(() => {});
  focus.init().then(startNudge).catch((err) => { if (!store.isReset(err)) console.warn('Suggestions:', err); });
  apps.init().catch(() => {});
  render();
  startAI();
  searches.load().catch(() => {});
  void effort.load();
  // The number on Watchlist needs each watched employer's roles and news: fetched once, when the page has nothing else to do (#529).
  whenIdle().then(() => intel!.watchlist.warm()).then(() => keepFocus([nav!.el], () => nav!.render())).catch(() => {});
  // /?tour starts the tour; a first visit gets the short setup (#148). The new-jobs popup waits until they end.
  setTimeout(async () => { if (!(await tour!.maybeAutoStart().catch(() => false))) await offerSetup(); await newJobs!.init().catch(() => {}); ownerTools(); }, 400);
}

/** The area tabs, the views inside an area, and the More menu (nav.ts, #147). */
function createDesktopNav() {
  const dueNow = createLast<number>();
  const chartsBtn = h('button', { class: 'sg sm charts-btn', type: 'button', title: 'Show or fold the charts above the list. Folding them keeps your saved layout.', onclick: () => { n.setCharts(!n.prefs.charts); render(); } });
  const item = (label: string, title: string, onclick: () => void) => h('button', { class: 'sg sm', type: 'button', title, onclick }, label);
  const n = createNav({
    view: () => S.view,
    go: (v) => goView(v),
    redraw: () => { if (drawn) render(); },
    subs: {
      ...Object.fromEntries(VIEWS.map(([k, t, tip]): [string, [string, string]] => [k, [t, tip]])),
      ...Object.fromEntries(INTEL_VIEWS.map(([k, t, tip]): [string, [string, string]] => [k, [t, tip]])),
      opportunities: ['Search roles', 'Search open roles by title across every employer. No key needed.'],
      matches: ['✦ Matches', 'Roles that fit your profile, with why: free filters, and Claude scores with your API key'],
    },
    label: (area) => {
      if (area === 'watchlist') return intel?.watchlist.count() || null;
      if (area === 'applications') { const due = dueNow([tracker.data, tracker.revision, localDay()], () => workspace(tracker.data).due.length); return due ? `${due} due` : null; }
      return null;
    },
    tools: (area) => {
      if (area === 'discover') {
        // With every chart removed from the layout there is nothing to fold (#204).
        if (!layout!.hasTop()) return null;
        chartsBtn.textContent = `${n.prefs.charts ? '▾' : '▸'} Charts`;
        chartsBtn.setAttribute('aria-expanded', String(!!n.prefs.charts));
        return chartsBtn;
      }
      if (area === 'applications') return [docs.button, stats!.button, focus!.button];
      if (area === 'career') return docs.button;
      if (area === 'opportunities') return researchBtn;
      return ai?.data.status === 'running' ? ai.bar : null;
    },
    notify: [chatBtn, askBtn, helpMode.button, newJobs!.button],
    menu: [
      item('⚙ Preferences', 'Your skills and stack, your level, the roles you want and where you can be hired. No key needed.', () => prefs.open()),
      item('✦ AI (optional)', 'Optional: add your own Claude, OpenAI, Gemini, OpenRouter or Ollama key so it reads postings for where they can be done from and scores them against you. Also what it cost.', () => ai!.openSettings()),
      item('⇅ Your data', 'Export everything to one file, import it again, or erase everything. All of it is kept in this browser only.', () => ai!.openData()),
      item('🍼 Baby mode', `Control Borderless by voice when your hands are full: say “open job 3”, “open company 2” or the name on a button. Works with any dictation app. ${BABY_SHORTCUT} turns it on and off.`, () => babyMode()),
      item('☕ Take a break', 'Articles by the employers here, and seven small games. Best scores stay in this browser.', () => arcade.open()),
      item('▤ Analytics', 'How you use Borderless, what you look at, your applications and prep time. Kept in this browser only.', () => stats!.open()),
      themes!.button, layout!.button,
      setup!.helpButton,
      issueForm.menuItem, issueForm.keysItem,
      ownerSlot, owner!.button,
    ],
  });
  return n;
}
/** After a breakpoint crossing: the same rows in view and the same thing focused (#149). */
function restoreView() {
  const s = handoff;
  handoff = null;
  if (!s) return;
  if (s.anchor) {
    const i = filtered().findIndex((c) => c.id === s.anchor);
    if (i >= S.lim) { S.lim = Math.ceil((i + 1) / 60) * 60; render(); }
    mainEl.querySelector(`[data-co="${CSS.escape(s.anchor)}"]`)?.scrollIntoView({ block: 'start' });
  }
  const f = s.focus ?? '';
  const el: HTMLElement | null = f === 'search' ? document.querySelector<HTMLElement>('header .search') : f.startsWith('co:') ? mainEl.querySelector(`[data-co="${CSS.escape(f.slice(3))}"]:is(button), [data-co="${CSS.escape(f.slice(3))}"] [data-co-open]`)
    : f.startsWith('area:') ? nav!.el.querySelector(`[data-area="${CSS.escape(f.slice(5))}"]`) : null;
  el?.focus({ preventScroll: true });
}

/** Adds what a search or a letter cost to this month's AI spend (✦ Settings → Spend). */
const addSpend = (usdAmount: number) => ai?.addSpend(usdAmount);

const motive = motivationLine();

// Research (#95): job boards searched through their MCP servers with your own Claude key. Open to
// everyone (#282). The signed-in owner's runs go through the server, with every provider; a
// visitor's stay in their browser, with the providers whose terms allow it (research/local.ts).
const ownerSlot = h('span', { class: 'owner-slot' });
let researchLoading: Promise<unknown> | null = null, researchError = '';
/** Opens Research, loading it first if it is not there yet (#254). */
async function openResearch() {
  await loadResearch();
  if (research) research.open();
  else toast(`The job board search could not load: ${researchError || 'try again'}`, { ms: 6000 });
}
const researchBtn = h('button', { class: 'sg sm research-open', type: 'button', title: 'Claude searches other job boards, like Himalayas and Jobicy, with your own Claude key. What it finds is listed here in Opportunities. Look around without a key.', onclick: () => openResearch() }, '🔎 More job boards');
function dropResearch() { if (research) { research.stop(); research.dialog.remove(); research = null; ownerSlot.replaceChildren(); } }
async function loadResearch() {
  if (!newJobs) return;
  if (researchLoading) await researchLoading;
  const visitor = !owner?.signedIn;
  if (research && research.visitor !== visitor) dropResearch(); // signed in or out since
  if (research) return;
  researchLoading = import('./research/research.ts').then(({ createResearch }) => {
    researchError = '';
    research = createResearch({ visitor, getKey: () => ai!.claudeKey, profile: () => ai!.profile, newJobs, onSpend: addSpend, onFound: () => render(), showFound: () => { if (mobile) mobile.go('opportunities'); else goView('opportunities'); }, openKey: () => ai!.openSettings('claude'), onCompanies: () => setTimeout(() => reloadPulse().catch(() => {}), 1500) } as Parameters<typeof createResearch>[0]); // newJobs is there: checked above
    if (!visitor) ownerSlot.replaceChildren(research.button);
    mountDialog(research.dialog);
    return research.init();
  }).catch((err) => {
    // Said out loud (#254): a tool that quietly fails to load looks as if it had been removed.
    if (research) { console.error('Research:', err); return; }
    researchError = err?.message || String(err);
    if (!visitor) ownerSlot.replaceChildren(h('button', { class: 'sg sm', type: 'button', title: researchError, onclick: () => openResearch() }, '🔎 More job boards did not load · Retry'));
  }).finally(() => { researchLoading = null; });
  return researchLoading;
}
/** At start and when you sign in or out: loads Research for the owner, or for a visitor who set it to run by itself. */
async function ownerTools() {
  if (owner?.signedIn) return loadResearch();
  if (research && !research.visitor) dropResearch();
  if ((await store.get('kv', 'research').catch(() => null))?.on) return loadResearch();
}
/**
 * The mobile layout: same data, filters, watchlist, Claude layer and owner tools, in the same
 * six areas (#149); no tour, globe, layout editing or themes.
 */
async function startPhone(app: HTMLElement) {
  document.documentElement.classList.add('mb');
  tracker.onChange(() => { mobile?.tracked(); });
  const openCompany = (id: string) => mobile?.open(id);
  owner = createOwner({ companyName, selectCompany: openCompany, reloadPulse, uploadLabels: () => ai!.uploadLabels(), onChange: () => { render(); ownerTools(); }, openResearch: () => openResearch() });
  ai = createAI({ closeness, companyName, selectCompany: openCompany, onChange: () => render(), owner, tracker, openPrefs: (o) => prefs.open(o), openWork: (job) => work.open(job), sharedHiring });
  ai.setPageHashLookup((id) => companyOf(id)?.page?.hash);
  await inTime(startIntel(() => mobile?.update()));
  setup = createSetup({ companies: () => C, profile: () => ai!.profile, updateProfile: (p) => ai!.updateProfile(p), mine, save, set: (patch) => { Object.assign(S, patch); render(); }, select: openCompany, openPrefs: (o) => prefs.open(o), openChat: () => chat.enter() });
  searches.menu.className = 'chip sm searches-btn'; // styled by mobile.css inside the phone shell
  // Opportunities, Applications, Stats, Focus and New jobs are the desktop's own modules (#149).
  opps = createOpportunities({
    closeness, choose: () => chooser.open(),
    ai, tracker, mine, save, companies: () => C, allowed: () => filtered(), companyName, outside: () => newJobs?.found() ?? [], outsideRow: (p) => newJobs!.row(p), openResearch: () => openResearch(), getCat: () => S.fCat, setCat: (k) => { S.fCat = k; mobile?.update(); }, getAge: () => S.fAge, setAge: (k) => { S.fAge = k; mobile?.update(); },
    openCompany: (id) => openCompany(id), openPosting: (id) => ai!.openPosting(id), onTracked: () => {},
  });
  focus = createFocus({ tracker, motive, busy: underWay, editing: atResume, hint: () => nudge?.el() ?? null });
  const goals = goalsOf(focus);
  apps = createApplications({ tracker, companyName, selectCompany: openCompany, openPosting: (id) => ai!.openPosting(id), openView: () => { mobile?.go('applications'); return !!mobile; }, docs, openWork: (job) => work.open(job), openPrep: (job) => prep.open(job), openCover: (job) => cover.open(job), goals, companies: () => C, publishCompany: () => (owner?.signedIn ? owner.addCompany : null), postingOf: pastedPosting, ai: { getKey: claudeKey, addSpend: (usd) => addSpend(usd), openKey: () => ai!.openSettings('key') }, quick: quickApply });
  stats = createStats({ tracker, companyName, selectCompany: openCompany, companyOf });
  focus.onChange(goals.draw);
  newJobs = createNewJobs({
    busy: () => build?.stale || chat.isOpen || modeOn() || [...document.querySelectorAll('dialog[open]')].some((d) => d !== newJobs!.dialog),
    typing, companyName, selectCompany: openCompany, isWatched: (id) => !!mine.watch[id],
    openPosting: (id) => ai!.openPosting(id), tracker, profile: () => ai?.profile, labelOf: (id) => ai?.labelOf(id) ?? null, updateProfile: (p) => ai!.updateProfile(p), onChange: () => mobile?.update(),
  });
  // The phone list asks for filtered() whenever a filter changes: the moment to note them for a reload.
  mobile = await (await phoneCode)!.startMobile({
    intel, sharedHiring, app, pulse: () => P, nothing, companies: () => C, S, FILTERS, filtered: () => { searches.track(); return filtered(); }, searches, prefs, mine, save, details, detailFailed: (id) => detailFailed.has(id), loadDetail, ai, owner, tracker,
    setApplied: (job, on) => tracker.setApplied(job, on), isHidden: (job) => tracker.isHidden(job), unhide: (job) => tracker.setHidden(job, false),
    opps, apps, stats, focus, newJobs, help: () => setup!.openHelp(), openChat: () => chat.enter(), explain: () => helpMode.toggle(), babyMode: () => babyMode(), newIssue: () => issueForm.open(), handoff,
    openResearch: () => openResearch(), ahead: () => ahead.view(), docs, effort, effortWait,
    // A company or an area opened from Chat's dialogs is shown on the page behind it.
    onNavigate: () => chat.leave(),
  });
  handoff = null;
  askBtn.className = 'sg ask-float';
  floats.prepend(askBtn);
  app.append(notices(apps.banner, focus.banner));
  mountDialog(ai.dialog, ai.postingDialog, owner.dialog, apps.dialog, stats.dialog, focus.dialog, newJobs.dialog, ...personalDialogs());
  drawn = true;
  markDrawn();
  startBaby();
  if (beginsInChat) chat.enter({ push: false });
  apps.init().catch(() => {});
  focus.init().then(startNudge).catch((err) => { if (!store.isReset(err)) console.warn('Suggestions:', err); });
  await owner.init().catch(() => {});
  render();
  startAI();
  searches.load().catch(() => {});
  void effort.load();
  setTimeout(async () => { await offerSetup(); await newJobs!.init().catch(() => {}); ownerTools(); }, 400);
}

function footer() {
  return h('footer', { class: 'appfoot' },
    h('span', { class: 'pr' }, h('span', null, 'Free'), h('span', null, 'No AI required'), h('span', null, 'No tracking'), h('span', null, 'Open source')),
    h('nav', { 'aria-label': 'Site' },
      h('button', { class: 'lk', type: 'button', onclick: () => setup!.openHelp() }, 'Help'),
      h('a', { href: '/features' }, 'Features'),
      h('a', { href: '/about' }, 'About'),
      h('a', { href: '/privacy' }, 'Privacy'),
      h('a', { href: '/terms' }, 'Terms'),
      h('a', { href: 'https://github.com/ba5eem/borderless', target: '_blank', rel: 'noopener noreferrer' }, 'Source')),
    motive,
    h('span', { class: 'by' }, 'Built by ', h('a', { href: 'https://cyclebyte.dev', target: '_blank', rel: 'noopener' }, 'Cyclebyte')),
    h('a', { class: 'ver', href: '/changelog', title: `Borderless v${VERSION}, released ${RELEASED}. See what is new.` }, `v${VERSION}`));
}
start();
