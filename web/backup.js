// Backups of what Borderless keeps in this browser (#158): what is in one, whether a file is a
// backup this version can read, and how a restore meets what is here already. Pure: store.js
// writes, data-ui.js shows. Nothing here reads or writes storage.
//
// Version 1 backups predate dated application events and the Applications workspace; they
// restore as they are and the tracker maps them on the next load (tracker.js mapEvents).
// Version 2 adds nothing a version 1 reader would trip on.

export const FORMAT = 'borderless-backup';
export const VERSION = 2;
export const STORES = ['kv', 'labels', 'fits', 'pages'];
/** Never in a backup and never taken from one: this browser's own key, tokens, the db generation. */
export const NOT_IN_BACKUP = ['vaultKey', 'researchTokens', 'dbGeneration', 'llm'];

const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const n = (o) => (isObj(o) ? Object.values(o).filter(Boolean).length : 0);

/** What a set of stores holds, by category, for the summary and the restore preview. */
export function summarize(d) {
  const kv = isObj(d?.kv) ? d.kv : {};
  const mine = isObj(kv.mine) ? kv.mine : {}, T = isObj(kv.tracker) ? kv.tracker : {}, jobs = isObj(T.jobs) ? Object.values(T.jobs).filter(isObj) : [];
  const count = (f) => jobs.filter(f).length;
  const settings = isObj(kv.settings) ? kv.settings : {};
  return [
    ['watch', 'Watchlist', n(mine.watch)],
    ['notes', 'Notes on companies', isObj(mine.notes) ? Object.values(mine.notes).filter((x) => String(x ?? '').trim()).length : 0],
    ['hidden', 'Roles you hid', n(mine.hidden)],
    ['away', 'Employers you hid', n(T.away)],
    ['limits', 'Application limits', n(T.limits)],
    ['applied', 'Applications', count((r) => r.appliedAt)],
    ['undated', 'of them with no date', count((r) => r.appliedAt === 'unknown')],
    ['saved', 'Saved roles', count((r) => r.savedAt && !r.appliedAt)],
    ['followUps', 'Follow-up reminders', count((r) => r.followUp)],
    ['documents', 'Résumés and cover letters', n(kv.documents)],
    ['drafts', 'Unsaved edits to them', n(kv.workspace)],
    ['appNotes', 'Notes on applications', count((r) => r.note)],
    ['roles', 'Roles opened or tracked', jobs.length],
    ['reported', 'Roles you reported or hid', count((r) => r.reported || r.hiddenAt)],
    ['browse', 'Days of browsing time', isObj(T.browse) ? Object.keys(T.browse).length : 0],
    ['usage', 'Days in Analytics', isObj(T.usage?.hours) ? new Set(Object.keys(T.usage.hours).map((x) => x.slice(0, 10))).size : 0],
    ['profile', 'Profile and preferences', isObj(kv.profile) ? 1 : 0],
    ['layout', 'Layout', isObj(kv.layout) ? 1 : 0],
    ['views', 'Saved views', n(kv.layoutViews)],
    ['savedSearches', 'Saved searches', n(kv.savedSearches)],
    ['setup', 'First-visit setup', isObj(kv.setup) ? 1 : 0],
    ['searches', 'Research searches (owner)', isObj(kv.research) ? 1 : 0],
    ['focus', 'Focus settings', isObj(kv.focus) ? 1 : 0],
    ['newJobs', 'Roles in New jobs (this week)', Array.isArray(kv.newJobsRecent) ? kv.newJobsRecent.length : 0],
    ['results', 'Claude results (checks, scores, pages)', ['labels', 'fits', 'pages'].reduce((s, k) => s + (isObj(d?.[k]) ? Object.keys(d[k]).length : 0), 0)],
    ['spend', 'Months of Claude spend', n(kv.spend)],
    ['key', 'Claude API key', settings.apiKey || settings.apiKeySealed ? 1 : 0],
  ];
}

/**
 * Checks a parsed file before anything is written. Returns { ok, errors, warnings, version,
 * exportedAt }. A file that fails here is never restored, in part or whole.
 */
