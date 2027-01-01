// What every job row shares, wherever it is shown (company panel, new-jobs popup, Matches,
// HiringCafe): how fresh it is (issue #79), tags read from the posting (#82), a warning when
// "remote" is limited to a country (#83), which job system it uses (#80), and the actions:
// Open posting, Read, Prep timer, Open in Éleve, Applied and what came back (#72, #74, #77).

import { h, safeUrl, fmtDay } from './dom.ts';
import { limitOf, limitText } from './avoid.ts';
import { SENIORITY_LABEL, EMPLOYMENT_LABEL, salaryText } from './facts.ts';
import { OUTCOMES, REJECT_WHY, durText, agoText, eventsOf, outcomePick, outcomeText } from './tracker.ts';
import { reportButton } from './report.ts';
import { placesOf } from './filters.ts';
import { activeProvider, aiName } from './llm/providers.ts';
import { linkOf, resolveLink, lookupFailed } from './links.ts';
import type { Tracker } from './tracker.ts';
import type { Coverage, Day, Eligible, IsoTime, Job, JobFacts, OutcomePick, PostedSource, PulseCompany, RemoteLimit, SomeProfile, Workplace } from './types.ts';

/** The dates a row may carry, under the names each list uses. */
export interface Dated {
  posted?: Day | null;
  posted_on?: Day | null;
  postedApprox?: boolean;
  postedSource?: PostedSource | null;
  firstSeen?: Day | null;
  first_seen?: Day | null;
  opened_on?: Day | null;
  reopened?: boolean;
  seenAt?: IsoTime | null;
}
export interface Freshness { cls: string; tip: string; age: number | null }
/** A row that jobFrom turns into a job. */
export interface JobRow {
  id?: number | null;
  title: string;
  url?: string | null;
  companies?: string[] | null;
  cats?: string[] | null;
  platform?: string | null;
}
export interface JobActionsContext {
  tracker: Tracker;
  openPosting?: ((id: number) => unknown) | null;
  onChange?: () => unknown;
  /** The reason the report dialog starts with. */
  reportReason?: string | null;
}
type TrackedJob = Job & { id: number };

export const PLATFORM: Record<string, string> = { greenhouse: 'Greenhouse', lever: 'Lever', ashby: 'Ashby', workable: 'Workable', recruitee: 'Recruitee', smartrecruiters: 'SmartRecruiters', breezy: 'Breezy', teamtailor: 'Teamtailor', workday: 'Workday', rippling: 'Rippling', bamboohr: 'BambooHR', pinpoint: 'Pinpoint', gem: 'Gem', homerun: 'Homerun', jobvite: 'Jobvite', icims: 'iCIMS', personio: 'Personio', jazzhr: 'JazzHR', hiringcafe: 'HiringCafe' };
// Job systems recognised from a careers link, for companies Borderless reads off a page.
const ATS_HOSTS: [RegExp, string][] = [
  [/greenhouse\.io/, 'greenhouse'], [/lever\.co/, 'lever'], [/ashbyhq\.com/, 'ashby'], [/workable\.com/, 'workable'], [/recruitee\.com/, 'recruitee'],
  [/smartrecruiters\.com/, 'smartrecruiters'], [/breezy\.hr/, 'breezy'], [/teamtailor\.com/, 'teamtailor'], [/myworkdayjobs\.com|workday\.com/, 'workday'],
  [/rippling\.com/, 'rippling'], [/bamboohr\.com/, 'bamboohr'], [/pinpointhq\.com/, 'pinpoint'], [/jobs\.gem\.com/, 'gem'], [/homerun\.co/, 'homerun'],
  [/jobvite\.com/, 'jobvite'], [/icims\.com/, 'icims'], [/personio\.(de|com)/, 'personio'], [/applytojob\.com/, 'jazzhr'],
];
export function atsFromUrl(u: string | null | undefined): string | null {
  const s = String(u || '').toLowerCase();
  for (const [re, k] of ATS_HOSTS) if (re.test(s)) return k;
  return null;
}
/** The job systems a company applies through: its boards, else what its careers link shows. */
export function companyAts(c: Partial<Pick<PulseCompany, 'boards' | 'careers' | 'page'>>): string[] {
  const fromBoards = [...new Set((c.boards ?? []).map((b) => b.platform).filter(Boolean))];
  if (fromBoards.length) return fromBoards;
  const k = atsFromUrl(c.careers) ?? atsFromUrl(c.page?.url);
  return k ? [k] : [];
}

