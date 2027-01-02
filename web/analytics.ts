// Analytics (#212): the top 40 numbers about your job search, worked out from the tracker in
// this browser (tracker.ts). Each one says what it rests on. A number Borderless cannot know
// (it records nothing for it) says so rather than guessing, and anything about outcomes is
// shown only once you have recorded what came back from your applications.

import { CATEGORIES } from './categories.ts';
import { localDay, durText, usageOf, milestones, DECISIONS } from './tracker.ts';
import { PLATFORM } from './jobui.ts';
import { itemAt } from './sure.ts';
import type { Company, IsoTime, JobRecord, TrackerData } from './types.ts';

/** One number: what it is, the value and what it rests on, or why it is missing. */
export interface StatRow { label: string; value?: string; sub?: string; tip?: string; missing?: string }
export interface StatGroup { key: string; title: string; rows: StatRow[] }
/** What the numbers use of a company you explored. */
export type StatCompany = Partial<Pick<Company, 'size' | 'remote' | 'tech'>>;
type Counts = Record<string, number>;

const DAY = 86400000;
const CAT_LABEL: Record<string, string> = Object.fromEntries(CATEGORIES.map((c) => [c.key, c.label]));
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const pct = (a: number, b: number) => (b ? `${Math.round(a / b * 100)}%` : '–');
const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1, high = s[m], low = s.length % 2 ? high : s[m - 1]; return high === undefined || low === undefined ? null : (low + high) / 2; };
const time = (iso: string | null | undefined) => (iso && iso !== 'unknown' ? Date.parse(iso) : NaN);
/** The n most frequent keys of a count map, as "a (3), b (2)". */
const topOf = (counts: Counts, n = 3, label = (k: string) => k) => Object.entries(counts).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${label(k)} (${v})`).join(', ');
const tally = (xs: (string | null | undefined)[]) => { const o: Counts = {}; for (const x of xs) if (x) o[x] = (o[x] ?? 0) + 1; return o; };
const hourText = (h: number) => `${((h + 11) % 12) + 1}${h < 12 ? 'am' : 'pm'}`;

const SENIORITY: [level: string, re: RegExp][] = [
  ['Intern', /\b(intern|internship|trainee|apprentice)\b/i],
  ['Junior', /\b(junior|jr\.?|entry[- ]level|graduate|associate)\b/i],
  ['Executive', /\b(vp|vice president|head of|chief|cto|ceo|coo|cfo)\b/i],
  ['Director', /\bdirector\b/i],
  ['Manager', /\bmanager\b|\bmanagement\b/i],
  ['Principal / Staff', /\b(principal|staff|distinguished)\b/i],
  ['Lead', /\b(lead|tech lead)\b/i],
  ['Senior', /\b(senior|sr\.?)\b/i],
];
/** The level a title reads as, or "Mid-level" when it names none. */
export function seniorityOf(title: string | null | undefined): string {
  for (const [k, re] of SENIORITY) if (re.test(title ?? '')) return k;
  return 'Mid-level';
}
/** A title without its level words, for counting the roles you look at. */
export const titleCore = (t: unknown) => String(t ?? '').replace(/\(.*?\)|[-–,|/].*$/g, ' ').replace(/\b(senior|sr\.?|junior|jr\.?|staff|principal|lead|intern|associate|i{1,3}|iv|remote)\b/gi, ' ').replace(/\s+/g, ' ').trim();

/**
 * The 40 numbers, in four groups. Each row: { label, value, sub, tip } or { label, missing } when
 * there is nothing to go on. companyOf(id) gives a company's { size, remote, tech } if known.
 */
export function analytics(T: Partial<TrackerData>, { now = Date.now(), companyOf = () => null }: { now?: number; companyOf?: (id: string) => StatCompany | null | undefined } = {}): StatGroup[] {
  const u = usageOf({ ...T, usage: T.usage ? structuredClone(T.usage) : undefined });
  const jobs = Object.values(T.jobs ?? {});
  const opens = (T.opens ?? []).filter((o) => o?.at);
  const browse = T.browse ?? {};
  const today = localDay(now);
  const lastDays = (n: number) => Array.from({ length: n }, (_, i) => localDay(now - i * DAY));
  const activeIn = (n: number) => lastDays(n).filter((d) => (browse[d] ?? 0) >= 30).length;
  const within = (iso: IsoTime | null, ms: number) => now - time(iso) < ms;
  const row = (label: string, value: string, sub?: string, tip?: string): StatRow => ({ label, value, sub, tip });
  const none = (label: string, missing: string): StatRow => ({ label, missing });

  // ---------- App engagement ----------
  const sessions = u.sessions.filter((s) => now - s.e < 30 * DAY && s.e - s.s >= 30_000);
  const byWeekday: number[] = Array(7).fill(0), byHour: number[] = Array(24).fill(0);
  for (const [k, sec] of Object.entries(u.hours)) {
    const d = new Date(k.slice(0, 10) + 'T12:00:00'), hr = Number(k.slice(11, 13));
    byWeekday[d.getDay()] = (byWeekday[d.getDay()] ?? 0) + sec; byHour[hr] = (byHour[hr] ?? 0) + sec;
  }
  const hourTotal = byHour.reduce((a, b) => a + b, 0);
  const most = Math.max(...byWeekday), topDay = WEEKDAYS[byWeekday.indexOf(most)];
  const topHours = byHour.map((s, h) => ({ h, s })).sort((a, b) => b.s - a.s).filter((x) => x.s > 0).slice(0, 3).map((x) => x.h).sort((a, b) => a - b);
  const activeDays = Object.entries(browse).filter(([, s]) => s >= 30).map(([d]) => d).sort();
  const gaps = activeDays.slice(1).map((d, i) => Math.round((Date.parse(d) - Date.parse(itemAt(activeDays, i))) / DAY));
  const sessionDays = new Set(sessions.map((s) => localDay(s.s))).size;
  const features = Object.fromEntries(Object.entries(u.feat).filter(([k]) => !k.startsWith('Filter: ')));
  const sDays = u.search.days ?? {};
  const sumDays = (from: number, n: number) => Array.from({ length: n }, (_, i) => sDays[localDay(now - (from + i) * DAY)] ?? 0).reduce((a, b) => a + b, 0);
  const s7 = sumDays(0, 7), sPrev7 = sumDays(7, 7);
  const engagement = [
    activeDays.length ? row('App usage frequency', `${activeIn(7)} of 7 days`, `${activeIn(30)} of the last 30 days · ${activeDays.length} active days in all`, 'Days with at least 30 seconds of active use in this browser') : none('App usage frequency', 'Use Borderless for a few days to see this.'),
    sessions.length ? row('Session duration', durText(sessions.reduce((a, s) => a + (s.e - s.s), 0) / sessions.length), `average of ${plural(sessions.length, 'session')}, last 30 days · longest ${durText(Math.max(...sessions.map((s) => s.e - s.s)))}`, 'A session ends after 30 minutes away. Counted since Analytics began.') : none('Session duration', 'Counted from now on: sessions are recorded since Analytics was added.'),
    hourTotal && topDay ? row('Most active days', topDay, `${pct(most, hourTotal)} of your active time, last ${120} days`, byWeekday.map((s, i) => `${WEEKDAYS[i]}: ${durText(s * 1000)}`).join('\n')) : none('Most active days', 'Counted from now on.'),
    hourTotal ? row('Most active hours', topHours.map(hourText).join(', '), 'the three hours you use Borderless most (your local time)', byHour.map((s, h) => (s ? `${hourText(h)}: ${durText(s * 1000)}` : null)).filter(Boolean).join('\n')) : none('Most active hours', 'Counted from now on.'),
    sessions.length ? row('Session frequency', `${(sessions.length / Math.max(1, sessionDays)).toFixed(1)} a day`, `${plural(sessions.length, 'session')} on ${plural(sessionDays, 'day')}, last 30 days · ${(sessions.length / (30 / 7)).toFixed(1)} a week`) : none('Session frequency', 'Counted from now on.'),
    gaps.length ? row('Return frequency', `every ${median(gaps)} day${median(gaps) === 1 ? '' : 's'}`, `typical gap between active days · longest break ${plural(Math.max(...gaps), 'day')}`) : none('Return frequency', 'Needs two or more active days.'),
    Object.keys(features).length ? row('Feature usage', topOf(features, 3), `${Object.keys(features).length} features used`, 'Buttons you click, by their words: ' + topOf(features, 12)) : none('Feature usage', 'Counted from now on.'),
    u.search.n ? row('Search activity trends', `${s7} this week`, sPrev7 || s7 ? `${sPrev7} the week before${s7 > sPrev7 ? ' · up' : s7 < sPrev7 ? ' · down' : ''}` : '', 'Searches in the company and role search boxes. What you typed is not kept.') : none('Search activity trends', 'Search for a company or a role to start this.'),
  ];

  // ---------- Job discovery and browsing ----------
  const viewed = new Map<string, number>();
  for (const o of opens) viewed.set(o.key, (viewed.get(o.key) ?? 0) + 1);
  const viewedJobs = jobs.filter((r) => viewed.has(r.key) || r.opened);
  const cosSeen = new Set([...Object.keys(u.cos), ...viewedJobs.map((r) => r.company).filter(Boolean) as string[]]);
  const cos30 = Object.values(u.cos).filter((c) => within(c.at, 30 * DAY)).length;
  const saved = jobs.filter((r) => r.savedAt);
  const dismissed = jobs.filter((r) => r.hiddenAt || r.reported);
  const revisits = [...viewed.values()].filter((n) => n > 1).length;
  const filters = Object.fromEntries(Object.entries(u.feat).filter(([k]) => k.startsWith('Filter: ')).map(([k, v]) => [k.slice(8), v]));
  const sources = tally(viewedJobs.map((r) => r.sourceName ?? r.sourceLabel ?? (r.platform ? `${PLATFORM[r.platform] ?? r.platform} board` : null)));
  const catsSeen = new Set(viewedJobs.flatMap((r) => r.cats ?? []));
  const discovery = [
    viewed.size || viewedJobs.length ? row('Jobs viewed', `${viewedJobs.length} unique`, `${opens.length} opens in all · ${opens.filter((o) => within(o.at, 7 * DAY)).length} in the last 7 days`, 'Read, Open posting, Customize résumé and posting links you clicked') : none('Jobs viewed', 'Open a posting to start this.'),
    cosSeen.size ? row('Companies explored', `${cosSeen.size}`, `${cos30} opened in the last 30 days`, 'Company profiles you opened, and companies whose roles you opened') : none('Companies explored', 'Open a company to start this.'),
    row('Jobs saved', `${saved.length}`, saved.length ? `${saved.filter((r) => r.appliedAt).length} of them applied to` : 'Save a role in Applications to keep it'),
    row('Jobs dismissed', `${dismissed.length}`, dismissed.length ? `${dismissed.filter((r) => r.reported).length} reported · ${dismissed.filter((r) => !r.reported).length} hidden` : 'Roles you hide or report'),
    viewed.size ? row('Job revisit frequency', `${revisits}`, `${pct(revisits, viewed.size)} of the jobs you opened, you opened again`) : none('Job revisit frequency', 'Open a posting to start this.'),
    none('Average job viewing time', 'Not recorded: Borderless does not time how long a posting stays open.'),
    u.search.n ? row('Search frequency', `${u.search.n}`, `${s7} in the last 7 days`, 'A search counts once the box settles on two or more letters') : none('Search frequency', 'Counted from now on.'),
    Object.keys(filters).length ? row('Search filter usage', topOf(filters, 3), `${Object.values(filters).reduce((a, b) => a + b, 0)} filter changes`) : none('Search filter usage', 'Counted from now on: pick a filter to start this.'),
    u.search.n ? row('Search-to-view conversion', pct(u.search.toView, u.search.n), `${u.search.toView} of ${u.search.n} searches led to a company you opened within 2 minutes`) : none('Search-to-view conversion', 'Counted from now on.'),
    Object.keys(sources).length ? row('Discovery sources', topOf(sources, 3), 'where the jobs you opened were listed') : none('Discovery sources', 'Open a posting to start this.'),
    none('Jobs matching profile', 'Not counted here: Claude match scores are per posting and kept with your optional key. See Opportunities → Matches.'),
    viewedJobs.length ? row('Job exploration diversity', `${plural(catsSeen.size, 'role type')}`, `across ${plural(new Set(viewedJobs.map((r) => r.company).filter(Boolean)).size, 'company', 'companies')} · ${[...catsSeen].slice(0, 4).map((k) => CAT_LABEL[k] ?? k).join(', ')}`) : none('Job exploration diversity', 'Open a few postings to see this.'),
  ];

  // ---------- Application and preparation ----------
  const applied = jobs.filter((r) => r.appliedAt);
  const dated = applied.filter((r) => !Number.isNaN(time(r.appliedAt)));
  const toApply = dated.filter((r) => !Number.isNaN(time(r.opened))).map((r) => time(r.appliedAt) - time(r.opened)).filter((ms) => ms >= 0);
  const prepped = jobs.filter((r) => (r.prepMs ?? 0) > 0 || r.prepAt);
  const prepTotal = prepped.reduce((a, r) => a + (r.prepMs ?? 0) + (r.prepAt ? now - r.prepAt : 0), 0);
  const prepToSubmit = dated.filter((r) => !Number.isNaN(time(r.prepStartedAt))).map((r) => time(r.appliedAt) - time(r.prepStartedAt)).filter((ms) => ms >= 0);
  const abandoned = prepped.filter((r) => !r.appliedAt && !r.prepAt && now - time(r.prepStartedAt ?? r.opened) > 14 * DAY);
  const inWeeks = (from: number, n: number) => dated.filter((r) => { const a = now - time(r.appliedAt); return a >= from * 7 * DAY && a < (from + n) * 7 * DAY; }).length;
  const thisMonth = dated.filter((r) => localDay(time(r.appliedAt)).slice(0, 7) === today.slice(0, 7)).length;
  const ms = applied.map((r) => milestones(r));
  const recorded = ms.filter((m) => m.replied || m.noReply).length;
  const status = { Waiting: ms.filter((m) => !m.replied && !m.noReply).length, 'No reply': ms.filter((m) => m.noReply && !m.replied).length, 'Turned down': ms.filter((m) => m.rejected && !m.interview).length, Interviewing: ms.filter((m) => m.interview && !m.offer).length, Offer: ms.filter((m) => m.offer).length };
  const applyTime = median(toApply), submitTime = median(prepToSubmit);
  const application = [
    applyTime !== null ? row('Time to apply', durText(applyTime), `typical time from first opening a role to applying, over ${plural(toApply.length, 'application')}`) : none('Time to apply', 'Needs an application to a role you first opened here.'),
    prepped.length ? row('Preparation time', durText(prepTotal), `${durText(prepTotal / prepped.length)} on average over ${plural(prepped.length, 'role')}`, 'Time on the ⏱ Prep timer, pauses left out') : none('Preparation time', 'Use ⏱ Prep on a role to time your preparation.'),
    prepped.length ? row('Preparation-to-application rate', pct(prepped.filter((r) => r.appliedAt).length, prepped.length), `${prepped.filter((r) => r.appliedAt).length} of ${plural(prepped.length, 'role')} you prepared for, you applied to`) : none('Preparation-to-application rate', 'Use ⏱ Prep on a role to start this.'),
    applied.length ? row('Application volume', `${inWeeks(0, 1)} this week`, `${thisMonth} this month · ${(inWeeks(0, 4) / 4).toFixed(1)} a week over the last 4 weeks`) : none('Application volume', 'Mark a role Applied ✓ to start this.'),
    viewedJobs.length ? row('Application conversion rate', pct(applied.filter((r) => viewed.has(r.key) || r.opened).length, viewedJobs.length), `of ${plural(viewedJobs.length, 'job')} you opened, you applied to ${applied.filter((r) => viewed.has(r.key) || r.opened).length}`) : none('Application conversion rate', 'Open a posting to start this.'),
    saved.length ? row('Saved-to-application rate', pct(saved.filter((r) => r.appliedAt).length, saved.length), `${saved.filter((r) => r.appliedAt).length} of ${saved.length} saved roles`) : none('Saved-to-application rate', 'Save a role to start this.'),
    prepped.length ? row('Preparation abandonment rate', pct(abandoned.length, prepped.length), `${abandoned.length} prepared, not applied to, untouched for 14 days`) : none('Preparation abandonment rate', 'Use ⏱ Prep on a role to start this.'),
    submitTime !== null ? row('Time from preparation to submission', durText(submitTime), `typical time from starting ⏱ Prep to applying, over ${plural(prepToSubmit.length, 'application')}`) : none('Time from preparation to submission', 'Counted from now on: start ⏱ Prep, then mark the role Applied ✓.'),
    applied.length ? row('Application activity trends', `${inWeeks(0, 4)} in the last 4 weeks`, `${inWeeks(4, 4)} in the 4 before${inWeeks(0, 4) > inWeeks(4, 4) ? ' · up' : inWeeks(0, 4) < inWeeks(4, 4) ? ' · down' : ''}`) : none('Application activity trends', 'Mark a role Applied ✓ to start this.'),
    // Outcomes only from what you recorded (#212).
    recorded ? row('Application status distribution', Object.entries(status).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join(' · '), `from what you recorded on ${plural(recorded, 'application')} of ${applied.length}`) : none('Application status distribution', 'Shown once you record what came back (the menu next to Applied ✓).'),
  ];

  // ---------- Employer and career preferences ----------
  const coIds = [...cosSeen];
  const cos = coIds.map((id) => companyOf(id)).filter(Boolean) as StatCompany[];
  const pursued = (r: JobRecord) => r.appliedAt || r.savedAt || (r.prepMs ?? 0) > 0;
  const catsOpened = tally(viewedJobs.flatMap((r) => r.cats ?? []));
  const catsPursued = tally(viewedJobs.filter(pursued).flatMap((r) => r.cats ?? []));
  const work = tally([...cos.map((c) => (c.remote ? `${String(c.remote).replace(/_/g, ' ')} (company)` : null)), ...viewedJobs.map((r) => (r.workplace ? `${String(r.workplace).replace(/_/g, ' ')} (role)` : null))]);
  const titles = tally(viewedJobs.map((r) => titleCore(r.title)).filter((t) => t.length > 2));
  const levels = tally(viewedJobs.filter((r) => r.title).map((r) => seniorityOf(r.title)));
  const places = tally(viewedJobs.map((r) => (r.location ? String(r.location).split(/[;|]/)[0]?.trim() : null)));
  const tech = tally(cos.flatMap((c) => c.tech ?? []));
  const sizes = tally(cos.map((c) => (c.size && c.size !== 'unknown' ? c.size : null)));
  const catIn = (from: number, to: number) => tally(opens.filter((o) => { const a = now - time(o.at); return a >= from && a < to; }).flatMap((o) => T.jobs?.[o.key]?.cats ?? []));
  const topCat = (o: Counts) => Object.entries(o).sort((a, b) => b[1] - a[1])[0]?.[0];
  const nowCat = topCat(catIn(0, 30 * DAY)), thenCat = topCat(catIn(30 * DAY, 90 * DAY));
  const preferences = [
    Object.keys(catsOpened).length ? row('Industry preferences', topOf(catsOpened, 3, (k) => CAT_LABEL[k] ?? k), 'by the kind of role: Borderless has no industry data for companies yet', 'Role types of the jobs you opened') : none('Industry preferences', 'Open a few postings to see this. Borderless has no industry data for companies yet.'),
    Object.keys(sizes).length ? row('Company size preferences', topOf(sizes, 3), 'employees, of the companies you explored') : none('Company size preferences', 'Open a few companies to see this.'),
    Object.keys(work).length ? row('Work arrangement preferences', topOf(work, 3), 'how the companies you explored and the roles you opened say they work') : none('Work arrangement preferences', 'Open a few companies to see this.'),
    none('Salary preferences', 'Not recorded: most postings Borderless reads state no pay, so there is nothing reliable to count.'),
    Object.keys(titles).length ? row('Job title preferences', topOf(titles, 3), 'the roles you open most, level words left out') : none('Job title preferences', 'Open a few postings to see this.'),
    Object.keys(levels).length ? row('Seniority preferences', topOf(levels, 3), 'read from the titles you opened; a title with no level counts as mid-level') : none('Seniority preferences', 'Open a few postings to see this.'),
    Object.keys(places).length ? row('Geographic preferences', topOf(places, 3), 'the locations named on the roles you opened') : none('Geographic preferences', 'Open a few postings to see this.'),
    none('Company type preferences', 'Not recorded: Borderless does not know whether a company is commercial, nonprofit, government or research.'),
    Object.keys(tech).length ? row('Technology preferences', topOf(tech, 5), 'tech stack of the companies you explored') : none('Technology preferences', 'Open a few companies to see this.'),
    nowCat || thenCat ? row('Career interest trends', nowCat ? CAT_LABEL[nowCat] ?? nowCat : '–', thenCat && thenCat !== nowCat ? `the role type you open most this month; before that, ${CAT_LABEL[thenCat] ?? thenCat}` : 'the role type you open most this month, the same as before', Object.keys(catsPursued).length ? `Applied, saved or prepared for: ${topOf(catsPursued, 3, (k) => CAT_LABEL[k] ?? k)}` : '') : none('Career interest trends', 'Open postings over a few weeks to see this.'),
  ];

  return [
    { key: 'engagement', title: 'App engagement', rows: engagement },
    { key: 'discovery', title: 'Job discovery and browsing', rows: discovery },
    { key: 'application', title: 'Application and preparation', rows: application },
    { key: 'preferences', title: 'Employer and career preferences', rows: preferences },
  ];
}

/**
 * Your answers to "Did you apply?" (#217), by category: Positive counts roles you applied to and
 * roles you plan to apply to; the rest are the reasons you gave for not applying. Pure, for tests.
 */
export function decisions(T: Partial<TrackerData>) {
  const jobs = Object.values(T.jobs ?? {});
  const byReason: Counts = {};
  for (const r of jobs) if (!r.appliedAt && r.decision && Object.hasOwn(DECISIONS, r.decision.reason)) byReason[r.decision.reason] = (byReason[r.decision.reason] ?? 0) + 1;
  const applied = jobs.filter((r) => r.appliedAt).length;
  const cats = new Map<string, { n: number; reasons: [label: string, n: number][] }>([['Positive', { n: applied, reasons: applied ? [['Applied', applied]] : [] }]]);
  for (const [k, n] of Object.entries(byReason)) {
    const known = DECISIONS[k];
    if (!known) continue;
    const [label, cat] = known;
    const c = cats.get(cat) ?? { n: 0, reasons: [] };
    c.n += n; c.reasons.push([label, n]); cats.set(cat, c);
  }
  const rows = [...cats].map(([cat, c]) => ({ cat, ...c })).filter((c) => c.n).sort((a, b) => b.n - a.n);
  const notApplied = Object.entries(byReason).filter(([k]) => k !== 'planning' && k !== 'unsure').reduce((a, [, n]) => a + n, 0);
  return { rows, applied, notApplied, answered: Object.values(byReason).reduce((a, b) => a + b, 0) };
}
