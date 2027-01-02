// Opportunities (issue #150): search open roles by title across every employer, with no account
// and no Claude key, grouped by employer. It reuses the compact /api/open index the browser
// already loads (titles, locations, job systems, and the roles read off careers pages), so
// links, facts and descriptions are fetched only for what is on screen or opened.
//
// Employer research stays first: the same search finds employers by name, including those
// with no openings, and each group links to the company's page. A role says where its listing
// comes from (a job board read every hour, or a careers page that only gives titles) and why it
// may or may not be open to you, with the evidence, read from the location line when no one
// has checked it.

import { h, ext, fmtDay, num } from './dom.ts';
import { startupEl } from './startup.ts';
import { categoriesOf, CATEGORIES } from './categories.ts';
import { jobActions, jobFrom, factChips, coverageText, ageSelect, freshClass, ageText, postedLabel, isRemoteRole, PLATFORM, appliedBefore } from './jobui.ts';
import { whereReason } from './explain.ts';
import { ageShows } from './age.ts';
import { reachKind } from './filters.ts';
import { unsuited } from './seeker.ts';
import { keepFocus, putChildren } from './keepfocus.ts';
import { createLast } from './last.ts';
import { loadBriefs, briefOf, onBriefs } from './links.ts';
import { itemAt } from './sure.ts';
import { whereTally, whereControl, whereNote } from './where.ts';
import { namesPlace } from './search/conditions.ts';
import type { Wants } from './search/understand.ts';
import { fold, titleMatcher } from './query.ts';
import type { Kid } from './dom.ts';
import type { Reach } from './where.ts';
import type { Tracker } from './tracker.ts';
import type { Search } from './search/client.ts';
import type { Describe } from './search/ui.ts';
import type { AiLabel, Company, Day, Job, Mine, OpenList, OpenRole, OpenRoles, Profile, WorldwideLabel } from './types.ts';

export { titleMatcher };

/** A role in the search: a board's posting, or a title read off a careers page (`id` null). */
export interface ListedRole extends Omit<OpenRole, 'id' | 'firstSeen' | 'hash' | 'limit'> {
  kind: 'board' | 'page';
  id: number | null;
  firstSeen: Day | null;
  hash?: string;
  limit?: OpenRole['limit'];
  url?: string | null;
  /** The careers page it was read from. */
  page?: string | null;
  /** Its role types, worked out once (catsOf). */
  _ck?: string[];
}
type Named = Pick<Company, 'id' | 'name'> & { aliases?: string[] };
export interface RoleGroup { key: string; companies: string[]; roles: ListedRole[]; byName: boolean; byTitle: number; total: number }

// ---------- search (no DOM) ----------

/** Whether a company's name, id or one of its aliases contains the query. */
export function employerMatcher(q: string): ((c: Named) => boolean) | null {
  const t = fold(q).trim();
  if (!t) return null;
  return (c: Named) => fold(c.name).includes(t) || String(c.id).includes(t) || (c.aliases ?? []).some((a) => fold(a).includes(t));
}

/**
 * Every role in the index as one list: job-board postings, then roles read off careers pages
 * (no id; the page's link stands in for one they lack). `pages` maps a company to
 * [title, link] pairs; `pageUrl(company)` is the careers page.
 */
export function indexRoles(open: OpenRole[], pages: OpenList['pages'] = {}, pageUrl: (company: string) => string | null = () => null): ListedRole[] {
  const out = open.map((p): ListedRole => ({ ...p, kind: 'board' }));
  for (const [company, list] of Object.entries(pages ?? {})) {
    for (const [title, url, posted] of list) out.push({ kind: 'page', id: null, title, posted, url: url ?? null, page: pageUrl(company), companies: [company], location: null, workplace: null, firstSeen: null, platform: null });
  }
  return out;
}

/** The employer group of a role: the companies that share its board, so a shared role counts once. */
export const groupKey = (r: Pick<OpenRole, 'companies'>) => [...r.companies].sort().join('|');

/**
 * Searches roles by title and employers by name. `allowed`: the companies the current filters
 * show. `keep(role)`: the role filters (role type, remote, where you can work). Returns groups
 * of matching roles by employer, each with its visible and total counts, the employers found by
 * name that list no roles, and the totals: roles and employers, each counted once.
 */
