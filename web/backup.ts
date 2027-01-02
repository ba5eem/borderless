// Backups of what Borderless keeps in this browser (#158): what is in one, whether a file is a
// backup this version can read, and how a restore meets what is here already. Pure: store.ts
// writes, data-ui.ts shows. Nothing here reads or writes storage.
//
// Version 1 backups predate dated application events and the Applications workspace; they
// restore as they are and the tracker maps them on the next load (tracker.ts mapEvents).
// Version 2 adds nothing a version 1 reader would trip on.

import { mergeChats } from './chat/talks.ts';
import type { LlmChoice, LlmService } from './store.ts';
import type { TrackerData, Usage } from './types.ts';

export const FORMAT = 'borderless-backup';
export const VERSION = 2;
export type StoreName = 'kv' | 'labels' | 'fits' | 'pages';
export const STORES: StoreName[] = ['kv', 'labels', 'fits', 'pages'];
/** Never in a backup and never taken from one: this browser's own key, tokens, the db generation. */
export const NOT_IN_BACKUP: string[] = ['vaultKey', 'researchTokens', 'dbGeneration'];

// Everything here reads saved data that may be damaged, so an object's values are `any` until checked.
type Obj = Record<string, any>;
/** What the four stores hold, by key. */
export type StoreDump = { [S in StoreName]?: Obj };
export interface BackupFile extends StoreDump { format?: string; version?: number; exportedAt?: string }
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const n = (o: unknown) => (isObj(o) ? Object.values(o).filter(Boolean).length : 0);

/**
 * The AI service you chose, with its models and the prices you typed, and no key, sealed or not
 * (#395). Only the fields named here go in a backup or come out of one.
 */
export function withoutKeys(llm: unknown): LlmChoice {
  const x = isObj(llm) ? llm : {}, services: LlmChoice['services'] = {};
  for (const [id, s] of Object.entries(isObj(x.services) ? x.services : {})) {
    if (!isObj(s)) continue;
    const out: LlmService = {};
    for (const size of ['fast', 'strong'] as const) if (typeof s[size] === 'string') out[size] = s[size];
    if (isObj(s.prices)) out.prices = s.prices;
    services[id as keyof typeof services] = out;
  }
  return { provider: x.provider, services };
}
/** That choice, with the sealed keys this browser already has. */
export function withKeysOf(llm: LlmChoice, cur: unknown): LlmChoice {
  const services = { ...llm.services };
  for (const [id, s] of Object.entries(isObj(cur) && isObj(cur.services) ? cur.services : {})) {
    const k = id as keyof typeof services;
    if (isObj(s) && s.sealed) services[k] = { ...services[k], sealed: s.sealed };
  }
  return { ...llm, services };
}

/** The `docfile:` keys of files no document names (#381). None when the list itself cannot be read. */
export function looseFiles(documents: unknown, keys: string[]): string[] {
  if (documents !== undefined && !isObj(documents)) return [];
  return keys.filter((k) => k.startsWith('docfile:') && !Object.hasOwn(documents ?? {}, k.slice(8)));
}

