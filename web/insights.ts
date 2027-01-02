// Patterns in your own activity here (#414): reading without applying, coming back to one role, working on a
// résumé again and again, an application started and left. Worked out in this browser from what the tracker
// keeps (tracker.ts) and the times you worked on a résumé (insights-store.ts). A pattern is a reason to offer
// help, never a verdict: time alone, the mouse and a tab in the background count for nothing. Pure.

import { CATEGORIES, categoriesOf } from './categories.ts';
import { applications } from './stats.ts';
import { itemAt, sure } from './sure.ts';
import { DECISIONS, MANUAL, hiddenByYou, localDay, usageOf } from './tracker.ts';
import type { Day, Draft, IsoTime, JobRecord, TrackerData } from './types.ts';

export type Pattern = 'browse' | 'revisit' | 'edits' | 'stalled';
/** What was done to a résumé or letter for a role: changed by hand, or its ATS score looked at again. */
export type WorkKind = 'edit' | 'ats';
export interface WorkMark { at: IsoTime; key: string; kind: WorkKind }
/** A suggestion that was on screen, and how it ended: taken up, put off, or not answered. */
export interface Shown { at: IsoTime; kind: Pattern; key: string; end?: 'acted' | 'later' }
export interface PatternSetting { on: boolean; n: number }
export interface Insights {
  on: boolean;
  set: Record<Pattern, PatternSetting>;
  work: WorkMark[];
  shown: Shown[];
  /** "Not now" in a row, and until when the pattern rests. */
  rest: Partial<Record<Pattern, { n: number; until?: IsoTime }>>;
}
type Tracked = Partial<TrackerData>;
type Drafts = Record<string, Pick<Draft, 'at'>>;

const DAY = 86_400_000;
export const PATTERNS: Pattern[] = ['edits', 'revisit', 'browse', 'stalled'];
/** The number each pattern starts from, and how far it can be moved. */
export const LIMITS: Record<Pattern, { n: number; min: number; max: number }> = {
  browse: { n: 8, min: 3, max: 50 }, revisit: { n: 3, min: 2, max: 10 }, edits: { n: 4, min: 2, max: 20 }, stalled: { n: 3, min: 1, max: 14 },
};
export const MAX_A_DAY = 2;
/** Room between two of them: nothing new right after you answered one. */
export const GAP_MS = 60 * 60_000;
/** Two marks closer than this are one session. */
export const SESSION_MS = 30 * 60_000;
export const KEEP_DAYS = 120;
const WINDOW = 14, LEFT_MAX = 30, REST_DAYS = 14, MAX_WORK = 2000, MAX_SHOWN = 200;
const AGAIN: Record<Pattern, number> = { browse: 3, revisit: 7, edits: 7, stalled: 7 };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isTime = (v: unknown): v is string => typeof v === 'string' && Number.isFinite(Date.parse(v));
const isPattern = (v: unknown): v is Pattern => typeof v === 'string' && Object.hasOwn(LIMITS, v);
export const clampN = (k: Pattern, n: unknown) => { const x = Math.round(Number(n)); return Number.isFinite(x) ? Math.min(LIMITS[k].max, Math.max(LIMITS[k].min, x)) : LIMITS[k].n; };

/** What was saved, with anything damaged or too old left out. On until you turn it off. */
export function cleanInsights(x: unknown, now = Date.now()): Insights {
  const d = isObj(x) ? x : {}, set = {} as Insights['set'], rest: Insights['rest'] = {};
  for (const k of PATTERNS) {
    const s = isObj(d.set) && isObj(d.set[k]) ? d.set[k] : {}, r = isObj(d.rest) && isObj(d.rest[k]) ? d.rest[k] : null;
    set[k] = { on: s.on !== false, n: s.n === undefined ? LIMITS[k].n : clampN(k, s.n) };
    if (r) rest[k] = { n: Number(r.n) || 0, ...(isTime(r.until) ? { until: r.until } : {}) };
  }
  const recent = (at: unknown): at is string => isTime(at) && now - Date.parse(at) < KEEP_DAYS * DAY;
  const work = (Array.isArray(d.work) ? d.work : []).filter((w): w is WorkMark => isObj(w) && recent(w.at) && typeof w.key === 'string' && (w.kind === 'edit' || w.kind === 'ats')).slice(-MAX_WORK);
  const shown = (Array.isArray(d.shown) ? d.shown : []).filter((s): s is Shown & Record<string, unknown> => isObj(s) && recent(s.at) && isPattern(s.kind) && typeof s.key === 'string').slice(-MAX_SHOWN);
  return { on: d.on !== false, set, work, shown, rest };
}

