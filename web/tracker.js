// Your job hunt, recorded in this browser only (issues #72, #76, #77): every posting you open,
// how long you prepared before applying, when you applied, and what came back. Also how long
// you spend on Borderless each day. Nothing here is ever sent to the Borderless server.
//
// kv 'tracker' = {
//   jobs:   { [key]: { key, id, title, company, companyName, url, cats, platform, source,
//                      opened, prepAt, prepMs, appliedAt, outcome, outcomeAt } }
//   opens:  [{ at, key, kind }]          kind: apply | read | eleve | link
//   browse: { 'YYYY-MM-DD': seconds }
//   applyFix: { at, keys, done }         the one-time clean-up of marks made by clicking Apply
// }
//
// A job record may also carry `reported: { reason, at, issue, number, manual }` (report.js) and
// `hiddenAt`, a role hidden here without reporting it. Either keeps it out of the roles lists.

import * as store from './store.js';

const KEY = 'tracker';
const MAX_OPENS = 5000;
const TICK_S = 15;
const IDLE_MS = 5 * 60_000;

export const OUTCOMES = [
  ['', 'Waiting'],
  ['no_reply', 'No reply'],
  ['rejected', 'Not a fit'],
  ['interview', 'Interview'],
  ['offer', 'Offer'],
];
export const OUTCOME_LABEL = Object.fromEntries(OUTCOMES.filter(([k]) => k));

const normTitle = (s) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
/**
 * The key a posting is tracked by: its Borderless id, or its link for roles from elsewhere. A role
 * whose link is its careers page (`sharedUrl`) shares it with the page's other roles, so its
 * employer and title are part of the key (issue #141).
 */
export const jobKey = (j) => (j.key ? j.key : j.id !== null && j.id !== undefined ? String(j.id)
  : j.url ? (j.sharedUrl ? `page:${j.company ?? ''}:${normTitle(j.title)}:${j.url}` : `url:${j.url}`) : `t:${j.company ?? ''}:${j.title ?? ''}`);

/** Whether you took a role out of your lists: reported it, or hid it here. */
export const hiddenByYou = (r) => !!(r?.reported || r?.hiddenAt);