/** What a set of stores holds, by category, for the summary and the restore preview. */
export function summarize(d: StoreDump | null | undefined): [key: string, label: string, count: number][] {
  const kv = isObj(d?.kv) ? d.kv : {};
  const mine = isObj(kv.mine) ? kv.mine : {}, T = isObj(kv.tracker) ? kv.tracker : {}, jobs = isObj(T.jobs) ? Object.values(T.jobs).filter(isObj) : [];
  const count = (f: (r: Obj) => unknown) => jobs.filter(f).length;
  const settings = isObj(kv.settings) ? kv.settings : {};
  return [
    ['watch', 'Watchlist', n(mine.watch)],
    ['notes', 'Notes on companies', isObj(mine.notes) ? Object.values(mine.notes).filter((x) => String(x ?? '').trim()).length : 0],
    ['watchlist', 'Employers you marked read', n(kv.watchlist?.marks)],
    ['hidden', 'Roles you hid', n(mine.hidden)],
    ['away', 'Employers you hid', n(T.away)],
    ['limits', 'Application limits', n(T.limits)],
    ['applied', 'Applications', count((r) => r.appliedAt)],
    ['undated', 'of them with no date', count((r) => r.appliedAt === 'unknown')],
    ['saved', 'Saved roles', count((r) => r.savedAt && !r.appliedAt)],
    ['followUps', 'Follow-up reminders', count((r) => r.followUp)],
    ['documents', 'Résumés and cover letters', n(kv.documents)],
    ['files', 'Their files (PDF, Word…)', Object.keys(kv).filter((k) => k.startsWith('docfile:')).length],
    ['drafts', 'Unsaved edits to them', n(kv.workspace)],
    ['career', 'Skills and facts you confirmed', n(kv.career?.skills) + n(kv.career?.facts)],
    ['snapshots', 'Posting texts of your applications', n(kv.snapshots)],
    ['experiments', 'Experiments', n(kv.experiments)],
    ['disc', 'DISC readings', n(kv.disc?.scans)],
    ['linkedin', 'Your LinkedIn text', isObj(kv.disc?.linkedin) ? 1 : 0],
    ['insights', 'Résumé sessions noted for suggestions', Array.isArray(kv.insights?.work) ? kv.insights.work.length : 0],
    ['interviewPrep', 'Interview preps', n(kv.interviewPrep)],
    ['applyDetails', 'Application details you typed', n(kv.quickApply?.details)],
    ['applyAnswers', 'Answers saved for application forms', n(kv.quickApply?.answers)],
    ['applyPrepared', 'Applications prepared with Quick apply', n(kv.quickApply?.prepared)],
    ['chats', 'Conversations in Chat', n(kv.chats?.talks)],
    ['appNotes', 'Notes on applications', count((r) => r.note)],
    ['roles', 'Roles opened or tracked', jobs.length],
    ['reported', 'Roles you reported or hid', count((r) => r.reported || r.hiddenAt)],
    ['browse', 'Days of browsing time', isObj(T.browse) ? Object.keys(T.browse).length : 0],
    ['usage', 'Days in Analytics', isObj(T.usage?.hours) ? new Set(Object.keys(T.usage.hours).map((x) => x.slice(0, 10))).size : 0],
    ['profile', 'Profile and preferences', isObj(kv.profile) ? 1 : 0],
    ['layout', 'Layout', isObj(kv.layout) ? 1 : 0],
    ['views', 'Saved views', n(kv.layoutViews)],
    ['savedSearches', 'Saved searches', n(kv.savedSearches)],
    ['effortWeights', 'What counts in Overall opportunity', isObj(kv.effortWeights) ? 1 : 0],
    ['setup', 'First-visit setup', isObj(kv.setup) ? 1 : 0],
    ['searches', 'Research searches (owner)', isObj(kv.research) ? 1 : 0],
    ['focus', 'Focus settings', isObj(kv.focus) ? 1 : 0],
    ['habits', 'Days with a break you took', n(kv.habits?.done)],
    ['ownHabits', 'Your own break reminders', Array.isArray(kv.habits?.mine) ? kv.habits.mine.length : 0],
    ['newJobs', 'Roles in New jobs (this week)', Array.isArray(kv.newJobsRecent) ? kv.newJobsRecent.length : 0],
    ['results', 'Claude results (checks, scores, pages)', (['labels', 'fits', 'pages'] as const).reduce((s, k) => s + (isObj(d?.[k]) ? Object.keys(d[k]).length : 0), 0)],
    ['spend', 'Months of Claude spend', n(kv.spend)],
    ['llm', 'AI service, models and prices', isObj(kv.llm) ? 1 : 0],
    ['key', 'Claude API key', settings.apiKey || settings.apiKeySealed ? 1 : 0],
  ];
}

export interface BackupCheck { ok: boolean; errors: string[]; warnings: string[]; version: number | null; exportedAt?: string | null }
/**
 * Checks a parsed file before anything is written. Returns { ok, errors, warnings, version,
 * exportedAt }. A file that fails here is never restored, in part or whole.
 */