/** Adds a mark, unless the same role was worked on less than a session ago: then that session goes on. Returns true if it is a new one. */
export function addWork(H: Insights, key: string, kind: WorkKind, now = Date.now()): boolean {
  const last = H.work.findLast((w) => w.key === key);
  if (last && now - Date.parse(last.at) < SESSION_MS) return false;
  H.work.push({ at: new Date(now).toISOString(), key, kind });
  return true;
}

export interface Signal {
  kind: Pattern;
  /** The role it is about; '' for the day's reading. */
  key: string;
  r: JobRecord | null;
  /** What was counted: roles, days, sessions, or days since. */
  n: number;
  /** One tick for each day (oldest first, today last) or, for reading, each role. Lit: something happened. */
  trace: boolean[];
}
const READS = new Set(['read', 'apply', 'link']);
const OPEN_ENDED = new Set(['planning', 'unsure']);
/** You answered no: nothing to help with. */
export const saidNo = (r: Pick<JobRecord, 'decision'>) => !!r.decision && Object.hasOwn(DECISIONS, r.decision.reason) && !OPEN_ENDED.has(r.decision.reason);
/** Still yours to decide: not applied to, hidden or said no to. */
export const undecided = (r: JobRecord | null | undefined): r is JobRecord => !!r && !r.appliedAt && !hiddenByYou(r) && !saidNo(r);
const noon = (d: Day) => Date.parse(`${d}T12:00:00`);
const dayGap = (from: Day, to: Day) => Math.round((noon(to) - noon(from)) / DAY);
function ticks(days: Iterable<Day>, today: Day, n: number): boolean[] {
  const out = Array<boolean>(n).fill(false);
  for (const d of days) { const i = n - 1 - dayGap(d, today); if (i >= 0 && i < n) out[i] = true; }
  return out;
}

/** When each role was worked on: résumés and letters made or changed for it, drafts, and the prep timer. */
function workTimes(T: Tracked, work: WorkMark[], drafts: Drafts): Map<string, number[]> {
  const by = new Map<string, number[]>();
  const put = (key: string, at: string | undefined) => { const t = Date.parse(at ?? ''); if (Number.isFinite(t)) by.set(key, [...by.get(key) ?? [], t]); };
  for (const w of work) put(w.key, w.at);
  for (const o of T.opens ?? []) if (o.kind === 'resume' || o.kind === 'cover') put(o.key, o.at);
  for (const [k, d] of Object.entries(drafts)) put(k, d?.at);
  for (const r of Object.values(T.jobs ?? {})) put(r.key, r.prepStartedAt);
  return by;
}

/** Every pattern that shows now, the most particular first. */
export function signals(T: Tracked, H: Pick<Insights, 'set' | 'work'>, drafts: Drafts = {}, now = Date.now()): Signal[] {
  const out: Signal[] = [], jobs = T.jobs ?? {}, today = localDay(now), add = (s: Signal) => { if (H.set[s.kind].on) out.push(s); };
  const within = (at: string, days: number) => { const t = Date.parse(at); return t <= now + 60_000 && now - t < days * DAY; };

  const edits = new Map<string, Day[]>();
  for (const w of H.work) if (within(w.at, WINDOW) && undecided(jobs[w.key])) edits.set(w.key, [...edits.get(w.key) ?? [], localDay(w.at)]);
  for (const [key, days] of [...edits].sort((a, b) => b[1].length - a[1].length)) if (days.length >= H.set.edits.n && days.includes(today)) add({ kind: 'edits', key, r: jobs[key] ?? null, n: days.length, trace: ticks(days, today, WINDOW) });

  const visits = new Map<string, Set<Day>>(), read = new Set<string>();
  for (const o of T.opens ?? []) {
    if (!READS.has(o.kind) || !within(o.at, WINDOW) || !undecided(jobs[o.key])) continue;
    const d = localDay(o.at);
    visits.set(o.key, (visits.get(o.key) ?? new Set()).add(d));
    if (d === today) read.add(o.key);
  }
  for (const [key, days] of [...visits].sort((a, b) => b[1].size - a[1].size)) if (days.size >= H.set.revisit.n && days.has(today)) add({ kind: 'revisit', key, r: jobs[key] ?? null, n: days.size, trace: ticks(days, today, WINDOW) });

  const applied = Object.values(jobs).some((r) => r.appliedAt && r.appliedAt !== 'unknown' && localDay(r.appliedAt) === today);
  if (!applied && read.size >= H.set.browse.n) add({ kind: 'browse', key: '', r: null, n: read.size, trace: [...read].slice(0, WINDOW).map(() => true) });

  const left: Signal[] = [];
  for (const [key, times] of workTimes(T, H.work, drafts)) {
    const r = jobs[key];
    if (!undecided(r) || r.followUp || r.prepAt) continue;
    const last = localDay(Math.max(...times)), n = dayGap(last, today);
    if (n >= H.set.stalled.n && n <= LEFT_MAX) left.push({ kind: 'stalled', key, r, n, trace: ticks(times.map((t) => localDay(t)), today, Math.max(WINDOW, n + 1)) });
  }
  for (const s of left.sort((a, b) => a.n - b.n)) add(s);
  return out;
}

