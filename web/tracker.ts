// Your job hunt, recorded in this browser only (issues #72, #76, #77): every posting you open,
// how long you prepared before applying, when you applied, and what came back. Also how long
// you spend on Borderless each day. Nothing here is ever sent to the Borderless server.
//
// kv 'tracker' = {
//   jobs:   { [key]: { key, id, title, company, companyName, url, cats, platform, source,
//                      sourceName, sourceLabel, expiresAt, opened, prepAt, prepMs, appliedAt,
//                      outcome, outcomeAt, events, savedAt, note, followUp, askAt } }
//   opens:  [{ at, key, kind }]          kind: apply | read | resume | link ('eleve' in older records)
//   browse: { 'YYYY-MM-DD': seconds }
//   applyFix: { at, keys, done, ordered } the one-time clean-up of marks made by clicking Apply
//   away:   { [companyId]: { at } } and limits: { [companyId]: { max, days } }   employers you hid, and how often one lets you apply (avoid.ts, #296)
//   usage:  { hours: { 'YYYY-MM-DDTHH': seconds }, sessions: [{ s, e }] (ms), feat: { [name]: n },
//             cos: { [companyId]: { n, at } }, search: { n, toView, at, days: { day: n } } }   for Analytics (#212)
// }
//
// events (#155): what happened, oldest first, [{ type, at }] with type submitted, no_reply,
// rejected, interview, offer or follow_up, and at an ISO time or null when it is not known. A
// later outcome is added, not written over, so an interview then a rejection keeps both;
// outcome and outcomeAt mirror the latest one for code that only needs the current status.
// Records from before events are mapped once, from what they hold, with nothing made up.
//
// Applications workspace (#154): savedAt (saved without applying), note (private), followUp
// { due: 'YYYY-MM-DD' }, docs { resume, cover } (ids in documents.ts, #267) and askAt (Open posting ↗ was clicked: ask on return whether you applied).
// decision (#217): { reason, at }, your answer when you said you did not apply, or not yet;
// reason is a key of DECISIONS. Analytics counts them by category.
//
// A job record may also carry `reported: { reason, at, issue, number, manual }` (report.ts) and
// `hiddenAt`, a role hidden here without reporting it. Either keeps it out of the roles lists.

import * as store from './store.ts';
import { createKeeper } from './keeper.ts';
import { cleanSourceName, pruneExpiredJobs } from './sources.ts';
import { newId } from './browser-safe.ts';
import type { AppAbout, ApplyLimit, CompanyLinks, Day, IsoTime, Job, JobEvent, JobRecord, OpenKind, Outcome, OutcomePick, RejectWhy, Reported, Seniority, TrackerData, Usage } from './types.ts';

/** A tracker as saved data may hold it: any part may be missing. */
type SomeData = Partial<TrackerData>;
type MaybeRecord = JobRecord | null | undefined;