export function validateBackup(data: unknown): BackupCheck {
  const errors: string[] = [], warnings: string[] = [];
  if (!isObj(data) || data.format !== FORMAT) return { ok: false, errors: ['This is not a Borderless backup file.'], warnings, version: null };
  const version = data.version ?? 1;
  if (!Number.isInteger(version) || version < 1) errors.push('The backup’s version is not one Borderless knows.');
  else if (version > VERSION) errors.push('This backup was made by a newer Borderless. Reload the page to get the latest version, then try again.');
  for (const s of STORES) if (data[s] !== undefined && !isObj(data[s])) errors.push(`The “${s}” part of the file is damaged.`);
  const kv = isObj(data.kv) ? data.kv : {};
  const shape: Record<string, (v: unknown) => boolean> = { chats: isObj, quickApply: isObj, mine: isObj, tracker: isObj, settings: isObj, profile: isObj, layout: isObj, layoutViews: isObj, savedSearches: isObj, effortWeights: isObj, setup: isObj, focus: isObj, habits: isObj, spend: isObj, newJobsRecent: Array.isArray, applications: isObj, documents: isObj, workspace: isObj, career: isObj, disc: isObj, insights: isObj, watchlist: isObj, interviewPrep: isObj, llm: isObj, snapshots: isObj, experiments: isObj };
  for (const [k, ok] of Object.entries(shape)) if (kv[k] !== undefined && kv[k] !== null && !ok(kv[k])) errors.push(`The saved “${k}” in the file is damaged.`);
  const T = isObj(kv.tracker) ? kv.tracker : null;
  if (T) {
    if (T.jobs !== undefined && !isObj(T.jobs)) errors.push('The application history in the file is damaged.');
    if (T.opens !== undefined && !Array.isArray(T.opens)) errors.push('The list of opened links in the file is damaged.');
    if (T.browse !== undefined && !isObj(T.browse)) errors.push('The browsing time in the file is damaged.');
    const bad = isObj(T.jobs) ? Object.values(T.jobs).filter((r) => !isObj(r) || (r.events !== undefined && !Array.isArray(r.events))).length : 0;
    if (bad) errors.push(`${bad} application record${bad === 1 ? ' is' : 's are'} damaged.`);
  }
  if (isObj(kv.documents) && Object.values(kv.documents).some((d) => !isObj(d) || typeof d.id !== 'string' || typeof d.name !== 'string')) errors.push('The list of résumés and letters in the file is damaged.');
  if (isObj(kv.documents) && n(kv.documents)) warnings.push('The file holds your résumés and cover letters. Keep it private.');
  if (isObj(kv.disc?.linkedin)) warnings.push('The file holds the text of your LinkedIn profile.');
  if (n(kv.chats?.talks)) warnings.push('The file holds your conversations in Chat.');
  if (n(kv.quickApply?.details) || n(kv.quickApply?.answers)) warnings.push('The file holds your application details and the answers you saved for application forms. Keep it private.');
  if (isObj(kv.mine)) for (const k of ['watch', 'notes', 'hidden', 'applied']) if (kv.mine[k] !== undefined && !isObj(kv.mine[k])) errors.push(`The saved ${k} list in the file is damaged.`);
  if (version === 1) warnings.push('Made by an earlier version: application history is brought up to date after the restore, with no dates made up.');
  const s = isObj(kv.settings) ? kv.settings : null;
  if (s?.apiKey) warnings.push('The file holds a Claude API key. When restored it is encrypted in this browser, or kept for this tab only where the browser cannot encrypt, never stored in plain text.');
  else warnings.push('The file holds no Claude API key: the key and key setting in this browser stay as they are.');
  for (const k of NOT_IN_BACKUP) if (kv[k] !== undefined) warnings.push(`“${k}” in the file is ignored: it is never taken from a backup.`);
  return { ok: !errors.length, errors, warnings, version, exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt : null };
}

/** The larger of each count two records hold: both may cover the same days, so they are not added up. */
const maxEach = (a: unknown, b: unknown) => { const o: Record<string, number> = { ...(isObj(a) ? a : {}) }; for (const [k, x] of Object.entries(isObj(b) ? b : {})) o[k] = Math.max(Object.hasOwn(o, k) ? o[k] : 0, Number(x) || 0); return o; };

