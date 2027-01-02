// What a company's panel says, worked out once for the desktop and the phone (#538): which roles are listed and why the others
// are not, the numbers beside them, its evidence, and what to prepare. The two layouts draw it in their own way. Pure, but
// for the note at the end.

import { h } from './dom.ts';
import { FLAGS, sum } from './constants.ts';
import { ageShows, daysOld } from './age.ts';
import { foldSection } from './fold.ts';
import { isRemoteRole, jobFrom, PLATFORM } from './jobui.ts';
import { activeEl } from './keepfocus.ts';
import { projectBrief } from './project.ts';
import { whereNote, whereTally } from './where.ts';
import type { AiLabel, Company, CompanyDetail, Day, DetailPosting, Job, Mine, PlacedJob, Pulse, SomeProfile } from './types.ts';

/** What is asked of the records you keep (tracker.ts). */
/** `hidesRole`: you hid or reported the role itself. That you hid its employer is said on top of its page, which still lists its roles. */
interface Records { hidesRole(job: Job): boolean; isApplied(job: Pick<Job, 'id'>): boolean }
/** A role in a panel: from the company's detail, or the phone's list of open roles until that is here. */
export type PanelRole = PlacedJob & Pick<DetailPosting, 'id' | 'title'> & Partial<Pick<DetailPosting, 'url' | 'cats' | 'posted' | 'firstSeen' | 'facts'>>;
/** What you set in the panel. */
export interface PanelPick { cat: string; age: string; showReported: boolean; hideApplied?: boolean }
export interface PanelContext {
  asOf: Day;
  /** Your profile, with the Where choice made in the panel. */
  profile: SomeProfile | null | undefined;
  labelOf: (id: number) => AiLabel | null | undefined;
  tracker: Records;
}

/** A role as the tracker knows it. The employer goes along: one that has no id is known by its employer and title. */
export const panelJob = (j: PanelRole, c: Pick<Company, 'id' | 'name'>) => jobFrom(j, { company: c.id, companyName: c.name });
/** Remote roles only (#511): one in an office, on-site or hybrid, or found to be in one by a check, is not counted either. */
export const remoteRoles = <R extends PanelRole>(list: R[], labelOf: PanelContext['labelOf']): R[] => list.filter((j) => isRemoteRole(j) && labelOf(j.id)?.scope !== 'onsite_or_hybrid');

/** The roles a panel lists, and what its filters leave out. */
export function panelRoles<R extends PanelRole>(c: Pick<Company, 'id' | 'name'>, list: R[], pick: PanelPick, { asOf, profile, labelOf, tracker }: PanelContext) {
  const all = remoteRoles(list, labelOf);
  // Worldwide first (where.ts), as in Opportunities and Matches.
  const where = whereTally(profile);
  const placed = all.filter((j) => where.keep({ label: labelOf(j.id) ?? null, location: j.location, workplace: j.workplace, limit: j.facts?.limit ?? j.limit ?? null }));
  const isReported = (j: R) => tracker.hidesRole(panelJob(j, c));
  const ofAge = placed.filter((j) => (pick.showReported || !isReported(j)) && (!pick.hideApplied || !tracker.isApplied({ id: j.id })) && ageShows(j, pick.age, asOf));
  // The role types count what the list would show, so none of them says 5 over an empty list.
  const cats: Record<string, number> = {};
  ofAge.forEach((j) => (j.cats ?? []).forEach((k) => { cats[k] = (cats[k] || 0) + 1; }));
  const cat = pick.cat !== 'all' && cats[pick.cat] ? pick.cat : 'all';
  return {
    all, ofAge, cats, cat,
    shown: ofAge.filter((j) => cat === 'all' || (j.cats ?? []).includes(cat)),
    hidden: where.hidden, note: whereNote(profile, where.hidden),
    reported: all.filter(isReported).length,
    undated: pick.age === 'all' ? 0 : placed.filter((j) => daysOld(j, asOf) === null).length,
  };
}
/** "2 with no known date left out." */
export const undatedText = (n: number) => `${n} role${n === 1 ? '' : 's'} with no known date left out.`;