const KEY = 'tracker';
const MAX_OPENS = 5000;
const TICK_S = 15;
const IDLE_MS = 5 * 60_000;
/** A gap longer than this between active ticks starts a new session (#212). */
export const SESSION_GAP_MS = 30 * 60_000;
const MAX_SESSIONS = 1000, MAX_FEAT = 80, KEEP_HOURS_DAYS = 120;
/** A company opened this soon after a search counts as found by searching. */
const SEARCH_VIEW_MS = 2 * 60_000;
// A map looked up by an employer's id or a button's words has no prototype: a company may be called "constructor" (#471).
const bare = <T>(o?: Record<string, T> | null): Record<string, T> => (o && Object.getPrototypeOf(o) === null ? o : Object.assign(Object.create(null), o));
const freshUsage = (): Usage => ({ hours: {}, sessions: [], feat: bare(), cos: bare(), search: { n: 0, toView: 0, at: 0 } });
/** The usage record, filled in where older saves lack parts of it. */
export function usageOf(T: SomeData): Usage {
  const u = T.usage && typeof T.usage === 'object' ? T.usage : (T.usage = freshUsage());
  u.hours ??= {}; u.sessions = Array.isArray(u.sessions) ? u.sessions : []; u.feat = bare(u.feat); u.cos = bare(u.cos); u.search ??= { n: 0, toView: 0, at: 0 };
  return u;
}
/** Active seconds by local hour, and the session they belong to: a gap over 30 minutes starts a new one. Pure, for tests. */
export function addActivity(u: Usage, from: number, to: number) {
  const span = Math.min(to - from, 2 * TICK_S * 1000);
  if (!(span > 0)) return;
  const d = new Date(to), key = `${localDay(to)}T${String(d.getHours()).padStart(2, '0')}`;
  u.hours[key] = Math.round(((u.hours[key] ?? 0) + span / 1000) * 10) / 10;
  const last = u.sessions.at(-1);
  if (last && to - span - last.e <= SESSION_GAP_MS) last.e = to;
  else u.sessions.push({ s: to - span, e: to });
  if (u.sessions.length > MAX_SESSIONS) u.sessions.splice(0, u.sessions.length - MAX_SESSIONS);
}
/** A button's words as a feature name: letters only, short, or null. */
export function featureName(text: string | null | undefined): string | null {
  const t = String(text ?? '').replace(/[^A-Za-z' ]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length >= 3 && t.length <= 32 && /[a-z]/i.test(t) ? t : null;
}
/** Drops hour counts older than the window kept. */
function pruneHours(u: Usage, now = Date.now()) {
  const cut = localDay(now - KEEP_HOURS_DAYS * 86400000);
  for (const k of Object.keys(u.hours)) if (k.slice(0, 10) < cut) delete u.hours[k];
}

export const OUTCOMES: [Outcome | '', string][] = [
  ['', 'Waiting'],
  ['no_reply', 'No reply'],
  ['rejected', 'Not a fit'],
  ['interview', 'Interview'],
  ['offer', 'Offer'],
  ['withdrawn', 'Withdrawn'],
];
export const OUTCOME_LABEL: Record<string, string> = Object.fromEntries(OUTCOMES.filter(([k]) => k));
/** A no that came with a reason (#407), often at once. */
export const REJECT_WHY: [RejectWhy, string][] = [
  ['region', 'Region not allowed'],
  ['permit', 'No work permit or visa'],
  ['filled', 'Role filled or closed'],
  ['salary', 'Salary too far apart'],
  ['experience', 'Not enough experience'],
];
const WHY_LABEL: Record<string, string> = Object.assign(Object.create(null), Object.fromEntries(REJECT_WHY));
/** These say nothing about your résumé or your skills, so they do not count against either. */
const OUTSIDE = new Set<unknown>(['region', 'permit', 'filled', 'salary']);

/** Answers to "Did you apply?" other than yes (#217): key → [label, category]. */
export const DECISIONS: Record<string, [label: string, category: string]> = {
  planning: ['Planning to apply', 'Positive'],
  not_remote: ['No, not remote', 'Work arrangement'],
  salary: ['No, salary too low', 'Compensation'],
  experience: ['No, lack of required experience', 'Qualifications'],
  skills: ['No, missing required skills', 'Qualifications'],
  role: ['No, not the right role', 'Role fit'],
  location: ['No, location not suitable', 'Location'],
  company: ['No, company not appealing', 'Company fit'],
  requirements: ['No, requirements too restrictive', 'Requirements'],
  filled: ['No, position already filled', 'Availability'],
  broken_link: ['No, the link is broken', 'Broken link'],
  decided: ['No, decided against it', 'Other'],
  unsure: ['Not sure yet', 'Pending'],
};

export const OUTCOME_TYPES: string[] = ['no_reply', 'rejected', 'interview', 'offer', 'withdrawn'];
const REPLY_TYPES = new Set<string>(['rejected', 'interview', 'offer']);

/** A record's events: its own, or mapped from the fields kept before events (no dates made up). */
export function eventsOf(r: Partial<JobRecord> | null | undefined): JobEvent[] {
  if (Array.isArray(r?.events)) return r.events;
  const out: JobEvent[] = [];
  if (r?.appliedAt) out.push({ type: 'submitted', at: r.appliedAt === 'unknown' ? null : r.appliedAt });
  if (r?.outcome && OUTCOME_TYPES.includes(r.outcome)) out.push({ type: r.outcome, at: r.outcomeAt ?? null });
  return out;
}
/** The current status from the events: the latest outcome, or '' while waiting. */
export const currentOutcome = (events: JobEvent[]) => [...events].reverse().find((e) => OUTCOME_TYPES.includes(e.type))?.type as Outcome | undefined ?? '';
/** The last event with the current outcome. */
const lastOutcome = (events: JobEvent[]) => [...events].reverse().find((e) => OUTCOME_TYPES.includes(e.type));
/** The reason that came with the current rejection, if one was noted. */
export const rejectWhy = (events: JobEvent[]): RejectWhy | undefined => { const e = lastOutcome(events); return e?.type === 'rejected' && Object.hasOwn(WHY_LABEL, e.why ?? '') ? e.why : undefined; };
/** The current status as the menu has it: the outcome, with the reason of a no. */
export const outcomePick = (events: JobEvent[]): OutcomePick => { const why = rejectWhy(events); return why ? `rejected:${why}` : currentOutcome(events); };
/** An event in words; a no says its reason. `words`: for the types that are not outcomes. */
export const eventLabel = (e: Pick<JobEvent, 'type' | 'why' | 'stage'>, words: Record<string, string> = {}): string => (e.type === 'rejected' && WHY_LABEL[e.why ?? '']) || `${words[e.type] ?? OUTCOME_LABEL[e.type] ?? e.type}${e.type === 'interview' && e.stage ? `: ${e.stage}` : ''}`;
/** The current outcome in words, or '' while waiting. */
export const outcomeText = (events: JobEvent[]): string => { const e = lastOutcome(events); return e ? eventLabel(e) : ''; };
/** What an application reached, each counted once however often it was edited. */
export function milestones(r: Partial<JobRecord> | null | undefined) {
  const ev = eventsOf(r), types = new Set<string>(ev.map((e) => e.type)), cur = currentOutcome(ev);
  return {
    submitted: !!r?.appliedAt, interview: types.has('interview') || types.has('offer'), offer: types.has('offer'), rejected: types.has('rejected'),
    replied: ev.some((e) => REPLY_TYPES.has(e.type)), noReply: cur === 'no_reply', waiting: !cur, current: cur,
    /** You took it back (#416): not waiting, and not an answer. */
    withdrawn: cur === 'withdrawn',
    /** Turned down for something that is not about you: where you live, a permit, a role that closed. */
    outside: OUTSIDE.has(rejectWhy(ev)) && !types.has('interview') && !types.has('offer'),
  };
}
/**
 * Sets the current outcome of an application's events. Choosing an outcome it already reached
 * goes back to it (a correction: what came after is dropped); Waiting goes back to submitted.
 * Otherwise the new outcome is added after the others. A no keeps the reason picked with it. Returns the new events.
 */
export function withOutcome(events: JobEvent[], pick: OutcomePick, at: IsoTime | null = new Date().toISOString()): JobEvent[] {
  const [outcome, why] = pick.split(':') as [Outcome | '', RejectWhy | undefined];
  const ev = events.slice();
  const back = outcome ? ev.map((e) => e.type).lastIndexOf(outcome) : -1;
  if (!outcome) return ev.filter((e) => !OUTCOME_TYPES.includes(e.type));
  if (back >= 0) { ev[back] = { type: ev[back].type, at: ev[back].at, ...(why ? { why } : {}), ...(ev[back].stage ? { stage: ev[back].stage } : {}) }; return ev.filter((e, i) => i <= back || !OUTCOME_TYPES.includes(e.type)); }
  ev.push({ type: outcome, at, ...(why ? { why } : {}) });
  return ev;
}
/** Moves outcome and outcomeAt to match the events. */
function mirror(r: JobRecord) {
  const cur = currentOutcome(r.events ?? []);
  if (cur) { r.outcome = cur; r.outcomeAt = [...r.events!].reverse().find((e) => e.type === cur)!.at ?? undefined; if (!r.outcomeAt) delete r.outcomeAt; }
  else { delete r.outcome; delete r.outcomeAt; }
}
/** Gives every record its events, mapped from the old fields where it has none, and keeps
 *  outcome in step with them (a restored or edited file may not). Returns the count changed. */
export function mapEvents(T: SomeData): number {
  let n = 0;
  for (const r of Object.values(T.jobs ?? {})) {
    if (!Array.isArray(r.events) && (r.appliedAt || r.outcome)) { r.events = eventsOf(r); n++; }
    if (Array.isArray(r.events) && (r.outcome ?? '') !== currentOutcome(r.events)) { mirror(r); n++; }
  }
  return n;
}

const normTitle = (s: unknown) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
/**
 * The key a posting is tracked by: its Borderless id, or its link for roles from elsewhere. A role
 * whose link is its careers page (`sharedUrl`) shares it with the page's other roles, so its
 * employer and title are part of the key (issue #141).
 */
export const jobKey = (j: Job): string => (j.key ? j.key : j.id !== null && j.id !== undefined ? String(j.id)
  : j.url ? (j.sharedUrl ? `page:${j.company ?? ''}:${normTitle(j.title)}:${j.url}` : `url:${j.url}`) : `t:${j.company ?? ''}:${j.title ?? ''}`);

/** The source of an application you entered yourself, made outside Borderless (#284). */
export const MANUAL = 'you';

// What follows "#" stays where it names a posting ("#/jobs/1234", "#job-1234"), and goes where it is a place on the page ("#apply") (#463).
const ROUTE = /^#(?!:~:)(?:!?\/[^/]|.*\d{3})/;
const canonLink = (u: string) => { try { const x = new URL(u); if (!ROUTE.test(x.hash)) x.hash = ''; for (const k of [...x.searchParams.keys()]) if (/^(utm_|ref$|source$|gh_src$|lever-source|fbclid|gclid)/i.test(k)) x.searchParams.delete(k); return x.toString().replace(/\/$/, '').toLowerCase(); } catch { return null; } };
const squash = (s: unknown) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
/**
 * Records that are one role (#154): the same posting link, or a role found by a search provider
 * that has the same employer and title as one from a board. The link of one you typed in or imported may be
 * the employer's careers page, so there the title has to be the same as well (#463). Two board roles with the same title
 * stay apart (a company may list the same title twice). Returns groups of records, the one with
 * the most to it first.
 */
export function sameRoles(records: JobRecord[]): JobRecord[][] {
  const parent = records.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const join = (a: number, b: number) => { parent[find(a)] = find(b); };
  const byLink = new Map<string, number>(), byName = new Map<string, number[]>();
  records.forEach((r, i) => {
    const l = !r.sharedUrl && r.url ? canonLink(r.url) : null;
    const co = squash(r.companyName), t = squash(r.title);
    if (l) for (const k of r.source === MANUAL ? [`${l}|${t}`] : [l, `${l}|${t}`]) { if (byLink.has(k)) join(i, byLink.get(k)!); else byLink.set(k, i); }
    if (co && t) { const k = `${co}|${t}`; (byName.get(k) ?? byName.set(k, []).get(k)!).push(i); }
  });
  for (const ids of byName.values()) {
    // One you typed in yourself is its own application, even for a title you applied to before (#284).
    const ext = ids.filter((i) => records[i].source && records[i].source !== MANUAL), nat = ids.filter((i) => !records[i].source);
    const anchor = nat[0] ?? ext[0];
    if (ids.length > 1 && ext.length) for (const i of ext) join(i, anchor);
  }
  const groups = new Map<number, JobRecord[]>();
  records.forEach((r, i) => { const g = find(i); (groups.get(g) ?? groups.set(g, []).get(g)!).push(r); });
  const weight = (r: JobRecord) => (r.appliedAt ? 8 : 0) + (r.events?.length ?? 0) + (r.savedAt ? 2 : 0) + (r.source ? 0 : 1);
  return [...groups.values()].map((g) => g.sort((a, b) => weight(b) - weight(a)));
}

/** Whether you took a role out of your lists: reported it, or hid it here. */
export const hiddenByYou = (r: MaybeRecord) => !!(r?.reported || r?.hiddenAt);

/** The local calendar day, YYYY-MM-DD, so "today" starts at midnight where you are. */
export const isDay = (d: string | null | undefined): d is Day => /^\d{4}-\d{2}-\d{2}$/.test(d ?? '') && Number.isFinite(Date.parse(`${d}T12:00:00`));
/** Noon of a day you typed, where you are: far from midnight, so it stays that day. */
const noonOf = (day: Day) => new Date(`${day}T12:00:00`).toISOString();
export const localDay = (t: Date | number | string = new Date()): Day => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const today = () => localDay();

/** When you applied, for sorting and comparing: '' for a mark with no date, so it goes last (#99). */
export const appliedTime = (r: Pick<JobRecord, 'appliedAt'> | null | undefined) => (r?.appliedAt && r.appliedAt !== 'unknown' ? String(r.appliedAt) : '');

const APPLY_WINDOW_MS = 2000;
/** Times of the clicks on Open posting ↗, per posting key. */
function applyClicks(T: SomeData) {
  const clicks = new Map<string, number[]>();
  for (const o of T.opens ?? []) if (o.kind === 'apply') { const l = clicks.get(o.key) ?? []; l.push(Date.parse(o.at)); clicks.set(o.key, l); }
  return clicks;
}
/** Made by the click itself: at, or just after, a click on Apply. A mark made before the click was yours (#133). */
const byClick = (clicks: number[] | undefined, at: IsoTime, windowMs: number) => { const t = Date.parse(at); return (clicks ?? []).some((o) => t >= o && t - o <= windowMs); };

/**
 * Applied marks that were never yours: until this was fixed, clicking Open posting ↗ opened the
 * posting and then marked it applied in the same instant. Those marks carry the time of an
 * "apply" open of the same posting, or a moment after it. Marks with an outcome set are left
 * alone. Returns keys.
 */
export function autoApplied(T: SomeData, windowMs = APPLY_WINDOW_MS): string[] {
  const clicks = applyClicks(T);
  return Object.values(T.jobs ?? {}).filter((r) => r.appliedAt && r.appliedAt !== 'unknown' && !r.outcome && byClick(clicks.get(r.key), r.appliedAt, windowMs)).map((r) => r.key);
}

/**
 * The one-time clean-up of the marks clicking Apply made: they move to autoAppliedAt, and Stats
 * lists them to put back one by one or all together. A clean-up that ran before the order of
 * mark and click was checked is redone: marks made before their click go back, where the time
 * is still there (#133). Running it again changes nothing. Returns true if it changed T.
 */
export function fixApplyMarks(T: SomeData): boolean {
  if (!T.applyFix) {
    const keys = autoApplied(T);
    for (const k of keys) { T.jobs![k].autoAppliedAt = T.jobs![k].appliedAt; delete T.jobs![k].appliedAt; }
    T.applyFix = { at: new Date().toISOString(), keys, done: !keys.length, ordered: true };
    return true;
  }
  if (T.applyFix.ordered) return false;
  const clicks = applyClicks(T), keys: string[] = [];
  for (const k of T.applyFix.keys ?? []) {
    const r = T.jobs![k];
    if (!r?.autoAppliedAt) continue;
    if (r.appliedAt) delete r.autoAppliedAt; // marked again since
    // With no click left in the log it can't be told: left for you to review.
    else if (clicks.has(k) && !byClick(clicks.get(k), r.autoAppliedAt, APPLY_WINDOW_MS)) { r.appliedAt = r.autoAppliedAt; delete r.autoAppliedAt; }
    else keys.push(k);
  }
  T.applyFix = { ...T.applyFix, keys, done: !!T.applyFix.done || !keys.length, ordered: true };
  return true;
}

/** An application typed in by hand (saveManual). */
export interface ManualApplication {
  title: string; companyName: string; company?: string | null; url?: string | null; appliedOn?: Day | null; outcome?: OutcomePick; outcomeOn?: Day | null; note?: string | null;
  /** More of what is known (#416). Left out, what the record has stays; '' clears it. */
  location?: string | null; workplace?: string | null; seniority?: Seniority | '' | null; feedback?: string | null; screening?: string | null; via?: string | null;
  /** Which round an interview was, when the outcome is one. */
  stage?: string | null;
  /** It comes from a file you imported. */
  imported?: boolean;
}
const SENIORITIES = new Set<string>(['intern', 'junior', 'mid', 'senior', 'staff', 'principal', 'lead', 'manager', 'director', 'vp']);
const WORKPLACES = new Set<string>(['remote', 'hybrid', 'onsite']);
/** What is kept of `about`: short text, a seniority the app knows, and nothing empty. Pure. */
export function cleanAbout(x: Partial<Record<keyof AppAbout, unknown>> | null | undefined): AppAbout | undefined {
  const text = (v: unknown, n: number) => String(v ?? '').trim().slice(0, n), out: AppAbout = {};
  if (SENIORITIES.has(String(x?.seniority))) out.seniority = x!.seniority as Seniority;
  for (const [k, n] of [['feedback', 4000], ['screening', 4000], ['via', 80]] as const) { const t = k === 'via' ? text(x?.[k], n).replace(/\s+/g, ' ') : text(x?.[k], n); if (t) out[k] = t; }
  if (typeof x?.imported === 'string' && x.imported) out.imported = x.imported;
  return Object.keys(out).length ? out : undefined;
}
export type Tracker = ReturnType<typeof createTracker>;

export function createTracker() {
  let T: TrackerData = { jobs: Object.create(null), opens: [], browse: {}, away: bare(), limits: bare() };
  const listeners = new Set<() => void>();
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  // Two tabs each hold the tracker; each save says so to the others, which read it back, so a
  // tab left open in the background never writes its older copy over newer work (#157).
  const tabId = Math.random().toString(36).slice(2);
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('borderless-tracker') : null;
  (channel as { unref?(): void } | null)?.unref?.(); // Node's, so a test can end
  const adopt = (saved: SomeData): TrackerData => ({ jobs: Object.assign(Object.create(null), saved.jobs ?? {}), opens: Array.isArray(saved.opens) ? saved.opens : [], browse: saved.browse ?? {}, applyFix: saved.applyFix, usage: saved.usage, away: bare(saved.away), limits: bare(saved.limits), rev: saved.rev ?? 0, by: saved.by });
  /** Whether T holds the stored history, or only what you did before it could be read. */
  let whole = false, legacyIds: Record<string, unknown> = {};
  // Nothing is written before the saved history is read: an almost empty one would go over it (#394, #460).
  const keeper = createKeeper(KEY, {
    take,
    value: () => { T.rev = (T.rev ?? 0) + 1; T.by = tabId; return T; },
    stored: () => channel?.postMessage({ rev: T.rev, by: tabId }),
  });
  const flush = (): Promise<unknown> => { clearTimeout(saveTimer!); saveTimer = null; return keeper.save(); };
  const save = () => { clearTimeout(saveTimer!); saveTimer = setTimeout(flush, 400); };
  // Something you did (Mark applied, Save, an outcome, a note) is written at once rather than
  // after the 400 ms wait, so a reload right after the click keeps it. Changes made in the same
  // task share one write; background upkeep (the browse clock, migrations) still waits.
  let writing = false;
  const saveNow = () => {
    if (writing) return;
    writing = true;
    queueMicrotask(() => { writing = false; flush(); });
  };
  let held = 0, pending = false;
  const changed = () => { if (held) { pending = true; return; } saveNow(); for (const fn of listeners) fn(); };
  /** Many changes as one: saved and told once, at the end (a file of applications, #416). */
  function batch<X>(fn: () => X): X {
    held++;
    try { return fn(); } finally { if (!--held && pending) { pending = false; changed(); } }
  }
  /** Reads back what another tab saved, if it is newer. A change of ours not saved yet goes first. */
  async function reread() {
    if (saveTimer) await flush();
    // What is not stored yet stays; it is written when that works again (#459).
    if (!keeper.ready || keeper.dirty) return;
    let saved: Partial<TrackerData> | undefined;
    try { saved = await store.get('kv', KEY); } catch { return keeper.unread(); } // newer work may be there (#460)
    if (!saved || typeof saved !== 'object' || (saved.rev ?? 0) <= (T.rev ?? 0) || saved.by === tabId) return;
    T = adopt(saved);
    for (const fn of listeners) fn();
  }
  if (channel) channel.onmessage = (e) => { if (e.data?.by !== tabId) reread(); };

  async function load(legacyApplied: Record<string, unknown> = {}) {
    legacyIds = { ...legacyApplied };
    await keeper.load();
    startBrowseClock();
  }
  /** What the store held, when it could be read: at the start, or later when it failed at first (#460). */
  function take(saved: Partial<TrackerData> | undefined) {
    const early = T, sum = (a = 0, b = 0) => (whole ? Math.max(a, b) : a + b);
    if (saved && typeof saved === 'object') {
      T = adopt(saved);
      // What you did before a slow store answered goes on top of what it holds (#394). If this tab had read it
      // before, both have the same older part, which counts once.
      const both = <X>(a: X[], b: X[]) => { const has = new Set(a.map((x) => JSON.stringify(x))); return [...a, ...b.filter((x) => !has.has(JSON.stringify(x)))]; };
      for (const [k, r] of Object.entries(early.jobs)) {
        const was = T.jobs[k];
        T.jobs[k] = { ...was, ...Object.fromEntries(Object.entries(r).filter(([, v]) => v)) as JobRecord, prepMs: sum(was?.prepMs, r.prepMs), ...(was?.events && r.events ? { events: both(was.events, r.events) } : {}) };
      }
      T.opens = both(T.opens, early.opens);
      for (const [d, n] of Object.entries(early.browse)) T.browse[d] = sum(T.browse[d], n);
      Object.assign(T.away, early.away); Object.assign(T.limits, early.limits);
      T.rev = Math.max(T.rev ?? 0, early.rev ?? 0);
    }
    whole = true;
    // Once: every application gets its dated events (#155), from what it holds.
    if (mapEvents(T)) save();
    // Roles a provider let us keep for a while, never acted on, go when that runs out (#156).
    if (pruneExpiredJobs(T)) save();
    // Once: take back the applied marks that clicking Apply made by itself. Stats offers to
    // put them back, for anyone who did apply each time.
    if (fixApplyMarks(T)) save();
    // Applied marks from before this tracker: kept, with no date.
    let added = 0;
    for (const id of Object.keys(legacyIds)) {
      if (!legacyIds[id] || T.jobs[id]) continue;
      T.jobs[id] = { key: id, id: Number(id) || null, title: null, company: null, companyName: null, url: null, cats: [], appliedAt: 'unknown', prepMs: 0 };
      added++;
    }
    if (added) save();
    if (clock) for (const fn of listeners) fn(); // the page is drawn already
  }

  // A careers-page role used to be kept under the page's link, shared with the page's other roles.
  // Its old record moves to it only when that record names it; otherwise it stays as it was.
  function legacy(job: Job, key: string) {
    if (!job.sharedUrl || !job.url || T.jobs[key]) return;
    const old = T.jobs[`url:${job.url}`];
    if (!old || normTitle(old.title) !== normTitle(job.title)) return;
    delete T.jobs[old.key];
    T.jobs[key] = { ...old, key };
    for (const o of T.opens) if (o.key === old.key) o.key = key;
    save();
  }

  /** Fills in what we know about a posting, and returns its record. */
  function touch(job: Job): JobRecord {
    const key = jobKey(job);
    legacy(job, key);
    const r: JobRecord = T.jobs[key] ?? { key, prepMs: 0 };
    for (const f of ['id', 'title', 'company', 'companyName', 'url', 'platform', 'source', 'expiresAt', 'location', 'workplace'] as const) if (job[f] !== undefined && job[f] !== null && job[f] !== '') (r as Job)[f] = job[f] as never;
    // Only a short display name is kept for where it came from, never an address or token (#156).
    for (const f of ['sourceName', 'sourceLabel'] as const) { const v = cleanSourceName(job[f]); if (v) r[f] = v; }
    if (job.cats?.length) r.cats = job.cats;
    T.jobs[key] = r;
    return r;
  }

  function open(job: Job, kind: OpenKind = 'link') {
    const r = touch(job);
    r.opened ??= new Date().toISOString();
    // Opening the posting to apply is not applying: on your return you are asked (#154).
    if (kind === 'apply' && !r.appliedAt) r.askAt = new Date().toISOString();
    T.opens.push({ at: new Date().toISOString(), key: r.key, kind });
    if (T.opens.length > MAX_OPENS) T.opens.splice(0, T.opens.length - MAX_OPENS);
    changed();
  }

  /** Starts or pauses the prep timer of a posting. */
  function prep(job: Job) {
    const r = touch(job);
    if (r.prepAt) { r.prepMs = (r.prepMs ?? 0) + (Date.now() - r.prepAt); r.prepAt = null; }
    else { r.prepAt = Date.now(); r.opened ??= new Date().toISOString(); r.prepStartedAt ??= new Date().toISOString(); }
    changed();
  }

  function setApplied(job: Job, on: boolean) {
    const r = touch(job);
    delete r.askAt;
    if (on) {
      if (r.prepAt) { r.prepMs = (r.prepMs ?? 0) + (Date.now() - r.prepAt); r.prepAt = null; }
      if (!r.appliedAt || r.appliedAt === 'unknown') r.appliedAt = new Date().toISOString();
      r.events = eventsOf(r).filter((e) => e.type !== 'submitted');
      r.events.unshift({ type: 'submitted', at: r.appliedAt === 'unknown' ? null : r.appliedAt });
      if (r.autoAppliedAt) reviewed(r.key);
    } else {
      delete r.appliedAt; delete r.outcome; delete r.outcomeAt; delete r.events; delete r.followUp;
    }
    changed();
  }

  /**
   * An application made somewhere else, typed in by you (#284), or changes to one (with its key).
   * f: { title, companyName, company?, url?, appliedOn?, outcome?, outcomeOn?, note? }; days are
   * YYYY-MM-DD, and no day means you do not remember it. Returns its key.
   */
  function saveManual(f: ManualApplication, key: string | null = null): string {
    const old = key ? T.jobs[key] : null;
    const r: JobRecord = old?.source === MANUAL ? old : { key: `mine:${newId()}`, prepMs: 0, source: MANUAL, addedAt: new Date().toISOString() };
    const text = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
    const was = r.companyName;
    r.title = text(f.title, 200); r.companyName = text(f.companyName, 120);
    if (!r.title || !r.companyName) throw new Error('Give the company and the job title.');
    for (const [k, v] of [['company', f.company], ['url', f.url]] as const) if (v) r[k] = v; else delete r[k];
    r.appliedAt = isDay(f.appliedOn) ? noonOf(f.appliedOn) : 'unknown';
    const later = eventsOf(r).filter((e) => e.type !== 'submitted');
    r.events = [{ type: 'submitted', at: r.appliedAt === 'unknown' ? null : r.appliedAt }, ...later];
    if ((f.outcome ?? '') !== outcomePick(later)) r.events = withOutcome(r.events, f.outcome ?? '', isDay(f.outcomeOn) ? noonOf(f.outcomeOn) : null);
    const links = manualAt(r.companyName).find((x) => x !== r && x.companyLinks)?.companyLinks;
    if (links) r.companyLinks = { ...links }; else if (old && normTitle(was) !== normTitle(r.companyName)) delete r.companyLinks;
    T.jobs[r.key] = r;
    mirror(r);
    const note = String(f.note ?? '').slice(0, 4000);
    if (note.trim()) r.note = note; else delete r.note;
    if (f.location !== undefined) { const l = text(f.location, 160); if (l) r.location = l; else delete r.location; }
    if (f.workplace !== undefined) { if (WORKPLACES.has(String(f.workplace))) r.workplace = f.workplace; else delete r.workplace; }
    const about = cleanAbout({ ...r.about, ...Object.fromEntries((['seniority', 'feedback', 'screening', 'via'] as const).filter((k) => f[k] !== undefined).map((k) => [k, f[k]])), ...(f.imported && !old ? { imported: new Date().toISOString() } : {}) });
    if (about) r.about = about; else delete r.about;
    const stage = text(f.stage, 80), talk = r.events.findLast((e) => e.type === 'interview');
    if (f.stage !== undefined && talk) { if (stage) talk.stage = stage; else delete talk.stage; }
    changed();
    return r.key;
  }
  /** What the employer said, the screening questions, the level: on any application, yours to correct (#416). '' clears one. */
  function setAbout(key: string, patch: Partial<Record<keyof AppAbout, string | null>>) {
    const r = T.jobs[key];
    if (!r) return;
    const about = cleanAbout({ ...r.about, ...patch });
    if (about) r.about = about; else delete r.about;
    changed();
  }
  /** The applications you entered for an employer, by its name. */
  const manualAt = (name: string) => Object.values(T.jobs).filter((r) => r.source === MANUAL && normTitle(r.companyName) === normTitle(name));
  /** What is known about an employer that is not on Borderless (#408), or, once it is, its id. Kept on every application you entered there. */
  function setCompany(name: string, x: { links?: CompanyLinks; id?: string }) {
    for (const r of manualAt(name)) { if (x.links) r.companyLinks = { ...x.links }; if (x.id) r.company = x.id; }
    changed();
  }
  /** Removes an application you entered yourself. */
  function removeManual(key: string) { if (T.jobs[key]?.source === MANUAL) { delete T.jobs[key]; changed(); } }

  function setOutcome(key: string, outcome: OutcomePick) {
    const r = T.jobs[key];
    if (!r) return;
    if (outcome && !r.appliedAt) r.appliedAt = 'unknown';
    r.events = eventsOf(r);
    if (r.appliedAt && !r.events.some((e) => e.type === 'submitted')) r.events.unshift({ type: 'submitted', at: r.appliedAt === 'unknown' ? null : r.appliedAt });
    r.events = withOutcome(r.events, outcome);
    mirror(r);
    changed();
  }

  /** Removes one event entered by mistake (not the submission: undo Applied for that). */
  function removeEvent(key: string, i: number) {
    const r = T.jobs[key];
    if (!r?.events?.[i] || r.events[i].type === 'submitted') return;
    r.events = r.events.filter((_, j) => j !== i);
    mirror(r);
    changed();
  }

  // ---------- the Applications workspace (#154) ----------
  /** Saves a role to come back to, without applying; off forgets it was saved. */
  function setSaved(job: Job, on: boolean) {
    const r = touch(job);
    if (on) r.savedAt ??= new Date().toISOString(); else delete r.savedAt;
    changed();
  }
  function setNote(key: string, text: string | null | undefined) {
    const r = T.jobs[key];
    if (!r) return;
    const t = String(text ?? '').slice(0, 4000);
    if (t.trim()) r.note = t; else delete r.note;
    changed();
  }
  /** Which résumé and letter it used (#267): { resume, cover } document ids; '' clears one. */
  function setDocs(key: string, patch: { resume?: string | null; cover?: string | null }) {
    const r = T.jobs[key];
    if (!r) return;
    const docs: NonNullable<JobRecord['docs']> = { ...r.docs };
    for (const k of ['resume', 'cover'] as const) if (k in patch) { if (patch[k]) docs[k] = patch[k]!; else delete docs[k]; }
    if (Object.keys(docs).length) r.docs = docs; else delete r.docs;
    changed();
  }
  /** A document was removed: no application points to it any more. */
  function forgetDoc(id: string) {
    let n = 0;
    for (const r of Object.values(T.jobs)) for (const k of ['resume', 'cover'] as const) if (r.docs?.[k] === id) { delete r.docs[k]; n++; if (!Object.keys(r.docs).length) delete r.docs; }
    if (n) changed();
  }
  /** Sets a follow-up day (YYYY-MM-DD), or clears it with ''. */
  function setFollowUp(key: string, due: Day | '' | null | undefined) {
    const r = T.jobs[key];
    if (!r) return;
    if (/^\d{4}-\d{2}-\d{2}$/.test(due ?? '')) r.followUp = { due } as { due: Day }; else delete r.followUp;
    changed();
  }
  /** You followed up: recorded as an event, and the reminder goes. */
  function followedUp(key: string) {
    const r = T.jobs[key];
    if (!r) return;
    r.events = [...eventsOf(r), { type: 'follow_up', at: new Date().toISOString() }];
    delete r.followUp;
    changed();
  }
  /** Records why you did not apply (or not yet), and stops asking (#217). */
  function setDecision(key: string, reason: string) {
    const r = T.jobs[key];
    if (!r || !Object.hasOwn(DECISIONS, reason)) return;
    r.decision = { reason, at: new Date().toISOString() };
    delete r.askAt;
    changed();
  }
  /** Stops asking whether you applied after opening a posting. */
  function clearAsk(key: string) { if (T.jobs[key]?.askAt) { delete T.jobs[key].askAt; changed(); } }
  /** Puts a record back as it was (Undo). */
  function restore(key: string, snapshot: JobRecord | null | undefined) {
    if (snapshot) T.jobs[key] = snapshot; else delete T.jobs[key];
    changed();
  }

  /** Takes one posting off the list of marks the clean-up removed. */
  function reviewed(key: string) {
    delete T.jobs[key]?.autoAppliedAt;
    if (!T.applyFix?.keys?.includes(key)) return;
    const keys = T.applyFix.keys.filter((k) => k !== key);
    T.applyFix = { ...T.applyFix, keys, done: T.applyFix.done || !keys.length };
  }

  /** One mark the clean-up removed: put it back with its time (you did apply), or drop it. */
  function reviewApplyFix(key: string, restore: boolean) {
    const r = T.jobs[key];
    if (restore && r?.autoAppliedAt && !r.appliedAt) r.appliedAt = r.autoAppliedAt;
    reviewed(key);
    changed();
  }

  /** Puts back the marks the one-time clean-up removed, or just stops mentioning them. */
  function settleApplyFix(restore: boolean) {
    if (restore) for (const k of T.applyFix?.keys ?? []) { const r = T.jobs[k]; if (r?.autoAppliedAt && !r.appliedAt) r.appliedAt = r.autoAppliedAt; }
    for (const k of T.applyFix?.keys ?? []) delete T.jobs[k]?.autoAppliedAt;
    T.applyFix = { ...T.applyFix, keys: [], done: true };
    changed();
  }

  function setReported(job: Job, report: Reported | null) {
    const r = touch(job);
    if (report) r.reported = report; else delete r.reported;
    changed();
  }

  /** Hides a role in this browser without reporting it; off shows it again (and forgets a report). */
  function setHidden(job: Job, on: boolean) {
    const r = touch(job);
    if (on) r.hiddenAt = new Date().toISOString(); else { delete r.hiddenAt; delete r.reported; }
    changed();
  }

  // ---------- how the app is used (#212): kept here, like everything else in the tracker ----------
  /** Counts one use of a feature (a view, a filter, a dialog). */
  function use(name: string | null | undefined) {
    if (!name) return;
    const f = usageOf(T).feat;
    f[name] = (f[name] ?? 0) + 1;
    const keys = Object.keys(f);
    if (keys.length > MAX_FEAT) delete f[keys.filter((k) => k !== name).sort((a, b) => f[a] - f[b])[0]];
    save();
  }
  /** A search was made (the box settled on a non-empty query). */
  function searched() {
    const u = usageOf(T), d = localDay();
    u.search.n++; u.search.at = Date.now(); u.search.counted = false;
    u.search.days ??= {}; u.search.days[d] = (u.search.days[d] ?? 0) + 1;
    save();
  }
  /** A company was opened; one opened soon after a search counts for that search, once. */
  function viewCompany(id: string | null | undefined) {
    if (!id) return;
    const u = usageOf(T), c = u.cos[id] ?? { n: 0, at: null };
    c.n++; c.at = new Date().toISOString(); u.cos[id] = c;
    if (u.search.at && Date.now() - u.search.at < SEARCH_VIEW_MS && !u.search.counted) { u.search.toView++; u.search.counted = true; }
    save();
  }

  const get = (job: Job): JobRecord | null => { const key = jobKey(job); legacy(job, key); return T.jobs[key] ?? null; };
  // An employer you hid takes its roles with it (#296).
  // A posting two employers share goes with either one (#362).
  const isHidden = (job: Job & { companies?: string[] | null }) => hiddenByYou(get(job)) || [job?.company, ...(job?.companies ?? [])].some((id) => id && T.away[id]);
  /** Hides an employer from every list, or brings it back. */
  function setAway(companyId: string, on: boolean) { if (on) T.away[companyId] = { at: new Date().toISOString() }; else delete T.away[companyId]; changed(); }
  /** How often an employer lets you apply: { max, days }, or null for no limit. */
  function setLimit(companyId: string, limit: ApplyLimit | null) { if (limit) T.limits[companyId] = limit; else delete T.limits[companyId]; changed(); }
  const isApplied = (job: Job) => !!get(job)?.appliedAt;
  /** Milliseconds of prep so far, counting a timer that is running. */
  const prepMs = (r: MaybeRecord) => (r ? (r.prepMs ?? 0) + (r.prepAt ? Date.now() - r.prepAt : 0) : 0);

  /** Your applications to a company, newest first. */
  function forCompany(companyId: string | null | undefined): JobRecord[] {
    if (!companyId) return [];
    return Object.values(T.jobs).filter((r) => r.appliedAt && r.company === companyId)
      .sort((a, b) => appliedTime(b).localeCompare(appliedTime(a)));
  }

  // ---------- time spent browsing ----------
  // Counted only while this tab is in front, focused and in use, and only for the time since the
  // last tick it was so: a tab that just came back counts from then, not a whole tick (#157).
  // Coming back, it first reads what other tabs saved, so their time is not written over.
  let lastInput = Date.now(), clock: ReturnType<typeof setInterval> | null = null, lastTick: number | null = null;
  function startBrowseClock() {
    if (clock) return;
    const back = () => { if (lastTick === null && document.visibilityState === 'visible' && document.hasFocus()) lastTick = Date.now(); };
    for (const ev of ['pointerdown', 'keydown', 'wheel', 'pointermove', 'scroll']) addEventListener(ev, () => { lastInput = Date.now(); back(); }, { passive: true, capture: true });
    const away = () => { lastTick = null; };
    addEventListener('blur', away);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { reread(); back(); } else { away(); if (saveTimer) flush(); } });
    addEventListener('pagehide', () => { if (saveTimer) flush(); });
    addEventListener('focus', () => { reread(); back(); });
    back();
    // What you use, for Analytics (#212): a button's own words (numbers and symbols dropped; a
    // company name button is not a feature), a filter set, and a search once the box settles.
    // Never what you type: a search counts as one, its words are not kept.
    type Touched = HTMLElement & { name?: string; type?: string; value: string };
    const target = (e: Event) => e.composedPath?.()[0] as Touched ?? e.target;
    addEventListener('click', (e) => {
      const b = target(e)?.closest?.('button');
      if (!b || b.classList.contains('co') || b.closest('.pick-bar')) return;
      const name = featureName(b.getAttribute('aria-label') || b.textContent);
      if (name) use(name);
    }, { capture: true, passive: true });
    addEventListener('change', (e) => {
      const el = target(e);
      if (el?.tagName !== 'SELECT' || el.value === 'all' || !el.closest?.('header, .opp-head, .mhead, .mb-filters')) return;
      const name = featureName(el.getAttribute('aria-label') || el.name || '');
      if (name) use('Filter: ' + name);
    }, { capture: true, passive: true });
    let searchTimer: ReturnType<typeof setTimeout> | null = null;
    addEventListener('input', (e) => {
      const el = target(e);
      if (el?.type !== 'search') return;
      clearTimeout(searchTimer!);
      if (el.value.trim().length >= 2) searchTimer = setTimeout(searched, 1200);
    }, { capture: true, passive: true });
    clock = setInterval(() => {
      const now = Date.now();
      const active = document.visibilityState === 'visible' && document.hasFocus() && now - lastInput <= IDLE_MS;
      if (!active) { lastTick = null; return; }
      const prev = lastTick ?? now; lastTick = now;
      addBrowse(T.browse, prev, now);
      const u = usageOf(T);
      addActivity(u, prev, now);
      pruneHours(u, now);
      save();
    }, TICK_S * 1000);
    (clock as { unref?(): void }).unref?.();
  }

  return {
    load, open, prep, setApplied, saveManual, setAbout, batch, setCompany, removeManual, setOutcome, removeEvent, settleApplyFix, reviewApplyFix, setReported, setHidden, setAway, setLimit, get, isHidden, isApplied, prepMs, forCompany, touch,
    setSaved, setNote, setDocs, forgetDoc, setFollowUp, followedUp, clearAsk, setDecision, restore, reread, flush, ready: () => keeper.ready, use, searched, viewCompany,
    onChange: (fn: () => void) => { listeners.add(fn); return () => listeners.delete(fn); },
    get data() { return T; },
  };
}