export function validateBackup(data) {
  const errors = [], warnings = [];
  if (!isObj(data) || data.format !== FORMAT) return { ok: false, errors: ['This is not a Borderless backup file.'], warnings, version: null };
  const version = data.version ?? 1;
  if (!Number.isInteger(version) || version < 1) errors.push('The backup’s version is not one Borderless knows.');
  else if (version > VERSION) errors.push('This backup was made by a newer Borderless. Reload the page to get the latest version, then try again.');
  for (const s of STORES) if (data[s] !== undefined && !isObj(data[s])) errors.push(`The “${s}” part of the file is damaged.`);
  const kv = isObj(data.kv) ? data.kv : {};
  const shape = { mine: isObj, tracker: isObj, settings: isObj, profile: isObj, layout: isObj, layoutViews: isObj, savedSearches: isObj, setup: isObj, focus: isObj, spend: isObj, newJobsRecent: Array.isArray, applications: isObj, documents: isObj, workspace: isObj };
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
  if (isObj(kv.mine)) for (const k of ['watch', 'notes', 'hidden', 'applied']) if (kv.mine[k] !== undefined && !isObj(kv.mine[k])) errors.push(`The saved ${k} list in the file is damaged.`);
  if (version === 1) warnings.push('Made by an earlier version: application history is brought up to date after the restore, with no dates made up.');
  const s = isObj(kv.settings) ? kv.settings : null;
  if (s?.apiKey) warnings.push('The file holds a Claude API key. It is sealed in this browser when restored, never stored in plain text.');
  else warnings.push('The file holds no Claude API key: the key and key setting in this browser stay as they are.');
  for (const k of NOT_IN_BACKUP) if (kv[k] !== undefined) warnings.push(`“${k}” in the file is ignored: it is never taken from a backup.`);
  return { ok: !errors.length, errors, warnings, version, exportedAt: typeof data.exportedAt === 'string' ? data.exportedAt : null };
}

/** The larger of each count two records hold: both may cover the same days, so they are not added up. */
const maxEach = (a, b) => { const o = { ...(isObj(a) ? a : {}) }; for (const [k, x] of Object.entries(isObj(b) ? b : {})) o[k] = Math.max(o[k] ?? 0, Number(x) || 0); return o; };

/** How the app was used (tracker.js usageOf), from both sides. Merging one file twice changes nothing. */
export function mergeUsage(a, b) {
  if (!isObj(a) || !isObj(b)) return isObj(a) ? a : isObj(b) ? b : null;
  // Sessions that overlap are one session.
  const sessions = [];
  for (const s of [...(Array.isArray(a.sessions) ? a.sessions : []), ...(Array.isArray(b.sessions) ? b.sessions : [])].filter((x) => x?.e >= x?.s).sort((x, y) => x.s - y.s)) {
    const last = sessions.at(-1);
    if (last && s.s <= last.e) last.e = Math.max(last.e, s.e); else sessions.push({ ...s });
  }
  const cos = { ...(isObj(a.cos) ? a.cos : {}) };
  for (const [id, c] of Object.entries(isObj(b.cos) ? b.cos : {})) {
    const have = cos[id];
    cos[id] = have ? { ...have, n: Math.max(have.n ?? 0, c?.n ?? 0), at: [have.at, c?.at].filter(Boolean).sort().at(-1) ?? null } : c;
  }
  const x = isObj(a.search) ? a.search : {}, y = isObj(b.search) ? b.search : {};
  const search = { ...y, ...x, n: Math.max(x.n ?? 0, y.n ?? 0), toView: Math.max(x.toView ?? 0, y.toView ?? 0), at: Math.max(x.at ?? 0, y.at ?? 0), days: maxEach(x.days, y.days) };
  return { ...b, ...a, hours: maxEach(a.hours, b.hours), feat: maxEach(a.feat, b.feat), sessions, cos, search };
}

/**
 * Merges the tracker and lists where both have entries, so a restore adds to what is here.
 * prefer: 'backup' (the file's entry wins where both have one) or 'local' (this browser's wins).
 * Returns { kv, conflicts: { [category]: n } } with only the kv entries to write.
 */
