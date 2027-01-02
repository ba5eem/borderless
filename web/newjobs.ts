// "New jobs" popup: roles that opened since this browser last looked, so you can apply right away.
// The scan runs hourly; this checks /api/postings/new on load and every few minutes while the tab
// is visible. The "seen up to" mark is an event id kept in this browser only (IndexedDB kv);
// a role that reopens under the same id comes back as reopened (issue #131).
//
// Roles load a batch at a time, oldest first (issue #130). Closing it marks the loaded batch
// seen and keeps it for a week under "Earlier"; roles not loaded yet stay unread and come next.
// "Mark all seen" skips the rest on purpose. The "New jobs" button in the bar always reopens it
// (issue #75). Roles found on HiringCafe with your Claude key are added here too (issue #88).

import { h, fmtDay, num } from './dom.ts';
import * as store from './store.ts';
import { keep } from './keeper.ts';
import { repeat } from './build.ts';
import { keepFocus } from './keepfocus.ts';
import { sourceInfo } from './sources.ts';
import { freshClass, ageText, factChips, jobActions, appliedBefore, isRemoteRole, isOldNews } from './jobui.ts';
import { reachKind, whereShows } from './filters.ts';
import { sure } from './sure.ts';
import { whereTally, whereControl, whereNote } from './where.ts';
import { dedupeKeys, canonicalLink, pruneSources } from './dedupe.ts';
import type { RoleSource } from './dedupe.ts';
import type { Tracker } from './tracker.ts';
import type { Day, IsoTime, Job, JobFacts, NewPostings, Profile, SomeProfile, Workplace, WorldwideLabel } from './types.ts';

declare module './store.ts' {
  interface KvSchema {
    newJobsMark: number;
    newJobsSeen: number;
    newJobsRecent: NewRole[];
  }
}

/**
 * A role in New jobs: one of Borderless's own (NewPosting), or one found on another job board,
 * which has a `source` and no id. Also as this browser kept it, maybe by an older version.
 */
export interface NewRole extends RoleSource {
  id?: number | null;
  title: string;
  url: string;
  location?: string | null;
  workplace?: Workplace | null;
  companies?: string[] | null;
  companyName?: string;
  posted?: Day | null;
  posted_on?: Day | null;
  first_seen?: Day;
  firstSeen?: Day;
  opened_on?: Day;
  reopened?: boolean;
  event?: number;
  facts?: JobFacts | null;
  /** The posting's words. */
  jd?: string | null;
  requisitionId?: string | null;
  /** Every board that listed it, and how many others look alike (research/evaluate.ts). */
  sources?: RoleSource[];
  similar?: number;
  seenAt?: IsoTime;
}
export interface NewJobsContext {
  busy?: () => boolean | undefined;
  /** Someone is writing now: the popup does not open by itself (#475). */
  typing?: () => boolean;
  companyName: (id: string) => string;
  selectCompany: (id: string) => void;
  isWatched: (id: string) => boolean;
  openPosting: (id: number) => unknown;
  tracker: Tracker;
  profile?: () => SomeProfile | null | undefined;
  labelOf?: (id: number) => WorldwideLabel | null;
  updateProfile?: ((patch: Partial<Profile>) => Promise<unknown>) | null;
  onChange?: () => void;
}
export type NewJobs = ReturnType<typeof createNewJobs>;
interface NewJobsState {
  mark: number | null;
  legacy: number | null;
  through: number | null;
  latest: number | null;
  more: number;
  postings: NewRole[];
  recent: NewRole[];
  extra: NewRole[];
  showOffice: boolean;
  showReported: boolean;
  /** What the last check said: nothing yet, an answer, or no answer (#476). */
  state: 'unknown' | 'ok' | 'failed';
}

const KEY = 'newJobsMark';
const OLD_KEY = 'newJobsSeen'; // the earlier mark, a posting id: turned into an event mark once
const PAGE = 100;
const RECENT_KEY = 'newJobsRecent';
const RECENT_DAYS = 7;
const RECENT_MAX = 300;
const POLL_MS = 5 * 60_000;