const same = (a: Pick<Signal, 'kind' | 'key'>, b: Pick<Signal, 'kind' | 'key'>) => a.kind === b.kind && a.key === b.key;
/** The one suggestion to show now, or null. One already on screen today stays until it is answered. */
export function decide(T: Tracked, H: Insights, drafts: Drafts = {}, now = Date.now()): Signal | null {
  if (!H.on) return null;
  const all = signals(T, H, drafts, now), today = H.shown.filter((s) => localDay(s.at) === localDay(now));
  const resting = (k: Pattern) => { const u = H.rest[k]?.until; return !!u && Date.parse(u) > now; };
  const open = today.findLast((s) => !s.end), on = open && !resting(open.kind) && all.find((s) => same(s, open));
  if (on) return on;
  if (today.length >= MAX_A_DAY || today.some((s) => now - Date.parse(s.at) < GAP_MS)) return null;
  return all.find((s) => !resting(s.kind) && !H.shown.some((x) => same(x, s) && now - Date.parse(x.at) < AGAIN[s.kind] * DAY)) ?? null;
}
/** Notes that it is on screen: once a day, however many tabs show it. */
export function noteShown(H: Insights, s: Pick<Signal, 'kind' | 'key'>, now = Date.now()): boolean {
  if (H.shown.some((x) => same(x, s) && localDay(x.at) === localDay(now))) return false;
  H.shown.push({ at: new Date(now).toISOString(), kind: s.kind, key: s.key });
  return true;
}
/** Notes how it ended. The second "Not now" in a row gives the pattern a rest. */
export function noteEnd(H: Insights, s: Pick<Signal, 'kind' | 'key'>, end: 'acted' | 'later', now = Date.now()): void {
  const x = H.shown.findLast((y) => same(y, s));
  if (x?.end) return;
  if (x) x.end = end;
  if (end === 'acted') { delete H.rest[s.kind]; return; }
  const n = (H.rest[s.kind]?.n ?? 0) + 1;
  H.rest[s.kind] = n >= 2 ? { n: 0, until: new Date(now + REST_DAYS * DAY).toISOString() } : { n };
}

// ---------- how you work (Career) ----------
export const BLOCK_H = 2;
export const BLOCKS = 24 / BLOCK_H;
const ENOUGH_DAYS = 5, ENOUGH_S = 2 * 3600;
export interface Rhythm {
  /** Seconds in use: [weekday, Monday first][two-hour block]. */
  cells: number[][];
  /** Applications sent there, where the time is known. */
  sent: number[][];
  max: number;
  days: number;
  seconds: number;
  /** The busiest weekday and block, once there is enough to say. */
  best: { day: number; block: number } | null;
}
export type Stop = 'start' | 'resume' | 'site';
export interface WorkStyle {
  rhythm: Rhythm;
  /** Roles that got this far: read, saved or started, applied to, answered. Only those found here. */
  path: { read: number; picked: number; applied: number; answered: number };
  /** Milliseconds from first opening a role to applying: the middle one. */
  toApply: { ms: number; n: number } | null;
  /** Applications sent of those started, leaving out what you began in the last 14 days. */
  finish: { done: number; of: number } | null;
  stops: { at: Stop; n: number }[];
  /** Résumé sessions for a role before it was sent: the middle one. */
  sessions: { n: number; of: number } | null;
  /** The kind of job you apply to most. */
  kind: { label: string; n: number; of: number } | null;
}
const median = (xs: number[]) => { const a = [...xs].sort((x, y) => x - y); return a[Math.floor((a.length - 1) / 2)] ?? 0; };
const weekday = (d: Date) => (d.getDay() + 6) % 7;
const grid = () => Array.from({ length: 7 }, () => Array<number>(BLOCKS).fill(0));
/** Adds to the part of the week a time is in. */
const count = (to: number[][], d: Date, n: number) => { const row = itemAt(to, weekday(d)), b = Math.floor(d.getHours() / BLOCK_H); row[b] = (row[b] ?? 0) + n; };