// ---------- freshness (issue #79) ----------
const DAY = 86400000;
export const FRESH_STEPS: [maxDays: number, cls: string, tip: string][] = [
  [1, 'f0', 'Posted in the last day: apply now'],
  [3, 'f1', 'Posted 1 to 3 days ago'],
  [7, 'f2', 'Posted this week'],
  [14, 'f3', 'Posted 1 to 2 weeks ago'],
  [30, 'f4', 'Posted 2 to 4 weeks ago: getting stale'],
  [Infinity, 'f5', 'Posted over a month ago: stale'],
];
/** How old a posting is, in days, from its posted day or the day it was first seen. */
export function ageDays(j: Dated, now = Date.now()): number | null {
  const d = j.posted || j.posted_on || j.firstSeen || j.first_seen;
  if (!d) return null;
  const t = Date.parse(String(d).length === 10 ? d + 'T00:00:00Z' : d);
  return Number.isFinite(t) ? Math.max(0, (now - t) / DAY) : null;
}
/** Whether a posting's age comes from the day Borderless first saw it rather than a posted date. */
const fromFirstSeen = (j: Dated) => j.postedSource === 'first_seen' || !(j.posted || j.posted_on);
export function freshClass(j: Dated, now?: number): Freshness {
  const a = ageDays(j, now);
  if (a === null) return { cls: 'f5', tip: 'No posted date', age: null };
  const [, cls, tip] = FRESH_STEPS.find(([max]) => a < max)!;
  return { cls, tip: fromFirstSeen(j) ? tip.replace(/^Posted/, 'First seen') : tip, age: a };
}

/**
 * A role that turned up on a board more than 30 days after the employer posted it: not a new job
 * (#265). The server leaves these out of New jobs; this does the same for rows a browser kept.
 */
export function isOldNews(p: Dated): boolean {
  const posted = Date.parse(p.posted_on ?? p.posted ?? ''), day = p.opened_on ?? (p.reopened ? p.seenAt : null) ?? p.first_seen ?? p.firstSeen ?? p.seenAt;
  const opened = day ? Date.parse(day) : Date.now();
  return Number.isFinite(posted) && Number.isFinite(opened) && opened - posted > 31 * DAY;
}

const isDay = (d: string | null | undefined): d is Day => /^\d{4}-\d{2}-\d{2}$/.test(d ?? '') && Number.isFinite(Date.parse(d + 'T00:00:00Z'));
/**
 * The date shown on a role and where it came from (issue #135): the employer's date, a date
 * counted back from "Posted 3 days ago", the day Borderless first saw it, or unknown.
 */
export function postedLabel(j: Dated): { text: string; tip: string; source: PostedSource | null } {
  const day = j.posted ?? j.posted_on ?? null;
  const source = j.postedSource ?? (day ? (j.postedApprox ? 'relative' : 'board') : null);
  if (!isDay(day) || !source) return { text: 'undated', tip: 'The board gives no posted date', source: null };
  if (source === 'relative') return { text: '~' + fmtDay(day), tip: 'Approximate: the board only says how many days ago it was posted.', source };
  if (source === 'first_seen') return { text: 'seen ' + fmtDay(day), tip: 'First seen by Borderless on this day. The board gives no posted date, so it may have been posted a little earlier.', source };
  return { text: fmtDay(day), tip: 'Posted date from the job board.', source };
}

