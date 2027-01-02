// Borderless Pulse on phones and small tablets (≤ 820px): the six areas of the desktop (nav.ts,
// #147, #149) as tabs (Discover, Watchlist, Opportunities, Applications, Career, Intelligence) and a
// full-screen company profile. Discover opens on the employer list, the charts folded above it. It is a different layout over the same state
// as the desktop page: app.ts hands over its companies, filters, watchlist and details, and the
// Claude layer (ai-ui.ts) and owner tools (admin.ts) are the same objects the desktop uses.
// The shell lives in a shadow root so mobile.css and app.css never touch each other; the colours of the
// theme are variables on <html>, which do reach into it (#528).

import { companyChoices, hiddenList } from './avoid.ts';
import { h, safeUrl, host, fmtDay, num } from './dom.ts';
import { VERSION, RELEASED } from './version.js';
import { usLine, ABROAD_LABEL } from './uscitizen.ts';
import { startupEl, startupLine, STARTUP_LABEL } from './startup.ts';
import { summaryControl } from './summary.ts';
import { eligibility, textLabel } from './filters.ts';
import { activityKey, foldSection, newsKey, profileKey, rolesTitle } from './fold.ts';
import { projectBlock, projectBrief, projectKey } from './project.ts';
import { FOR_ME_LABEL, listedShows, panelWhere, whereTally, whereControl, whereNote } from './where.ts';
import { AGE_NAME, AGES, ageShows, daysOld } from './age.ts';
import { ageSelect, isRemoteRole, applyControl, jobFrom, quickApplyBtn } from './jobui.ts';
import { CATEGORIES, categoriesOf } from './categories.ts';
import { postedLabel, PLATFORM as JOB_SYSTEMS, customizeResume, customizeTip } from './jobui.ts';
import { AREAS, LEGACY_TABS, loadPrefs, keepView, viewFor, areaOf } from './nav.ts';
import { durText } from './tracker.ts';
import { openReport, reportsAllowed } from './report.ts';
import { createLanding } from './landing.ts';
import { hiringKey, whenTheyHire } from './season.ts';
import { prepareBlock } from './prepare.ts';
import { citizenOf, countryLabel } from './seeker.ts';
import { activeEl, holdFocus, keepFocus, putChildren } from './keepfocus.ts';
import { hiringShows, SORTS as LIST_SORTS } from './listing.ts';
import { EFFORT_FILTERS, EFFORT_SORTS, filtersOn, METRICS } from './effort.ts';
import type { EffortSelect } from './effort.ts';
import type { EffortUI } from './effort-ui.ts';
import type { Kid } from './dom.ts';
import type { createOwner } from './admin.ts';
import type { AI, BackTo } from './ai-ui.ts';
import type { Intel, IntelView } from './intel.ts';
import type { Area, Handoff } from './nav.ts';
import type { Tracker } from './tracker.ts';
import { currentId } from './merged.ts';
import type { AppState, Company, Details, DetailPosting, Eligible, Filters, Fit, Job, JobFacts, Mine, OpenRole, PlacedJob, Profile, Pulse, WorldwideLabel } from './types.ts';

/** What app.ts hands over: its data and state, and the desktop's own modules. */
export interface MobileContext {
  app: HTMLElement;
  pulse: () => Pulse;
  companies: () => Company[];
  /** Why none of its roles would be listed for you (#410), or null. */
  nothing: (c: Company) => string | null;
  S: AppState;
  FILTERS: Filters;
  filtered: () => Company[];
  mine: Mine;
  save: (opts?: { now?: boolean }) => void;
  details: Details;
  detailFailed?: (id: string) => boolean;
  loadDetail: (id: string, opts?: { retry?: boolean; idle?: boolean }) => Promise<void>;
  ai: AI;
  owner: ReturnType<typeof createOwner>;
  tracker: Tracker;
  setApplied: (job: Job, on: boolean) => void;
  isHidden?: (job: Job & { companies?: string[] | null }) => boolean;
  unhide: (job: Job) => void;
  intel?: Intel | null;
  /** The note that you met this hiring system at another employer before (#330). */
  sharedHiring?: (company: string) => HTMLElement | null;
  searches?: { menu: HTMLElement; track(): void } | null;
  prefs?: { open: (opts?: { back?: BackTo }) => unknown } | null;
  opps?: { view: () => HTMLElement } | null;
  apps?: { render: () => void; el: HTMLElement } | null;
  stats?: { open: () => unknown } | null;
  docs?: { open: () => unknown } | null;
  focus?: { button: HTMLElement } | null;
  newJobs?: { button: HTMLElement } | null;
  help?: () => void;
  /** The simple way to use the page (#418). */
  openChat?: () => void;
  explain?: () => void;
  babyMode?: () => void;
  newIssue?: () => void;
  openResearch?: () => void;
  ahead?: () => Kid;
  handoff?: Handoff | null;
  /** Something outside the phone's own pages opened one of them: what covers it steps aside (#559). */
  onNavigate?: () => void;
  /** What applying asks of you (#501). */
  effort: EffortUI;
  effortWait: () => HTMLElement | null;
}
export type Mobile = Awaited<ReturnType<typeof startMobile>>;