/** The local calendar day, YYYY-MM-DD, so "today" starts at midnight where you are. */
export const localDay = (t = new Date()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const today = () => localDay();

/**
 * Applied marks that were never yours: until this was fixed, clicking Apply ↗ opened the
 * posting and marked it applied in the same instant. Those marks carry the same time as an
 * "apply" open of the same posting. Marks with an outcome set are left alone. Returns keys.
 */
export function autoApplied(T, windowMs = 2000) {
  const opens = new Map();
  for (const o of T.opens ?? []) if (o.kind === 'apply') { const l = opens.get(o.key) ?? []; l.push(Date.parse(o.at)); opens.set(o.key, l); }
  return Object.values(T.jobs ?? {}).filter((r) => {
    if (!r.appliedAt || r.appliedAt === 'unknown' || r.outcome) return false;
    const t = Date.parse(r.appliedAt);
    return (opens.get(r.key) ?? []).some((o) => Math.abs(o - t) <= windowMs);
  }).map((r) => r.key);
}

export function createTracker() {
  let T = { jobs: Object.create(null), opens: [], browse: {} };
  const listeners = new Set();
  let saveTimer = null;
  const save = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => store.put('kv', KEY, T).catch(() => {}), 400);
  };
  const changed = () => { save(); for (const fn of listeners) fn(); };

  async function load(legacyApplied = {}) {
    const saved = await store.get('kv', KEY).catch(() => null);
    if (saved && typeof saved === 'object') {
      T = { jobs: Object.assign(Object.create(null), saved.jobs ?? {}), opens: Array.isArray(saved.opens) ? saved.opens : [], browse: saved.browse ?? {}, applyFix: saved.applyFix };
    }
    // Once: take back the applied marks that clicking Apply made by itself. Stats offers to
    // put them back, for anyone who did apply each time.
    if (!T.applyFix) {
      const keys = autoApplied(T);
      for (const k of keys) { T.jobs[k].autoAppliedAt = T.jobs[k].appliedAt; delete T.jobs[k].appliedAt; }
      T.applyFix = { at: new Date().toISOString(), keys, done: !keys.length };
      save();
    }
    // Applied marks from before this tracker: kept, with no date.
    let added = 0;
    for (const id of Object.keys(legacyApplied)) {
      if (!legacyApplied[id] || T.jobs[id]) continue;
      T.jobs[id] = { key: id, id: Number(id) || null, title: null, company: null, companyName: null, url: null, cats: [], appliedAt: 'unknown', prepMs: 0 };
      added++;
    }
    if (added) save();
    startBrowseClock();
  }

  // A careers-page role used to be kept under the page's link, shared with the page's other roles.
  // Its old record moves to it only when that record names it; otherwise it stays as it was.
  function legacy(job, key) {
    if (!job.sharedUrl || !job.url || T.jobs[key]) return;
    const old = T.jobs[`url:${job.url}`];
    if (!old || normTitle(old.title) !== normTitle(job.title)) return;
    delete T.jobs[old.key];
    T.jobs[key] = { ...old, key };
    for (const o of T.opens) if (o.key === old.key) o.key = key;
    save();
  }

  /** Fills in what we know about a posting, and returns its record. */
  function touch(job) {
    const key = jobKey(job);
    legacy(job, key);
    const r = T.jobs[key] ?? { key, prepMs: 0 };
    for (const f of ['id', 'title', 'company', 'companyName', 'url', 'platform', 'source']) if (job[f] !== undefined && job[f] !== null && job[f] !== '') r[f] = job[f];
    if (job.cats?.length) r.cats = job.cats;
    T.jobs[key] = r;
    return r;
  }

  function open(job, kind = 'link') {
    const r = touch(job);
    r.opened ??= new Date().toISOString();
    T.opens.push({ at: new Date().toISOString(), key: r.key, kind });
    if (T.opens.length > MAX_OPENS) T.opens.splice(0, T.opens.length - MAX_OPENS);
    changed();
  }

  /** Starts or pauses the prep timer of a posting. */
  function prep(job) {
    const r = touch(job);
    if (r.prepAt) { r.prepMs = (r.prepMs ?? 0) + (Date.now() - r.prepAt); r.prepAt = null; }
    else { r.prepAt = Date.now(); r.opened ??= new Date().toISOString(); }
    changed();
  }

  function setApplied(job, on) {
    const r = touch(job);
    if (on) {
      if (r.prepAt) { r.prepMs = (r.prepMs ?? 0) + (Date.now() - r.prepAt); r.prepAt = null; }
      if (!r.appliedAt || r.appliedAt === 'unknown') r.appliedAt = new Date().toISOString();
    } else {
      delete r.appliedAt; delete r.outcome; delete r.outcomeAt;
    }
    changed();
  }

  function setOutcome(key, outcome) {
    const r = T.jobs[key];
    if (!r) return;
    if (outcome) { r.outcome = outcome; r.outcomeAt = new Date().toISOString(); if (!r.appliedAt) r.appliedAt = 'unknown'; }
    else { delete r.outcome; delete r.outcomeAt; }
    changed();
  }

  /** Puts back the marks the one-time clean-up removed, or just stops mentioning them. */
  function settleApplyFix(restore) {
    if (restore) for (const k of T.applyFix?.keys ?? []) { const r = T.jobs[k]; if (r?.autoAppliedAt && !r.appliedAt) r.appliedAt = r.autoAppliedAt; }
    for (const k of T.applyFix?.keys ?? []) delete T.jobs[k]?.autoAppliedAt;
    T.applyFix = { ...T.applyFix, keys: [], done: true };
    changed();
  }

  function setReported(job, report) {
    const r = touch(job);
    if (report) r.reported = report; else delete r.reported;
    changed();
  }

  /** Hides a role in this browser without reporting it; off shows it again (and forgets a report). */
  function setHidden(job, on) {
    const r = touch(job);
    if (on) r.hiddenAt = new Date().toISOString(); else { delete r.hiddenAt; delete r.reported; }
    changed();
  }

  const get = (job) => { const key = jobKey(job); legacy(job, key); return T.jobs[key] ?? null; };
  const isHidden = (job) => hiddenByYou(get(job));
  const isApplied = (job) => !!get(job)?.appliedAt;
  /** Milliseconds of prep so far, counting a timer that is running. */
  const prepMs = (r) => (r ? (r.prepMs ?? 0) + (r.prepAt ? Date.now() - r.prepAt : 0) : 0);

  /** Your applications to a company, newest first. */
  function forCompany(companyId) {
    if (!companyId) return [];
    return Object.values(T.jobs).filter((r) => r.appliedAt && r.company === companyId)
      .sort((a, b) => String(b.appliedAt).localeCompare(String(a.appliedAt)));
  }

  // ---------- time spent browsing ----------
  let lastInput = Date.now(), clock = null;
  function startBrowseClock() {
    if (clock) return;
    for (const ev of ['pointerdown', 'keydown', 'wheel', 'pointermove', 'scroll']) addEventListener(ev, () => { lastInput = Date.now(); }, { passive: true, capture: true });
    clock = setInterval(() => {
      if (document.visibilityState !== 'visible' || !document.hasFocus() || Date.now() - lastInput > IDLE_MS) return;
      const d = today();
      T.browse[d] = (T.browse[d] ?? 0) + TICK_S;
      save();
    }, TICK_S * 1000);
  }

  return {
    load, open, prep, setApplied, setOutcome, settleApplyFix, setReported, setHidden, get, isHidden, isApplied, prepMs, forCompany, touch,
    onChange: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    get data() { return T; },
  };
}

/** "2 weeks ago" from an ISO time. */
export function agoText(iso, now = Date.now()) {
  if (!iso || iso === 'unknown') return 'some time ago';
  const n = Math.max(0, Math.round((now - Date.parse(iso)) / 86400000));
  return n === 0 ? 'today' : n === 1 ? 'yesterday' : n < 14 ? `${n} days ago` : n < 60 ? `${Math.round(n / 7)} weeks ago` : n < 365 ? `${Math.round(n / 30)} months ago` : `${Math.round(n / 365)} years ago`;
}

/** "1h 20m", "12m", "40s" */
export function durText(ms) {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return `${h}h${m % 60 ? ` ${m % 60}m` : ''}`;
}