export function searchRoles<C extends Named>({ roles, companies, allowed = null, q = '', keep = () => true }: { roles: ListedRole[]; companies: C[]; allowed?: Pick<Company, 'id'>[] | null; q?: string; keep?: (r: ListedRole) => boolean }) {
  const okCo = allowed ? new Set(allowed.map((c) => c.id)) : null;
  const byTitle = titleMatcher(q), byName = employerMatcher(q);
  const named = new Set(byName ? companies.filter(byName).map((c) => c.id) : []);
  const totals = new Map<string, number>(), groups = new Map<string, Omit<RoleGroup, 'total'>>();
  for (const r of roles) {
    if (okCo && !r.companies.some((id) => okCo.has(id))) continue;
    const key = groupKey(r);
    totals.set(key, (totals.get(key) ?? 0) + 1);
    const nameHit = r.companies.some((id) => named.has(id));
    const titleHit = byTitle ? byTitle(r.title) : !q.trim();
    if (!(titleHit || nameHit) || !keep(r)) continue;
    let g = groups.get(key);
    if (!g) groups.set(key, g = { key, companies: [...r.companies].sort(), roles: [], byName: false, byTitle: 0 });
    g.roles.push(r);
    if (nameHit) g.byName = true;
    if (titleHit && byTitle) g.byTitle++;
  }
  const list = [...groups.values()].map((g): RoleGroup => ({ ...g, total: totals.get(g.key) ?? g.roles.length }));
  // Title matches first, then by how many roles match, newest first inside a group.
  list.sort((a, b) => b.byTitle - a.byTitle || b.roles.length - a.roles.length || a.key.localeCompare(b.key));
  for (const g of list) g.roles.sort((a, b) => { const x = b.firstSeen ?? '', y = a.firstSeen ?? ''; return x > y ? 1 : x < y ? -1 : String(a.title).localeCompare(String(b.title)); });
  const inGroups = new Set(list.flatMap((g) => g.companies));
  const empty = companies.filter((c) => named.has(c.id) && !inGroups.has(c.id) && (!okCo || okCo.has(c.id)));
  return {
    groups: list,
    empty,
    roleCount: list.reduce((a, g) => a + g.roles.length, 0),
    employerCount: new Set(list.flatMap((g) => g.companies)).size,
    groupCount: list.length,
    total: [...totals.values()].reduce((a, n) => a + n, 0),
  };
}

/** The role-type keys of a title. */
export const catsOf = (r: Pick<ListedRole, 'title' | '_ck'>) => (r._ck ??= categoriesOf(r.title).map((i) => itemAt(CATEGORIES, i).key));

// ---------- view ----------
/** A role another job board gave you (newjobs.ts). */
export interface OutsideRole { title: string; companyName?: string | null; url?: string | null }
export interface OpportunitiesContext<P extends OutsideRole = OutsideRole> {
  /** "Help me choose" (#414). */
  choose(): unknown;
  ai: {
    readonly data: { open: OpenRoles | null; error: string; lastVisit: Day | null };
    readonly profile: Profile;
    labelOf(id: number): AiLabel | WorldwideLabel | null | undefined;
    updateProfile(patch: Partial<Profile>): Promise<unknown>;
    refresh(): unknown;
  };
  tracker: Tracker;
  mine: Mine;
  save: () => void;
  companies: () => Company[];
  allowed: () => Company[];
  getCat: () => string;
  setCat: (key: string) => void;
  /** How new a role must be (age.ts, #512): the same choice as in the header. */
  getAge?: () => string;
  setAge?: (age: string) => void;
  openCompany: (id: string, cat: string) => void;
  openPosting: (id: number) => void;
  openResearch: () => void;
  companyName: (id: string) => string;
  onTracked: () => void;
  outside?: () => P[];
  outsideRow: (p: P) => Kid;
  /** The search by meaning (#588), and what draws it: loaded when it is first chosen. */
  search?: { of: Search; ui: () => Promise<typeof import('./search/ui.ts')>; openPrefs?: () => unknown } | null;
  closeness?: { like(q: string, roles: OpenRole[], then: () => void): [id: number, score: number][] | null } | null;
}
export type Opportunities = ReturnType<typeof createOpportunities>;
type Switch = 'remoteOnly' | 'newOnly' | 'hideApplied' | 'showHidden' | 'showOff' | 'filters' | 'allOut';
/** What the view shows now. The roles are set by the first paint that has them. */
interface ViewState extends Record<Switch, boolean> { mode: 'titles' | 'describe'; q: string; src: string; lim: number; open: Set<string>; roles: ListedRole[]; _open?: OpenRoles }
/** What the filters hid. */
interface Seen { hidden: number; off: number }
type Tally = ReturnType<typeof whereTally>;
/**
 * What is worked out once for a role and holds until your profile or the role's label changes (#477): each is another
 * object then. New data makes new roles, so nothing of an older scan stays.
 */
interface Known { pf: Profile; label: AiLabel | WorldwideLabel | null | undefined; reach: Reach; off: boolean; remote: boolean }
/** Roles of an employer shown before "Show all". */
const PER = 5;
/** How long the search waits for the next letter (#477). */
const TYPING_MS = 150;
/**
 * The Opportunities view. A self-contained element with its own search box and filters, so it
 * can be mounted anywhere (the desktop view bar today; top-level navigation later, #147).
 * ctx: { ai, tracker, mine, save, companies(), allowed(), getCat(), setCat(key), openCompany(id, cat),
 *        openPosting(id), companyName(id), onTracked() }
 */
