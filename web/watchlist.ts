// The Watchlist (issue #153): every watched employer, with what changed since you last marked
// it read: new roles, reopened roles, changes in its hiring-policy evidence, news, interruptions
// in coverage and applications waiting for a follow-up. Quiet employers stay listed: following a
// company that rarely hires is the point.
//
// Everything is worked out in this browser from the public data the page already loads (Pulse
// and each company's detail) and kept in IndexedDB: the marks, a snapshot of each employer's
// policy evidence to compare against, and the changes you dismissed. Nothing is sent anywhere,
// there is no email and no key is needed.
//
// Dismissing one change keeps the others unread. "Mark read" moves that employer's mark to the
// last scan; counts always come from the same list that is shown.

import { h, ext, fmtDay } from './dom.ts';
import { confirmAction } from './ask.ts';
import { createLast } from './last.ts';
import { flagEl } from './flags.ts';
import { startupEl } from './startup.ts';
import { roleReach, REACH } from './evidence.ts';
import { coverageText } from './jobui.ts';
import { localDay } from './browser-safe.ts';
import { createKeeper } from './keeper.ts';
import type { Company, CompanyDetail, Day, DetailPosting, JobRecord, PulseCompany, SomeProfile } from './types.ts';
import type { IntelContext } from './intel.ts';
import type { ComparePick } from './compare-pick.ts';

declare module './store.ts' {
  interface KvSchema { watchlist: Partial<WatchlistData>; }
}

export type ChangeKind = 'new' | 'reopened' | 'policy' | 'news' | 'coverage' | 'followup';
/** One thing that changed at an employer. */
export interface Change {
  key: string;
  kind: ChangeKind;
  day: Day;
  title: string;
  text: string;
  url?: string | null;
  reach?: ReturnType<typeof roleReach>;
  job?: DetailPosting;
}
export type PolicySnap = ReturnType<typeof policySnap>;
/** Up to when an employer's changes are read, and its policy evidence then. */
export interface Mark { at: Day; snap?: PolicySnap; added?: Day }
/** The marks by company and the day each change was dismissed, as kept in this browser. */
export interface WatchlistData { v: number; marks: Record<string, Mark>; dismissed: Record<string, Day> }
type Row = ReturnType<typeof unread> & { c: Company; d: CompanyDetail | null; mark: Mark | undefined; all: number };