/** Adds the active seconds from `from` to `to` (ms) to browse, split at local midnight. At most two ticks' worth. */
export function addBrowse(browse: Record<Day, number>, from: number, to: number) {
  const span = Math.min(to - from, 2 * TICK_S * 1000);
  if (!(span > 0)) return;
  const start = to - span, mid = new Date(to); mid.setHours(0, 0, 0, 0);
  const parts = start < mid.getTime() ? [[start, mid.getTime()], [mid.getTime(), to]] : [[start, to]];
  for (const [a, b] of parts) { const d = localDay(a); browse[d] = Math.round(((browse[d] ?? 0) + (b - a) / 1000) * 10) / 10; }
}

/** "2 weeks ago" from an ISO time. */
export function agoText(iso: IsoTime | 'unknown' | null | undefined, now = Date.now()) {
  if (!iso || iso === 'unknown') return 'some time ago';
  const n = Math.max(0, Math.round((now - Date.parse(iso)) / 86400000));
  return n === 0 ? 'today' : n === 1 ? 'yesterday' : n < 14 ? `${n} days ago` : n < 60 ? `${Math.round(n / 7)} weeks ago` : n < 365 ? `${Math.round(n / 30)} months ago` : `${Math.round(n / 365)} years ago`;
}

/** "1h 20m", "12m", "40s" */
export function durText(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return `${h}h${m % 60 ? ` ${m % 60}m` : ''}`;
}