/** How the app was used (tracker.ts usageOf), from both sides. Merging one file twice changes nothing. */
export function mergeUsage(a: unknown, b: unknown): Usage | null {
  if (!isObj(a) || !isObj(b)) return isObj(a) ? a as Usage : isObj(b) ? b as Usage : null;
  // Sessions that overlap are one session.
  const sessions: Usage['sessions'] = [];
  for (const s of [...(Array.isArray(a.sessions) ? a.sessions : []), ...(Array.isArray(b.sessions) ? b.sessions : [])].filter((x) => x?.e >= x?.s).sort((x, y) => x.s - y.s)) {
    const last = sessions.at(-1);
    if (last && s.s <= last.e) last.e = Math.max(last.e, s.e); else sessions.push({ ...s });
  }
  // An employer's id can be a word every plain object knows, such as "constructor" (#471).
  const cos: Usage['cos'] = { ...(isObj(a.cos) ? a.cos : {}) };
  for (const [id, c] of Object.entries(isObj(b.cos) ? b.cos : {})) {
    const have = Object.hasOwn(cos, id) ? cos[id] : null;
    cos[id] = have ? { ...have, n: Math.max(have.n ?? 0, c?.n ?? 0), at: [have.at, c?.at].filter(Boolean).sort().at(-1) ?? null } : c;
  }
  const x = isObj(a.search) ? a.search : {}, y = isObj(b.search) ? b.search : {};
  const search: Usage['search'] = { ...y, ...x, n: Math.max(x.n ?? 0, y.n ?? 0), toView: Math.max(x.toView ?? 0, y.toView ?? 0), at: Math.max(x.at ?? 0, y.at ?? 0), days: maxEach(x.days, y.days) };
  return { ...b, ...a, hours: maxEach(a.hours, b.hours), feat: maxEach(a.feat, b.feat), sessions, cos, search };
}

/** Which side wins where both have an entry. */
export type Prefer = 'backup' | 'local';
/**
 * Merges the tracker and lists where both have entries, so a restore adds to what is here.
 * prefer: 'backup' (the file's entry wins where both have one) or 'local' (this browser's wins).
 * Returns { kv, conflicts: { [category]: n } } with only the kv entries to write.
 */