/** The numbers beside the roles. Open roles count as the title over the list does: none in an office. */
export function panelStats(c: Company, d: CompanyDetail | null | undefined, P: Pick<Pulse, 'depts'>, labelOf: PanelContext['labelOf']) {
  const depts = P.depts.map((x, k) => ({ ...x, n: c.depts?.[k] ?? 0 })).filter((x) => x.n);
  return {
    open: c.tracked === 'board' && d ? remoteRoles(d.open, labelOf).length : c.open,
    depts, inDepts: sum(depts.map((x) => x.n)),
    daily: d?.daily ?? null, dailyMax: Math.max(1, ...(d?.daily ?? []).map((x) => Math.max(x.opened, x.closed))),
  };
}

const platform = (key: string) => PLATFORM[key] ?? key;
/** Where the facts about a company come from. */
export function panelEvidence(c: Company, d: CompanyDetail | null | undefined) {
  return {
    basis: c.basis ?? '', source: c.ev,
    flags: c.flags.map((k) => FLAGS[k] ?? k),
    boards: (d?.boards ?? []).map((b) => ({ name: platform(b.platform), token: b.token, shared: b.sharedWith.length ? ` (shared with ${b.sharedWith.join(', ')})` : '', state: b.status === 'ok' ? `${b.jobCount} jobs` : b.status, error: b.error })),
    line: c.boards?.length ? `Read from ${c.ats.map(platform).join(', ')}` : c.src ?? 'Where the facts come from',
  };
}

/** Roles on a careers page, read on every hourly scan without AI (issue #54), for a company that has no job board. */
export function pageRoles(c: Pick<Company, 'id' | 'name'>, d: CompanyDetail | null | undefined, tracker: Records, { showReported = false } = {}) {
  const page = d?.page, free = page?.roles;
  // A role without its own link gets the page's, shared with the page's other roles (#141).
  const jobs = (free ?? []).map((r) => ({ r, job: { id: null, title: r.title, company: c.id, companyName: c.name, url: r.url || page?.finalUrl || page?.url, sharedUrl: !r.url, cats: r.cats ?? [] } }));
  const reported = jobs.filter((x) => tracker.hidesRole(x.job)).length;
  const state = !d ? 'loading' as const : page?.status === 'gone' ? 'gone' as const : page?.none ? 'none' as const : free?.length ? 'listed' as const : free ? 'empty' as const : 'unread' as const;
  return { state, jobs, reported, shown: jobs.filter((x) => showReported || !tracker.hidesRole(x.job)), checkedOn: page?.fetchedAt ?? null };
}
/** What is said when a careers page gives no list. */
export const PAGE_TEXT = {
  gone: 'The careers address now leads to the front page, so this company has no careers page to watch.',
  empty: 'No open remote roles on its careers page right now. Ones in an office, and ones posted over a year ago, are left out.',
  unread: 'The roles on this page could not be read without AI (they may load with JavaScript). Open the page to see them.',
};

export const newsEmpty = (d: Pick<CompanyDetail, 'feeds'>) => (d.feeds?.length ? 'Nothing posted in the last six months.' : 'No news feed found on this company’s site.');
export const NO_SEASON = 'Too few dated roles in the last 12 months to say when it hires.';
/** What a project to show them would be about: a role you could still get. */
export const panelBrief = (c: Company, d: CompanyDetail | null | undefined, { asOf, profile, tracker }: Pick<PanelContext, 'asOf' | 'profile' | 'tracker'>) =>
  projectBrief(c, d, profile, asOf, (j) => isRemoteRole(j) && !tracker.hidesRole(panelJob(j, c)));

/** The private note of the open company: its box stays in its place while you write in it, whatever else is drawn (#473). */
export function noteKeeper(mine: Pick<Mine, 'notes'>, save: () => void) {
  let kept: { id: string; el: HTMLElement } | null = null;
  /** make: the section around the box. still: false when it must be made anew, as while the layout is edited. */
  return (id: string, attrs: { id: string; class?: string; placeholder: string }, make: (box: HTMLTextAreaElement) => HTMLElement, { still = true } = {}): HTMLElement => {
    if (still && kept?.id === id && kept.el.contains(activeEl())) return kept.el;
    const el = make(h('textarea', { ...attrs, 'aria-label': 'Private note', rows: '2', value: mine.notes[id] ?? '',
      oninput: (e: Event & { target: HTMLTextAreaElement }) => { if (e.target.value) mine.notes[id] = e.target.value; else delete mine.notes[id]; save(); } }));
    foldSection(el, mine.notes[id]?.trim() || 'Add one: only you see it');
    kept = { id, el };
    return el;
  };
}