export function workStyle(T: Tracked, H: Pick<Insights, 'work'>, drafts: Drafts = {}, now = Date.now()): WorkStyle {
  const jobs = Object.values(T.jobs ?? {}), cells = grid(), sent = grid(), days = new Set<string>();
  let seconds = 0;
  for (const [k, s] of Object.entries(usageOf({ ...T }).hours)) {
    const d = new Date(`${k}:00:00`);
    if (!Number.isFinite(d.getTime()) || !(s > 0)) continue;
    count(cells, d, s); seconds += s; days.add(k.slice(0, 10));
  }
  // An application typed in by hand has a day and no hour.
  for (const r of jobs) if (r.source !== MANUAL && r.appliedAt && r.appliedAt !== 'unknown') { const d = new Date(r.appliedAt); if (Number.isFinite(d.getTime())) count(sent, d, 1); }
  const top = (xs: number[]) => xs.indexOf(Math.max(...xs)), enough = days.size >= ENOUGH_DAYS && seconds >= ENOUGH_S;
  const rhythm: Rhythm = { cells, sent, max: Math.max(...cells.flat()), days: days.size, seconds,
    best: enough ? { day: top(cells.map((r) => r.reduce((a, b) => a + b, 0))), block: top(Array.from({ length: BLOCKS }, (_, i) => cells.reduce((a, r) => a + (r[i] ?? 0), 0))) } : null };

  const times = workTimes(T, H.work, drafts), here = jobs.filter((r) => r.source !== MANUAL);
  const answered = (r: JobRecord) => !!r.appliedAt && !!r.outcome && r.outcome !== 'no_reply';
  const picked = (r: JobRecord) => !!r.appliedAt || !!r.savedAt || times.has(r.key) || !!r.docs?.resume;
  const path = { read: here.filter((r) => r.opened || picked(r)).length, picked: here.filter(picked).length, applied: here.filter((r) => r.appliedAt).length, answered: here.filter(answered).length };

  const spans = here.flatMap((r) => { const ms = r.opened && r.appliedAt && r.appliedAt !== 'unknown' ? Date.parse(r.appliedAt) - Date.parse(r.opened) : NaN; return ms >= 0 ? [ms] : []; });
  const first = (r: JobRecord) => Math.min(...times.get(r.key) ?? [now]);
  const started = here.filter((r) => (times.has(r.key) || r.docs?.resume) && (r.appliedAt || now - first(r) > WINDOW * DAY)), done = started.filter((r) => r.appliedAt).length;
  const went = new Set((T.opens ?? []).filter((o) => o.kind === 'apply').map((o) => o.key)), at: Record<Stop, number> = { start: 0, resume: 0, site: 0 };
  for (const r of started) if (!r.appliedAt) at[went.has(r.key) ? 'site' : r.docs?.resume ? 'resume' : 'start']++;
  const ses = here.filter((r) => r.appliedAt).map((r) => H.work.filter((w) => w.key === r.key).length).filter(Boolean);
  const apps = applications(T), kinds = usualKinds(T), k = Object.entries(kinds).sort((a, b) => b[1] - a[1])[0];
  return {
    rhythm, path,
    toApply: spans.length >= 3 ? { ms: median(spans), n: spans.length } : null,
    finish: started.length >= 4 ? { done, of: started.length } : null,
    stops: started.length - done >= 3 ? (Object.entries(at) as [Stop, number][]).filter(([, n]) => n).map(([x, n]) => ({ at: x, n })).sort((a, b) => b.n - a.n) : [],
    sessions: ses.length >= 3 ? { n: median(ses), of: ses.length } : null,
    kind: k ? { label: sure(CATEGORIES.find((c) => c.key === k[0]), `the kind of job ${k[0]}`).label, n: Math.round(k[1] * apps.length), of: apps.length } : null,
  };
}
/** The part of your applications that went to each kind of job; empty until there are three. */
export function usualKinds(T: Tracked): Record<string, number> {
  const apps = applications(T), n: Record<string, number> = {};
  if (apps.length < 3) return n;
  for (const a of apps) for (const i of categoriesOf(a.r.title ?? '')) { const { key } = itemAt(CATEGORIES, i); n[key] = (n[key] ?? 0) + 1 / apps.length; }
  return n;
}