export function mergeKv(local: Obj | null | undefined, incoming: Obj | null | undefined, prefer: Prefer = 'backup'): { kv: Obj; conflicts: Record<string, number> } {
  const out: Obj = {}, conflicts: Record<string, number> = {};
  const pick = <V>(a: V, b: V) => (prefer === 'local' ? a : b);
  for (const [k, v] of Object.entries(incoming ?? {})) {
    if (NOT_IN_BACKUP.includes(k)) continue;
    const cur = local?.[k];
    if (cur === undefined || cur === null) { out[k] = k === 'llm' ? withoutKeys(v) : v; continue; }
    if (k === 'tracker' && isObj(cur) && isObj(v)) {
      const jobs = Object.assign(Object.create(null), cur.jobs ?? {});
      let c = 0;
      for (const [jk, r] of Object.entries(v.jobs ?? {})) { if (jobs[jk] && JSON.stringify(jobs[jk]) !== JSON.stringify(r)) c++; jobs[jk] = jobs[jk] ? pick(jobs[jk], r) : r; }
      const browse: TrackerData['browse'] = { ...(cur.browse ?? {}) };
      for (const [d, s] of Object.entries((v as Partial<TrackerData>).browse ?? {})) browse[d] = Math.max(browse[d] ?? 0, s);
      const seen = new Set(((cur as Partial<TrackerData>).opens ?? []).map((o) => `${o.at}|${o.key}`));
      const opens = [...(cur.opens ?? []), ...((v as Partial<TrackerData>).opens ?? []).filter((o) => !seen.has(`${o.at}|${o.key}`))].sort((a, b) => String(a.at).localeCompare(String(b.at))).slice(-5000);
      out[k] = { ...cur, jobs, browse, opens, applyFix: cur.applyFix ?? v.applyFix, rev: (cur.rev ?? 0) + 1 };
      // Employers you hid, and their application limits (#296).
      for (const f of ['away', 'limits']) if (isObj(cur[f]) || isObj(v[f])) out[k][f] = prefer === 'local' ? { ...v[f], ...cur[f] } : { ...cur[f], ...v[f] };
      const usage = mergeUsage(cur.usage, v.usage);
      if (usage) out[k].usage = usage;
      if (c) conflicts.applications = c;
      continue;
    }
    if (k === 'mine' && isObj(cur) && isObj(v)) {
      const m: Obj = { ...cur };
      for (const f of ['watch', 'notes', 'hidden', 'applied']) {
        const a = isObj(cur[f]) ? cur[f] : {}, b = isObj(v[f]) ? v[f] : {};
        let c = 0;
        for (const key of Object.keys(b)) if (Object.hasOwn(a, key) && JSON.stringify(a[key]) !== JSON.stringify(b[key])) c++;
        m[f] = prefer === 'local' ? { ...b, ...a } : { ...a, ...b };
        if (c) conflicts[f] = (conflicts[f] ?? 0) + c;
      }
      if (Array.isArray(v.stack) && prefer !== 'local') m.stack = v.stack;
      out[k] = m;
      continue;
    }
    // What you told Borderless about yourself (career.ts, #333): skill by skill, fact by fact.
    if (k === 'career' && isObj(cur) && isObj(v)) {
      out[k] = { ...cur, ...v, ...(prefer === 'local' ? cur : {}) };
      let c = 0;
      for (const f of ['skills', 'facts']) {
        const a = isObj(cur[f]) ? cur[f] : {}, b = isObj(v[f]) ? v[f] : {};
        c += Object.keys(b).filter((x) => Object.hasOwn(a, x) && JSON.stringify(a[x]) !== JSON.stringify(b[x])).length;
        out[k][f] = prefer === 'local' ? { ...b, ...a } : { ...a, ...b };
      }
      if (c) conflicts.career = c;
      continue;
    }
    // Quick apply (apply/store.ts, #415): your details box by box, answers question by question, applications role by role.
    if (k === 'quickApply' && isObj(cur) && isObj(v)) {
      const quiet = cur.quiet ?? v.quiet;
      out[k] = quiet ? { quiet } : {};
      let c = 0;
      for (const f of ['details', 'answers', 'prepared', 'out']) {
        const a = isObj(cur[f]) ? cur[f] : {}, b = isObj(v[f]) ? v[f] : {};
        if (f !== 'out') c += Object.keys(b).filter((x) => Object.hasOwn(a, x) && JSON.stringify(a[x]) !== JSON.stringify(b[x])).length;
        out[k][f] = prefer === 'local' ? { ...b, ...a } : { ...a, ...b };
      }
      if (c) conflicts.quickApply = c;
      continue;
    }
    // Conversations (chat/talks.ts, #418), job by job.
    if (k === 'chats' && isObj(cur) && isObj(v)) {
      const a = isObj(cur.talks) ? cur.talks : {}, c = Object.keys(isObj(v.talks) ? v.talks : {}).filter((x) => Object.hasOwn(a, x) && JSON.stringify(a[x]) !== JSON.stringify(v.talks[x])).length;
      if (c) conflicts.chats = c;
      out[k] = mergeChats(cur, v, prefer);
      continue;
    }
    // DISC readings (disc-store.ts, #398): every one from both sides; one LinkedIn text.
    if (k === 'disc' && isObj(cur) && isObj(v)) {
      const a = isObj(cur.scans) ? cur.scans : {}, b = isObj(v.scans) ? v.scans : {}, l = pick(cur.linkedin ?? v.linkedin, v.linkedin ?? cur.linkedin);
      if (cur.linkedin && v.linkedin && JSON.stringify(cur.linkedin) !== JSON.stringify(v.linkedin)) conflicts.linkedin = 1;
      out[k] = { scans: prefer === 'local' ? { ...b, ...a } : { ...a, ...b }, ...(l ? { linkedin: l } : {}) };
      continue;
    }
    // Suggestions (insights.ts, #414): your settings from one side, what was noted from both.
    if (k === 'insights' && isObj(cur) && isObj(v)) {
      const both = (f: 'work' | 'shown') => { const seen = new Map<string, Obj>(); for (const x of [cur[f], v[f]].flatMap((l) => (Array.isArray(l) ? l : []))) if (isObj(x)) { const id = `${x.at}|${x.kind}|${x.key}`; seen.set(id, { ...seen.get(id), ...x }); } return [...seen.values()].sort((a, b) => String(a.at).localeCompare(String(b.at))); };
      if (cur.on !== v.on || JSON.stringify(cur.set) !== JSON.stringify(v.set)) conflicts.insights = 1;
      const s = pick(cur, v);
      // Off here stays off: a backup does not turn it on again.
      out[k] = { ...s, on: cur.on !== false && s.on !== false, work: both('work'), shown: both('shown') };
      continue;
    }
    // What you marked read (watchlist.ts): employer by employer, change by change (#363).
    if (k === 'watchlist' && isObj(cur) && isObj(v)) {
      out[k] = { ...v, ...cur };
      for (const f of ['marks', 'dismissed']) {
        const a = isObj(cur[f]) ? cur[f] : {}, b = isObj(v[f]) ? v[f] : {};
        if (f === 'marks') { const c = Object.keys(b).filter((x) => Object.hasOwn(a, x) && JSON.stringify(a[x]) !== JSON.stringify(b[x])).length; if (c) conflicts.watchlist = c; }
        out[k][f] = prefer === 'local' ? { ...b, ...a } : { ...a, ...b };
      }
      continue;
    }
    // Breaks you took (breaks.ts, #413): the days of both, and your own reminders from both.
    if (k === 'habits' && isObj(cur) && isObj(v)) {
      const a = isObj(cur.done) ? cur.done : {}, b = isObj(v.done) ? v.done : {}, mine = (x: Obj) => (Array.isArray(x.mine) ? x.mine.filter(isObj) : []);
      const done = Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((d) => [d, maxEach(a[d], b[d])]));
      const first = pick(cur, v), then = pick(v, cur), had = new Set(mine(first).map((m) => m.id));
      out[k] = { ...then, ...first, done, mine: [...mine(first), ...mine(then).filter((m) => !had.has(m.id))] };
      continue;
    }
    // The AI service you chose: service by service. The keys here stay, and none comes from the file (#395).
    if (k === 'llm' && isObj(cur) && isObj(v)) {
      const a = withoutKeys(cur), b = withoutKeys(v);
      if (JSON.stringify(a) !== JSON.stringify(b)) conflicts.llm = 1;
      out[k] = withKeysOf({ provider: pick(a.provider, b.provider), services: prefer === 'local' ? { ...b.services, ...a.services } : { ...a.services, ...b.services } }, cur);
      continue;
    }
    // Saved views (layout.ts), saved searches (searches.ts, #151), documents and their unsaved
    // edits (#264, #267), interview preps (#363), and the posting texts and experiments of Application
    // insights (#416) merge by name or id.
    if ((k === 'layoutViews' || k === 'savedSearches' || k === 'documents' || k === 'workspace' || k === 'interviewPrep' || k === 'snapshots' || k === 'experiments') && isObj(cur) && isObj(v)) {
      const c = Object.keys(v).filter((x) => Object.hasOwn(cur, x) && JSON.stringify(cur[x]) !== JSON.stringify(v[x])).length;
      out[k] = prefer === 'local' ? { ...v, ...cur } : { ...cur, ...v };
      if (c) conflicts[k === 'layoutViews' ? 'views' : k] = c;
      continue;
    }
    if (JSON.stringify(cur) !== JSON.stringify(v)) { conflicts[k] = 1; if (prefer === 'local') continue; }
    out[k] = v;
  }
  return { kv: out, conflicts };
}

export const CONFLICT_LABEL: Record<string, string> = { chats: 'conversations', applications: 'applications', watch: 'watchlist entries', notes: 'company notes', hidden: 'hidden roles', applied: 'applied marks', views: 'saved views', savedSearches: 'saved searches', documents: 'résumés and letters', workspace: 'unsaved edits', watchlist: 'employers marked read', interviewPrep: 'interview preps', snapshots: 'posting texts', experiments: 'experiments', llm: 'AI service', career: 'skills and facts', quickApply: 'application details, answers and prepared applications', linkedin: 'LinkedIn text', insights: 'suggestion settings', setup: 'first-visit setup', settings: 'settings', profile: 'profile', layout: 'layout', focus: 'Focus settings' };