export function createOpportunities<P extends OutsideRole = OutsideRole>(ctx: OpportunitiesContext<P>) {
  const O: ViewState = { mode: 'titles', q: '', src: 'all', remoteOnly: true, newOnly: false, hideApplied: false, showHidden: false, showOff: false, lim: 25, open: new Set(), roles: [], allOut: false, filters: false };
  const input = h('input', { type: 'search', class: 'search opp-q', 'aria-label': 'Search role titles or employers', placeholder: 'Search role titles or employers, e.g. Backend Engineer or Customer Support',
    oninput: (e: Event & { target: HTMLInputElement }) => { O.q = e.target.value; O.lim = 25; O.open.clear(); clearTimeout(typed); typed = setTimeout(() => { if (root.isConnected) paint(); }, TYPING_MS); } });
  const getAge = () => ctx.getAge?.() ?? 'all';
  const found = createLast<{ roles: number; employers: number }>();
  let typed: ReturnType<typeof setTimeout> | undefined;
  // The search box stays in its place while the rest is drawn again, so what you type goes on in it.
  const filtersBtn = h('button', { class: 'sg sm opp-fbtn', type: 'button', title: 'Role type, where you can work from, where the listing comes from, new and applied', onclick: () => { O.filters = !O.filters; paint(); } });
  const searchRow = h('div', { class: 'opp-row' }, input, filtersBtn);
  let describe: Describe | null = null, asking: Promise<unknown> | null = null, was: unknown[] | null = null;
  const modes = h('div', { class: 'opp-row opp-mode', role: 'group', 'aria-label': 'How to search' });
  /** Titles, or your own words (#588). */
  function setMode(mode: ViewState['mode']) {
    O.mode = mode;
    if (mode === 'describe' && !describe && ctx.search) asking ??= ctx.search.ui().then((m) => {
      if (!ctx.search) return;
      describe = m.createDescribe({ search: ctx.search.of, keep: describeKeep, row: hitRow, onChange: () => { if (root.isConnected && O.mode === 'describe') paint(); }, openPrefs: ctx.search.openPrefs });
      if (root.isConnected) { paint(); describe.input.focus(); }
    }).catch((err) => { asking = null; console.warn('Describe it:', err); O.mode = 'titles'; if (root.isConnected) paint(); });
    paint();
    if (mode === 'describe') describe?.input.focus(); else input.focus();
  }
  function drawModes() {
    modes.replaceChildren(...([['titles', 'Titles and employers', 'Find words in role titles and employer names'], ['describe', 'Describe it', 'Say in your own words what you are after. Runs in this browser, no AI key.']] as const).map(([k, t, tip]) =>
      h('button', { class: 'sg sm' + (O.mode === k ? ' on' : ''), type: 'button', title: tip, 'aria-pressed': String(O.mode === k), onclick: () => { if (O.mode !== k) setMode(k); } }, t)));
  }
  const head = h('div', { class: 'mhead opp-head' }, searchRow);
  const body = h('div', { class: 'opp-body' });
  const root = h('div', { class: 'opps' }, head, body);
  let mounted = false;

  let byId: { C: Company[] | null; map: Map<string, Company> } = { C: null, map: new Map() };
  const coById = () => { const C = ctx.companies(); if (byId.C !== C) byId = { C, map: new Map(C.map((c) => [c.id, c])) }; return byId.map; };
  const nameOf = (ids: string[]) => ids.map(ctx.companyName).join(' / ');

  const known = new WeakMap<ListedRole, Known>();
  function knownOf(r: ListedRole): Known {
    const pf = ctx.ai.profile, label = r.id === null ? null : ctx.ai.labelOf(r.id), k = known.get(r);
    if (k && k.pf === pf && k.label === label) return k;
    // A careers-page role gives a title only, so where it can be done from is not stated.
    const reach = reachKind(r.kind === 'board' ? { label, location: r.location, workplace: r.workplace, limit: r.limit } : { location: '', workplace: null }, pf);
    const now = { pf, label, reach, remote: k?.remote ?? isRemoteRole(r), off: k?.pf === pf ? k.off : !!unsuited(r.title, pf) };
    known.set(r, now);
    return now;
  }
  const isHidden = (r: ListedRole, job: Job) => ctx.tracker.isHidden({ ...job, companies: r.companies }) || (r.id !== null && !!ctx.mine.hidden[r.id]);

  function keepFn(seen: Seen, where: Tally) {
    const cat = ctx.getCat(), age = getAge();
    const lv = ctx.ai.data.lastVisit;
    return (r: ListedRole): boolean => {
      if (cat !== 'all' && !catsOf(r).includes(cat)) return false;
      if (O.src !== 'all' && r.kind !== O.src) return false;
      if (!ageShows(r, age)) return false;
      if (O.remoteOnly && r.kind === 'board' && !isRemoteRole(r)) return false;
      if (O.newOnly && (!lv || !r.firstSeen || r.firstSeen < lv)) return false;
      // A posting's record is under its id: its link and its employers' names are not asked for (#477).
      const job = r.id === null ? jobOf(r) : { id: r.id, title: r.title, company: r.companies[0] };
      if (O.hideApplied && ctx.tracker.isApplied(job)) return false;
      if (!O.showHidden && isHidden(r, job)) { seen.hidden++; return false; }
      // Your level and languages (⚙ Preferences, seeker.ts): only what a title says counts (#256).
      const k = knownOf(r);
      if (!O.showOff && k.off) { seen.off++; return false; }
      // Worldwide first: the Where filter (where.ts).
      return where.keepKind(k.reach);
    };
  }
  // ---------- "Describe it" (search/ui.ts, #588) ----------
  /** The page's filters, where the sentence says nothing of its own. */
  function describeKeep(w: Wants) {
    const age = getAge(), where = whereTally(ctx.ai.profile), okCo = new Set(ctx.allowed().map((c) => c.id)), at = boards();
    return (p: OpenRole): boolean => {
      const r = at.get(p.id);
      if (!r || !r.companies.some((id) => okCo.has(id))) return false;
      const k = knownOf(r);
      // The cheap questions first: this runs for every open role.
      if (!k.remote || (!O.showOff && k.off && !w.levels.length) || !(namesPlace(w) || where.keepKind(k.reach))) return false;
      if (w.days === null && !ageShows(r, age)) return false;
      const job = { id: p.id, title: r.title, company: r.companies[0] };
      return !((O.hideApplied && ctx.tracker.isApplied(job)) || (!O.showHidden && isHidden(r, job)));
    };
  }
  let onBoards: { roles: ListedRole[] | null; map: Map<number, ListedRole> } = { roles: null, map: new Map() };
  function boards() {
    const d = ctx.ai.data;
    if (d.open && O._open !== d.open) { O._open = d.open; O.roles = indexRoles(d.open, d.open.pages, pageUrl); }
    if (onBoards.roles !== O.roles) onBoards = { roles: O.roles, map: new Map(O.roles.flatMap((r): [number, ListedRole][] => (r.id === null ? [] : [[r.id, r]]))) };
    return onBoards.map;
  }
  const pageUrl = (id: string) => { const c = coById().get(id); return c?.page?.url ?? c?.careers ?? null; };
  const employerLine = (r: ListedRole) => h('div', { class: 'opp-nc' }, h('button', { class: 'co', type: 'button', onclick: () => { const [id] = r.companies; if (id) ctx.openCompany(id, ctx.getCat()); } }, nameOf(r.companies)));
  function hitRow(p: OpenRole, w: Wants) {
    // Why it is open is said for the person the search describes.
    const { profile } = ctx.ai, who = w.livesIn || w.citizenship ? { ...profile, livesIn: w.livesIn ?? profile.livesIn, citizenship: w.citizenship ?? profile.citizenship } : profile;
    const r: ListedRole = { ...p, kind: 'board' };
    if (!briefOf(p.id)) loadBriefs([p.id]).catch(() => {});
    return [employerLine(r), roleRow(r, coById(), who)];
  }
  function drawDescribe() {
    filtersBtn.hidden = true; drawn = [];
    putChildren(head, [modes, ...(describe ? [describe.form] : []), h('div', { class: 'opp-row opp-where' }, whereControl(ctx.ai.profile, setWhere, null), ctx.setAge ? ageSelect(getAge(), (v) => { ctx.setAge?.(v); paint(); }) : null)]);
    body.replaceChildren(...[describe?.body() ?? h('p', { class: 'empty', role: 'status' }, 'Loading…')].flat() as Node[]);
    // Another filter or a new scan: the same words are searched again, once.
    const now = [ctx.ai.data.open, ctx.ai.profile, getAge(), ctx.allowed().length], before = was;
    was = now;
    if (before && now.some((x, i) => x !== before[i])) describe?.again();
  }

  const jobOf = (r: ListedRole): Job => jobFrom(r, { companyName: nameOf(r.companies), page: r.page });

  function roleRow(r: ListedRole, cos: Map<string, Company>, profile = ctx.ai.profile) {
    const job = jobOf(r);
    const ap = ctx.tracker.isApplied(job), [employer] = r.companies, { id } = r;
    if (r.kind === 'page' || id === null) {
      const c = cos.get(employer ?? '');
      return h('div', { class: 'match opp page' + (ap ? ' ap' : ''), 'data-job': `${r.title} ${r.url ?? ''}` },
        h('span', { class: 'elig-k e-na txt', title: 'Listed on the careers page: titles only, so where it can be done from is not known' }, '?'),
        h('div', { class: 'mb' },
          h('div', { class: 'mt', 'data-job-title': r.title }, ext(job.url, r.title) ?? r.title, ' ', h('span', { class: 'src-k page', title: 'Read every hour from the company’s careers page, no AI. Titles only: open the page for the details.' }, 'Careers page · titles only')),
          h('div', { class: 'meta mut' }, 'Where it can be done from is not stated here: open the posting to check.', c?.coverage && c.coverage.state !== 'ok' ? h('span', { class: 'warnt' }, ' ', coverageText(c.coverage)) : null)),
        h('div', { class: 'ma' }, jobActions(job, { tracker: ctx.tracker, onChange: ctx.onTracked })));
    }
    const label = ctx.ai.labelOf(id);
    const why = whereReason(label, profile, r);
    const fr = freshClass(r), posted = postedLabel({ posted: r.posted, postedApprox: r.postedApprox });
    const b = briefOf(id);
    const hid = !!ctx.mine.hidden[id];
    return h('div', { class: `match opp ${fr.cls}` + (ap ? ' ap' : '') + (hid ? ' hid' : ''), 'data-job': String(r.id) },
      h('span', { class: `elig-k e-${why.e ?? 'na'}` + (why.src === 'text' ? ' txt' : ''), title: `${why.text}\n${why.evidence}\n${why.srcText}` }, why.e === 'yes' ? '✓' : why.e === 'no' ? '✕' : '?'),
      h('div', { class: 'mb' },
        h('div', { class: 'mt', 'data-job-title': r.title, title: fr.tip },
          h('a', { href: `/api/postings/${r.id}`, class: 'jl fresh-t', title: 'Read the whole posting here', onclick: (ev: MouseEvent) => { ev.preventDefault(); ctx.tracker.open(job, 'read'); ctx.openPosting(id); } }, r.title),
          ' ', h('span', { class: 'src-k', title: `Read every hour from the employer’s job board${r.platform ? ` (${PLATFORM[r.platform] ?? r.platform})` : ''}` }, `Job board${r.platform ? ' · ' + (PLATFORM[r.platform] ?? r.platform) : ''}`)),
        h('div', { class: 'meta mut' }, r.location || 'Location not given', h('span', { class: 'm', title: fr.tip }, ` · ${posted.source ? `posted ${posted.text}` : `seen ${fmtDay(r.firstSeen)}`} · ${ageText(fr.age)}`), ' ', appliedBefore(ctx.tracker, employer, { exceptKey: String(r.id) })),
        h('div', { class: 'why' }, h('span', null, why.text), ' ', h('span', { class: 'mut ev' }, why.evidence), ' ', h('span', { class: 'mut by' + (why.src === 'text' ? ' txt' : '') }, `· ${why.srcText}`)),
        b ? factChips(b.facts, { profile }) : null),
      h('div', { class: 'ma' },
        jobActions(job, { tracker: ctx.tracker, openPosting: ctx.openPosting, onChange: ctx.onTracked }),
        h('button', { class: 'jb jx', 'data-act': 'hide', type: 'button', 'aria-pressed': String(hid), title: hid ? 'Show again' : 'Hide this role (this browser only)', onclick: () => { if (hid) delete ctx.mine.hidden[id]; else ctx.mine.hidden[id] = true; ctx.save(); paint(); } }, hid ? 'Unhide' : 'Hide')));
  }

  function groupBlock(g: RoleGroup, cos: Map<string, Company>) {
    const [lead = ''] = g.companies, first = cos.get(lead);
    const all = O.open.has(g.key), shown = shownOf(g);
    const cat = ctx.getCat();
    return h('section', { class: 'opp-g', 'data-scope': g.key },
      h('div', { class: 'opp-gh' },
        g.companies.map((id, i) => [i ? ' / ' : '', h('button', { class: 'co', type: 'button', title: 'Open the company: its research, history and every role', onclick: () => ctx.openCompany(id, cat) }, ctx.companyName(id)), startupEl(cos.get(id))]),
        g.companies.length > 1 ? h('span', { class: 'mut', title: 'These companies share one job board; each role is counted once' }, ' · shared board') : null,
        h('span', { class: 'mut m cnt', title: 'Roles that match, of the roles this employer lists now' }, ` ${num(g.roles.length)} matching · ${num(g.total)} open`),
        first?.coverage && first.coverage.state !== 'ok' ? h('span', { class: 'warnt', title: coverageText(first.coverage) }, ` · ${first.coverage.state}`) : null,
        ctx.mine.watch[lead] ? h('span', { class: 'star', title: 'On your watchlist' }, ' ★') : null),
      shown.map((r) => roleRow(r, cos)),
      g.roles.length > PER ? h('button', { class: 'lk sm opp-more', 'data-act': 'all', type: 'button', onclick: () => { if (all) O.open.delete(g.key); else O.open.add(g.key); paint(); } }, all ? 'Show fewer' : `Show all ${num(g.roles.length)}`) : null);
  }

  /** Roles other job boards gave you (#305): what matches the search, above the employers' own. */
  function outsideBlock() {
    const all = ctx.outside?.() ?? [];
    if (!all.length || O.src !== 'all') return null;
    const byTitle = titleMatcher(O.q), t = fold(O.q).trim();
    const list = all.filter((p) => (!byTitle || byTitle(p.title) || fold(p.companyName).includes(t)) && (!O.hideApplied || !ctx.tracker.isApplied({ key: `url:${p.url}` })));
    if (!list.length) return null;
    return h('section', { class: 'opp-g opp-out', 'data-scope': 'outside' },
      h('div', { class: 'opp-gh' }, h('strong', null, 'Found on other job boards'), h('span', { class: 'mut m cnt' }, ` ${num(list.length)} role${list.length === 1 ? '' : 's'}`), ' ',
        h('button', { class: 'lk sm', type: 'button', onclick: () => ctx.openResearch() }, '🔎 Search them again')),
      h('p', { class: 'mut note' }, 'Claude found these with your key. Only this browser has them, and they go when the board’s terms say so, at most a few days or weeks later. Save or apply to one to keep it.'),
      (O.allOut ? list : list.slice(0, PER)).map((p) => ctx.outsideRow(p)),
      list.length > PER ? h('button', { class: 'lk sm opp-more', type: 'button', onclick: () => { O.allOut = !O.allOut; paint(); } }, O.allOut ? 'Show fewer' : `Show all ${num(list.length)}`) : null);
  }

  /** Roles about the same thing under another name (#299), when "Closest to you" is on. */
  function similar(keep: (r: ListedRole) => boolean): ListedRole[] {
    const byTitle = titleMatcher(O.q);
    const { open } = ctx.ai.data;
    if (!byTitle || !open || O.src === 'page') return [];
    const near = ctx.closeness?.like(O.q, open, () => { if (root.isConnected) paint(); });
    if (!near) return [];
    const at = new Map(O.roles.filter((r) => r.id !== null).map((r): [number | null, ListedRole] => [r.id, r])), okCo = new Set(ctx.allowed().map((c) => c.id));
    return near.filter(([, n]) => n > 0.45).map(([id]) => at.get(id)).filter((r) => r && !byTitle(r.title) && r.companies.some((id) => okCo.has(id)) && keep(r)).slice(0, 10) as ListedRole[];
  }
  function similarBlock(list: ListedRole[]) {
    const cos = coById();
    return h('section', { class: 'opp-g opp-near', 'data-scope': 'near' }, h('div', { class: 'opp-gh' }, h('strong', null, 'Similar titles'), h('span', { class: 'mut' }, ' · close in meaning, in other words')),
      list.map((r) => [employerLine(r), roleRow(r, cos)]));
  }

  function emptyEmployer(c: Company) {
    const why = c.tracked === 'none' ? 'No job board or careers page could be read.'
      : c.open === null ? coverageText(c.coverage) || 'Its roles have not been read yet.'
        : c.page?.none ? 'Its careers page says it has no openings right now.' : 'No open roles right now.';
    return h('div', { class: 'opp-e' }, h('button', { class: 'co', type: 'button', onclick: () => ctx.openCompany(c.id, 'all') }, c.name), ' ', h('span', { class: 'mut' }, why));
  }

  const setWhere = (patch: Partial<Profile>) => { O.lim = 25; ctx.ai.updateProfile(patch).then(() => { if (root.isConnected) paint(); }); };

  // ---------- what is on screen, and what you did to it ----------
  /** A block of rows the last paint drew: its roles, how to draw it again, and what your records said about it then. */
  interface Part { el: HTMLElement; make: () => HTMLElement | null; roles: ListedRole[]; sign: () => string; was: string }
  let drawn: Part[] = [];
  const shownOf = (g: RoleGroup) => (O.open.has(g.key) ? g.roles : g.roles.slice(0, PER));
  /** Everything your records change in these rows: saved, prep, applied and what came back, and an employer's limit. */
  const signOf = (jobs: Job[], companies: string[]) => JSON.stringify([jobs.map((j) => ctx.tracker.get(j)),
    companies.map((id) => [ctx.tracker.forCompany(id).map((r) => [r.key, r.appliedAt, r.events]), ctx.tracker.data.limits[id]])]);
  function part(make: Part['make'], roles: ListedRole[], jobs: () => Job[] = () => roles.map(jobOf)): HTMLElement | null {
    const el = make(), companies = [...new Set(roles.flatMap((r) => r.companies.slice(0, 1)))];
    if (el) { const sign = () => signOf(jobs(), companies); drawn.push({ el, make, roles, sign, was: sign() }); }
    return el;
  }
  function redraw(parts: Part[]) {
    if (parts.length) keepFocus([root], () => { for (const x of parts) { const el = x.make(); if (!el) { draw(); return; } x.el.replaceWith(el); x.el = el; x.was = x.sign(); } });
  }
  /**
   * A record changed, here or in a dialog over the page: only the employers it is about are drawn again (#462, #477),
   * and all of it only when that takes a role out of the list.
   */
  function tracked() {
    if (!mounted || !root.isConnected) return;
    const gone = (r: ListedRole) => { const job = jobOf(r); return (O.hideApplied && ctx.tracker.isApplied(job)) || (!O.showHidden && isHidden(r, job)); };
    if (drawn.some((x) => x.roles.some(gone))) paint(); else redraw(drawn.filter((x) => x.sign() !== x.was));
  }
  ctx.tracker.onChange(tracked);
  // Links and facts that came in change what the rows show, not which there are.
  onBriefs(() => { if (mounted && root.isConnected) redraw(drawn); });

  /** Draws the view again; the control you are on keeps the focus (#473). */
  const paint = () => keepFocus([root], draw);
  function draw() {
    clearTimeout(typed);
    const d = ctx.ai.data;
    const seg = (key: 'src', opts: [value: string, label: string, tip?: string][], label: string) => h('span', { class: 'segs', role: 'group', 'aria-label': label }, opts.map(([v, t, tip]) => h('button', { class: 'sg sm' + (O[key] === v ? ' on' : ''), type: 'button', title: tip, 'aria-pressed': String(O[key] === v), onclick: () => { O[key] = v; O.lim = 25; paint(); } }, t)));
    const tog = (key: Switch, t: string, tip: string) => h('button', { class: 'sg sm' + (O[key] ? ' on' : ''), type: 'button', title: tip, 'aria-pressed': String(O[key]), onclick: () => { O[key] = !O[key]; O.lim = 25; paint(); } }, t);
    if (ctx.search) drawModes();
    const cat = ctx.getCat();
    const catSel = () => {
      const n: Record<string, number> = {};
      for (const r of O.roles) for (const k of catsOf(r)) n[k] = (n[k] ?? 0) + 1;
      return h('select', { class: 'se sm', 'aria-label': 'Role type', title: 'Only roles of this kind (read from the title, no AI). Opening a company keeps it.', onchange: (e: Event & { target: HTMLSelectElement }) => ctx.setCat(e.target.value) },
        h('option', { value: 'all' }, 'Any role type'), CATEGORIES.filter((c) => n[c.key] || c.key === cat).map((c) => h('option', { value: c.key, selected: cat === c.key }, `${c.label} · ${num(n[c.key] ?? 0)}`)));
    };
    if (!d.open) {
      filtersBtn.hidden = true; drawn = [];
      putChildren(head, [...(ctx.search ? [modes] : []), ...(O.mode === 'titles' ? [searchRow] : describe ? [describe.form] : [])]);
      body.replaceChildren(h('p', { class: 'empty' }, d.error ? [d.error, ' ', h('button', { class: 'lk', type: 'button', onclick: () => ctx.ai.refresh() }, 'Retry')] : 'Loading open roles…'));
      return;
    }
    if (O.mode === 'describe') { drawDescribe(); return; }
    if (O._open !== d.open) { O._open = d.open; O.roles = indexRoles(d.open, d.open.pages, pageUrl); }
    const seen = { hidden: 0, off: 0 };
    const where = whereTally(ctx.ai.profile);
    const res = searchRoles({ roles: O.roles, companies: ctx.companies(), allowed: ctx.allowed(), q: O.q, keep: keepFn(seen, where) });
    const groups = res.groups.slice(0, O.lim);
    // A search box, one Filters button and the count; the filters themselves fold away (#220).
    const active = [cat !== 'all', getAge() !== 'all', O.src !== 'all', O.newOnly, O.hideApplied].filter(Boolean).length;
    const reset = () => { O.src = 'all'; O.newOnly = false; O.hideApplied = false; O.lim = 25; if (cat !== 'all') ctx.setCat('all'); if (getAge() !== 'all') ctx.setAge?.('all'); paint(); };
    filtersBtn.hidden = false;
    filtersBtn.classList.toggle('on', O.filters || active > 0);
    filtersBtn.setAttribute('aria-expanded', String(O.filters));
    filtersBtn.textContent = active ? `Filters · ${active}` : 'Filters';
    putChildren(head, [
      ...(ctx.search ? [modes] : []), searchRow,
      // Always in view: what the list is limited to matters more than any other filter.
      h('div', { class: 'opp-row opp-where' }, whereControl(ctx.ai.profile, setWhere, where.hidden), ctx.setAge ? ageSelect(getAge(), (v) => { O.lim = 25; ctx.setAge?.(v); paint(); }) : null),
      O.filters ? h('div', { class: 'opp-row opp-filters' },
        catSel(),
        seg('src', [['all', 'All listings'], ['board', 'Job boards', 'Read every hour from the employer’s job board'], ['page', 'Careers pages', 'Titles listed on a careers page, with no description']], 'Where the listing comes from'),
        tog('newOnly', 'New', 'Only roles first seen since your last visit'), tog('hideApplied', 'Hide applied', 'Hide roles you marked as applied'),
        active ? h('button', { class: 'lk', type: 'button', onclick: reset }, 'Reset') : null) : null,
      h('div', { class: 'opp-row opp-count' },
        h('span', null, h('strong', null, `${num(res.roleCount)} role${res.roleCount === 1 ? '' : 's'}`), ` at ${num(res.employerCount)} employer${res.employerCount === 1 ? '' : 's'}`,
          h('span', { class: 'mut', title: 'Open roles at the companies your filters show: job boards read every hour, and titles listed on careers pages' }, ` · of ${num(res.total)} open`)), h('button', { class: 'lk opp-choose', type: 'button', title: 'One role to start with, and why. Worked out in this browser, no AI.', onclick: () => ctx.choose() }, 'Help me choose'))].filter(Boolean) as HTMLElement[]);
    drawn = [];
    // Links and facts for the board roles on screen, a batch or two (links.ts).
    const ids = groups.flatMap((g) => shownOf(g)).flatMap((r) => (r.id === null || briefOf(r.id) ? [] : [r.id]));
    if (ids.length) loadBriefs(ids).catch(() => {});
    const outside = ctx.outside?.() ?? [], near = similar(keepFn({ hidden: 0, off: 0 }, whereTally(ctx.ai.profile)));
    const notes = [
      whereNote(ctx.ai.profile, where.hidden) ? h('span', null, whereNote(ctx.ai.profile, where.hidden), ' ') : null,
      seen.off || O.showOff ? h('span', null, O.showOff ? ' Showing roles outside your level or languages. ' : ` ${num(seen.off)} outside your level or languages, hidden. `, h('button', { class: 'lk', type: 'button', onclick: () => { O.showOff = !O.showOff; paint(); } }, O.showOff ? 'Hide them' : 'Show them')) : null,
      seen.hidden || O.showHidden ? h('span', null, O.showHidden ? ' Showing roles you hid or reported. ' : ` ${num(seen.hidden)} you hid or reported, hidden. `, h('button', { class: 'lk', type: 'button', onclick: () => { O.showHidden = !O.showHidden; paint(); } }, O.showHidden ? 'Hide them' : 'Show them')) : null,
    ].filter(Boolean);
    body.replaceChildren(...[
      res.empty.length ? h('div', { class: 'opp-emp' }, h('div', { class: 'lbl' }, 'Employers named ', h('span', { 'data-private': '' }, `“${O.q.trim()}”`), ' with no matching roles'), res.empty.slice(0, 12).map(emptyEmployer)) : null,
      outside.length ? part(outsideBlock, [], () => outside.map((p) => ({ key: `url:${p.url}` }))) : null,
      groups.map((g) => part(() => groupBlock(g, coById()), shownOf(g))),
      !res.groups.length && !res.empty.length ? h('p', { class: 'empty' }, O.q.trim() ? ['No open role or employer matches ', h('span', { 'data-private': '' }, `“${O.q.trim()}”`), ' with these filters.'] : 'No open roles match these filters.',
        O.q.trim() || cat !== 'all' || getAge() !== 'all' ? [' ', h('button', { class: 'lk', type: 'button', onclick: () => { O.q = ''; input.value = ''; O.src = 'all'; O.newOnly = false; ctx.setCat('all'); ctx.setAge?.('all'); paint(); } }, 'Clear the search and filters')] : null) : null,
      near.length ? part(() => similarBlock(near), near) : null,
      res.groups.length > O.lim ? h('button', { class: 'sg more', type: 'button', onclick: () => { O.lim += 25; paint(); } }, `Show more employers (${num(res.groups.length - O.lim)} left)`) : null,
      notes.length ? h('p', { class: 'mut note', style: { margin: '10px 14px' } }, notes) : null,
      h('p', { class: 'mut note', style: { margin: '10px 14px' } }, 'No AI and no account needed. Worldwide only hides every role limited to a country or region, read from its location line and its description, and roles that do not say; the + buttons add them back. ✓ ? ✕ say whether a role is open to you, from the location line until Claude or the owner checks it (dashed). Read opens the full posting here; Open posting opens it on the employer’s site.'),
    ].flat().filter(Boolean) as HTMLElement[]);
  }

  return {
    /** The view's element, painted for the current state. */
    view() { mounted = true; paint(); return root; },
    /** Starts a search from elsewhere (the header search box). */
    search(q: string) { O.mode = 'titles'; O.q = q; input.value = q; O.lim = 25; O.open.clear(); },
    get query() { return O.q; },
    /** Roles and employers a query would find, for a "see roles" hint elsewhere. */
    count(q: string) {
      const open = ctx.ai.data.open, m = titleMatcher(q);
      if (!open || !m) return null;
      return found([open, q], () => {
        const hits = open.filter((p) => m(p.title));
        const pageHits = Object.entries(open.pages ?? {}).flatMap(([id, l]) => l.filter(([t]) => m(t)).map(() => id));
        return { roles: hits.length + pageHits.length, employers: new Set([...hits.map(groupKey), ...pageHits]).size };
      });
    },
  };
}