// ---------- coverage (issue #132) ----------
const when = (t: IsoTime | null) => (t ? new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
/** What a company's numbers rest on: when its board or careers page was last read, and how that went. */
export function coverageText(cov: Coverage | null | undefined): string {
  if (!cov) return '';
  switch (cov.state) {
    case 'unchecked': return 'Not read yet: the scan has not reached it, so the number of roles is unknown.';
    case 'failed': return 'Could not be read yet, so the number of roles is unknown.';
    case 'stale': return `The last read failed; these numbers are from the last good read, ${when(cov.checkedAt)}.`;
    case 'truncated': return `Read ${when(cov.checkedAt)}, but the board lists more roles than were read.`;
    case 'gone': return 'The careers address now leads to the front page.';
    default: return `Checked ${when(cov.checkedAt)}.`;
  }
}
export const ageText = (a: number | null) => (a === null ? 'undated' : a < 1 ? 'today' : a < 2 ? '1d ago' : a < 14 ? `${Math.floor(a)}d ago` : a < 60 ? `${Math.floor(a / 7)}w ago` : `${Math.floor(a / 30)}mo ago`);

// ---------- workplace (issues #134, #169) ----------
/**
 * remote, hybrid, onsite, or null when nothing says. The board's own hybrid or onsite flag wins
 * over the location line ("Remote / London", or Remote, OR the city), and hybrid or office
 * wording in the location wins over a remote flag.
 */
export function workplaceOf(j: Pick<Job, 'workplace' | 'location'> | null | undefined): Workplace | null {
  const w = String(j?.workplace || '').toLowerCase(), loc = String(j?.location || '');
  if (w === 'hybrid' || w === 'onsite') return w;
  if (/\bhybrid\b/i.test(loc)) return 'hybrid';
  if (/\b(on-?site|in[- ]office|in[- ]person)\b/i.test(loc)) return 'onsite';
  if (w === 'remote' || /\b(remote|anywhere|worldwide|global(ly)?)\b/i.test(loc)) return 'remote';
  return null;
}
/** For "Remote only": hides hybrid and office roles; a role with no workplace stated stays. */
export const isRemoteRole = (j: Pick<Job, 'workplace' | 'location'> | null | undefined) => { const w = workplaceOf(j); return w !== 'hybrid' && w !== 'onsite'; };
/** Why a company with open roles lists none (#223): every one is in an office. */
export const officeOnly = (n: number) => `All ${n.toLocaleString('en-US')} open role${n === 1 ? ' is' : 's are'} in an office, on-site or hybrid, so none are listed: Borderless lists remote roles only. The Where filter cannot change that.`;

// ---------- remote limits (issue #83) ----------
const norm = (s: unknown) => String(s || '').toLowerCase().trim();
/** As a whole word: India is not in Indiana. */
const hasWord = (text: string, word: string) => ` ${text.replace(/[^\p{L}\p{N}]+/gu, ' ')} `.includes(` ${word.replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `);
/**
 * Whether a limit still lets you apply, from your ✦ profile: yes, maybe or no. Maybe is US work
 * rights from abroad, or no country set yet: then nothing is ruled out by place (#129).
 */
export function limitFits(limit: Pick<RemoteLimit, 'where'> | null | undefined, profile: SomeProfile | null | undefined): Eligible {
  if (!limit) return 'yes';
  const where = norm(limit.where);
  const mine = placesOf(profile);
  if (!mine.length) return 'maybe';
  if (mine.some((m) => where === m || where.split(', ').includes(m) || (m.length > 2 && hasWord(where, m)))) return 'yes';
  if (where === 'united states' && profile?.where?.us) return 'maybe';
  return 'no';
}

// ---------- tags (issue #82) ----------
export function factChips(facts: Partial<JobFacts> | null | undefined, { profile, platform }: { profile?: SomeProfile | null; platform?: string | null } = {}) {
  const f: Partial<JobFacts> = facts ?? {};
  const chips: HTMLElement[] = [];
  if (f.limit) {
    const fit = limitFits(f.limit, profile);
    const label = f.limit.scope === 'country' ? `${f.limit.where === 'United States' ? 'US' : f.limit.where} only` : `${f.limit.where} only`;
    chips.push(h('span', { class: `fx lim l-${fit}`, title: `Remote is limited to ${f.limit.where}${fit === 'yes' ? ', which matches your profile' : fit === 'maybe' ? (placesOf(profile).length ? '; you turned on US-only roles, but check whether it also asks you to live there' : '; set your citizenship (⚙ Preferences) to check it') : ''}.\n“${f.limit.quote}”` }, '⌖ ', label));
  }
  if (f.years) chips.push(h('span', { class: 'fx', title: `Asks for at least ${f.years} years of experience` }, `${f.years}+ yrs`));
  if (f.seniority) chips.push(h('span', { class: 'fx', title: 'Seniority, read from the title' }, SENIORITY_LABEL[f.seniority]));
  if (f.salary) chips.push(h('span', { class: 'fx pay', title: 'Pay range stated in the posting' }, salaryText(f.salary)));
  if (f.type && f.type !== 'full_time') chips.push(h('span', { class: 'fx', title: 'Employment type stated in the posting' }, EMPLOYMENT_LABEL[f.type]));
  if (platform) chips.push(h('span', { class: 'fx ats', title: `Applications go through ${PLATFORM[platform] ?? platform}` }, PLATFORM[platform] ?? platform));
  return chips.length ? h('span', { class: 'fxs' }, chips) : null;
}

// ---------- actions ----------
/**
 * One job record for every view (issue #152): a company panel row, a row of the /api/open index
 * (Matches, Opportunities) or a careers-page role. Its tracker key, link and job system are the
 * same wherever the posting is shown. `link` is the official link when the row itself has none.
 */
export function jobFrom(p: JobRow, { company = null, companyName = '', link = null, page = null }: { company?: string | null; companyName?: string; link?: string | null; page?: string | null } = {}) {
  const id = p.id ?? null;
  const url = safeUrl(p.url) ?? safeUrl(link) ?? (id !== null ? linkOf(id) : null) ?? (page ? safeUrl(page) : null);
  return {
    id, title: p.title, company: company ?? p.companies?.[0] ?? null, companyName, url,
    // A careers-page role without its own link shares the page's (#141).
    ...(id === null && page && !safeUrl(p.url) ? { sharedUrl: true } : {}),
    cats: p.cats ?? [], platform: p.platform ?? null,
  };
}

const tracked = (job: Job): job is TrackedJob => job.id !== null && job.id !== undefined && !job.source;

/**
 * Apply for a posting whose link is not loaded yet (Matches, Opportunities): the tab opens at
 * once, so pop-up blockers allow it, and goes to the official link once it is found. A failed
 * lookup closes the tab and says so; a blocked tab leaves a plain link to click. Neither marks
 * anything applied: "Mark applied" is the only way to say you did.
 */
function applyLater(job: TrackedJob, tracker: Tracker, onChange: JobActionsContext['onChange'], cls: string) {
  const btn = h('button', { class: cls, type: 'button', title: 'Look up the posting on the company’s site and open it in a new tab. This does not apply for you. Come back and press “Mark applied” once you have applied.',
    onclick: async () => {
      const win = window.open('about:blank', '_blank');
      btn.disabled = true; btn.textContent = 'Opening…';
      const url = await resolveLink(job.id);
      btn.disabled = false;
      if (!url) {
        win?.close();
        btn.textContent = 'Open posting ↗ ⟳';
        btn.title = lookupFailed(job.id) ? 'This posting is no longer on the board, so there is no link to open. Read it here, or report it as closed.' : 'The link could not be looked up. Click to try again, or Read the posting.';
        return;
      }
      if (win) { win.opener = null; win.location.href = url; tracker.open({ ...job, url }, 'apply'); }
      btn.replaceWith(h('a', { class: cls, href: url, target: '_blank', rel: 'noopener noreferrer', title: win ? 'Opened in a new tab. Come back and press “Mark applied” once you have applied.' : 'Your browser blocked the new tab. Click to open the posting.',
        onclick: () => { tracker.open({ ...job, url }, 'apply'); onChange?.(); } }, 'Open posting ↗'));
      if (win) onChange?.();
    } }, 'Open posting ↗');
  return btn;
}

/**
 * Apply for one job: the official link, or a button that looks it up first, or a note saying
 * why there is none. `cls` styles it for the layout (the phone uses its own buttons).
 */
export function applyControl(job: Job, { tracker, onChange, cls = 'jb apply' }: Pick<JobActionsContext, 'tracker' | 'onChange'> & { cls?: string }) {
  if (!safeUrl(job.url) && tracked(job) && linkOf(job.id)) job = { ...job, url: linkOf(job.id) };
  const url = safeUrl(job.url);
  if (url) return h('a', { class: cls, href: url, target: '_blank', rel: 'noopener noreferrer', title: 'Open the posting on the company’s site in a new tab. This does not apply for you. Come back and press “Mark applied” once you have applied.',
    onclick: () => { tracker.open(job, 'apply'); onChange?.(); } }, 'Open posting ↗');
  if (tracked(job)) return applyLater(job, tracker, onChange, cls);
  return h('span', { class: cls.replace(/\bapply\b/, '') + ' off', title: 'No link to this posting: the careers page lists the title only. Open the company’s careers page to apply.' }, 'No link');
}

/**
 * The action buttons for a job, the same in every view (issue #152): Open posting, Read, Prep, Customize
 * résumé, Mark applied and Report, with what came back once applied. An action a role cannot
 * have says why instead of disappearing. `job`: { id?, key?, title, company, companyName, url,
 * cats, platform, source }. ctx: { tracker, openPosting?, onChange, reportReason? }
 * Open posting was called Apply until #446, and only ever opened the posting. It used to mark the role applied too, which counted every
 * posting you looked at as an application; "Mark applied" is now the only way to say you did.
 */
// Set by app.ts: opens customize.ts for a job. Here so that every list has the button without passing it on.
let customizer: ((job: Job) => unknown) | null = null;
export const setCustomizer = (fn: typeof customizer) => { customizer = fn; };
export const customizeResume = (job: Job) => customizer?.(job);
// Set by app.ts too: opens Quick apply for a job, from wherever it is listed (#430).
let quick: ((job: Job) => unknown) | null = null;
export const setQuickApply = (fn: typeof quick) => { quick = fn; };
/** ⚡ Quick apply for one job: walks through the résumé, what the form asks and sending it. */
export const quickApplyBtn = (job: Job, cls = 'jb quick') => (quick ? h('button', { class: cls, type: 'button', title: 'Step by step: a résumé for this role, what its form asks with your details filled in, then the employer’s page to submit it. No need to save it first.', onclick: () => quick!(job) }, '⚡ Quick apply') : null);
/** Names the AI service in use (#377). */
export const customizeTip = () => `${aiName()} writes a résumé for this posting from the ones you have saved${activeProvider().noKey ? '' : ', with your own key'}, and an ATS scanner scores it. First you see what is sent and about what it costs. You get it as Word or PDF, to check and send.`;

export function jobActions(job: Job, ctx: JobActionsContext): HTMLElement[] {
  const { tracker, openPosting, onChange } = ctx;
  // A tracked posting whose link this list did not carry: use the one looked up since.
  if (!safeUrl(job.url) && tracked(job) && linkOf(job.id)) job = { ...job, url: linkOf(job.id) };
  const r = tracker.get(job);
  const applied = !!r?.appliedAt;
  const url = safeUrl(job.url);
  const out: (HTMLElement | null)[] = [];
  out.push(applyControl(job, { tracker, onChange }));
  if (!applied) out.push(quickApplyBtn(job));
  if (openPosting && tracked(job)) out.push(h('button', { class: 'jb', type: 'button', title: 'Read the whole posting here', onclick: () => { tracker.open(job, 'read'); openPosting(job.id); } }, 'Read'));
  if (!applied && tracker.setSaved) {
    const saved = !!r?.savedAt;
    out.push(h('button', { class: 'jb save', 'data-act': 'save', type: 'button', 'aria-pressed': String(saved), title: saved ? 'Saved in Applications. Click to unsave.' : 'Save it to Applications to come back to, without applying (this browser only)',
      onclick: () => { tracker.setSaved(job, !saved); onChange?.(); } }, saved ? '★ Saved' : '☆ Save'));
  }
  if (!applied) {
    const running = !!r?.prepAt, ms = tracker.prepMs(r);
    out.push(h('button', { class: 'jb prep' + (running ? ' on' : ''), 'data-act': 'prep', type: 'button', 'aria-pressed': String(running),
      title: running ? 'Prep timer running: click to pause. It stops when you mark the job applied.' : 'Start a prep timer for this application. Stats show how long each one takes.',
      onclick: () => { tracker.prep(job); onChange?.(); } }, running ? `⏱ ${durText(ms)}` : ms ? `⏱ Prep ${durText(ms)}` : '⏱ Prep'));
  }
  out.push(h('button', { class: 'jb', type: 'button', title: customizeTip(), onclick: () => customizeResume(job) }, 'Customize résumé'));
  out.push(h('button', { class: 'jb', 'data-act': 'applied', type: 'button', 'aria-pressed': String(applied), title: applied ? `Applied ${agoText(r!.appliedAt)}${r!.prepMs ? ` after ${durText(r!.prepMs)} of prep` : ''}. Click to undo.` : 'Remember that you applied (this browser only)',
    onclick: () => { tracker.setApplied(job, !applied); onChange?.(); } }, applied ? 'Applied ✓' : 'Mark applied'));
  out.push(reportButton(job, ctx.reportReason ? { ...ctx, reason: ctx.reportReason } : ctx));
  if (applied) {
    out.push(h('select', { class: 'se sm outcome o-' + (r!.outcome || 'wait'), 'aria-label': 'What came back', title: 'What came back from this application. Feeds the response score in Stats.',
      onchange: (e: Event & { target: HTMLSelectElement }) => { tracker.setOutcome(r!.key, e.target.value as OutcomePick); onChange?.(); } },
    outcomeOptions(outcomePick(eventsOf(r)))));
  }
  // On a phone only Open posting, Quick apply, Save and the outcome show; the rest sit behind ⋯ (crowded rows).
  const list = out.filter(Boolean) as HTMLElement[];
  for (const el of list.slice(1)) if (!el.classList.contains('save') && !el.classList.contains('quick') && !el.classList.contains('outcome')) el.classList.add('jx');
  list.push(moreToggle());
  return list;
}

/** The choices for what came back: the outcomes, then a no with its reason (#407). */
export const outcomeOptions = (now: OutcomePick) => [
  ...OUTCOMES.map(([k, t]) => h('option', { value: k, selected: k === now }, t)),
  h('optgroup', { label: 'Turned down, and they said why' }, REJECT_WHY.map(([k, t]) => h('option', { value: `rejected:${k}`, selected: `rejected:${k}` === now }, t)))];

/** The ⋯ button that shows a job's other actions on a narrow screen. Shown only there (CSS). */
export function moreToggle() {
  return h('button', { class: 'jb jmore', type: 'button', 'aria-expanded': 'false', 'aria-label': 'More actions', title: 'More actions',
    onclick: (e: MouseEvent & { currentTarget: HTMLElement }) => { const b = e.currentTarget, open = b.parentElement!.classList.toggle('jopen'); b.setAttribute('aria-expanded', String(open)); b.textContent = open ? '✕' : '⋯'; } }, '⋯');
}

/** "You applied here 2 weeks ago" for a company, from the tracker (issue #76). */
export function appliedBefore(tracker: Tracker, companyId: string, { exceptKey }: { exceptKey?: string } = {}) {
  const past = tracker.forCompany(companyId).filter((r) => r.key !== exceptKey);
  // A limit you noted (#296) shows wherever a role of that employer does.
  const limit = limitOf(tracker, companyId);
  if (limit?.full) return h('span', { class: 'prev full', title: limitText(limit) }, `⛔ Limit reached · again from ${fmtDay(limit.next)}`);
  if (!past.length) return null;
  const [last] = past;
  const tip = past.slice(0, 8).map((r) => `${r.title ?? 'A role'}: applied ${agoText(r.appliedAt)}${r.outcome ? ` · ${outcomeText(eventsOf(r))}` : ''}`).join('\n');
  return h('span', { class: 'prev', title: tip }, `↺ Applied here ${agoText(last.appliedAt)}`, past.length > 1 ? ` (+${past.length - 1})` : '');
}