export function createNewJobs({ busy = () => false, typing = () => false, companyName, selectCompany, isWatched, openPosting, tracker, profile = () => null, labelOf = () => null, updateProfile = null, onChange = () => {} }: NewJobsContext) {
  // mark: reviewed up to here. postings: loaded, unreviewed, after mark up to `through`.
  // more: unread roles after `through` not loaded yet. latest: the newest mark the server gave.
  const N: NewJobsState = { mark: null, legacy: null, through: null, latest: null, more: 0, postings: [], recent: [], extra: [], showOffice: false, showReported: false, state: 'unknown' };
  const dialog = h('dialog', { class: 'settings newjobs', 'aria-label': 'New jobs' });
  const button = h('button', { class: 'sg sm newjobs-btn', type: 'button', title: 'New roles since you last looked, and the ones from earlier this week', onclick: () => show() }, 'New jobs');
  const BUTTON_TIP = button.title;

  // Only closing it yourself marks the jobs seen; another dialog (the tour) closing it does not.
  let dismissed = false;
  const dismiss = () => { dismissed = true; dialog.close(); };
  dialog.addEventListener('cancel', () => { dismissed = true; });
  dialog.addEventListener('close', () => { if (dismissed) markSeen(); dismissed = false; });

  // Research results are keyed by their link without tracking parameters, so one posting found
  // through two providers is one role (#166). Borderless's own postings keep their id.
  const keyOf = (p: NewRole) => (p.source ? `link:${canonicalLink(p.url) ?? p.url}` : String(p.id));
  const keysOf = (p: NewRole) => [keyOf(p), ...dedupeKeys(p)];
  async function remember(list: NewRole[]) {
    const cutoff = Date.now() - RECENT_DAYS * 86400000;
    const by = new Map(N.recent.map((p) => [keyOf(p), p]));
    for (const p of list) by.set(keyOf(p), { ...p, seenAt: p.seenAt ?? new Date().toISOString() });
    // Research results also go when their provider's retention runs out (expiresAt).
    N.recent = [...by.values()].filter((p) => Date.parse(p.seenAt ?? '') >= cutoff && !(p.expiresAt && Date.parse(p.expiresAt) < Date.now())).sort((a, b) => (b.seenAt ?? '').localeCompare(a.seenAt ?? '')).slice(0, RECENT_MAX);
    await keep(RECENT_KEY, () => store.put('kv', RECENT_KEY, N.recent), { whole: true });
  }

  /** Research results go when their provider's retention runs out, from storage too (#120). */
  async function pruneExpired() {
    // Each provider's credit goes on its own date; a role stays while any source may keep it (#166).
    const prune = (list: NewRole[]) => list.map((p) => pruneSources(p)).filter((p) => p && store.notExpired(p)) as NewRole[];
    const changed = (a: NewRole[], b: NewRole[]) => a.length !== b.length || a.some((p, i) => p !== b[i]);
    const r = prune(N.recent), x = prune(N.extra);
    if (!changed(r, N.recent) && !changed(x, N.extra)) return;
    N.recent = r; N.extra = x;
    renderButton();
    if (dialog.open) render();
    await keep(RECENT_KEY, () => store.put('kv', RECENT_KEY, N.recent), { whole: true });
  }

  async function saveMark(mark: number) {
    N.mark = mark;
    await keep(KEY, () => store.put('kv', KEY, mark), { whole: true });
  }

  /** Done or Escape: the loaded batch is reviewed; anything not loaded yet stays unread. */
  async function markSeen() {
    const batch = [...N.postings, ...N.extra];
    if (batch.length) await remember(batch);
    N.extra = [];
    const next = N.postings.length ? N.through : N.more === 0 ? N.latest : N.mark;
    N.postings = [];
    if (next !== null && next !== N.mark) await saveMark(next);
    N.through = N.mark;
    renderButton();
    if (N.more > 0) check({ popup: false });
  }

  /** Marks every unread role seen, loaded or not: only when asked. */
  async function markAllSeen() {
    const batch = [...N.postings, ...N.extra];
    if (batch.length) await remember(batch);
    N.extra = []; N.postings = []; N.more = 0;
    if (N.latest !== null) await saveMark(Math.max(N.latest, N.mark ?? 0));
    N.through = N.mark;
    dismissed = false;
    dialog.close();
    renderButton();
  }

  let checking = false, showTimer: ReturnType<typeof setTimeout> | number = 0; // one check and one waiting popup at a time (#102)
  async function check({ popup = true, more = false } = {}) {
    if (checking) return;
    checking = true;
    if (dialog.open && N.state === 'failed') render(); // Retry was pressed: say that it is asking
    let state: NewJobsState['state'] = 'failed';
    try {
      let q;
      if (N.legacy !== null) q = `?after=${N.legacy}&limit=${PAGE}`;
      else if (N.mark === null) q = '';
      else {
        // Keep one batch loaded; past that only count, unless asked for more.
        const lim = more ? PAGE : Math.max(0, PAGE - N.postings.length);
        q = `?since=${N.postings.length ? N.through : N.mark}&limit=${lim}`;
      }
      const r = await fetch('/api/postings/new' + q);
      if (!r.ok) return;
      const d: NewPostings = await r.json();
      N.latest = d.latest;
      state = N.state = 'ok';
      if (N.legacy !== null) {
        const since = sure(d.since, 'where the new roles count from');
        N.legacy = null;
        await saveMark(since);
        await store.del('kv', OLD_KEY).catch(() => {});
        N.through = N.mark;
      } else if (N.mark === null) {
        // First visit: start counting from now rather than showing every open role.
        await saveMark(d.latest);
        N.through = N.mark;
        return;
      }
      const before = count();
      // A role already loaded that reopened since replaces its older row.
      const ids = new Set<number | null | undefined>(d.postings.map((p) => p.id));
      N.postings = [...N.postings.filter((p) => !ids.has(p.id)), ...d.postings];
      // A research copy of a role Borderless now tracks itself gives way to the public posting.
      const own = new Set(d.postings.flatMap(dedupeKeys));
      if (own.size) N.extra = N.extra.filter((p) => !dedupeKeys(p).some((k) => own.has(k)));
      N.through = d.through;
      N.more = d.total - d.postings.length;
      if (!dialog.open && popup && count() > before && count() > 0) show({ auto: true });
    } catch { /* offline or server restarting: said in the dialog, and asked again next time */ } finally {
      checking = false;
      N.state = state;
      renderButton();
      if (dialog.open) render();
    }
  }

  /** Roles found elsewhere (owner research through MCP providers) that Borderless does not have. */
  function addExtra(list: NewRole[], { popup = true } = {}) {
    // Already here from any source, Borderless's own postings included (those win: they are
    // public and tracked), by requisition ID or link: not added again.
    const known = new Set([...N.extra, ...N.recent, ...N.postings].flatMap(keysOf));
    const fresh = list.filter((p) => !isOldNews(p) && !keysOf(p).some((k) => known.has(k)));
    if (!fresh.length) return 0;
    N.extra = [...fresh, ...N.extra];
    renderButton();
    if (dialog.open) render();
    else if (popup) show({ auto: true });
    return fresh.length;
  }

  // Three separate rules: roles you reported or hid; hybrid and office roles, hidden like on the
  // roles list (#134, #169) with the board's own hybrid flag winning over a location that says
  // remote; and the Where filter, worldwide first (where.ts), as on every other list.
  const whereJob = (p: NewRole) => ({ label: p.source || p.id == null ? null : labelOf(p.id), location: p.location, workplace: p.workplace, limit: p.facts?.limit ?? null });
  const limitedOut = (p: NewRole) => !whereShows(reachKind(whereJob(p), profile()), profile());
  const hiddenHere = (p: NewRole) => tracker.isHidden({ ...job(p), companies: p.companies });
  const reportedOut = (p: NewRole) => !N.showReported && hiddenHere(p);
  const officeOut = (p: NewRole) => !N.showOffice && !isRemoteRole(p);
  const visible = (p: NewRole) => !reportedOut(p) && !officeOut(p) && !limitedOut(p);
  // Arrivals, loaded or not. Roles you reported or hid yourself are not counted (#140), nor
  // loaded roles the Where filter or the office rule hides: the button counts what you would see.
  const counted = (p: NewRole) => !hiddenHere(p) && !limitedOut(p) && !officeOut(p);
  const count = () => N.postings.filter(counted).length + N.more + N.extra.filter(counted).length;

  function renderButton() {
    const n = count();
    // "?" is how the app writes what is not known (#476).
    button.textContent = n ? `● ${num(n)} new` : N.state === 'failed' ? 'New jobs ?' : 'New jobs';
    button.title = N.state === 'failed' ? 'The last check for new roles got no answer. Open it to try again.' : BUTTON_TIP;
    button.classList.toggle('has', n > 0);
  }

  /** auto: it opens by itself, so it also waits until no one is typing (#475). */
  function show({ auto = false } = {}) {
    // Wait for the guided tour to finish rather than stacking on top of it.
    clearTimeout(showTimer);
    if (auto && !(N.postings.length + N.extra.length + N.more)) return; // seen meanwhile
    if (busy() || (auto && typing())) { showTimer = setTimeout(() => show({ auto }), 3000); return; }
    render();
    if (dialog.open) return;
    dialog.showModal();
    // Not on Done, which marks the roles seen: a key pressed a moment too late must do nothing.
    dialog.querySelector<HTMLElement>('#nj-title')?.focus({ preventScroll: true });
  }

  const job = (p: NewRole): Job => ({ id: p.source ? null : p.id, key: p.source ? `url:${p.url}` : undefined, title: p.title, company: p.companies?.[0] ?? null, companyName: p.companyName ?? (p.companies ?? []).map(companyName).join(' / '), url: p.url, platform: p.platform, source: p.source, sourceName: p.sourceName, sourceLabel: p.sourceLabel, expiresAt: p.expiresAt, jd: p.jd });

  function row(p: NewRole) {
    const cos = p.companies ?? [];
    const watched = cos.some(isWatched);
    const fr = freshClass({ posted: p.posted_on ?? p.posted, firstSeen: p.first_seen ?? p.firstSeen });
    const j = job(p);
    return h('div', { class: `nrow ${fr.cls}` + (watched ? ' w' : '') + (tracker.isApplied(j) ? ' ap' : ''), 'data-job': keyOf(p) },
      h('div', { class: 'nmain' },
        h('div', { class: 'ntitle', 'data-job-title': p.title, title: fr.tip }, watched ? h('span', { class: 'star', title: 'On your watchlist' }, '★ ') : null, h('span', { class: 'fresh-t' }, p.title),
          (() => { const si = sourceInfo(p); if (!si) return null; const all = (p.sources ?? [p]).map(sourceInfo).filter(Boolean) as NonNullable<ReturnType<typeof sourceInfo>>[]; return h('span', { class: 'src-tag', title: all.map((x) => x.tip).join('\n') }, si.name, all.length > 1 ? ` +${all.length - 1}` : ''); })()),
        h('div', { class: 'mut nmeta' },
          cos.length ? cos.map((id, i) => [i ? ' / ' : '', h('button', { class: 'co', type: 'button', onclick: () => { dismiss(); selectCompany(id); } }, companyName(id))]) : h('span', null, p.companyName ?? ''),
          p.location ? ` · ${p.location}` : '', p.workplace ? ` · ${p.workplace}` : '',
          ' · ', h('span', { class: 'm age', title: fr.tip }, ageText(fr.age)),
          p.first_seen ? ` · seen ${fmtDay(p.first_seen)}` : '',
          p.reopened ? [' ', h('span', { class: 'st reopened', title: 'Closed, then posted again under the same id' }, 'reopened')] : null,
          ' ', cos.length ? appliedBefore(tracker, cos[0], { exceptKey: j.id != null ? String(j.id) : undefined }) : null),
        factChips(p.facts, { profile: profile(), platform: p.source ? null : p.platform })),
      h('div', { class: 'nact' }, jobActions(j, { tracker, openPosting, onChange: () => { renderButton(); if (dialog.open) render(); onChange(); } })));
  }

  /** Roles found on other job boards that may still be kept, newest find first, for Opportunities (#305). */
  const found = () => {
    const by = new Map([...N.extra, ...N.recent].filter((p) => p.source && store.notExpired(p)).map((p) => [keyOf(p), p]));
    return [...by.values()].filter((p) => !hiddenHere(p));
  };

  function section(title: string | null, list: NewRole[]) {
    const shown = list.filter(visible);
    const reported = list.filter((p) => hiddenHere(p)).length;
    const office = list.filter((p) => !reportedOut(p) && officeOut(p)).length;
    const where = whereTally(profile());
    list.filter((p) => !reportedOut(p) && !officeOut(p)).forEach((p) => where.keep(whereJob(p)));
    const hidden = whereNote(profile(), where.hidden);
    // Watchlist companies first, then newest first.
    shown.sort((a, b) => (Number((b.companies ?? []).some(isWatched)) - Number((a.companies ?? []).some(isWatched))) || String(b.first_seen ?? b.seenAt ?? '').localeCompare(String(a.first_seen ?? a.seenAt ?? '')) || (b.id ?? 0) - (a.id ?? 0));
    return [title ? h('h3', { class: 'h nsec' }, title, h('span', { class: 'mut' }, ` · ${shown.length}`)) : null, h('div', { class: 'nlist' }, shown.map(row)),
      hidden ? h('p', { class: 'mut nnote' }, hidden) : null,
      office ? h('p', { class: 'mut nnote' }, `${office} office or hybrid role${office === 1 ? '' : 's'} hidden. `) : null,
      reported ? h('p', { class: 'mut nnote' }, N.showReported ? `Showing ${reported} you reported or hid. ` : `${reported} you reported or hid, hidden. `,
        h('button', { class: 'lk', type: 'button', onclick: () => { N.showReported = !N.showReported; render(); renderButton(); } }, N.showReported ? 'Hide them' : 'Show them')) : null];
  }

  const render = () => keepFocus([dialog], draw);
  function draw() {
    const fresh = [...N.extra, ...N.postings];
    const shownKeys = new Set(fresh.map(keyOf));
    const earlier = N.recent.filter((p) => !shownKeys.has(keyOf(p)));
    const n = count();
    const where = whereTally(profile());
    [...fresh, ...earlier].filter((p) => isRemoteRole(p)).forEach((p) => where.keep(whereJob(p)));
    dialog.replaceChildren(...[
      h('div', { class: 'shead' },
        h('h2', { id: 'nj-title', tabindex: '-1' }, n ? `${num(n)} new ${n === 1 ? 'job' : 'jobs'} since you last looked` : N.state === 'ok' ? 'No new jobs since you last looked' : N.state === 'failed' && !checking ? 'Could not check for new jobs' : 'Checking for new jobs…'),
        h('button', { class: 'jb', type: 'button', onclick: () => dismiss() }, 'Done')),
      N.state === 'failed' ? h('p', { class: 'nnote warnt', role: 'alert' }, checking ? 'Checking again… ' : `${navigator.onLine === false ? 'You are offline' : 'Borderless did not answer'}, so there may be new roles that are not shown here. `,
        h('button', { class: 'jb', 'data-act': 'retry', type: 'button', 'aria-disabled': String(checking), onclick: () => check({ popup: false }) }, 'Retry')) : null,
      h('p', { class: 'mut nnote' }, 'Boards are scanned every hour. Closing this marks the roles shown seen; they stay under “Earlier” for a week and the New jobs button brings this back. Roles not shown yet stay unread. Brighter titles are newer. Open posting opens it on the company’s site; press Mark applied once you have applied.',
        null),
      updateProfile ? h('div', { class: 'nnote opp-where' }, whereControl(profile(), (patch: Partial<Profile>) => updateProfile(patch).then(() => { render(); renderButton(); }), where.hidden)) : null,
      section(null, fresh),
      N.more > 0 ? h('p', { class: 'mut nnote' }, `${num(N.more)} more after these, oldest first. They stay unread until you see them. `,
        h('button', { class: 'jb', type: 'button', onclick: () => check({ popup: false, more: true }) }, `Show ${num(Math.min(N.more, PAGE))} more`), ' ',
        h('button', { class: 'jb', type: 'button', title: 'Mark every unread role seen, including the ones not shown', onclick: () => markAllSeen() }, 'Mark all seen')) : null,
      earlier.length ? section(`Earlier this week`, earlier) : null,
      !fresh.length && !earlier.length && N.state === 'ok' ? h('p', { class: 'mut nnote' }, 'Nothing yet. New roles show up here as the hourly scan finds them.') : null,
    ].flat().filter(Boolean) as HTMLElement[]);
  }

  async function init() {
    const [saved, recent] = await Promise.all([store.get('kv', KEY).catch(() => undefined), store.get('kv', RECENT_KEY).catch(() => null)]);
    N.mark = typeof saved === 'number' && Number.isSafeInteger(saved) ? saved : null;
    N.through = N.mark;
    if (N.mark === null) {
      const old = await store.get('kv', OLD_KEY).catch(() => undefined);
      if (typeof old === 'number' && Number.isSafeInteger(old)) N.legacy = old;
    }
    N.recent = (Array.isArray(recent) ? recent : []).filter((p) => !isOldNews(p)); // kept before #265
    await pruneExpired();
    renderButton();
    await check();
    repeat(() => { pruneExpired(); if (document.visibilityState === 'visible') check(); }, POLL_MS);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  }

  return { button, dialog, init, show, addExtra, found, row, rerender: () => { renderButton(); if (dialog.open) render(); }, get recent() { return N.recent; } };
}