const KEY = 'watchlist';
export const KINDS: [ChangeKind, string][] = [
  ['new', 'New roles'],
  ['reopened', 'Reopened'],
  ['policy', 'Policy evidence'],
  ['news', 'News'],
  ['coverage', 'Coverage'],
  ['followup', 'Follow-ups'],
];
const KIND_LABEL = Object.fromEntries(KINDS) as Record<ChangeKind, string>;
const BAD_COVERAGE = new Set(['stale', 'failed', 'truncated', 'gone']);
export const FIRST_LOOK_DAYS = 7;     // a newly watched employer shows its last week
export const FOLLOW_UP_DAYS = 14;     // an application with no reply after this long is a follow-up
const DAY = 86400000;
const addDays = (d: Day, n: number): Day => new Date(Date.parse(d + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);

/** What a policy-change check compares: the evidence fields, not the job counts. */
export const policySnap = (c: Pick<PulseCompany, 'status' | 'conf' | 'updated' | 'ownerCheck' | 'coverage'>) => ({ status: c.status ?? null, conf: c.conf ?? null, updated: c.updated ?? null, owner: c.ownerCheck?.on ?? null, cov: c.coverage?.state ?? null });
const POLICY_WORDS: Record<string, string> = { source_verified_worldwide: 'says it hires worldwide', likely_region_restricted: 'hires in some regions only', requires_verification: 'worldwide hiring not confirmed' };

/**
 * The changes for one employer since its mark: [{ key, kind, day, title, text, url, job? }].
 * `c` is the Pulse company, `d` its detail (or null while loading), `mark` { at, snap }.
 */
export function changesFor(c: PulseCompany, d: CompanyDetail | null, mark: Mark | null | undefined, { asOf, profile = null, applications = [], now = Date.now() }: { asOf: Day; profile?: SomeProfile | null; applications?: JobRecord[]; now?: number } = {} as { asOf: Day }): Change[] {
  const since = mark?.at ?? addDays(asOf, -FIRST_LOOK_DAYS);
  const out: Change[] = [];
  for (const j of d?.open ?? []) {
    if (j.state !== 'new' && j.state !== 'reopened') continue;
    const day = j.openedOn ?? j.firstSeen;
    if (!day || day <= since) continue;
    const kind = j.state === 'reopened' ? 'reopened' : 'new';
    const r = roleReach(j, profile, c.status === 'source_verified_worldwide' ? 'worldwide' : null);
    out.push({ key: `${kind}:${c.id}:${j.id}:${day}`, kind, day, title: j.title, text: `${j.location || 'Location not given'} · ${r.label}`, reach: r, url: j.url, job: j });
  }
  const snap = mark?.snap, cur = policySnap(c);
  if (snap && (snap.status !== cur.status || snap.conf !== cur.conf || snap.updated !== cur.updated || snap.owner !== cur.owner)) {
    const what: string[] = [];
    if (snap.status !== cur.status) what.push(`now ${POLICY_WORDS[cur.status ?? ''] ?? 'no evidence'} (was: ${POLICY_WORDS[snap.status ?? ''] ?? 'no evidence'})`);
    if (snap.conf !== cur.conf) what.push(`confidence ${snap.conf ?? 'none'} → ${cur.conf ?? 'none'}`);
    if (snap.updated !== cur.updated) what.push(`source date ${snap.updated ?? 'none'} → ${cur.updated ?? 'none'}`);
    if (snap.owner !== cur.owner) what.push(cur.owner ? `checked by the site owner on ${cur.owner}` : 'owner check removed');
    out.push({ key: `policy:${c.id}:${cur.status}|${cur.conf}|${cur.updated}|${cur.owner}`, kind: 'policy', day: asOf, title: 'Hiring-policy evidence changed', text: what.join('; '), url: c.ev });
  }
  for (const n of d?.news ?? []) {
    if (!n.day || n.day <= since) continue;
    out.push({ key: `news:${c.id}:${n.url}`, kind: 'news', day: n.day, title: n.title, text: n.approx ? 'date first seen' : 'published', url: n.url });
  }
  const cov = c.coverage;
  if (cov && BAD_COVERAGE.has(cov.state)) {
    out.push({ key: `coverage:${c.id}:${cov.state}:${cov.checkedAt ?? ''}`, kind: 'coverage', day: cov.checkedAt ? localDay(cov.checkedAt) : asOf, title: cov.state === 'gone' ? 'Careers page gone' : 'Coverage interrupted', text: coverageText(cov) });
  } else if (snap?.cov && BAD_COVERAGE.has(snap.cov) && cov?.state === 'ok') {
    out.push({ key: `coverage:${c.id}:back:${cov.checkedAt ?? ''}`, kind: 'coverage', day: cov.checkedAt ? localDay(cov.checkedAt) : asOf, title: 'Coverage back', text: `Read again after a gap. ${coverageText(cov)} Roles that opened during the gap may show as new now.` });
  }
  for (const r of applications) {
    if (r.outcome || !r.appliedAt || r.appliedAt === 'unknown') continue;
    const t = Date.parse(r.appliedAt);
    if (!Number.isFinite(t) || now - t < FOLLOW_UP_DAYS * DAY) continue;
    const days = Math.floor((now - t) / DAY);
    out.push({ key: `followup:${r.key}`, kind: 'followup', day: localDay(t), title: r.title ?? 'An application', text: `Applied ${days} days ago, no reply recorded. Follow up, or record what came back.`, url: r.url });
  }
  return out.sort((a, b) => KINDS.findIndex(([k]) => k === a.kind) - KINDS.findIndex(([k]) => k === b.kind) || (b.day ?? '').localeCompare(a.day ?? ''));
}

/** Unread changes: not dismissed. Counts by kind come from the same list. */
export function unread(items: Change[], dismissed: Record<string, Day>) {
  const list = items.filter((x) => !dismissed[x.key]);
  const counts = Object.fromEntries(KINDS.map(([k]) => [k, 0])) as Record<ChangeKind, number>;
  for (const x of list) counts[x.kind]++;
  return { list, counts, total: list.length };
}

export type WatchlistContext = IntelContext & { compare?: ComparePick | null };
export function createWatchlist({ companies, pulse, mine, save, details, loadDetail, tracker, profile, select, seen, rerender, compare }: WatchlistContext) {
  let W: WatchlistData = { v: 1, marks: Object.create(null), dismissed: Object.create(null) };
  let loaded = false, revision = 0; // revision: another number when W changes
  const total = createLast<number>();
  const V: { kind: ChangeKind | 'all'; quiet: boolean } = { kind: 'all', quiet: true };
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  // First marks are set only once the stored ones are known, and nothing is written before (#460).
  const keeper = createKeeper(KEY, {
    take(saved) {
      if (saved && typeof saved === 'object') W = { v: 1, marks: Object.assign(Object.create(null), saved.marks ?? {}, W.marks), dismissed: Object.assign(Object.create(null), saved.dismissed ?? {}, W.dismissed) };
      loaded = true; revision++;
    },
    value: () => W,
    // Read in another tab is read here (#535). Of two marks for one employer the later counts: reading never goes back.
    sync: { depth: 2, pick: (a, b) => ((b as Partial<Mark>)?.at ?? '') > ((a as Partial<Mark>)?.at ?? '') ? b : a,
      adopt(now) { W = { v: 1, marks: Object.assign(Object.create(null), now.marks), dismissed: Object.assign(Object.create(null), now.dismissed) }; revision++; rerender(); } },
  });
  const persist = () => { revision++; clearTimeout(saveTimer ?? undefined); saveTimer = setTimeout(keeper.save, 300); };

  async function load() {
    await keeper.load();
  }

  const watchedList = () => companies().filter((c) => mine.watch[c.id]);
  /** Loads the details of every watched company, a few at a time. */
  let queue: Promise<unknown> | null = null;
  function loadAll(list: Company[]) {
    const todo = list.filter((c) => !details.has(c.id));
    if (!todo.length || queue) return;
    const next = todo.values(); // one for all four: each takes the next
    queue = Promise.all(Array.from({ length: Math.min(4, todo.length) }, async () => { for (const c of next) await loadDetail(c.id).catch(() => {}); }))
      .finally(() => { queue = null; });
  }
  /** Gets what the number needs, once after the start: count() itself asks the server for nothing (#529). */
  function warm(): Promise<unknown> { loadAll(watchedList()); return queue ?? Promise.resolve(); }

  function digest() {
    const P = pulse(), list = watchedList();
    const rows = list.map((c): Row => {
      const d = details.get(c.id) ?? null;
      // A company watched before this module existed (or from another device's backup) starts
      // from its current evidence, so the first visit does not report every field as changed.
      if (loaded && !W.marks[c.id]) { W.marks[c.id] = { at: addDays(P.asOf, -FIRST_LOOK_DAYS), snap: policySnap(c), added: P.asOf }; persist(); }
      const items = changesFor(c, d, W.marks[c.id], { asOf: P.asOf, profile: profile(), applications: tracker.forCompany(c.id) });
      return { c, d, mark: W.marks[c.id], ...unread(items, W.dismissed), all: items.length };
    });
    const counts = Object.fromEntries(KINDS.map(([k]) => [k, rows.reduce((a, r) => a + r.counts[k], 0)])) as Record<ChangeKind, number>;
    return { rows, counts, total: rows.reduce((a, r) => a + r.total, 0) };
  }

  function dismiss(key: string) { W.dismissed[key] = pulse().asOf; persist(); rerender(); }
  function markRead(row: Row) {
    const P = pulse();
    W.marks[row.c.id] = { at: P.asOf, snap: policySnap(row.c), added: row.mark?.added ?? P.asOf };
    for (const x of row.list) if (x.kind === 'coverage' || x.kind === 'followup') W.dismissed[x.key] = P.asOf;
    persist(); rerender();
  }
  async function markAllRead(rows: Row[]) {
    // Only what was on the screen when it was asked: a newer scan that came meanwhile is not read yet.
    const P = pulse();
    if (!await confirmAction(`Mark every change at ${rows.length} employer${rows.length === 1 ? '' : 's'} as read?`, { yes: 'Mark all read' })) return;
    rows.forEach((r) => { W.marks[r.c.id] = { at: P.asOf, snap: policySnap(r.c), added: r.mark?.added ?? P.asOf }; for (const x of r.list) if (x.kind === 'coverage' || x.kind === 'followup') W.dismissed[x.key] = P.asOf; });
    persist(); rerender();
  }
  // Dismissed keys of changes that can no longer appear are dropped after 90 days.
  function prune() {
    const cut = addDays(pulse().asOf, -90);
    for (const [k, day] of Object.entries(W.dismissed)) if (day < cut) delete W.dismissed[k];
  }

  function itemEl(x: Change) {
    return h('li', { class: `wi k-${x.kind}` },
      h('span', { class: 'wk' }, KIND_LABEL[x.kind]),
      h('span', { class: 'wt' }, x.url ? ext(x.url, x.title) : x.title,
        x.reach ? h('span', { class: `fx reach ${REACH[x.reach.key].cls}`, title: x.reach.why }, x.reach.label) : null,
        h('span', { class: 'mut' }, ' · ', x.reach ? (x.job?.location || 'Location not given') : x.text)),
      h('span', { class: 'm mut wd' }, fmtDay(x.day)),
      h('button', { class: 'lk sm', type: 'button', 'aria-label': `Dismiss: ${x.title}`, title: 'Dismiss this change; the others stay unread', onclick: () => dismiss(x.key) }, '✕'));
  }

  function openLine(c: Company) {
    if (c.open === null || c.open === undefined) return c.tracked === 'none' ? 'no job board or careers page reached' : 'open roles unknown';
    return `${c.open} open${c.tracked === 'page' ? ' on the careers page' : ''}`;
  }
  function employerEl(row: Row, { quiet }: { quiet: boolean }) {
    const { c, d } = row;
    const note = mine.notes[c.id];
    const news = d?.news?.[0];
    const checked = c.coverage?.checkedAt ? new Date(c.coverage.checkedAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : null;
    const shown = V.kind === 'all' ? row.list : row.list.filter((x) => x.kind === V.kind);
    return h('section', { class: 'we' + (quiet ? ' quiet' : '') },
      h('div', { class: 'weh', 'data-co': c.id },
        h('button', { class: 'lk wn', 'data-co-open': '', 'data-co-name': c.name, type: 'button', onclick: () => select(c.id), title: 'Open the company' }, c.name, startupEl(c), flagEl(c.hq)), seen?.(c.id),
        h('span', { class: 'm mut' }, openLine(c)),
        row.total ? h('span', { class: 'm wu' }, `${row.total} unread`) : h('span', { class: 'mut' }, `no changes since ${fmtDay(row.mark?.at)}`),
        h('span', { class: 'r' },
          compare ? compare.toggleButton(c.id) : null,
          row.total ? h('button', { class: 'lk sm', type: 'button', onclick: () => markRead(row), title: 'Move this employer’s mark to the last scan' }, 'Mark read') : null)),
      shown.length ? h('ul', { class: 'wl2' }, shown.map(itemEl)) : null,
      !d && details.get(c.id) === null ? h('p', { class: 'mut note' }, 'Loading its roles and news…') : null,
      h('p', { class: 'mut note wmeta' },
        checked ? `Last checked ${checked}` : c.coverage ? coverageText(c.coverage) : 'Not read yet',
        news ? [' · latest news ', ext(news.url, news.title), ` (${fmtDay(news.day)})`] : '',
        note ? [' · ', h('span', { class: 'wnote', title: 'Your private note (this browser only)' }, `✎ ${note.length > 90 ? note.slice(0, 89) + '…' : note}`)] : ''));
  }

  function view() {
    const P = pulse(), list = watchedList();
    prune();
    loadAll(list);
    if (!list.length) {
      return h('div', { class: 'intel wlist' },
        h('div', { class: 'vhead' }, h('strong', null, 'Watchlist')),
        h('div', { class: 'wempty' },
          h('p', null, h('strong', null, 'Follow employers before they post.')),
          h('p', { class: 'mut' }, 'Star a company with ★ Watch and this page collects what changes there: new and reopened roles, changes in where it says it hires, its news, days its job board could not be read, and applications waiting for a follow-up. Employers with no openings stay here too.'),
          h('p', { class: 'mut' }, 'It all stays in this browser. No account, no email, no Claude key.'),
          h('button', { class: 'sg', type: 'button', onclick: () => { for (const id of ['gitlab', 'automattic', 'zapier']) if (companies().some((c) => c.id === id)) mine.watch[id] = true; save({ now: true }); rerender(); } }, 'Watch three examples')));
    }
    const g = digest();
    const changed = g.rows.filter((r) => (V.kind === 'all' ? r.total : r.counts[V.kind])).sort((a, b) => b.total - a.total || a.c.name.localeCompare(b.c.name));
    const quiet = g.rows.filter((r) => !changed.includes(r)).sort((a, b) => a.c.name.localeCompare(b.c.name));
    const pending = list.filter((c) => !details.get(c.id)).length;
    const chip = (k: ChangeKind | 'all', t: string, n: number) => h('button', { class: 'sg sm' + (V.kind === k ? ' on' : ''), type: 'button', 'aria-pressed': String(V.kind === k), onclick: () => { V.kind = k; rerender(); } }, t, ' ', h('span', { class: 'm n' }, n));
    return h('div', { class: 'intel wlist' },
      h('div', { class: 'vhead' }, h('strong', null, `Watchlist · ${list.length} employer${list.length === 1 ? '' : 's'}`),
        h('span', { class: 'mut' }, ` · ${g.total} unread change${g.total === 1 ? '' : 's'} · last scan ${P.lastScan?.finishedAt ? new Date(P.lastScan.finishedAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'not finished yet'}`),
        h('span', { class: 'r' }, g.total ? h('button', { class: 'lk sm', type: 'button', onclick: () => markAllRead(g.rows.filter((r) => r.total)) }, 'Mark all read') : null,
          h('button', { class: 'lk sm', type: 'button', title: 'Un-star every company on your watchlist', onclick: async () => { if (!await confirmAction(`Remove all ${list.length} companies from your watchlist?`, { yes: 'Remove all', danger: true })) return; for (const c of list) delete mine.watch[c.id]; save({ now: true }); rerender(); } }, 'Clear'))),
      h('div', { class: 'segs wkinds', role: 'group', 'aria-label': 'Kind of change' }, chip('all', 'All', g.total), KINDS.map(([k, t]) => chip(k, t, g.counts[k]))),
      pending ? h('p', { class: 'mut note' }, `Loading roles and news for ${pending} employer${pending === 1 ? '' : 's'}…`) : null,
      changed.length ? changed.map((r) => employerEl(r, { quiet: false }))
        : h('p', { class: 'wempty mut' }, V.kind === 'all' ? `Nothing new at your ${list.length} employer${list.length === 1 ? '' : 's'} since you last marked them read. They stay listed below.` : `No unread ${KIND_LABEL[V.kind as ChangeKind].toLowerCase()}.`),
      quiet.length ? h('details', { class: 'wquiet', open: V.quiet || null, ontoggle: (e: Event & { target: HTMLDetailsElement }) => { V.quiet = e.target.open; } },
        h('summary', null, `${quiet.length} quiet employer${quiet.length === 1 ? '' : 's'}`), quiet.map((r) => employerEl(r, { quiet: true }))) : null,
      h('p', { class: 'mut note' }, `New and reopened roles come from each company’s own job board (the last 30 days). A newly watched employer shows its last ${FIRST_LOOK_DAYS} days. Follow-ups are applications with no reply recorded after ${FOLLOW_UP_DAYS} days. Saved in this browser only.`));
  }

  /** Unread total, for the button label. */
  /** Unread changes at the employers you watch, as far as their details are here. Asked at every drawing, so only worked out when something it says has changed (#529). */
  const count = () => {
    const list = watchedList();
    if (!list.length || !loaded) return 0;
    return total([companies(), pulse(), profile(), tracker.data, tracker.revision, revision, localDay(), ...list.flatMap((c) => [c.id, details.get(c.id)])], () => digest().total);
  };
  return { load, view, count, digest, warm };
}