/** Where a role can be done from: the label, and whether that is worldwide, where you are, open to you. */
interface Elig { l: WorldwideLabel; ww: Eligible; here: Eligible; you: Eligible }
/** What is worked out once for a role and kept on it. */
interface Cached { _tl?: WorldwideLabel; _e?: { l: WorldwideLabel; pf: Profile; v: Elig }; _cats?: number[] }
type Candidate = OpenRole & Cached & { url?: string | null; cats?: string[] };
/** A role in the profile: from the company's detail, or the open list until that is loaded. */
type ProfileRole = PlacedJob & Cached & Pick<DetailPosting, 'id' | 'title' | 'state'> & Partial<Pick<DetailPosting, 'url' | 'cats' | 'posted' | 'postedApprox' | 'postedSource' | 'firstSeen' | 'closedOn'>> & { facts?: JobFacts | null };
interface Row { p: Candidate; e: Elig; fit: Fit | null | undefined }
/** A tab's page; cleanup() runs when it is replaced. */
type View = HTMLElement & { cleanup?: () => void; /** Draws only what a search changes (#529). */ found?: () => void };

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SIZES = ['1-10', '11-50', '51-250', '251-1000', '1001-5000', '5001-10000', '10000+', 'unknown'];
const STATUS: Record<string, { label: string; tiny: string; sk: string }> = {
  source_verified_worldwide: { label: 'Source-verified worldwide', tiny: 'Sourced', sk: 'ok' },
  requires_verification: { label: 'Requires verification', tiny: 'Unproven', sk: 'req' },
  likely_region_restricted: { label: 'Likely region-restricted', tiny: 'Regional', sk: 'reg' },
};
const REMOTE: Record<string, string> = { fully_remote: 'Fully remote', remote_first: 'Remote-first', remote_friendly: 'Remote-friendly', hybrid: 'Hybrid' };
const REMOTE_FILTER = [['all', 'Any remote model'], ['remote', 'Fully remote or remote-first'], ['remote_friendly', 'Remote-friendly'], ['unknown', 'Model not stated']];
const SORTS = LIST_SORTS.map(([k, t]) => [k, t[0].toUpperCase() + t.slice(1)]);
const FLAGS: Record<string, string> = {
  worldwide_evidence_older_than_2024: 'Worldwide evidence is older than 2024; policy may have changed',
  worldwide_region_but_source_policy_is_hybrid_review_needed: 'Source says “worldwide” but policy “hybrid”: contradictory',
  worldwide_region_but_source_policy_is_remote_friendly_review_needed: '“Worldwide” but only remote-friendly; worldwide roles may be the exception',
  large_enterprise_remote_roles_often_country_specific: 'Large enterprise; remote roles are usually tied to a country',
  company_size_unknown: 'Company size is unknown in the source list',
  jobs_url_is_homepage_no_careers_page_found: 'Jobs URL is the homepage; no careers page found',
  no_direct_careers_page_jobs_url_is_third_party_platform: 'No direct careers page; jobs URL is a third-party platform',
  merged_duplicate_rows: 'Merged from duplicate rows in the source list',
  website_uses_http: 'Website uses a legacy http:// URL',
};
const PLATFORM: Record<string, string> = { greenhouse: 'Greenhouse', lever: 'Lever', ashby: 'Ashby', workable: 'Workable', recruitee: 'Recruitee', smartrecruiters: 'SmartRecruiters', breezy: 'Breezy', teamtailor: 'Teamtailor', workday: 'Workday', rippling: 'Rippling', bamboohr: 'BambooHR', pinpoint: 'Pinpoint', gem: 'Gem', homerun: 'Homerun' };
const CAT_LABEL: Record<string, string> = Object.fromEntries(CATEGORIES.map((c) => [c.key, c.label]));
const TABS = AREAS.map(([k, t]): [Area, string] => [k, t]);
const TAB_ICON: Record<Area, IconName> = { discover: 'matrix', watchlist: 'star', opportunities: 'matches', applications: 'apps', career: 'person', intelligence: 'pulse' };
const bucket = (n: number) => (n <= 0 ? 0 : n === 1 ? 1 : n === 2 ? 2 : n <= 4 ? 3 : n <= 8 ? 4 : n <= 16 ? 5 : n <= 32 ? 6 : n <= 64 ? 7 : 8);
const put = (el: Element, ...kids: Kid[]) => putChildren(el, (kids as unknown[]).flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false) as (Node | string)[]);
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const monLabel = (ym: string) => `${MON[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;

// ---------- line icons (one 24px grid, 1.5 stroke) ----------
const ICON = {
  pulse: 'M3 12h4l2.5-6 4 12 2.5-6H21',
  person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5c.6-4 3.6-6 7.5-6s6.9 2 7.5 6',
  matrix: 'M4 4h16v16H4zM4 9.33h16M4 14.66h16M9.33 4v16M14.66 4v16',
  matches: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 12h.01',
  star: 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 13.5l1.6 1.2-2 3.4-1.9-.8a7.5 7.5 0 0 1-2 1.2L14.8 21h-4l-.3-2.5a7.5 7.5 0 0 1-2-1.2l-1.9.8-2-3.4 1.6-1.2a7.6 7.6 0 0 1 0-2.4L4.6 9.9l2-3.4 1.9.8a7.5 7.5 0 0 1 2-1.2L10.8 3h4l.3 2.5a7.5 7.5 0 0 1 2 1.2l1.9-.8 2 3.4-1.6 1.2a7.6 7.6 0 0 1 0 2.4z',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5L20 20',
  filter: 'M4 6h16M7 12h10M10 18h4',
  back: 'M15 5l-7 7 7 7',
  chev: 'M9 5l7 7-7 7',
  ext: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  check: 'M5 12.5l4.5 4.5L19 7',
  eye: 'M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  hide: 'M4 4l16 16M10 5.6A9.7 9.7 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.6 3.4M6.6 6.6A17 17 0 0 0 2.5 12s3.5 6.5 9.5 6.5c1.6 0 3-.4 4.3-1.1',
  doc: 'M7 3h7l4 4v14H7zM14 3v4h4M9.5 12h6M9.5 15.5h6',
  warn: 'M12 4l9 16H3zM12 10v4M12 17h.01',
  close: 'M6 6l12 12M18 6L6 18',
  apps: 'M4 8h16v11H4zM9 8V5h6v3M4 13h16',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01',
};
type IconName = keyof typeof ICON;
const svgNS = 'http://www.w3.org/2000/svg';
function icon(name: IconName, filled = false) {
  const s = document.createElementNS(svgNS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'i'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(svgNS, 'path'); p.setAttribute('d', ICON[name]);
  if (filled) p.setAttribute('fill', 'currentColor');
  s.append(p);
  return s;
}

/**
 * Starts the mobile layout in `app`. ctx comes from app.ts:
 * pulse(), companies(), S and FILTERS (the shared filter state), filtered(), mine, save(),
 * details, loadDetail(id), ai, owner, setApplied(job, on), isHidden(job) and unhide(job) (roles you
 * reported or hid on the desktop, tracker.ts). Returns { update, onDetail, open }.
 */
export async function startMobile(ctx: MobileContext) {
  const { S, FILTERS, mine, save, details, loadDetail, ai, owner } = ctx;
  // Applied marks go through the shared tracker (tracker.ts), so Stats and the desktop see them.
  const markApplied = (job: Job, on: boolean) => { ctx.setApplied(job, on); };
  const P = () => ctx.pulse();
  const companies = () => ctx.companies();
  const profile = () => ai.profile;

  // Mobile-only view state; the filters themselves are ctx.S, shared with the desktop. The view
  // inside Opportunities and Intelligence is the one remembered for the desktop areas too.
  const prefs = loadPrefs();
  // Start page (#181): learn the tab opened first, offer to open there.
  const landing = createLanding({ kind: 'phone', label: (k: string) => TABS.find(([t]) => t === k)?.[1] ?? k, valid: (k: string) => TABS.some(([t]) => t === k) });
  const U: { tab: Area; filtersOpen: boolean; lim: number; charts: boolean; opp: string; intel: string; ahead?: boolean; askOpen?: boolean } = { tab: 'discover', filtersOpen: false, lim: 80, charts: false, opp: viewFor('opportunities', prefs), intel: viewFor('intelligence', prefs) };
  const pick = (view: string) => { U[areaOf(view) === 'opportunities' ? 'opp' : 'intel'] = view; prefs.pick[areaOf(view)] = view; keepView(areaOf(view), view); update(); };
  const M = { sort: 'best', age: 'all', scored: false, newOnly: false, hideApplied: false, showHidden: false, lim: 40 };
  const ownWhere = panelWhere(); // the Where choice made on a company's page (#510)
  const PS = { roleCat: 'all', age: null as string | null, lim: 25, showClosed: false, showReported: false };
  const isHidden = (job: Job & { companies?: string[] | null }) => !!ctx.isHidden?.(job);
  const activeFilters = () => (Object.keys(FILTERS) as (keyof Filters)[]).filter((k) => k !== 'sort' && S[k] !== FILTERS[k]);
  const clearFilters = () => { Object.assign(S, FILTERS, { sort: S.sort }); U.lim = 80; update(); };

  // ---------- lookups, cached by the identity of what they read ----------
  let idx: { C: Company[] | null; byId: Map<string, Company> } = { C: null, byId: new Map() };
  const byId = () => { const C = companies(); if (idx.C !== C) idx = { C, byId: new Map(C.map((c) => [c.id, c])) }; return idx.byId; };
  let memo: { key: string; C: Company[] | null; list: Company[] } = { key: '', C: null, list: [] };
  function list() {
    const key = JSON.stringify([S.q, S.fStatus, S.fCat, S.fTech, S.fSize, S.fRemote, S.fAts, S.fWatch, S.fHiring, S.fListed, S.fAbroad, S.fStartup, S.fDirect, EFFORT_FILTERS.map(([k]) => S[k]), filtersOn(S).length || EFFORT_SORTS[S.sort] ? ctx.effort.version() : 0, S.sort, S.fWatch ? Object.keys(mine.watch) : 0, Object.keys(ctx.tracker.data.away ?? {})]);
    // Which are grey follows your Where choice and the roles loaded since, so that list is made anew; the same companies stay the same list (#421).
    if (S.fListed) {
      const now = ctx.filtered();
      if (now.length !== memo.list.length || now.some((c, i) => c !== memo.list[i])) memo = { key, C: companies(), list: now };
    } else if (memo.key !== key || memo.C !== companies()) memo = { key, C: companies(), list: ctx.filtered() };
    return memo.list;
  }
  let cmemo: { L: Company[] | null; cand: OpenRole[] | null; out: Candidate[] } = { L: null, cand: null, out: [] };
  /** Roles that pass your title filters (ai-ui.ts), at the companies the filters show. */
  function candidates(L: Company[]) {
    const cand = ai.data.candidates;
    if (!ai.data.open) return null;
    if (cmemo.L !== L || cmemo.cand !== cand) {
      const ok = new Set(L.map((c) => c.id));
      cmemo = { L, cand, out: cand.filter((p) => p.companies.some((id) => ok.has(id))) };
    }
    return cmemo.out;
  }
  const postsOf = (id: string) => (ai.data.open ?? []).filter((p) => p.companies.includes(id));

  // ---------- where a role can be done from ----------
  // A Claude or owner label when there is one; otherwise only what the location text says,
  // shown dashed and never counted as checked.
  function eligOf(p: PlacedJob & Cached & { id: number }): Elig {
    const real = ai.labelOf(p.id);
    const l = real ?? (p._tl ??= textLabel(p));
    const pf = profile();
    if (p._e && p._e.l === l && p._e.pf === pf) return p._e.v;
    const v = { l, ww: eligibility(l, null, p) === 'yes' ? 'yes' : l.scope === 'unclear' && !p.limit ? 'maybe' : 'no', here: eligibility(l, { ...pf, where: { ...pf.where, us: false } }, p), you: eligibility(l, pf, p) } as Elig; // null only without a label
    p._e = { l, pf, v };
    return v;
  }

  // ---------- shared pieces ----------
  const statusCls = (c: Company) => `k-${c.conf} s-${STATUS[c.status!]?.sk ?? 'req'}`;
  const glyph = (c: Company) => h('span', { class: 'cg ' + statusCls(c), title: STATUS[c.status!]?.label });
  const track = (pct: number, cls = '') => h('span', { class: 'track ' + cls }, h('span', { style: { width: pct + '%' } }));
  const tagReal = () => h('span', { class: 'tag real', title: 'Counted from the companies’ own job boards, read every hour' }, 'Real');
  const tagSeed = () => h('span', { class: 'tag part', title: 'Not yet checked by hand' }, 'Unverified');
  const tagUnk = (t = 'Unknown') => h('span', { class: 'tag unk' }, t);
  const pips = (on: number, n: number) => h('span', { class: 'pips' }, Array.from({ length: n }, (_, i) => h('i', { class: i < on ? 'on' : '' })));
  // data-sec names the chart for the explain mode (helpmode.ts), as in the desktop page.
  const SEC_KEY = [['Hiring · 12', 'demand'], ['Watchlist · open', 'watch'], ['Daily changes', 'days'], ['Worldwide hiring evidence', 'evidence'], ['Company profile', 'profile'],
    ['Recent activity', 'activity'], ['Open roles by department', 'dept'], ['Open roles', 'roles'], ['Is it worth', 'effort'], ['A project to', 'project'], ['Private note', 'note'], ['Research evidence', 'evidence'], ['News and', 'news'], ['When they hire', 'prepare']];
  const sec = (label: string, right: Kid, ...kids: Kid[]) => h('section', { class: 'sec', 'data-sec': SEC_KEY.find(([t]) => label.startsWith(t))?.[1] ?? null }, h('div', { class: 'sh' }, h('h2', { class: 'lbl' }, label), right ? h('div', { class: 'r' }, right) : null), ...kids);
  const trackMonth = () => (P().trackingSince ? P().trackingSince!.slice(0, 7) : P().months.at(-1)!);
  const coName = (p: { companies: string[] }) => p.companies.map((id) => byId().get(id)?.name ?? id).join(' / ');
  const loadingNote = () => (ai.data.error
    ? h('p', { class: 'hint' }, ai.data.error, ' ', h('button', { class: 'lk', type: 'button', onclick: () => ai.refresh() }, 'Retry'))
    : h('p', { class: 'hint' }, 'Loading open roles…'));

  function toggleWatch(id: string) { if (mine.watch[id]) delete mine.watch[id]; else mine.watch[id] = true; save({ now: true }); }
  function toggle(dict: Record<string, boolean>, id: string | number) { if (dict[id]) delete dict[id]; else dict[id] = true; save({ now: true }); }

  /** How long the search box rests before the list is drawn (#529). What is typed counts at once. */
  const TYPING_MS = 150;
  let typed: ReturnType<typeof setTimeout> | undefined;
  /** Search, collapsible filters and the status chips: the same state on every tab. */
  function filterBlock() {
    const C = companies();
    const wrap = h('div');
    const input = h('input', { type: 'search', 'aria-label': 'Search companies', placeholder: `Search ${C.length} companies`, value: S.q, enterkeyhint: 'search',
      oninput: (e: Event & { target: HTMLInputElement }) => { S.q = e.target.value; U.lim = 80; ctx.searches?.track(); clearTimeout(typed); typed = setTimeout(drawSearch, TYPING_MS); },
      onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' && !e.isComposing && typed) drawSearch(); } });
    const fbtn = h('button', { class: 'fbtn', type: 'button', 'aria-expanded': String(U.filtersOpen), 'aria-controls': 'fp', onclick: () => { U.filtersOpen = !U.filtersOpen; draw(); } });
    const panel = h('div', { class: 'fpanel' + (U.filtersOpen ? ' open' : ''), id: 'fp' }, h('div'));
    const chipRow = h('div', { class: 'chips', role: 'group', 'aria-label': 'Worldwide evidence' });
    const sel = (label: string, key: 'fCat' | 'fTech' | 'fSize' | 'fRemote' | 'fAts' | EffortSelect, opts: string[][]) => h('label', null, h('span', null, label), h('select', { class: 'se', onchange: (e: Event & { target: HTMLSelectElement }) => { S[key] = e.target.value; U.lim = 80; update(); } },
      opts.map(([v, t]) => h('option', { value: v, selected: S[key] === v }, t))));
    const techCount: Record<string, number> = {}; C.forEach((c) => c.tech.forEach((t) => { techCount[t] = (techCount[t] || 0) + 1; }));
    const catCount: Record<string, number> = {}; C.forEach((c) => Object.keys(c.cats ?? {}).forEach((k) => { catCount[k] = (catCount[k] || 0) + 1; }));
    const atsCount: Record<string, number> = {}; C.forEach((c) => (c.ats ?? []).forEach((k) => { atsCount[k] = (atsCount[k] || 0) + 1; }));
    const tog = (key: 'fHiring' | 'fListed' | 'fAbroad' | 'fStartup' | 'fWatch' | 'fDirect', label: string) => h('button', { class: 'chip sm', type: 'button', 'aria-pressed': String(S[key]), onclick: () => { S[key] = !S[key]; U.lim = 80; update(); } }, label);
    function draw() {
      const act = activeFilters().filter((k) => k !== 'q' && k !== 'fStatus');
      fbtn.setAttribute('aria-expanded', String(U.filtersOpen));
      put(fbtn, icon('filter'), 'Filters', act.length ? h('span', { class: 'm' }, act.length) : null);
      panel.classList.toggle('open', U.filtersOpen);
      panel.inert = !U.filtersOpen; // folded, it is still there for the keyboard (#474)
      (panel.firstChild as HTMLElement).replaceChildren(
        h('div', { class: 'fgrid' },
          sel('Role type', 'fCat', [['all', 'Any role type'], ...CATEGORIES.filter((c) => catCount[c.key]).map((c) => [c.key, `${c.label} · ${catCount[c.key]}`])]),
          sel(AGE_NAME, 'fAge', AGES),
          sel('Stack', 'fTech', [['all', 'Any stack'], ...Object.keys(techCount).sort((a, b) => techCount[b] - techCount[a]).slice(0, 16).map((t) => [t, t])]),
          sel('Company size', 'fSize', [['all', 'Any size'], ...SIZES.map((s) => [s, s])]),
          sel('Remote model', 'fRemote', REMOTE_FILTER),
          // The job system filter set on the desktop comes along when you rotate (#149).
          sel('Job system', 'fAts', [['all', 'Any job system'], ...Object.keys(atsCount).sort((a, b) => atsCount[b] - atsCount[a]).map((k) => [k, `${(JOB_SYSTEMS as Record<string, string>)[k] ?? k} · ${atsCount[k]}`]), ['none', 'Careers page only']])),
        h('details', { class: 'fmore', open: U.askOpen || filtersOn(S).some((k) => k !== 'fAge'), ontoggle: (e: Event & { currentTarget: HTMLDetailsElement }) => { U.askOpen = e.currentTarget.open; } },
          h('summary', null, 'Has a role with: difficulty, time, match…'),
          h('div', { class: 'fgrid' }, EFFORT_FILTERS.filter(([key]) => key !== 'fAge').map(([key, name, opts]) => sel(name, key, opts)))),
        h('div', { class: 'frow' }, tog('fHiring', 'Hiring now'), tog('fListed', FOR_ME_LABEL), tog('fAbroad', ABROAD_LABEL), tog('fStartup', STARTUP_LABEL), tog('fDirect', 'Applies direct'), tog('fWatch', '★ Watchlist'),
          h('button', { class: 'clear', type: 'button', disabled: !activeFilters().length, onclick: clearFilters }, 'Clear all'), ctx.searches?.menu));
      const pool = C.filter((c) => hiringShows(c, S) && listedShows(ctx.nothing(c), S) && !ctx.tracker.data.away?.[c.id]);
      const n = (k: string) => pool.filter((c) => c.status === k).length;
      chipRow.replaceChildren(...([['all', 'All', pool.length], ...Object.entries(STATUS).map(([k, v]) => [k, v.tiny, n(k)])] as [string, string, number][]).map(([k, t, cnt]) =>
        h('button', { class: 'chip', type: 'button', 'aria-pressed': String(S.fStatus === k), title: STATUS[k]?.label ?? 'All companies', onclick: () => { S.fStatus = k; U.lim = 80; update(); } },
          k !== 'all' ? h('span', { class: 'cg ' + (STATUS[k] ? `s-${STATUS[k].sk}` : '') }) : null, t, h('span', { class: 'm' }, cnt))));
      if (input.value !== S.q) input.value = S.q;
    }
    draw();
    wrap.append(h('div', { class: 'srch' }, h('label', null, icon('search'), input), fbtn), panel, chipRow);
    return { el: wrap, draw };
  }

  /** "41 of 461 · Unproven · Hiring now" under a bar when filters narrow the list. */
  function filterNote() {
    const act = activeFilters();
    const grey = S.fListed ? 0 : list().filter(ctx.nothing).length;
    const hide = grey ? h('button', { type: 'button', onclick: () => { S.fListed = true; U.lim = 80; update(); } }, `Hide ${grey} with no role for you`) : null;
    const none = companies().filter((c) => !ctx.tracker.data.away?.[c.id]).length - list().length;
    // Always one line, so a filter never pushes the list down (#194).
    if (!act.length) return h('div', { class: 'fnote', role: 'status' }, h('span', { class: 'mut' }, `${list().length} companies with open roles`),
      none > 0 ? h('button', { type: 'button', onclick: () => { S.fHiring = false; U.lim = 80; update(); } }, `+ ${none} with none`) : null, hide);
    const name: Partial<Record<keyof Filters, string>> = { q: `“${S.q.trim()}”`, fStatus: STATUS[S.fStatus]?.tiny, fCat: CAT_LABEL[S.fCat], fTech: S.fTech, fSize: `${S.fSize} staff`, fRemote: REMOTE_FILTER.find(([k]) => k === S.fRemote)?.[1],
      fAts: S.fAts === 'none' ? 'Careers page only' : (JOB_SYSTEMS as Record<string, string>)[S.fAts] ?? S.fAts, fWatch: 'Watchlist', fHiring: 'also with nothing open', fListed: FOR_ME_LABEL, fAbroad: ABROAD_LABEL, fStartup: STARTUP_LABEL, fDirect: 'Applies direct',
      ...Object.fromEntries(EFFORT_FILTERS.map(([k, n, opts]) => [k, `${n}: ${opts.find(([v]) => v === S[k])?.[1] ?? S[k]}`])) };
    return h('div', { class: 'fnote', role: 'status' }, ctx.effortWait(), h('span', null, h('b', null, `${list().length} of ${companies().length}`), ' · ', act.map((k) => name[k]).filter(Boolean).join(' · ')), hide,
      h('button', { type: 'button', onclick: clearFilters }, 'Clear'));
  }

  // ---------- DISCOVER: the charts and overview, folded above the list ----------
  function overview(L: Company[]) {
    const C = companies(), p = P();
    const status = h('div', { class: 'fnote', style: { background: 'var(--bg)' } },
      h('span', { class: 'lbl sm', style: { color: 'var(--fg2)' } }, h('i', { class: 'live' }), 'Market overview'),
      h('span', { class: 'asof', title: p.lastScan ? `Last scan finished ${new Date(p.lastScan.finishedAt!).toLocaleString()}` : '' }, `${fmtDay(p.asOf).toUpperCase()} ${p.asOf.slice(0, 4)} · HOURLY`));

    // Radar: roles at the companies shown that pass your title filters.
    const cand = candidates(L);
    const openAt = sum(L.map((c) => c.open ?? 0));
    let radarBody: Kid[];
    if (!cand) radarBody = [h('div', { class: 'big' }, h('strong', null, '–'), h('span', null, 'roles')), loadingNote()];
    else {
      let yes = 0, maybe = 0, no = 0, checked = 0;
      for (const x of cand) { const e = eligOf(x).you; if (ai.labelOf(x.id)) checked++; if (e === 'yes') yes++; else if (e === 'maybe') maybe++; else no++; }
      const allChecked = checked === cand.length && cand.length > 0;
      const dashed = allChecked ? '' : ' txt';
      radarBody = [
        h('div', { class: 'big' }, h('strong', null, num(cand.length)), h('span', null, 'roles')),
        h('div', { class: 'sub' }, checked ? `Pass your title filters · ${num(checked)} location-checked by an AI` : 'Pass your title filters · location not yet checked by an AI'),
        h('div', { class: 'funnel' }, h('span', null, h('b', null, num(openAt)), ' open'), h('span', null, h('b', null, num(cand.length)), ' title match'),
          h('span', null, h('b', null, num(checked)), ' checked')),
        h('div', { class: 'elig', style: { marginTop: '10px' } },
          h('span', { class: 'eb yes' + dashed, title: 'Worldwide, or a country or region you are in' }, num(yes), h('small', null, 'open to you')),
          h('span', { class: 'eb maybe' + dashed, title: 'Location not stated, or US-only (you have US work rights)' }, num(maybe), h('small', null, 'verify')),
          h('span', { class: 'eb no' + dashed, title: 'Limited to somewhere else, or office/hybrid' }, num(no), h('small', null, 'elsewhere')))];
    }
    const radar = h('section', { class: 'sec' },
      h('div', { class: 'sh' }, h('h2', { class: 'lbl' }, 'Your opportunity radar'), h('button', { class: 'lk', type: 'button', onclick: () => openSettings() }, 'Title filters')),
      radarBody,
      h('div', { class: 'kpis' },
        h('button', { type: 'button', onclick: () => { U.charts = false; update(); } }, h('div', { class: 'k' }, 'Companies'), h('div', { class: 'v' }, L.length, L.length !== C.length ? h('small', null, `/${C.length}`) : null)),
        h('button', { type: 'button', onclick: () => { S.fStatus = 'source_verified_worldwide'; U.charts = false; update(); } }, h('div', { class: 'k' }, 'Sourced'), h('div', { class: 'v blue' }, L.filter((c) => c.status === 'source_verified_worldwide').length)),
        h('button', { type: 'button', onclick: () => go('watchlist') }, h('div', { class: 'k' }, 'Watching'), h('div', { class: 'v' }, Object.keys(mine.watch).length))));

    return h('div', { class: 'charts', id: 'mcharts' }, status, radar, demandSec(L), watchSec(), daysSec(L), keySec());
  }

  function demandSec(L: Company[]) {
    const p = P();
    const rows = S.dem === 'watch' ? companies().filter((c) => mine.watch[c.id]) : L;
    const agg = p.months.map(() => p.depts.map(() => 0));
    let boards = 0;
    rows.forEach((c) => { if (!c.months) return; boards++; c.months.forEach((m, i) => m.forEach((n, k) => { agg[i][k] += n; })); });
    const tot = agg.map(sum), max = Math.max(1, ...tot), tm = trackMonth();
    const seg = h('span', { class: 'chips', style: { margin: 0, padding: 0 } }, ([['shown', 'Shown'], ['watch', 'Watchlist']] as [AppState['dem'], string][]).map(([k, t]) =>
      h('button', { class: 'chip sm', type: 'button', 'aria-pressed': String(S.dem === k), onclick: () => { S.dem = k; update(); } }, t)));
    return sec('Hiring · 12 months', [seg, tagReal()],
      h('div', { class: 'dem', role: 'img', 'aria-label': `Roles posted per month: ${p.months.map((ym, i) => `${monLabel(ym)} ${tot[i]}`).join(', ')}` },
        p.months.map((ym, i) => h('div', { class: 'col' + (ym < tm ? ' partial' : '') + (ym === tm ? ' cur' : '') },
          h('span', { class: 't' }, tot[i] ? (tot[i] >= 1000 ? (tot[i] / 1000).toFixed(1) + 'k' : tot[i]) : ''),
          h('div', { class: 'stack', style: { height: Math.round(tot[i] / max * 86) + '%' } }, p.depts.map((d, k) => h('span', { class: d.key, style: { height: tot[i] ? (agg[i][k] / tot[i] * 100).toFixed(1) + '%' : '0' } })))))),
      h('div', { class: 'axis' }, p.months.map((ym) => h('span', { style: ym === tm ? { color: 'var(--gold)' } : null }, MON[+ym.slice(5, 7) - 1][0]))),
      h('div', { class: 'legend' }, p.depts.map((d) => h('span', null, h('span', { class: 'sw ' + d.key }), d.label))),
      h('p', { class: 'hint' }, `${boards} job boards. Faded months count only roles still open when tracking began (${p.trackingSince ? fmtDay(p.trackingSince) : 'first scan'}); gold marks tracking start.`));
  }

  function watchSec() {
    const rows = companies().filter((c) => mine.watch[c.id]).sort((a, b) => (b.open ?? -1) - (a.open ?? -1) || a.name.localeCompare(b.name)).slice(0, 6);
    const max = Math.max(1, ...rows.map((c) => c.open ?? 0));
    return sec('Watchlist · open roles', h('button', { class: 'lk', type: 'button', onclick: () => go('watchlist') }, 'View all', icon('chev')),
      rows.length ? rows.map((c) => h('button', { class: 'hb', type: 'button', onclick: () => openCompany(c.id) },
        h('span', { class: 'nm' }, glyph(c), h('span', null, c.name), startupEl(c)),
        track(c.open ? Math.max(2, c.open / max * 100) : 0, c.tracked === 'page' ? 'pg' : ''),
        h('span', { class: 'n m' + (c.open === null ? ' q' : '') }, c.open ?? '?'),
        h('span', { class: 'nw m' }, c.new7 ? '+' + c.new7 : ''))) : h('p', { class: 'hint' }, 'Star a company to follow it here.'));
  }

  function daysSec(L: Company[]) {
    const p = P();
    const D = p.days.map(() => [0, 0]);
    L.forEach((c) => c.daily && c.daily.forEach(([n, x], i) => { D[i][0] += n; D[i][1] += x; }));
    const max = Math.max(1, ...D.map(([n, x]) => Math.max(n, x)));
    const nw = sum(D.map((d) => d[0])), rm = sum(D.map((d) => d[1]));
    const fresh = p.trackingSince && p.trackingSince >= p.days.at(-2)!;
    return sec('Daily changes · 14 days', p.trackingSince! > p.days[0] ? h('span', { class: 'tag unk' }, `Since ${fmtDay(p.trackingSince)}`) : tagReal(),
      h('div', { class: 'days', role: 'img', 'aria-label': `${nw} new and ${rm} closed in 14 days` }, p.days.map((d, i) => h('div', { class: 'd' + (p.trackingSince && d < p.trackingSince ? ' before' : '') },
        h('div', { class: 'up' }, h('i', { style: { height: Math.round(D[i][0] / max * 100) + '%' } })), h('div', { class: 'z' }),
        h('div', { class: 'dn' }, h('i', { style: { height: Math.round(D[i][1] / max * 100) + '%' } }))))),
      h('div', { class: 'ends' }, h('span', null, fmtDay(p.days[0])), h('span', null, 'today')),
      h('div', { class: 'dsum' }, h('span', { class: 'u' }, `▲ ${nw} new`), h('span', { class: 'x' }, `▼ ${rm} closed`)),
      fresh ? h('p', { class: 'callout' }, `Tracking began ${fmtDay(p.trackingSince)}. Roles open on the first scan are not counted as new, so changes appear from the next scan.`) : null);
  }

  function keySec() {
    return sec('Reading the data', null, h('div', { class: 'key' },
      h('div', null, tagReal(), h('span', null, 'Counted every hour from each company’s own job board.')),
      h('div', null, tagSeed(), h('span', null, 'Listed from public evidence; not yet checked by hand.')),
      h('div', null, tagUnk(), h('span', null, 'No data. Shown as ? or a hatched cell, never guessed.')),
      h('div', null, h('span', { class: 'eb yes txt' }, 'text'), h('span', null, 'Dashed: read from the location text only. Solid: checked by Claude or the owner.'))));
  }
  const foot = () => h('footer', { class: 'foot' }, h('span', null, 'Free · No tracking · Open source'), h('a', { href: '/features' }, 'Features'), h('a', { href: '/about' }, 'About'), h('a', { href: '/privacy' }, 'Privacy'),
    h('a', { href: 'https://github.com/ba5eem/borderless', target: '_blank', rel: 'noopener noreferrer' }, 'Source'),
    h('a', { class: 'ver', href: '/changelog', title: `Released ${RELEASED}. See what is new.` }, `v${VERSION}`));

  // ---------- DISCOVER: the employer list ----------
  // Search, filters and compact rows come first, so two employers or more show before any
  // scrolling at 390×844 (#149); the charts fold open above the list.
  function discoverView(): View {
    const p = P(), filters = filterBlock(), cnt = h('span', { class: 'm cnt' });
    let io: IntersectionObserver | null = null;
    const sort = h('label', null, h('span', { class: 'vh' }, 'Sort'), h('select', { class: 'se', 'aria-label': 'Sort companies', onchange: (e: Event & { target: HTMLSelectElement }) => { S.sort = e.target.value; update(); } },
      SORTS.map(([v, t]) => h('option', { value: v, selected: S.sort === v }, 'Sort: ' + t))));
    const chartsBtn = h('button', { class: 'fbtn charts', type: 'button', 'aria-expanded': String(U.charts), 'aria-controls': 'mcharts', onclick: () => { U.charts = !U.charts; update(); } }, icon('pulse'), 'Charts');
    const bar = h('header', { class: 'bar' },
      h('div', { class: 'row' }, h('h1', { class: 'brand' }, h('a', { href: '/', onclick: (e: MouseEvent) => { if (e.ctrlKey || e.metaKey) return; e.preventDefault(); U.ahead = false; update(); window.scrollTo(0, 0); } }, 'BORDERLESS ', h('span', null, 'PULSE'))), cnt, h('span', { class: 'grow' }),
        ctx.openChat ? h('button', { class: 'fbtn chatb', type: 'button', onclick: () => ctx.openChat!() }, 'Chat') : null,
        ctx.newJobs ? slotted('newjobs', ctx.newJobs.button) : null,
        ctx.explain ? h('button', { class: 'ib helpmode-btn', type: 'button', 'aria-label': 'Explain a chart: tap, then tap any chart', onclick: () => ctx.explain!() }, icon('help'))
          : ctx.help ? h('button', { class: 'ib', type: 'button', 'aria-label': 'Help', onclick: () => ctx.help!() }, icon('help')) : null,
        h('button', { class: 'ib', type: 'button', 'aria-label': 'Settings and profile', onclick: () => openSettings() }, icon('gear'))),
      filters.el, h('div', { class: 'mxctl' }, sort, chartsBtn, ctx.ahead ? h('button', { class: 'fbtn charts' + (U.ahead ? ' on' : ''), type: 'button', 'aria-pressed': String(!!U.ahead), title: 'Pick a month to come: who posted the most then', onclick: () => { U.ahead = !U.ahead; update(); } }, U.ahead ? 'Back to list' : 'Look ahead') : null));
    const v: View = h('div', { class: 'view' });
    // The bar stays as it is while you type in it; the list under it is drawn for the search.
    function below() {
      const L = list();
      io?.disconnect();
      cnt.textContent = `${L.length}`;
      if (U.ahead && ctx.ahead) return putChildren(v, ([bar, ctx.ahead(), foot()] as unknown[]).flat(Infinity).filter(Boolean) as Node[]);
      // Sorted by an estimate (#501), the last column shows it in place of the open roles.
      const scored = !!EFFORT_SORTS[S.sort];
      const tm = trackMonth();
      const head = h('div', { class: 'mxh', 'aria-hidden': 'true' }, h('span', { class: 'co' }, 'COMPANY'),
        p.months.map((ym) => h('span', { class: ym === tm ? 'cur' : '' }, MON[+ym.slice(5, 7) - 1][0])), h('span', { class: 'op', title: scored ? METRICS[ctx.effort.shown(S.sort)].name : undefined }, scored ? { difficulty: 'DIFF', competition: 'COMP', review: 'HUMAN', match: 'MATCH', time: 'MIN', worth: 'SCORE' }[ctx.effort.shown(S.sort)] : 'OPEN'));
      const body = h('div', { role: 'group', 'aria-label': 'Company hiring matrix' });
      const row = (c: Company) => { const none = ctx.nothing(c), x = scored ? ctx.effort.cell(c, S.sort) : null; return h('button', { class: 'mxr ' + (none ? 'none ' : '') + statusCls(c), type: 'button', 'data-co': c.id, 'data-co-open': '', onclick: () => openCompany(c.id),
        'aria-label': `${c.name}, ${STATUS[c.status!]?.label}, ${c.startup ? 'startup, ' : ''}${c.open === null ? 'open roles unknown' : c.open + ' open'}${x ? `. ${x.tip}` : ''}${none ? `. ${none}` : ''}` },
        h('span', { class: 'nm' }, h('span', { class: 'cg' }), h('span', { class: 't', 'data-co-name': c.name }, c.name), startupEl(c), mine.watch[c.id] ? h('span', { class: 'st' }, '★') : null, c.atsWarning ? h('span', { class: 'warnmk', title: 'ATS warning' }, '▲') : null),
        p.months.map((ym, i) => (c.months ? h('span', { class: 'hc r' + bucket(c.monthTotals![i]) + (ym < tm ? ' partial' : '') }) : h('span', { class: 'hc unk' }))),
        x ? h('span', { class: 'open' + (x.value === null ? ' q' : ''), title: x.tip }, x.value === null ? null : h('i', { class: `ef-dot g${x.good}` }), x.text) : h('span', { class: 'open' + (c.open === null ? ' q' : c.tracked === 'page' ? ' pg' : '') }, c.open ?? '?')); };
      let shown = 0;
      const moreBtn = h('button', { class: 'more', type: 'button', onclick: () => grow() });
      function grow() {
        const next = L.slice(shown, shown + U.lim);
        body.append(...next.map(row)); shown += next.length;
        moreBtn.hidden = shown >= L.length; moreBtn.textContent = `Show ${Math.min(U.lim, L.length - shown)} more of ${L.length - shown}`;
      }
      grow();
      // Rows append as you near the end, so hundreds of companies never render at once.
      io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting) && shown < L.length) grow(); }, { rootMargin: '600px' });
      io.observe(moreBtn);
      putChildren(v, ([bar, filterNote(), U.charts ? overview(L) : null, head, body,
        L.length ? null : h('p', { class: 'empty' }, 'No companies match these filters. ', activeFilters().length ? h('button', { class: 'lk', type: 'button', onclick: clearFilters }, 'Clear filters') : null),
        hiddenList(ctx.tracker, (id) => byId().get(id)?.name ?? id, () => update()), // the way back (#522)
        h('div', { class: 'mxfoot' }, moreBtn,
          h('div', { class: 'ramp' }, 'Roles posted per month ', [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => h('i', { class: 'r' + i })), ' 0 → 65+'),
          h('div', { class: 'ramp' }, h('i', { class: 'hc unk' }), ' unknown: no readable job board'),
          h('div', { class: 'ramp' }, h('span', { class: 'cg s-ok k-high' }), ' sourced · ', h('span', { class: 'cg' }), ' unproven · ', h('span', { class: 'cg s-reg' }), ' regional · ', h('span', { class: 'warnmk' }, '▲'), ' ATS warning'),
          h('p', { class: 'hint', style: { margin: 0 } }, 'Grey row: open roles, but none to list for you with your Where choice.'),
          h('p', { class: 'hint', style: { margin: 0 } }, `Open in grey: read off a careers page, no history. Months before ${monLabel(tm)} count only roles still open when tracking began.`)), foot()] as unknown[]).flat(Infinity).filter(Boolean) as Node[]);
    }
    below();
    v.found = () => { filters.draw(); below(); };
    v.cleanup = () => io?.disconnect();
    return v;
  }

  // ---------- MATCHES ----------
  function matchesView(): View {
    const L = list();
    const cand = candidates(L);
    const act = activeFilters().length;
    const top = h('div', { class: 'row' }, h('h1', { class: 'ttl' }, 'Opportunities'), h('span', { class: 'grow' }),
      act ? h('button', { class: 'lk', type: 'button', onclick: () => go('discover') }, `${act} company filter${act === 1 ? '' : 's'}`) : null,
      h('button', { class: 'ib', type: 'button', 'aria-label': 'Profile and title filters', onclick: () => openSettings() }, icon('gear')));
    const runbar = h('div', { class: 'runwrap' }, h('slot', { name: 'run' }));
    if (!cand) return h('div', { class: 'view' }, h('header', { class: 'bar' }, top, oppSwitch(), runbar), h('div', { class: 'empty' }, loadingNote()));

    // New since your last visit; on a first visit, new since tracking began (first-scan roles are not new).
    const lv = ai.data.lastVisit, ts = P().trackingSince;
    const isNew = (p: OpenRole) => (lv ? p.firstSeen >= lv : !!ts && p.firstSeen > ts);
    const rows: Row[] = [];
    let scoredN = 0;
    // Worldwide first: the same Where filter as every other list (where.ts).
    const where = whereTally(profile());
    // The employer list leaves out the ones you hid; Show hidden brings their roles back too (#362).
    const isAway = (id: string) => !!ctx.tracker?.data.away[id], had = new Set(cand);
    const listed = M.showHidden ? [...cand, ...(ai.data.candidates ?? []).filter((p) => !had.has(p) && p.companies.some(isAway))] : cand;
    for (const p of listed) {
      const e = eligOf(p);
      const fit = ai.fitOf(p.id);
      if (fit) scoredN++;
      if (!where.keep({ label: ai.labelOf(p.id), location: p.location, workplace: p.workplace, limit: p.limit })) continue;
      if (M.scored && !fit) continue;
      if (M.hideApplied && ctx.tracker.isApplied({ id: p.id })) continue;
      if (!M.showHidden && (mine.hidden[p.id] || isHidden({ id: p.id, companies: p.companies }))) continue;
      if (M.newOnly && !isNew(p)) continue;
      if (!ageShows(p, M.age)) continue;
      rows.push({ p, e, fit });
    }
    const rank = { yes: 0, maybe: 1, no: 2 };
    rows.sort(M.sort === 'best' ? (a, b) => (b.fit?.score ?? -1) - (a.fit?.score ?? -1) || rank[a.e.you] - rank[b.e.you] || b.p.firstSeen.localeCompare(a.p.firstSeen)
      : M.sort === 'new' ? (a, b) => b.p.firstSeen.localeCompare(a.p.firstSeen) || b.p.id - a.p.id
        : (a, b) => coName(a.p).localeCompare(coName(b.p)));
    const checked = cand.filter((p) => ai.labelOf(p.id)).length;
    const chip = <K extends keyof typeof M>(key: K, val: (typeof M)[K], label: string, n?: number) => h('button', { class: 'chip sm', type: 'button', 'aria-pressed': String(M[key] === val), onclick: () => { M[key] = val; M.lim = 40; update(); } }, label, n !== undefined ? h('span', { class: 'm' }, num(n)) : null);
    const tog = (key: 'scored' | 'newOnly' | 'hideApplied' | 'showHidden', label: string) => h('button', { class: 'chip sm', type: 'button', 'aria-pressed': String(M[key]), onclick: () => { M[key] = !M[key]; M.lim = 40; update(); } }, label);
    const bar = h('header', { class: 'bar' }, top, oppSwitch(),
      h('div', { class: 'big', style: { marginTop: '8px' } }, h('strong', { style: { fontSize: '36px' } }, num(rows.length)), h('span', null, 'matching roles')),
      h('div', { class: 'funnel' }, h('span', null, h('b', null, num(cand.length)), ' title match'), h('span', null, h('b', null, num(cand.length - rows.length)), ' hidden'),
        h('span', null, h('b', null, num(checked)), ' checked'), h('span', null, h('b', null, num(scoredN)), ' scored')),
      runbar,
      whereControl(profile(), (patch: Partial<Profile>) => ai.updateProfile(patch).then(() => update()), where.hidden, { chips: true }),
      whereNote(profile(), where.hidden) ? h('p', { class: 'hint', style: { margin: '4px 0 0' } }, whereNote(profile(), where.hidden)) : null,
      h('div', { class: 'chips' }, h('label', { style: { flex: 'none' } }, h('span', { class: 'vh' }, 'Sort'),
        h('select', { class: 'se', style: { height: '30px', fontSize: '13px', width: 'auto' }, onchange: (e: Event & { target: HTMLSelectElement }) => { M.sort = e.target.value; update(); } },
          [['best', 'Best match'], ['new', 'Newest'], ['company', 'Company']].map(([v, t]) => h('option', { value: v, selected: M.sort === v }, t)))),
        scoredN ? tog('scored', 'Scored') : null, tog('newOnly', 'New'), tog('hideApplied', 'Hide applied'), tog('showHidden', 'Show hidden')),
      ageSelect(M.age, (v) => { M.age = v; M.lim = 40; update(); }, 'se'));
    const body = h('div', { class: 'mlist' });
    let shown = 0;
    const moreBtn = h('button', { class: 'more', type: 'button', onclick: () => grow() });
    function grow() {
      const next = rows.slice(shown, shown + M.lim);
      body.append(...next.map((r) => jobCard(r, isNew(r.p)))); shown += next.length;
      moreBtn.hidden = shown >= rows.length; moreBtn.textContent = `Show more · ${num(rows.length - shown)} left`;
    }
    grow();
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting) && shown < rows.length) grow(); }, { rootMargin: '800px' });
    io.observe(moreBtn);
    const v: View = h('div', { class: 'view' }, bar, body,
      rows.length ? null : h('p', { class: 'empty' }, cand.length ? 'No roles match these toggles.' : 'No roles pass your title filters at the companies shown.'),
      h('div', { class: 'mxfoot' }, moreBtn, h('p', { class: 'hint', style: { margin: 0 } }, 'Dashed badges come from the location text only. With your Claude API key (⚙ settings), Claude reads each posting to check where it can be done from and scores it against your profile.')));
    v.cleanup = () => io.disconnect();
    return v;
  }
  const E_TXT = { yes: '✓', maybe: '?', no: '✕' };
  function eligBadges(e: Elig, compact = false) {
    const pf = profile();
    const src = e.l.src === 'text' ? ' txt' : '';
    const where = e.l.scope === 'worldwide' ? 'Worldwide' : e.l.scope === 'unclear' ? 'Location not stated' : e.l.scope === 'onsite_or_hybrid' ? 'Office or hybrid' : (e.l.regions ?? []).join(', ');
    const tip = (e.l.src === 'text' ? 'Read from the location text only; not verified. ' : e.l.source === 'owner' ? 'Checked by the owner. ' : 'Checked by Claude. ') + `Location: ${where}` + (e.l.evidence ? `\n“${e.l.evidence}”` : '');
    const cit = citizenOf(pf).map(countryLabel)[0], home = pf.livesIn || cit;
    const place = home ? (home.length > 11 ? home.slice(0, 2).toUpperCase() : home) : 'You';
    return h('div', { class: 'elig' },
      h('span', { class: `eb ${e.ww}${src}`, title: tip }, E_TXT[e.ww], ' Worldwide'),
      home ? h('span', { class: `eb ${e.here}${src}`, title: tip }, E_TXT[e.here], ` ${place}`) : h('span', { class: `eb ${e.you}${src}`, title: tip + '\nSet your citizenship in settings.' }, E_TXT[e.you], ' You'),
      e.you === 'maybe' && e.here === 'no' ? h('span', { class: 'eb maybe' + src, title: 'US-only remote role: counts for you because you have US work rights (settings)' }, '? US work rights') : null,
      compact ? null : (e.l.scope === 'unclear' ? h('span', { class: 'eb maybe' + src }, 'Verify before applying') : null));
  }
  function jobCard({ p, e, fit }: Row, isNew: boolean) {
    const ap = ctx.tracker.isApplied({ id: p.id }), gone = p.companies.filter((id) => ctx.tracker?.data.away[id]), hid = !!mine.hidden[p.id] || isHidden({ id: p.id, companies: p.companies });
    const cats = (p._cats ??= categoriesOf(p.title)).slice(0, 2).map((i) => CATEGORIES[i].label);
    const type = /\bcontract(or)?\b/i.test(p.title) ? 'Contract' : /\bpart[- ]time\b/i.test(p.title) ? 'Part-time' : /\bfreelanc/i.test(p.title) ? 'Freelance' : null;
    const c = byId().get(p.companies[0]);
    return h('article', { class: 'job' + (ap ? ' ap' : '') + (hid ? ' hid' : ''), 'data-job': String(p.id) },
      h('button', { class: 'co', type: 'button', onclick: () => openCompany(p.companies[0]) }, c ? glyph(c) : null, h('span', { class: 't' }, coName(p))),
      fit ? h('div', { class: `score s${fit.score >= 80 ? 'hi' : fit.score >= 60 ? 'mid' : 'lo'}`, title: `${fit.verdict ?? ''} · scored by ${fit.model ?? 'Claude'}` }, fit.score, h('small', null, 'FIT'))
        : h('div', { class: 'score sna', title: 'Not scored yet: Claude scores roles against your profile when you add your key' }, '—'),
      h('button', { class: 'jt', 'data-job-title': p.title, type: 'button', onclick: () => ai.openPosting(p.id) }, p.title),
      h('div', { class: 'meta' }, isNew ? h('span', { class: 'new' }, 'new') : null, cats.map((t) => h('span', { class: 'pill' }, t)), h('span', { class: 'pill', title: type ? 'From the job title' : 'Employment type not stated on the board' }, type ?? 'Type n/s'),
        h('span', null, p.location || 'Location not given'), h('span', { class: 'dot m' }, fmtDay(p.firstSeen))),
      eligBadges(e),
      fit?.summary ? h('p', { class: 'why' }, fit.summary) : null,
      fit && (fit.strengths?.length || fit.gaps?.length) ? h('div', { class: 'pc' }, (fit.strengths ?? []).map((s) => h('span', { class: 'pro' }, '+ ', s)), (fit.gaps ?? []).map((s) => h('span', { class: 'con' }, '− ', s))) : null,
      h('div', { class: 'acts' },
        h('button', { class: 'ab', type: 'button', onclick: () => ai.openPosting(p.id) }, icon('doc'), 'Read'),
        ctx.tracker ? applyControl(jobFrom(p, { companyName: coName(p) }), { tracker: ctx.tracker, onChange: () => update(), cls: 'ab apply' }) : null,
        ap ? null : quickApplyBtn(jobFrom(p, { companyName: coName(p) }), 'ab'),
        h('button', { class: 'ab', type: 'button', title: customizeTip(), onclick: () => customizeResume(jobFrom(p, { companyName: coName(p) })) }, 'Customize résumé'),
        h('span', { class: 'sp' }),
        h('button', { class: 'ab', 'data-act': 'applied', type: 'button', 'aria-pressed': String(ap), 'aria-label': ap ? 'Applied' : 'Mark applied', onclick: () => { markApplied({ id: p.id, title: p.title, company: p.companies[0], companyName: coName(p), url: p.url ?? null, cats: p.cats ?? [] }, !ap); update(); } }, icon('check'), ap ? 'Applied' : h('span', { class: 'wide' }, 'Mark applied')),
        h('button', { class: 'ab', 'data-act': 'hide', type: 'button', 'aria-label': gone.length ? 'Unhide employer' : hid ? 'Unhide' : 'Hide', 'aria-pressed': String(hid), onclick: () => { if (gone.length) for (const id of gone) ctx.tracker.setAway(id, false); else if (isHidden({ id: p.id })) { ctx.unhide({ id: p.id }); delete mine.hidden[p.id]; save(); } else toggle(mine.hidden, p.id); update(); } }, icon(hid ? 'eye' : 'hide'))),
      ctx.tracker ? trackRow(jobFrom(p, { companyName: coName(p) }), ap) : null);
  }

  /** ☆ Save, ⏱ Prep and ⚑ Report, as on the desktop's job rows (jobui.ts), sized for touch (#149). */
  function trackRow(job: Job, applied: boolean) {
    const T = ctx.tracker, r = T.get(job);
    const saved = !!r?.savedAt, running = !!r?.prepAt, ms = T.prepMs(r);
    const rep = r?.reported;
    return h('div', { class: 'acts acts2' },
      applied ? null : h('button', { class: 'ab', 'data-act': 'save', type: 'button', 'aria-pressed': String(saved), title: saved ? 'Saved in Applications. Tap to unsave.' : 'Save it to Applications without applying (this browser only)',
        onclick: () => { T.setSaved(job, !saved); update(); } }, icon('star', saved), saved ? 'Saved' : 'Save'),
      applied ? null : h('button', { class: 'ab', 'data-act': 'prep', type: 'button', 'aria-pressed': String(running), title: running ? 'Prep timer running: tap to pause' : 'Time your application. Stats show how long each one takes.',
        onclick: () => { T.prep(job); update(); } }, '⏱ ', running ? durText(ms) : ms ? `Prep ${durText(ms)}` : 'Prep'),
      h('span', { class: 'sp' }),
      !reportsAllowed() ? null : h('button', { class: 'ab', type: 'button', 'aria-pressed': String(!!rep), title: 'Should this role not be here? Report it (hybrid, office, dead link…)',
        onclick: () => openReport(job, { tracker: T, onChange: () => update() }) }, '⚑ ', rep ? 'Reported' : 'Report'));
  }

  // ---------- WATCHLIST ----------
  function watchView(): View {
    const p = P();
    const W = companies().filter((c) => mine.watch[c.id]).sort((a, b) => (b.open ?? -1) - (a.open ?? -1) || a.name.localeCompare(b.name));
    if (ctx.intel) {
      return h('div', { class: 'view' }, h('header', { class: 'bar' }, h('div', { class: 'row' }, h('h1', { class: 'ttl' }, 'Watchlist', h('span', { class: 'm' }, `${W.length} companies`)), h('span', { class: 'grow' }),
        h('span', { class: 'asof' }, fmtDay(p.asOf)))), ctx.intel.mobile({ tabs: ['watchlist'] }));
    }
    W.forEach((c) => loadDetail(c.id));
    const max = Math.max(1, ...W.map((c) => c.open ?? 0));
    const today = (c: Company) => (c.daily ? c.daily.at(-1)! : [0, 0]);
    const nToday = sum(W.map((c) => today(c)[0])), xToday = sum(W.map((c) => today(c)[1]));
    const n7 = sum(W.map((c) => c.new7 ?? 0)), open = sum(W.map((c) => c.open ?? 0));
    const bar = h('header', { class: 'bar' }, h('div', { class: 'row' }, h('h1', { class: 'ttl' }, 'Watchlist', h('span', { class: 'm' }, `${W.length} companies`)), h('span', { class: 'grow' }),
      h('span', { class: 'asof' }, `digest · ${fmtDay(p.asOf)}`)));
    const digest = sec(`Daily digest · ${fmtDay(p.asOf)}`, tagReal(),
      h('div', { class: 'digest' },
        h('div', null, h('div', { class: 'k' }, 'Open now'), h('div', { class: 'v' }, num(open))),
        h('div', null, h('div', { class: 'k' }, 'New today'), h('div', { class: 'v', style: { color: nToday ? 'var(--green2)' : 'var(--mut)' } }, '+' + nToday)),
        h('div', null, h('div', { class: 'k' }, 'Closed today'), h('div', { class: 'v', style: { color: xToday ? 'var(--red2)' : 'var(--mut)' } }, '−' + xToday))),
      h('p', { class: 'hint' }, `${n7} new in the last 7 days across your watchlist.` + (p.trackingSince! >= p.days.at(-2)! ? ` Tracking began ${fmtDay(p.trackingSince)}: changes show from the next scan.` : '')));
    const rows = h('section', { class: 'sec', style: { padding: '0' } },
      h('div', { class: 'sh', style: { padding: '16px var(--pad) 0' } }, h('h2', { class: 'lbl' }, 'Tracked companies'), h('span', { class: 'lbl sm' }, 'open · 7d · 30d closed')),
      W.length ? W.map((c) => h('div', { class: 'wrow', 'data-co': c.id },
        h('button', { class: 'star', type: 'button', 'aria-pressed': 'true', 'aria-label': `Stop watching ${c.name}`, onclick: () => { toggleWatch(c.id); update(); } }, icon('star', true)),
        h('button', { class: 'body', 'data-co-open': '', type: 'button', onclick: () => openCompany(c.id) },
          h('span', { class: 'top' }, glyph(c), h('span', { class: 't', 'data-co-name': c.name }, c.name), startupEl(c), c.atsWarning ? h('span', { class: 'warnmk' }, '▲') : null, h('span', { class: 'chev' }, icon('chev'))),
          h('span', { class: 'bars' }, track(c.open ? Math.max(2, c.open / max * 100) : 0, c.tracked === 'page' ? 'pg' : ''),
            h('span', { class: 'nums' }, h('span', { class: 'o' }, c.open ?? '?'), h('span', { class: c.new7 ? 'u' : 'mut' }, c.new7 === null ? '–' : '+' + c.new7), h('span', { class: c.closed30 ? 'x' : 'mut' }, c.closed30 === null ? '–' : '−' + c.closed30))),
          c.tracked !== 'board' ? h('span', { class: 'mut', style: { fontSize: '12px' } }, c.tracked === 'page' ? 'Careers page only: no history' : 'No job board or careers page reached') : null))) :
        h('p', { class: 'empty' }, 'No companies yet. Open one from the Matrix and tap ★ Watch.'));
    // Recent hiring changes from each watched company's detail: new, reopened and closed roles.
    const feed: { c: Company; j: DetailPosting; day: string; k: 'u' | 'x' }[] = [];
    W.forEach((c) => {
      const d = details.get(c.id); if (!d) return;
      (d.open ?? []).filter((j) => j.state === 'new' || j.state === 'reopened').forEach((j) => feed.push({ c, j, day: j.firstSeen ?? j.posted ?? '', k: 'u' }));
      (d.closed ?? []).forEach((j) => feed.push({ c, j, day: j.closedOn ?? '', k: 'x' }));
    });
    feed.sort((a, b) => b.day.localeCompare(a.day));
    const pending = W.some((c) => details.get(c.id) === null);
    const changes = sec('Recent hiring changes', tagReal(),
      feed.length ? h('ul', { class: 'feed' }, feed.slice(0, 25).map(({ c, j, day, k }) => h('li', null, h('span', { class: 'g ' + k }, k === 'u' ? '▲' : '▼'),
        h('span', null, j.title, h('div', { class: 'c' }, c.name, ' · ', j.location || 'location n/s')), h('span', { class: 'w' }, fmtDay(day)))))
        : h('p', { class: 'callout', style: { marginTop: 0 } }, pending ? 'Loading…' : `No roles opened or closed at your companies since tracking began ${fmtDay(p.trackingSince)}.`));
    return h('div', { class: 'view' }, bar, digest, rows, changes,
      h('div', { class: 'mxfoot' }, h('button', { class: 'more', type: 'button', onclick: () => { S.fWatch = false; go('discover'); } }, 'Add companies from Discover')));
  }

  // ---------- OPPORTUNITIES, APPLICATIONS, INTELLIGENCE ----------
  // The desktop's own elements (opportunities.ts, applications.ts) are shown through slots, so
  // phones get the same search and workspace without a second implementation; app.css styles them.
  function slotted(name: string, el: HTMLElement) {
    if (el.parentNode !== hostEl || el.getAttribute('slot') !== name) { el.setAttribute('slot', name); hostEl.append(el); }
    return h('slot', { name });
  }
  const seg = (on: boolean, label: string, onclick: () => void) => h('button', { class: 'chip sm', type: 'button', 'aria-pressed': String(on), onclick }, label);
  /** Search roles (no key) or ✦ Matches (scored with a key): one area, two views (#147). */
  function oppSwitch() {
    if (!ctx.opps) return null;
    return h('div', { class: 'chips', role: 'group', 'aria-label': 'Opportunities view' },
      seg(U.opp === 'opportunities', 'Search roles', () => pick('opportunities')), seg(U.opp === 'matches', '✦ Matches', () => pick('matches')));
  }
  function oppView(): View {
    if (U.opp === 'matches' || !ctx.opps) return matchesView();
    const act = activeFilters().length;
    return h('div', { class: 'view' }, h('header', { class: 'bar' },
      h('div', { class: 'row' }, h('h1', { class: 'ttl' }, 'Opportunities'), h('span', { class: 'grow' }), oppSwitch()),
      act ? h('button', { class: 'lk', type: 'button', onclick: () => go('discover') }, `${act} company filter${act === 1 ? '' : 's'} on`) : null),
    h('div', { class: 'lightwrap' }, slotted('opps', ctx.opps.view())));
  }
  function appsView(): View {
    if (!ctx.apps) return h('div', { class: 'view' }, h('p', { class: 'empty' }, 'Applications are loading…'));
    ctx.apps.render();
    return h('div', { class: 'view' }, h('header', { class: 'bar' },
      h('div', { class: 'row' }, h('h1', { class: 'ttl' }, 'Applications'), h('span', { class: 'grow' }),
        ctx.stats ? h('button', { class: 'lk', type: 'button', onclick: () => ctx.stats!.open() }, 'Analytics') : null,
        ctx.docs ? h('button', { class: 'lk', type: 'button', onclick: () => ctx.docs!.open() }, 'Résumés') : null,
        ctx.focus ? slotted('focus', ctx.focus.button) : null),
      h('p', { class: 'hint' }, 'Kept in this browser only. Only roles you confirm count as applied; opening or saving one never does.')),
    h('div', { class: 'lightwrap' }, slotted('apps', ctx.apps.el)), foot());
  }
  function intelView(): View {
    return h('div', { class: 'view' }, h('header', { class: 'bar' }, h('div', { class: 'row' }, h('h1', { class: 'ttl' }, 'Intelligence'), h('span', { class: 'grow' }),
      h('span', { class: 'asof' }, fmtDay(P().asOf)))),
    ctx.intel ? ctx.intel.mobile({ tabs: ['compare', 'trends', 'skills', 'platforms'], tab: U.intel as IntelView, onTab: (k) => { U.intel = k; prefs.pick.intelligence = k; keepView('intelligence', k); } }) : null);
  }

  /** Your career profile (#398): the same page as on the desktop. */
  function careerView(): View {
    return h('div', { class: 'view' }, h('header', { class: 'bar' }, h('div', { class: 'row' }, h('h1', { class: 'ttl' }, 'Career'), h('span', { class: 'grow' }),
      ctx.docs ? h('button', { class: 'lk', type: 'button', onclick: () => ctx.docs!.open() }, 'Résumés') : null)),
    ctx.intel ? ctx.intel.mobile({ tabs: ['profile'] }) : null);
  }

  // ---------- COMPANY PROFILE ----------
  // Over the list but not over the tabs, which stay in use: no aria-modal, and the list behind it is inert (#474).
  const profEl = h('div', { class: 'prof', role: 'dialog', tabindex: '-1', inert: true, 'aria-label': 'Company profile' });
  let profId: string | null = null, profBack: (() => void) | null = null, profBar: HTMLElement | null = null;
  /** The open company's note: left in its place while you write in it (#473). */
  let noteSec: { id: string; el: HTMLElement } | null = null;
  const renderProfile = () => keepFocus([profEl], drawProfile);
  function drawProfile() {
    const c = byId().get(profId!);
    if (!c) { profEl.replaceChildren(h('p', { class: 'empty' }, 'Company not found.')); return; }
    profEl.setAttribute('aria-label', `Company profile: ${c.name}`);
    const p = P();
    const d = details.get(c.id);
    const watched = !!mine.watch[c.id], st = STATUS[c.status!];
    const pbar = profBar = h('div', { class: 'pbar' + (profEl.scrollTop > 60 ? ' scrolled' : '') },
      h('button', { class: 'back', type: 'button', onclick: closeCompany }, icon('back'), tabName()),
      h('span', { class: 'nm' }, c.name),
      h('button', { class: 'watch', 'data-act': 'watch', type: 'button', 'aria-pressed': String(watched), onclick: () => { toggleWatch(c.id); update(); } }, icon('star', watched), watched ? 'Watching' : 'Watch'));
    const choices = companyChoices(c, ctx.tracker, { redraw: () => update(), cls: 'more' });
    const link = (href: string | null, text: string) => (safeUrl(href) ? h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text, icon('ext')) : null);
    const head = h('div', { class: 'phead' },
      h('h1', null, c.name, startupEl(c)),
      h('div', { class: 'links' }, link(c.site, host(c.site)), link(c.careers, 'Careers'), link(c.culture, 'Culture')),
      h('div', { class: 'stat ' + statusCls(c) }, h('span', { class: 'cg' }), h('strong', null, st?.label ?? 'Unknown'), h('span', { class: 'mut' }, `· ${c.conf ?? 'unknown'} confidence`),
        h('span', { class: 'mut m', style: { fontSize: '11.5px' } }, c.updated ? `· ${c.updated.slice(0, 7)}` : '· undated')),
      c.hq ? h('div', { class: 'mut', style: { fontSize: '12.5px', marginTop: '4px' } }, 'HQ · ', [c.hq.city, c.hq.country].filter(Boolean).join(', ')) : null,
      startupLine(c),
      usLine(c),
      h('div', { class: 'choices' }, choices.note, choices.button),
      ctx.sharedHiring?.(c.id),
      c.atsWarning ? h('div', { class: 'warn' }, icon('warn'), h('span', null, h('b', null, 'ATS warning. '), 'Applications go through a third-party platform; your résumé is parsed by software before a person sees it.')) : null);
    const hasBoard = c.tracked === 'board';
    const kpi = h('div', { class: 'kpi4' },
      h('div', null, h('div', { class: 'k' }, 'Open'), h('div', { class: 'v' }, hasBoard && d?.open ? d.open.filter(isRemoteRole).length : c.open ?? '?')),
      h('div', null, h('div', { class: 'k' }, 'New 30d'), h('div', { class: 'v', style: { color: hasBoard ? 'var(--green2)' : 'var(--mut)' } }, hasBoard ? c.new30 : '–')),
      h('div', null, h('div', { class: 'k' }, 'Closed 30d'), h('div', { class: 'v', style: { color: hasBoard ? 'var(--red2)' : 'var(--mut)' } }, hasBoard ? c.closed30 : '–')),
      h('div', null, h('div', { class: 'k' }, 'Source'), h('div', { class: 'v', style: { fontSize: '13px', marginTop: '10px' } }, hasBoard ? 'Job board' : c.tracked === 'page' ? 'Careers pg' : 'None')));

    // Roles: the detail endpoint when loaded, else the open list from the last scan.
    // Remote roles only, and the others count nowhere (#511).
    const roles: ProfileRole[] = (d ? (d.open ?? []) : postsOf(c.id).map((x) => ({ ...x, state: 'open' as const }))).filter((j) => isRemoteRole(j) && ai.labelOf(j.id)?.scope !== 'onsite_or_hybrid');
    const geo = { yes: 0, maybe: 0, no: 0 };
    let anyReal = false;
    roles.forEach((j) => { const e = eligOf(j); geo[e.you]++; if (e.l.src !== 'text') anyReal = true; });
    const gTot = roles.length;
    const eligSec = sec('Worldwide hiring evidence', c.status === 'source_verified_worldwide' ? tagSeed() : tagUnk('Unverified'),
      // Dated evidence in words, no score (#143); each role below says its own reach.
      ctx.intel?.evidence(c, d),
      h('div', { class: 'sh', 'data-help': 'geo', style: { marginTop: '14px', marginBottom: '6px' } }, h('h3', { class: 'lbl sm' }, `Geographic eligibility · ${gTot} roles`),
        anyReal ? h('span', { class: 'tag real', title: 'Some roles checked by Claude or the owner; the rest read from the location line' }, 'Partly checked') : h('span', { class: 'tag unk', title: 'Read from each role’s location line; not verified' }, 'Text')),
      gTot ? [h('div', { class: 'geo', role: 'img', 'aria-label': `${geo.yes} open to you, ${geo.maybe} uncertain, ${geo.no} elsewhere` },
        (['yes', 'maybe', 'no'] as const).map((k) => (geo[k] ? h('span', { class: 'g-' + k, style: { flex: String(geo[k]) } }) : null))),
      h('div', { class: 'geol' }, h('span', null, h('span', { class: 'sw g-yes' }), 'Open to you', h('span', { class: 'm' }, geo.yes)), h('span', null, h('span', { class: 'sw g-maybe' }), 'Uncertain', h('span', { class: 'm' }, geo.maybe)),
        h('span', null, h('span', { class: 'sw g-no' }), 'Elsewhere', h('span', { class: 'm' }, geo.no)))]
        : h('p', { class: 'hint' }, c.tracked === 'board' ? 'No open roles to read right now.' : 'No role list: eligibility per role is unknown.'));

    const stack = ai.profile.stack ?? [];
    const prof = sec('Company profile', tagSeed(),
      h('div', { class: 'pgrid' },
        h('div', null, h('div', { class: 'lbl sm' }, 'Size'), h('div', { class: 'val m' }, c.size), pips(c.sizeIdx === 7 ? 0 : c.sizeIdx + 1, 7)),
        h('div', null, h('div', { class: 'lbl sm' }, 'Remote model'), h('div', { class: 'val' }, REMOTE[c.remote!] ?? 'Not stated')),
        h('div', null, h('div', { class: 'lbl sm' }, 'Your overlap'), h('div', { class: 'val m' }, !stack.length ? 'set stack' : c.tech.length ? `${c.overlap.length} of ${stack.length}` : 'unknown'), pips(c.overlap.length, 4))),
      h('div', { class: 'lbl sm', style: { marginTop: '14px' } }, 'Technology'),
      c.tech.length ? h('div', { class: 'tech' }, c.tech.map((t) => h('span', { class: stack.includes(t) ? 'mine' : '', title: stack.includes(t) ? 'In your stack' : null }, t))) : h('p', { class: 'hint' }, 'Not collected for this company.'));

    const tm = trackMonth();
    const heat = sec('Hiring · 12 months', c.months ? tagReal() : tagUnk('No history'),
      h('div', { class: 'hm' }, p.months.map((ym, i) => h('div', null,
        c.months ? h('span', { class: 'hc r' + bucket(c.monthTotals![i]) + (ym < tm ? ' partial' : '') }) : h('span', { class: 'hc unk' }),
        h('div', { class: 'n' }, c.months ? c.monthTotals![i] : '·'), h('div', { class: 'l', style: ym === tm ? { color: 'var(--gold)' } : null }, MON[+ym.slice(5, 7) - 1][0])))),
      h('p', { class: 'hint' }, c.months ? `Roles posted each month. Before ${monLabel(tm)}: only roles still open when tracking began.` : 'No readable job board, so months are unknown.'));

    let activity;
    if (hasBoard) {
      const daily = d?.daily;
      const dm = daily ? Math.max(1, ...daily.map((x) => Math.max(x.opened, x.closed))) : 1;
      activity = sec('Recent activity · 30 days', tagReal(),
        daily?.length ? [h('div', { class: 'd30' }, daily.map((x) => h('div', { class: 'd' + (p.trackingSince && x.day < p.trackingSince ? ' before' : ''), title: `${fmtDay(x.day)}: ${x.opened} new, ${x.closed} closed` },
          h('div', { class: 'up', style: { display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' } }, h('i', { style: { display: 'block', background: 'var(--green)', height: Math.round(x.opened / dm * 100) + '%' } })),
          h('div', { style: { background: 'var(--line2)' } }),
          h('div', null, h('i', { style: { display: 'block', background: 'var(--red)', height: Math.round(x.closed / dm * 100) + '%' } }))))),
        h('div', { class: 'ends' }, h('span', null, fmtDay(daily[0].day)), h('span', null, 'today')),
        daily.every((x) => !x.opened && !x.closed) ? h('p', { class: 'callout' }, `No roles opened or closed since tracking began ${fmtDay(p.trackingSince)}.`) : null]
          : h('div', { class: 'loading' }, d ? 'No daily history yet.' : 'Loading…'));
    } else {
      activity = sec('Recent activity', tagUnk('No history'), h('p', { class: 'src' }, c.tracked === 'page' ? ['No readable job board. The careers page is checked every hour', c.page?.changedOn ? `; it last changed ${fmtDay(c.page.changedOn)}` : '', '.'] : 'Neither a job board nor a careers page could be reached.'));
    }
    const dept = c.depts ? p.depts.map((x, k) => ({ ...x, n: c.depts![k] })).filter((x) => x.n) : [];
    const dTot = sum(dept.map((x) => x.n));
    const depts = dTot ? sec('Open roles by department', tagReal(),
      h('div', { class: 'mix' }, dept.map((x) => h('span', { class: x.key, style: { flex: String(x.n) } }))),
      h('div', { class: 'mixl' }, dept.map((x) => h('span', null, h('span', { class: 'sw ' + x.key }), x.label, h('span', { class: 'm' }, x.n))))) : null;

    // Roles list
    let rolesSec: HTMLElement | null = null;
    if (roles.length || hasBoard) {
      const reportedN = roles.filter((j) => isHidden({ id: j.id ?? null, url: j.url })).length;
      const pf = ownWhere.profile(profile()), where = whereTally(pf), age = PS.age ?? S.fAge, cats: Record<string, number> = {};
      const placed = roles.filter((j) => where.keep({ label: ai.labelOf(j.id), location: j.location, workplace: j.workplace, limit: j.facts?.limit ?? j.limit ?? null }));
      const ofAge = placed.filter((j) => (PS.showReported || !isHidden({ id: j.id ?? null, url: j.url })) && ageShows(j, age, p.asOf));
      // The role types count what the list would show (#511).
      ofAge.forEach((j) => (j.cats ?? []).forEach((k) => { cats[k] = (cats[k] || 0) + 1; }));
      const cat = PS.roleCat !== 'all' && cats[PS.roleCat] ? PS.roleCat : 'all';
      const shownRoles = ofAge.filter((j) => cat === 'all' || (j.cats ?? []).includes(cat));
      const undated = age === 'all' ? 0 : placed.filter((j) => daysOld(j, p.asOf) === null).length;
      rolesSec = sec('Open roles', null,
        roles.length ? h('div', { class: 'rpick' }, Object.keys(cats).length > 1 || cat !== 'all' ? h('select', { class: 'se', 'aria-label': 'Role type', onchange: (e: Event & { target: HTMLSelectElement }) => { PS.roleCat = e.target.value; renderProfile(); } },
          h('option', { value: 'all' }, `Every role type · ${ofAge.length}`), CATEGORIES.filter((k) => cats[k.key]).map((k) => h('option', { value: k.key, selected: cat === k.key }, `${k.label} · ${cats[k.key]}`))) : null,
          ageSelect(age, (v) => { PS.age = v; renderProfile(); }, 'se')) : null,
        // Above the roles, as on the desktop (#441).
        roles.length ? h('div', { style: { margin: '8px 0' } }, whereControl(pf, (patch) => { ownWhere.set(profile(), patch.where); renderProfile(); }, where.hidden, { chips: true }),
          whereNote(pf, where.hidden) ? h('p', { class: 'hint' }, whereNote(pf, where.hidden)) : null,
          ownWhere.own() ? h('p', { class: 'hint' }, 'For this page only. ', h('button', { class: 'lk', type: 'button', onclick: () => { const own = ownWhere.own(); ownWhere.clear(); if (own) void ai.updateProfile({ where: own }).then(() => update()); } }, 'Use it in every list')) : null) : null,
        shownRoles.slice(0, PS.lim).map((j) => roleRow(j, c)),
        shownRoles.length > PS.lim ? h('button', { class: 'more', type: 'button', onclick: () => { PS.lim += 50; renderProfile(); } }, `Show more · ${shownRoles.length - PS.lim} left`) : null,
        !shownRoles.length && d ? h('p', { class: 'hint' }, roles.length ? 'No roles match these filters.' : 'No remote roles open right now.') : null,
        undated ? h('p', { class: 'hint' }, `${undated} role${undated === 1 ? '' : 's'} with no known date left out.`) : null,
        reportedN ? h('p', { class: 'hint' }, PS.showReported ? `Showing ${reportedN} you reported or hid. ` : `${reportedN} you reported or hid, hidden. `,
          h('button', { class: 'lk', type: 'button', onclick: () => { PS.showReported = !PS.showReported; renderProfile(); } }, PS.showReported ? 'Hide them' : 'Show them')) : null,
        d?.closed?.length ? h('button', { class: 'more', type: 'button', style: { marginTop: '8px' }, onclick: () => { PS.showClosed = !PS.showClosed; renderProfile(); } }, `${PS.showClosed ? 'Hide' : 'Show'} closed in 30 days (${d.closed.length})`) : null,
        PS.showClosed && d ? d.closed.map((j) => roleRow(j, c)) : null,
        !d ? h('div', { class: 'loading' }, 'Loading posted dates and links…') : null);
      rolesSec.querySelector('h2')!.textContent = rolesTitle(shownRoles.length, d ? roles.length : roles.length || c.open);
    } else if (c.tracked === 'page') {
      const pr = d?.page?.roles;
      const claude = ai.pageRoles(c);
      const list: { title: string; url?: string | null }[] | null | undefined = claude?.roles?.length ? claude.roles.map((r) => ({ title: r.title, url: claude.url })) : pr;
      rolesSec = sec('Open roles', tagUnk(claude ? 'Read by Claude' : 'Careers page'), list?.length ? list.map((r) => h('div', { class: 'role' }, h('a', { class: 'rt', href: safeUrl(r.url) ?? safeUrl(d?.page?.finalUrl) ?? safeUrl(d?.page?.url) ?? safeUrl(c.page?.url) ?? safeUrl(c.careers) ?? '#', target: '_blank', rel: 'noopener noreferrer' }, r.title, icon('ext'))))
        : h('p', { class: 'src' }, d?.page?.none ? 'The careers page says there are no openings right now.' : pr ? 'No open remote roles on its careers page right now. Ones in an office, and ones posted over a year ago, are left out.' : 'The roles on this page could not be read without AI. Open the careers page to see them.'));
    }

    const season = whenTheyHire(c, companies(), p);
    const prepare = sec('When they hire, and what to prepare', null, season ?? h('p', { class: 'hint' }, 'Too few dated roles in the last 12 months to say when it hires.'),
      h('div', { class: 'lbl sm', style: { marginTop: '12px' } }, 'Ideas to prepare'), prepareBlock(c, d, { profile: profile(), getKey: () => (ai?.hasKey() ? ai.apiKey : ''), addSpend: (usd: number) => ai?.addSpend(usd) }));

    const evidence = sec('Research evidence', null,
      h('p', { class: 'src' }, c.basis ?? ''), safeUrl(c.ev) ? h('a', { href: c.ev, target: '_blank', rel: 'noopener noreferrer', class: 'lk', style: { marginTop: '4px' } }, 'Open source', icon('ext')) : null,
      c.quote ? h('p', { class: 'quote' }, `“${c.quote}”`) : null,
      (c.flags ?? []).map((k) => h('div', { class: 'flag' }, h('span', null, '▲'), h('span', null, FLAGS[k] ?? k))),
      d?.boards?.length ? h('div', { class: 'boards', style: { marginTop: '12px' } }, h('div', { class: 'lbl sm', style: { marginBottom: '4px' } }, 'Read every hour from'),
        d.boards.map((b) => h('div', null, h('span', null, `${PLATFORM[b.platform] ?? b.platform} · `, h('span', { class: 'm' }, b.token)), h('span', { class: 'm mut' }, b.status === 'ok' ? `${b.jobCount} jobs` : b.status)))) : null);
    const writing = noteSec?.id === c.id && noteSec.el.contains(activeEl());
    const note = writing ? noteSec!.el : sec('Private note', null,
      h('textarea', { class: 'note', id: 'pnote', 'aria-label': 'Private note', rows: '2', placeholder: 'Who you know there, when to check back', value: mine.notes[c.id] ?? '', oninput: (e: Event & { target: HTMLTextAreaElement }) => { if (e.target.value) mine.notes[c.id] = e.target.value; else delete mine.notes[c.id]; save(); } }));
    const news = d?.news?.length ? sec('News and releases', h('span', { class: 'tag real' }, 'Feeds'),
      h('ul', { class: 'news' }, d.news.slice(0, 4).map((n) => h('li', null, safeUrl(n.url) ? h('a', { href: n.url, target: '_blank', rel: 'noopener noreferrer' }, n.title) : n.title, h('span', { class: 'm mut' }, fmtDay(n.day)), summaryControl({ url: safeUrl(n.url), title: n.title, company: c.name }, { getKey: () => (ai?.claudeKey ?? ''), addSpend: (usd: number) => ai?.addSpend(usd) }))))) : null;

    const brief = projectBrief(c, d, profile(), p.asOf, (j) => isRemoteRole(j) && !isHidden({ id: j.id, url: j.url }));
    const project = d || !hasBoard ? foldSection(sec('A project to show them', null, projectBlock(c, d, brief, { profile: profile(), getKey: () => (ai?.hasKey() ? ai.apiKey : ''), addSpend: (usd: number) => ai?.addSpend(usd) })), projectKey(brief, c)) : null;
    // The roles come first, and every other section is one line until it is opened (#436 to #439).
    foldSection(eligSec, gTot ? `${geo.yes} of ${gTot} role${gTot === 1 ? '' : 's'} open to you` : 'Where it hires');
    foldSection(prof, profileKey(c, REMOTE[c.remote!], stack.length > 0));
    foldSection(heat, c.months ? `${sum(c.monthTotals!)} roles posted` : 'No history');
    foldSection(activity, hasBoard ? activityKey(c) : 'No job board, so no history');
    if (depts) foldSection(depts, [...dept].sort((a, b) => b.n - a.n).slice(0, 2).map((x) => `${x.label} ${x.n}`).join(' · '));
    foldSection(prepare, hiringKey(c, companies(), p));
    foldSection(evidence, d?.boards?.length ? `Read from ${[...new Set(d.boards.map((b) => PLATFORM[b.platform] ?? b.platform))].join(', ')}` : 'Where the facts come from');
    if (!writing) foldSection(note, mine.notes[c.id]?.trim() || 'Add one: only you see it');
    noteSec = { id: c.id, el: note };
    if (news) foldSection(news, newsKey(d, ''));

    // Owner tools (admin.ts) are app.css-styled light-DOM elements shown through a slot.
    hostEl.querySelector(':scope > [slot=ctools]')?.remove();
    const tools = owner?.signedIn ? owner.companyTools(c) : null;
    if (tools) { tools.setAttribute('slot', 'ctools'); hostEl.append(tools); }
    const failed = !d && ctx.detailFailed?.(c.id);
    const retry = failed ? h('p', { class: 'callout', role: 'alert' }, 'This company’s details could not be loaded. ', h('button', { class: 'more', type: 'button', onclick: () => { loadDetail(c.id, { retry: true }); renderProfile(); } }, 'Retry')) : null;
    const worth = foldSection(sec('Is it worth applying?', null, ctx.effort.section(c)), ctx.effort.keyLine(c));
    put(profEl, pbar, head, retry, rolesSec, worth, kpi, project, h('div', { class: 'pcols' }, eligSec, prof, heat, activity, depts), prepare, evidence, news, note,
      tools ? h('div', { class: 'otools' }, h('slot', { name: 'ctools' })) : null);
    if (!d && !failed) loadDetail(c.id);
  }
  function roleRow(j: ProfileRole, c: Company) {
    const ap = ctx.tracker.isApplied({ id: j.id });
    const hid = isHidden({ id: j.id ?? null, url: j.url });
    const e = eligOf(j);
    return h('div', { class: 'role', 'data-job': String(j.id) },
      safeUrl(j.url) ? h('a', { class: 'rt', 'data-job-title': j.title, href: j.url, target: '_blank', rel: 'noopener noreferrer' }, j.title, icon('ext')) : h('span', { class: 'rt', 'data-job-title': j.title }, j.title),
      h('div', { class: 'rm' }, h('span', null, j.location || 'Location not given'), ctx.intel?.reach(j, c),
        j.posted || j.url ? (() => { const pl = postedLabel(j); return h('span', { class: 'm', title: pl.tip }, '· ' + pl.text); })() : null,
        j.state && j.state !== 'open' ? h('span', { class: 'st ' + j.state }, j.state === 'closed' ? 'closed ' + fmtDay(j.closedOn) : j.state) : null),
      j.state === 'closed' ? null : ctx.effort.roleLine(j.id, c),
      h('div', { class: 'rb' }, eligBadges(e, true),
        j.state === 'closed' ? null : h('span', { class: 'ra' },
          j.id ? h('button', { class: 'ab sm', type: 'button', title: 'Read the full posting', 'aria-label': 'Read', onclick: () => ai.openPosting(j.id) }, icon('doc')) : null,
          ap ? null : quickApplyBtn(jobFrom(j, { company: c.id, companyName: c.name }), 'ab sm'),
          ctx.tracker && !ap ? saveIcon(jobFrom(j, { company: c.id, companyName: c.name })) : null,
          h('button', { class: 'ab sm', type: 'button', title: customizeTip(), onclick: () => customizeResume(jobFrom(j, { company: c.id, companyName: c.name })) }, 'Customize résumé'),
          h('button', { class: 'ab sm', 'data-act': 'applied', type: 'button', 'aria-pressed': String(ap), 'aria-label': ap ? 'Applied' : 'Mark applied', onclick: () => { markApplied({ id: j.id ?? null, title: j.title, company: c.id, companyName: c.name, url: j.url, cats: j.cats ?? [] }, !ap); renderProfile(); } }, icon('check'), ap ? 'Applied' : null),
          hid ? h('button', { class: 'ab sm', type: 'button', title: 'You reported or hid this role. Show it again in this browser; a GitHub issue stays open.', onclick: () => { ctx.unhide({ id: j.id ?? null, url: j.url }); renderProfile(); } }, 'Show again') : null)));
  }
  function saveIcon(job: Job) {
    const sv = !!ctx.tracker.get(job)?.savedAt;
    return h('button', { class: 'ab sm', 'data-act': 'save', type: 'button', 'aria-pressed': String(sv), 'aria-label': sv ? 'Saved in Applications' : 'Save to Applications', title: sv ? 'Saved in Applications. Tap to unsave.' : 'Save it to Applications without applying',
      onclick: () => { ctx.tracker.setSaved(job, !sv); renderProfile(); } }, icon('star', sv));
  }
  function openCompany(id: string) { location.hash = encodeURIComponent(id); }
  function closeCompany() {
    if (history.state?.fromApp) history.back();
    else location.hash = U.tab;
  }
  profEl.addEventListener('scroll', () => profBar?.classList.toggle('scrolled', profEl.scrollTop > 60), { passive: true });

  // ---------- sheets ----------
  const scrim = h('div', { class: 'scrim', onclick: () => closeSheet() });
  const sheet = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', tabindex: '-1', inert: true });
  let sheetBack: (() => void) | null = null;
  function openSheet(title: string, ...kids: Kid[]) {
    const first = !sheet.classList.contains('open');
    if (first) sheetBack = holdFocus();
    keepFocus([sheet], () => put(sheet, h('div', { class: 'shd' }, h('h2', { class: 'lbl' }, title), h('button', { class: 'ib', type: 'button', 'aria-label': 'Close', onclick: () => closeSheet() }, icon('close'))), ...kids));
    sheet.setAttribute('aria-label', title);
    scrim.classList.add('open'); sheet.classList.add('open');
    cover();
    if (first) sheet.focus({ preventScroll: true });
  }
  function closeSheet() {
    if (!sheet.classList.contains('open')) return;
    scrim.classList.remove('open'); sheet.classList.remove('open');
    cover();
    sheetBack?.(); sheetBack = null;
  }
  /** What the sheet or a profile covers cannot be reached, by the keyboard or a screen reader (#474). Dialogs of the page are over both. */
  function cover() {
    const up = sheet.classList.contains('open'), prof = profEl.classList.contains('open');
    sheet.inert = !up;
    profEl.inert = up || !prof;
    shell.inert = up || prof;
    tabbar.inert = up;
    for (const el of ctx.app.children) if (el !== hostEl) (el as HTMLElement).inert = up;
  }
  /** Quick profile edits, then the full Claude settings and owner sign-in as on the desktop. */
  function openSettings() {
    const pf = profile();
    const keepY = sheet.classList.contains('open') ? sheet.scrollTop : 0;
    const set = (patch: Partial<Profile>) => { ai.updateProfile(patch).then(() => { if (sheet.classList.contains('open')) openSettings(); }); };
    const tgl = (on: boolean, label: string, fn: () => void) => h('button', { class: 'tgl', type: 'button', role: 'switch', 'aria-checked': String(on), onclick: fn }, h('span', null, label), h('span', { class: 'sw2' }));
    const catCount: Record<number, number> = {};
    (ai.data.open ?? []).forEach((p: Candidate) => (p._cats ??= categoriesOf(p.title)).forEach((i) => { catCount[i] = (catCount[i] || 0) + 1; }));
    const cats = pf.categories ?? [];
    const top = CATEGORIES.map((c, i) => ({ ...c, n: catCount[i] ?? 0 })).filter((c) => c.n || cats.includes(c.key)).sort((a, b) => b.n - a.n).slice(0, Math.max(18, cats.length));
    const d = ai.data;
    openSheet('Profile and settings',
      h('div', { class: 'fld' }, h('label', { class: 'lbl sm', for: 'citizenship' }, 'Citizenship'),
        h('input', { type: 'text', id: 'citizenship', value: pf.citizenship ?? '', placeholder: 'e.g. United States', autocomplete: 'off', onchange: (e: Event & { target: HTMLInputElement }) => set({ citizenship: e.target.value.trim() }) })),
      h('div', { class: 'fld' }, h('span', { class: 'lbl sm' }, 'Which roles to list'), whereControl(pf, set, null, { chips: true })),
      h('div', { class: 'fld', style: { marginTop: '14px' } }, h('span', { class: 'lbl sm' }, 'Role types you want · none = every kind'),
        h('div', { class: 'frow', style: { marginTop: 0 } }, top.map((c) => h('button', { class: 'chip sm', type: 'button', 'aria-pressed': String(cats.includes(c.key)),
          onclick: () => set({ categories: cats.includes(c.key) ? cats.filter((k) => k !== c.key) : [...cats, c.key] }) }, c.label, c.n ? h('span', { class: 'm' }, num(c.n)) : null)))),
      h('div', { class: 'fld' }, h('label', { class: 'lbl sm', for: 'stack' }, 'Your skills and tools'),
        h('input', { type: 'text', id: 'stack', value: (pf.stack ?? []).join(', '), placeholder: 'e.g. react, nodejs, postgres', onchange: (e: Event & { target: HTMLInputElement }) => set({ stack: e.target.value.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean) }) })),
      ctx.prefs ? h('button', { class: 'more', type: 'button', onclick: () => { closeSheet(); ctx.prefs!.open({ back: { label: 'Settings', go: () => openSettings() } }); } }, 'All preferences: languages, level, regions and title words') : null,
      h('div', { class: 'fld' }, landing.field(TABS)),
      h('div', { class: 'fld' }, h('span', { class: 'lbl sm' }, '✦ AI'),
        h('p', { class: 'src mut', style: { margin: 0 } }, 'With your own API key, an AI checks where each role can be done from and scores it against your profile. The key stays in this browser.'),
        h('p', { class: 'keyline' }, d.hasKey ? `Key saved · ${d.summary}` : 'No key saved.'),
        h('button', { class: 'more', type: 'button', onclick: () => { closeSheet(); ai.openSettings(d.hasKey ? undefined : 'key'); } }, d.hasKey ? 'AI settings, about you and spend' : 'Add API key and full profile')),
      h('div', { class: 'fld' }, h('span', { class: 'lbl sm' }, 'Your data'),
        h('p', { class: 'src mut', style: { margin: 0 } }, 'Kept in this browser only.'),
        h('button', { class: 'more', type: 'button', onclick: () => { closeSheet(); ai.openData(); } }, 'Export, import or erase everything')),
      h('div', { class: 'fld' }, h('span', { class: 'lbl sm' }, 'Owner'),
        h('button', { class: 'more', type: 'button', onclick: () => { closeSheet(); owner.open(); } }, owner.signedIn ? 'Admin' : 'Owner sign-in'),
        owner.signedIn && ctx.newIssue ? h('button', { class: 'more', type: 'button', style: { marginTop: '8px' }, onclick: () => { closeSheet(); ctx.newIssue!(); } }, '+ New issue') : null,
      ),
      ctx.openResearch ? h('div', { class: 'fld' }, h('span', { class: 'lbl sm' }, 'More job boards'),
        h('p', { class: 'src mut', style: { margin: 0 } }, 'Claude searches other job boards, like Himalayas and Jobicy, with your own Claude key. What it finds is listed in Opportunities.'),
        h('button', { class: 'more', type: 'button', onclick: () => { closeSheet(); ctx.openResearch!(); } }, '🔎 More job boards')) : null,
      ctx.help ? h('button', { class: 'more', type: 'button', onclick: () => { closeSheet(); ctx.help!(); } }, 'How to use Borderless') : null,
      ctx.babyMode ? h('button', { class: 'more', type: 'button', onclick: () => { closeSheet(); ctx.babyMode!(); } }, '🍼 Baby mode: use it with your voice') : null,
      h('p', { class: 'hint' }, 'Everything here is saved in this browser only and shared with the desktop layout.'),
      h('div', { class: 'setlinks' }, h('a', { href: '/features' }, 'Features'), h('a', { href: '/about' }, 'About'), h('a', { href: '/privacy' }, 'Privacy'), h('a', { href: 'https://github.com/ba5eem/borderless', target: '_blank', rel: 'noopener noreferrer' }, 'Source')));
    sheet.scrollTop = keepY;
  }

  // ---------- shell + routing ----------
  const tabName = () => TABS.find(([k]) => k === U.tab)![1];
  const shell = h('div', { class: 'shell' });
  const tabbar = h('nav', { class: 'tabbar', 'aria-label': 'Sections' });
  const scrollY: Partial<Record<Area, number>> = {};
  let cur: View | null = null;
  function drawTabs() {
    tabbar.replaceChildren(...TABS.map(([k, t]) => h('button', { type: 'button', 'data-area': k, 'aria-current': U.tab === k ? 'page' : null, onclick: () => go(k) },
      icon(TAB_ICON[k]), h('span', { class: 'tl' }, t))));
  }
  function go(tab: Area) {
    if (tab !== U.tab) landing.noteFirst(tab);
    if (location.hash.slice(1) !== tab) location.hash = tab; else route();
  }
  /** Re-renders the open tab in place, keeping focus and scroll (search typing, toggles). */
  function update() {
    if (!cur) return;
    const y = window.scrollY;
    const keepChips = [...shell.querySelectorAll('.chips')].map((x) => x.scrollLeft);
    render(false);
    window.scrollTo(0, y);
    shell.querySelectorAll('.chips').forEach((x, i) => { x.scrollLeft = keepChips[i] ?? 0; });
    if (profId) { const py = profEl.scrollTop; renderProfile(); profEl.scrollTop = py; }
  }
  /**
   * Your records changed. Opportunities looks after its own rows (#477); anything else is drawn again.
   */
  function tracked() { if (U.tab !== 'opportunities' || U.opp === 'matches' || !ctx.opps || profId) update(); }
  const render = (animate = true) => keepFocus([shell, tabbar, hostEl], () => drawTab(animate));
  /** After a pause in the search box, or at once on Enter (#529): the list, and not the tabs, the bar or a company's page. */
  function drawSearch() {
    clearTimeout(typed); typed = undefined;
    if (!cur?.found) { update(); return; }
    const y = window.scrollY, keep = [...shell.querySelectorAll('.chips')].map((x) => x.scrollLeft);
    keepFocus([shell], () => cur!.found!());
    window.scrollTo(0, y);
    shell.querySelectorAll('.chips').forEach((x, i) => { x.scrollLeft = keep[i] ?? 0; });
  }
  function drawTab(animate: boolean) {
    clearTimeout(typed); typed = undefined; // this drawing has the search in it
    cur?.cleanup?.();
    cur = { discover: discoverView, watchlist: watchView, opportunities: oppView, applications: appsView, career: careerView, intelligence: intelView }[U.tab]();
    if (!animate) cur.style.animation = 'none';
    shell.replaceChildren(cur);
    drawTabs();
  }
  function route() {
    let hash = '';
    try { hash = currentId(decodeURIComponent(location.hash.slice(1))); } catch { hash = ''; }
    // Links and the iOS app may still use the tabs from before the areas.
    if (LEGACY_TABS[hash]) {
      if (hash === 'matches') U.opp = 'matches';
      hash = LEGACY_TABS[hash];
      history.replaceState(history.state, '', '#' + hash);
    }
    if (!TABS.some(([k]) => k === hash) && byId().has(hash)) {
      if (!cur) render(false);
      if (profId !== hash) { ctx.tracker?.viewCompany?.(hash); profId = hash; ownWhere.clear(); Object.assign(PS, { roleCat: 'all', age: null, lim: 25, showClosed: false }); renderProfile(); profEl.scrollTop = 0; }
      const first = !profEl.classList.contains('open');
      if (first) profBack = holdFocus();
      profEl.classList.add('open'); document.documentElement.style.overflow = 'hidden';
      cover();
      if (first) profEl.focus({ preventScroll: true });
      return;
    }
    const closed = profId;
    if (profId) hostEl.querySelector(':scope > [slot=ctools]')?.remove();
    profEl.classList.remove('open'); document.documentElement.style.overflow = ''; profId = null;
    cover();
    // Back from a profile: the row you opened it from has the focus again, where you left it.
    const row = closed ? shell.querySelector<HTMLElement>(`[data-co="${CSS.escape(closed)}"]:is(button), [data-co="${CSS.escape(closed)}"] [data-co-open]`) : null;
    if (row) row.focus({ preventScroll: true }); else if (closed) profBack?.();
    profBack = null;
    const tab = TABS.some(([k]) => k === hash) ? hash as Area : U.tab;
    if (tab !== U.tab || !cur) {
      if (cur) scrollY[U.tab] = window.scrollY;
      U.tab = tab;
      render();
      window.scrollTo(0, scrollY[tab] ?? 0);
    }
  }
  window.addEventListener('hashchange', () => {
    // Remember that the profile was opened from inside the app, so Back can pop it.
    const h0 = location.hash.slice(1);
    if (h0 && !TABS.some(([k]) => k === h0) && !history.state?.fromApp) history.replaceState({ fromApp: true }, '');
    route();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return;
    if (sheet.classList.contains('open')) closeSheet(); else if (profId) closeCompany();
  });

  // The shell: a shadow root with its own stylesheet. The Claude run bar is the desktop's own
  // element, shown in the Matches tab through a slot.
  const hostEl = h('div', { class: 'mb-host' });
  const root = hostEl.attachShadow({ mode: 'open' });
  // intel.css is for Watchlist, Compare, Trends and Skills (intel.ts). Nothing is drawn before both are here: without one of them it jumped (#539).
  const sheets = ['intel.css', 'mobile.css'].map((href) => h('link', { rel: 'stylesheet', href }));
  const cssReady = Promise.all(sheets.map((css) => new Promise<unknown>((r) => { css.onload = r; css.onerror = r; })));
  root.append(...sheets);
  ai.bar.setAttribute('slot', 'run');
  hostEl.append(ai.bar);
  ctx.app.append(hostEl); // the stylesheet only loads once the shadow root is in the document
  await cssReady;
  root.append(shell, tabbar, profEl, scrim, sheet);
  // The browser's own bar has the colour of the theme too (#528).
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!.content = getComputedStyle(hostEl).getPropertyValue('--status').trim() || getComputedStyle(hostEl).getPropertyValue('--bg').trim();
  // hostEl stays in the document: taken out and put back it loads its stylesheets a second time, and is drawn without them (#539).
  for (const el of [...ctx.app.children]) if (el !== hostEl) el.remove();
  // Coming from the desktop layout (a rotation or a resize, #149): the same area and view, the
  // company you had opened, the same rows in view and the same focus.
  const hand = ctx.handoff;
  if (hand) {
    if (TABS.some(([k]) => k === hand.area)) U.tab = hand.area as Area;
    if (areaOf(hand.view!) === 'opportunities') U.opp = hand.view!;
    if (areaOf(hand.view!) === 'intelligence') U.intel = hand.view!;
    history.replaceState(null, '', '#' + encodeURIComponent(hand.sel && byId().has(hand.sel) ? hand.sel : U.tab));
  } else if (!location.hash.slice(1) && landing.start()) history.replaceState(null, '', '#' + landing.start());
  route();
  if (hand) restore(hand);

  function restore({ anchor, focus }: Handoff) {
    const find = (id: string) => shell.querySelector<HTMLElement>(`[data-co="${CSS.escape(id)}"]`);
    if (anchor && U.tab === 'discover' && list().some((c) => c.id === anchor)) {
      let el = find(anchor);
      for (let more = shell.querySelector<HTMLButtonElement>('.mxfoot .more'); !el && more && !more.hidden; el = find(anchor)) more.click();
      if (el) window.scrollTo(0, Math.max(0, el.getBoundingClientRect().top + window.scrollY - (shell.querySelector<HTMLElement>('.mxh')?.offsetHeight ?? 30)));
    }
    const f = focus ?? '';
    const el = f === 'search' ? shell.querySelector<HTMLElement>('input[type=search]') : f.startsWith('co:') ? find(f.slice(3)) : f.startsWith('area:') ? tabbar.querySelector<HTMLElement>(`[data-area="${CSS.escape(f.slice(5))}"]`) : null;
    el?.focus({ preventScroll: true });
  }

  return {
    update,
    tracked,
    // The three ways in from elsewhere; the phone's own tabs and rows do not come through here.
    go: (tab: Area) => { ctx.onNavigate?.(); go(tab); },
    root,
    /** The view on screen, for the explain mode (helpmode.ts). */
    view: () => (U.tab === 'opportunities' ? U.opp : U.tab === 'intelligence' ? U.intel : U.tab),
    /** What to carry to the desktop layout when the breakpoint is crossed. */
    handoff() {
      const a = root.activeElement as HTMLInputElement | null;
      const focus = a?.type === 'search' ? 'search' : a?.dataset?.co ? `co:${a.dataset.co}` : a?.dataset?.area ? `area:${a.dataset.area}` : null;
      const anchor = U.tab === 'discover' ? [...shell.querySelectorAll<HTMLElement>('[data-co]')].find((r) => r.getBoundingClientRect().bottom > 60)?.dataset.co ?? null : null;
      const view = U.tab === 'opportunities' ? U.opp : U.tab === 'intelligence' ? U.intel : U.tab === 'discover' ? null : U.tab;
      return { area: U.tab, view, sel: profId, anchor, focus };
    },
    area: () => U.tab,
    company: () => profId,
    open: (id: string) => { ctx.onNavigate?.(); closeSheet(); openCompany(id); },
    /** Shows a view of the Intelligence tab, from wherever you are (#330). */
    openIntel: (view: IntelView) => { ctx.onNavigate?.(); closeSheet(); U.intel = view; go('intelligence'); if (!profId) update(); },
    onDetail(id: string) {
      if (profId === id) { const py = profEl.scrollTop; renderProfile(); profEl.scrollTop = py; }
      if (U.tab === 'watchlist' && mine.watch[id] && !profId) update();
    },
  };
}