export function mergeKv(local, incoming, prefer = 'backup') {
  const out = {}, conflicts = {};
  const pick = (a, b) => (prefer === 'local' ? a : b);
  for (const [k, v] of Object.entries(incoming ?? {})) {
    if (NOT_IN_BACKUP.includes(k)) continue;
    const cur = local?.[k];
    if (cur === undefined || cur === null) { out[k] = v; continue; }
    if (k === 'tracker' && isObj(cur) && isObj(v)) {
      const jobs = { ...(cur.jobs ?? {}) };
      let c = 0;
      for (const [jk, r] of Object.entries(v.jobs ?? {})) { if (jobs[jk] && JSON.stringify(jobs[jk]) !== JSON.stringify(r)) c++; jobs[jk] = jobs[jk] ? pick(jobs[jk], r) : r; }
      const browse = { ...(cur.browse ?? {}) };
      for (const [d, s] of Object.entries(v.browse ?? {})) browse[d] = Math.max(browse[d] ?? 0, s);
      const seen = new Set((cur.opens ?? []).map((o) => `${o.at}|${o.key}`));
      const opens = [...(cur.opens ?? []), ...(v.opens ?? []).filter((o) => !seen.has(`${o.at}|${o.key}`))].sort((a, b) => String(a.at).localeCompare(String(b.at))).slice(-5000);
      out[k] = { ...cur, jobs, browse, opens, applyFix: cur.applyFix ?? v.applyFix, rev: (cur.rev ?? 0) + 1 };
      // Employers you hid, and their application limits (#296).
      for (const f of ['away', 'limits']) if (isObj(cur[f]) || isObj(v[f])) out[k][f] = prefer === 'local' ? { ...v[f], ...cur[f] } : { ...cur[f], ...v[f] };
      const usage = mergeUsage(cur.usage, v.usage);
      if (usage) out[k].usage = usage;
      if (c) conflicts.applications = c;
      continue;
    }
    if (k === 'mine' && isObj(cur) && isObj(v)) {
      const m = { ...cur };
      for (const f of ['watch', 'notes', 'hidden', 'applied']) {
        const a = isObj(cur[f]) ? cur[f] : {}, b = isObj(v[f]) ? v[f] : {};
        let c = 0;
        for (const key of Object.keys(b)) if (key in a && JSON.stringify(a[key]) !== JSON.stringify(b[key])) c++;
        m[f] = prefer === 'local' ? { ...b, ...a } : { ...a, ...b };
        if (c) conflicts[f] = (conflicts[f] ?? 0) + c;
      }
      if (Array.isArray(v.stack) && prefer !== 'local') m.stack = v.stack;
      out[k] = m;
      continue;
    }
    // Saved views (layout.js), saved searches (searches.js, #151), documents and their unsaved
    // edits (#264, #267) merge by name or id.
    if ((k === 'layoutViews' || k === 'savedSearches' || k === 'documents' || k === 'workspace') && isObj(cur) && isObj(v)) {
      const c = Object.keys(v).filter((x) => x in cur && JSON.stringify(cur[x]) !== JSON.stringify(v[x])).length;
      out[k] = prefer === 'local' ? { ...v, ...cur } : { ...cur, ...v };
      if (c) conflicts[k === 'layoutViews' ? 'views' : k] = c;
      continue;
    }
    if (JSON.stringify(cur) !== JSON.stringify(v)) { conflicts[k] = 1; if (prefer === 'local') continue; }
    out[k] = v;
  }
  return { kv: out, conflicts };
}

export const CONFLICT_LABEL = { applications: 'applications', watch: 'watchlist entries', notes: 'company notes', hidden: 'hidden roles', applied: 'applied marks', views: 'saved views', savedSearches: 'saved searches', documents: 'résumés and letters', workspace: 'unsaved edits', setup: 'first-visit setup', settings: 'settings', profile: 'profile', layout: 'layout', focus: 'Focus settings' };
