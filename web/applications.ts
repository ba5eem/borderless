// Applications (#154): the roles you saved, are preparing, applied to, and need to follow up
// on, in one place. Built on the tracker (tracker.ts), so the job buttons everywhere, Stats and
// this workspace show the same records; everything stays in this browser.
//
// Opening a posting with Apply ↗ is not applying. When you come back to Borderless after one,
// a note asks whether you applied: only "Yes" marks it (and stops its prep timer), with Undo.
// "Mark applied" on any role still works without it.
//
// ⚡ Quick apply (#415, apply/ui.ts) is a tab here: saved roles are made ready for their forms, you read
// and approve each, and send it on the employer's page. It loads when the tab is first opened.
//
// One entry point: createApplications() returns { el, render } for embedding (the Applications
// area, #147, and the phone tab, #149), or { button, dialog, open } for a dialog, plus `banner`,
// the return-from-Apply and follow-up reminders. With `openView`, open() shows the area instead.
//
//   kv 'applications' { remindedDay, sort }   the day the follow-up reminder was last dismissed; the order you chose

import { ext, h, safeUrl, fmtDay } from './dom.ts';
import * as store from './store.ts';
import { MANUAL, DECISIONS, eventLabel, outcomePick, outcomeText, agoText, durText, localDay, eventsOf, currentOutcome, sameRoles, hiddenByYou } from './tracker.ts';
import { jobActions, outcomeOptions } from './jobui.ts';
import { sourceInfo } from './sources.ts';
import { timelineView } from './timeline.ts';
import { recordView } from './bullets-ui.ts';
import { onDemand } from './ondemand.ts';
import type { NewEmployer } from './add-company.ts';
import type { QuickApply } from './apply/ui.ts';
import type { Attrs, Kid } from './dom.ts';
import type { Documents } from './documents.ts';
import type { Tracker } from './tracker.ts';
import type { Company, Day, Job, JobRecord, OutcomePick, TrackerData } from './types.ts';

export type Stage = 'saved' | 'preparing' | 'submitted';
/** One role in a list: its fullest record, and the others that are the same role. */
export interface AppItem { r: JobRecord; also: JobRecord[]; /** When it was applied to or saved, and its place among all records, for sorting. */ t?: string; i?: number }
export type AppLists = Record<Stage | 'due', AppItem[]>;
export interface ApplicationsOptions {
  tracker: Tracker;
  companyName?: (id: string) => string;
  selectCompany?: (id: string) => void;
  openPosting?: ((id: number) => void) | null;
  /** Shows the area this list lives in, if it has one, and says whether it did. */
  openView?: ((tab: string) => boolean) | null;
  docs?: Documents | null;
  openWork?: ((job: Job) => void) | null;
  openPrep?: ((job: Job) => void) | null;
  openCover?: ((job: Job) => void) | null;
  /** Today, this week and this month beside your goals (#339): goals.ts. */
  goals?: { el: HTMLElement; draw(): void } | null;
  companies?: () => Pick<Company, 'id' | 'name'>[];
  /** Adds an employer to Borderless and gives its id; null unless the owner is signed in (#408). */
  publishCompany?: () => ((x: NewEmployer) => Promise<string>) | null;
  /** Loads Quick apply (#415) when its tab is first opened. redraw: draws this area again, for the tab's count. */
  quick?: ((redraw: () => void) => Promise<QuickApply>) | null;
}
export type Applications = ReturnType<typeof createApplications>;

const DAY = 86400000;
const ASK_HOURS = 24;
const EV = { submitted: 'Submitted', follow_up: 'Followed up' };

/** The day `n` days after `from` (YYYY-MM-DD). */
export const dayPlus = (n: number, from = Date.now()) => localDay(from + n * DAY);

/** Which list a record is in, or null: saved, preparing, submitted. Follow-up due is across them. */
export function stageOf(r: JobRecord | null | undefined): Stage | null {
  if (!r || (hiddenByYou(r) && !r.appliedAt)) return null;
  if (r.appliedAt) return 'submitted';
  if (r.prepAt || r.prepMs! > 0) return 'preparing';
  if (r.savedAt) return 'saved';
  return null;
}
/** Whether its follow-up day has come. */
export const followUpDue = (r: Pick<JobRecord, 'followUp'> | null | undefined, today = localDay()) => !!(r?.followUp?.due && r.followUp.due <= today);

/** How the lists can be sorted (#306). */
export const APP_SORTS: [key: string, label: string][] = [['new', 'Newest first'], ['old', 'Oldest first'], ['active', 'Latest news first'], ['company', 'Company, A to Z']];
/**
 * When each record was applied to, saved or opened, for putting them in order (#337), in the order
 * they were entered. An application typed in by hand gives only the day, kept as noon; typed in on
 * that same day, it counts from when it was typed in. For one from before that was written down,
 * that is no earlier than the record entered just before it. Pure.
 */
export function orderOf(jobs: TrackerData['jobs'] | undefined): Map<string, { t: string; i: number }> {
  const out = new Map<string, { t: string; i: number }>();
  let latest = '';
  for (const [i, r] of Object.values(jobs ?? {}).entries()) {
    let t = String(r.appliedAt === 'unknown' ? '' : r.appliedAt ?? r.savedAt ?? r.opened ?? '');
    const entered = r.addedAt ?? (r.source === MANUAL ? latest : r.opened ?? r.savedAt ?? '');
    if (r.source === MANUAL && t) {
      const day = localDay(t);
      if (entered && localDay(entered) === day) t = entered;
      else if (!r.addedAt) t = new Date(`${day}T00:00:00`).toISOString(); // entered before anything else that day
    }
    if (entered > latest) latest = entered;
    out.set(r.key, { t, i });
  }
  return out;
}
/**
 * The list in that order. The time is when you applied, or saved it; one with no date goes last
 * either way, and of two at the same time the one entered later counts as newer. The list may be
 * in any order to begin with: each item brings its time and place (workspace), else its index.
 */
export function sorted<I extends { r: JobRecord; t?: string; i?: number }>(list: I[], by = 'new', coName = (r: JobRecord) => r.companyName ?? r.company ?? ''): I[] {
  const day = ({ r, t }: I) => t ?? String(r.appliedAt === 'unknown' ? '' : r.appliedAt ?? r.savedAt ?? r.opened ?? '');
  const news = (x: I) => eventsOf(x.r).filter((e) => e.type !== 'submitted').map((e) => e.at ?? '').concat(day(x)).sort().at(-1)!;
  const of = by === 'active' ? news : day;
  const x = list.map((item, i) => ({ item, i: item.i ?? i, t: of(item) }));
  if (by === 'company') x.sort((a, b) => coName(a.item.r).localeCompare(coName(b.item.r)) || b.t.localeCompare(a.t) || b.i - a.i);
  else { const s = by === 'old' ? 1 : -1; x.sort((a, b) => (!a.t as unknown as number) - (!b.t as unknown as number) || s * a.t.localeCompare(b.t) || s * (a.i - b.i)); }
  return x.map((y) => y.item);
}

/** The workspace's lists from the tracker data: one entry per role (#154), the fullest record first. */
export function workspace(T: Partial<TrackerData>, today = localDay()): AppLists {
  const recs = Object.values(T.jobs ?? {}).filter((r) => stageOf(r) || r.followUp);
  const L: AppLists = { saved: [], preparing: [], submitted: [], due: [] }, order = orderOf(T.jobs);
  for (const g of sameRoles(recs)) {
    const r = g[0], st = stageOf(r);
    const item = { r, also: g.slice(1), ...order.get(r.key) };
    if (st) L[st].push(item);
    if (g.some((x) => followUpDue(x, today))) L.due.push(item);
  }
  for (const k of ['saved', 'preparing', 'submitted'] as const) L[k] = sorted(L[k]);
  L.due.sort((a, b) => String(a.r.followUp?.due ?? '').localeCompare(String(b.r.followUp?.due ?? '')));
  return L;
}

/** Roles opened with Apply ↗ in the last day and not marked yet: newest first. */
export function pendingAsks(T: Partial<TrackerData>, now = Date.now()) {
  return Object.values(T.jobs ?? {}).filter((r) => r.askAt && !r.appliedAt && now - Date.parse(r.askAt) < ASK_HOURS * 3600e3)
    .sort((a, b) => b.askAt!.localeCompare(a.askAt!));
}

export function createApplications({ tracker, companyName = (id) => id, selectCompany = () => {}, openPosting = null, openView = null, docs = null, openWork = null, openPrep = null, openCover = null, goals = null, companies = () => [], publishCompany = () => null, quick = null }: ApplicationsOptions) {
  const Q: { tab: string; showClosed: boolean; drawn: boolean; record: { kind: string | null; more: boolean } } = { tab: 'saved', showClosed: true, drawn: false, record: { kind: null, more: false } };
  let A: { remindedDay: Day | null; sort?: string } = { remindedDay: null };
  let undo: { key: string; snapshot: JobRecord; title: string } | null = null; // { key, snapshot, title } after "Yes, I applied" from the note
  let hiddenSince: number | null = null;
  const el = h('div', { class: 'apps' });
  const dialog = h('dialog', { class: 'settings apps-dlg', 'aria-label': 'Applications' });
  const button = h('button', { class: 'sg sm apps-btn', type: 'button', title: 'Roles you saved, are preparing, applied to, and need to follow up on (this browser only)', onclick: () => open() }, '▦ Applications');
  const banner = h('div', { class: 'focus-banner apps-banner', role: 'status', 'aria-live': 'polite', hidden: true });
  const saveA = () => store.put('kv', 'applications', A).catch(() => {});

  // ---------- Quick apply (#415): loaded the first time its tab is shown ----------
  const quickEl = h('div', { class: 'qa-host' }, h('p', { class: 'mut apps-empty' }, 'Loading…'));
  let quickUI: Promise<QuickApply> | null = null, quickNow: QuickApply | null = null;
  const withQuick = (fn: (q: QuickApply) => unknown) => {
    if (!quick) return;
    quickUI ??= quick(() => { if (dialog.open || el.isConnected) render(); }).then((q) => { quickNow = q; quickEl.replaceChildren(q.el); return q; });
    quickUI.then(fn, (err) => { quickUI = null; console.warn(err); quickEl.replaceChildren(h('p', { class: 'err apps-empty' }, 'This part could not be loaded. Check your connection and try again.')); });
  };
  /** Shows Quick apply, with one role's application open if a role is given. */
  function openQuick(job?: Job) { open('quick'); withQuick((q) => q.open(job)); }

  const jobOf = (r: JobRecord): Job => ({ key: r.key, id: r.id ?? null, title: r.title, company: r.company ?? null, companyName: r.companyName ?? (r.company ? companyName(r.company) : null), url: r.url, cats: r.cats ?? [], platform: r.platform ?? null, source: r.source, sourceName: r.sourceName, sourceLabel: r.sourceLabel });
  const nameOf = (r: JobRecord) => r.title ?? (r.id ? `Posting ${r.id}` : 'A role');
  const coName = (r: JobRecord) => r.companyName ?? (r.company ? companyName(r.company) : '');

  // ---------- an employer that is not on Borderless (#408) ----------
  const addCompany = onDemand(() => import('./add-company.ts').then((m) => m.createAddCompany({ publish: publishCompany, keep: ({ name, website, careers }) => tracker.setCompany(name, { links: { website, ...(careers ? { careers } : {}) } }), added: (name, id) => tracker.setCompany(name, { id }) })));
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const onBorderless = (name: string) => companies().find((c) => same(c.name, name));

  // ---------- an application made somewhere else (#284) ----------
  const adder = h('dialog', { class: 'settings add-app', 'aria-label': 'Add an application' });
  function addForm(r: JobRecord | null = null) {
    const day = (iso: string | undefined) => (iso && iso !== 'unknown' ? localDay(iso) : '');
    const came = r ? [...eventsOf(r)].reverse().find((e) => e.type === currentOutcome(eventsOf(r))) : null;
    const input = (id: string, label: string, attrs: Attrs<HTMLInputElement>, hint?: string): [HTMLInputElement, HTMLLabelElement] => { const el = h('input', { class: 'inp', id, ...attrs }); return [el, h('label', { class: 'fld', for: id }, h('span', { class: 'lbl' }, label), el, hint ? h('span', { class: 'mut hint' }, hint) : null)]; };
    const [co, coF] = input('aa-co', 'Company', { required: true, maxlength: 120, autocomplete: 'off', list: 'aa-cos', value: r ? coName(r) : '' });
    const [title, titleF] = input('aa-title', 'Job title', { required: true, maxlength: 200, autocomplete: 'off', value: r?.title ?? '' });
    const [url, urlF] = input('aa-url', 'Link to the posting (optional)', { type: 'url', maxlength: 2000, placeholder: 'https://…', autocomplete: 'off', value: r?.url ?? '' });
    const [on, onF] = input('aa-on', 'The day you applied', { type: 'date', max: localDay(), value: r ? day(r.appliedAt) : localDay() }, 'Leave it empty if you don’t remember.');
    const outcome = h('select', { class: 'inp', id: 'aa-out', onchange: () => { backF.hidden = !outcome.value; } }, outcomeOptions(r ? outcomePick(eventsOf(r)) : ''));
    const [back, backF] = input('aa-back', 'The day it came back', { type: 'date', max: localDay(), value: came?.at ? localDay(came.at) : '' }, 'Leave it empty if you don’t remember.');
    backF.hidden = !outcome.value;
    const note = h('textarea', { class: 'inp', id: 'aa-note', rows: 3, maxlength: 4000, placeholder: 'Where you applied, contacts, salary…' });
    note.value = r?.note ?? '';
    const bad = h('p', { class: 'snote', role: 'alert', hidden: true });
    const all = companies(), had = r ? coName(r) : '';
    const save = (again: boolean) => {
      if (url.value.trim() && !safeUrl(url.value.trim())) { bad.hidden = false; bad.textContent = 'The link should start with https://'; url.focus(); return; }
      const name = co.value.trim(), known = onBorderless(name);
      let key: string;
      try {
        key = tracker.saveManual({ title: title.value, companyName: known?.name ?? name, company: known?.id, url: url.value.trim(), appliedOn: on.value, outcome: outcome.value as OutcomePick, outcomeOn: back.value, note: note.value }, r?.key ?? null);
      } catch (err) { bad.hidden = false; bad.textContent = (err as Error).message; return; }
      // Asked once for an employer: with its links, or when only something else about the application changed, not again.
      const missing = !known && !tracker.data.jobs[key].companyLinks && !(r && same(name, had));
      Q.tab = 'submitted'; render();
      if (again) { addForm(); adder.querySelector<HTMLElement>('.snote')!.hidden = false; adder.querySelector('.snote')!.replaceChildren('Added. Enter the next one.', ...(missing ? [` ${name} is not on Borderless yet. `, h('button', { class: 'lk', type: 'button', onclick: () => addCompany.open({ name }, { sure: true }) }, 'Add it')] : [])); } else { adder.close(); if (missing) addCompany.open({ name }); }
    };
    adder.setAttribute('aria-label', r ? 'Edit application' : 'Add an application');
    adder.replaceChildren(
      h('div', { class: 'shead' }, h('h2', { class: 'h' }, r ? 'Edit application' : 'Add an application'), h('button', { class: 'jb', type: 'button', onclick: () => adder.close() }, 'Close')),
      h('form', { class: 'sform', onsubmit: (e: SubmitEvent) => { e.preventDefault(); save((e.submitter as HTMLButtonElement | null)?.value === 'again'); } }, bad, h('section', null,
        h('p', { class: 'mut hint' }, 'For a job you applied to outside Borderless. Kept in this browser only, and counted with your other applications in the timeline, Stats and Analytics.'),
        coF, h('datalist', { id: 'aa-cos' }, all.map((c) => h('option', { value: c.name }))), titleF, urlF, onF,
        h('label', { class: 'fld', for: 'aa-out' }, h('span', { class: 'lbl' }, 'What came back'), outcome), backF,
        h('label', { class: 'fld', for: 'aa-note' }, h('span', { class: 'lbl' }, 'Private note (optional)'), note),
        h('div', { class: 'row' }, h('button', { class: 'sg on', type: 'submit', value: 'done' }, r ? 'Save' : 'Add'),
          r ? h('button', { class: 'lk', type: 'button', onclick: () => { if (confirm('Remove this application? Its history and note go too.')) { tracker.removeManual(r.key); adder.close(); render(); } } }, 'Remove')
            : h('button', { class: 'sg', type: 'submit', value: 'again' }, 'Add another')))));
    if (!adder.isConnected) document.body.append(adder);
    if (!adder.open) adder.showModal();
    (r ? title : co).focus();
  }

  // ---------- the lists ----------
  function followUpCtl(r: JobRecord) {
    const date = h('input', { class: 'inp', type: 'date', value: r.followUp?.due ?? '', 'aria-label': `Follow-up day for ${nameOf(r)}`, min: localDay() });
    const set = (d: Day | '') => { tracker.setFollowUp(r.key, d); };
    if (followUpDue(r)) {
      return h('div', { class: 'fu due' },
        h('strong', null, `Follow-up due${r.followUp!.due < localDay() ? ` since ${fmtDay(r.followUp!.due)}` : ' today'}.`), ' ',
        h('button', { class: 'sg sm on', type: 'button', title: 'You followed up: noted in this application’s history', onclick: () => tracker.followedUp(r.key) }, 'Done'),
        h('button', { class: 'sg sm', type: 'button', onclick: () => set(dayPlus(3)) }, 'In 3 days'),
        h('label', { class: 'fu-re' }, 'or ', date, h('button', { class: 'sg sm', type: 'button', onclick: () => set(date.value) }, 'Reschedule')),
        h('button', { class: 'lk', type: 'button', title: 'Drop this reminder without noting a follow-up', onclick: () => set('') }, 'Dismiss'));
    }
    return h('div', { class: 'fu' },
      r.followUp ? h('span', null, `Follow up ${fmtDay(r.followUp.due)}. `) : h('span', { class: 'mut' }, 'Follow up: '),
      r.followUp ? null : [h('button', { class: 'lk', type: 'button', onclick: () => set(dayPlus(7)) }, 'in a week'), ' · ', h('button', { class: 'lk', type: 'button', onclick: () => set(dayPlus(14)) }, 'in two weeks'), ' · '],
      h('label', null, r.followUp ? 'move to ' : 'on ', date), h('button', { class: 'sg sm', type: 'button', onclick: () => set(date.value) }, 'Set'),
      r.followUp ? [' ', h('button', { class: 'lk', type: 'button', onclick: () => set('') }, 'Remove')] : null);
  }

  function history(r: JobRecord) {
    const ev = eventsOf(r);
    if (!ev.length) return null;
    return h('ol', { class: 'evs', 'aria-label': 'What happened' }, ev.map((e, i) => h('li', null,
      h('span', null, eventLabel(e, EV)), ' ', h('span', { class: 'm mut' }, e.at ? fmtDay(localDay(e.at)) : 'date unknown'),
      e.type !== 'submitted' && Array.isArray(r.events) ? h('button', { class: 'lk sm', type: 'button', title: 'Entered by mistake: remove it', 'aria-label': `Remove ${eventLabel(e, EV)}`, onclick: () => tracker.removeEvent(r.key, i) }, '×') : null)));
  }

  let ids = new Map<string, string>(); // employers by name: one you typed in may have come to Borderless since
  function row({ r, also }: AppItem) {
    const si = sourceInfo(r), co = coName(r);
    const at = r.company ?? (r.source === MANUAL ? ids.get(co.toLowerCase()) : undefined);
    const st = stageOf(r);
    const cur = currentOutcome(eventsOf(r));
    const note = h('textarea', { class: 'inp note', rows: '2', maxlength: '4000', placeholder: 'Private note: contacts, salary, what to say when you follow up…', 'aria-label': `Note on ${nameOf(r)}`,
      onchange: (e: Event & { target: HTMLTextAreaElement }) => tracker.setNote(r.key, e.target.value) });
    note.value = r.note ?? '';
    const meta = [
      st === 'submitted' ? (r.appliedAt === 'unknown' ? 'Applied, date unknown' : `Applied ${agoText(r.appliedAt)}`) : r.savedAt ? `Saved ${agoText(r.savedAt)}` : r.opened ? `Opened ${agoText(r.opened)}` : null,
      tracker.prepMs(r) ? `${durText(tracker.prepMs(r))} prep${r.prepAt ? ' (running)' : ''}` : null,
      cur ? outcomeText(eventsOf(r)) : st === 'submitted' ? 'Waiting' : null,
    ].filter(Boolean).join(' · ');
    return h('li', { class: 'arow-app' + (cur === 'rejected' ? ' closed' : '') },
      h('div', { class: 'at' },
        safeUrl(r.url) ? h('a', { href: safeUrl(r.url), target: '_blank', rel: 'noopener noreferrer', onclick: () => tracker.open(jobOf(r), 'link') }, nameOf(r)) : nameOf(r),
        si ? h('span', { class: 'src-tag', title: si.tip }, si.name) : null,
        r.source === MANUAL ? h('button', { class: 'lk sm', type: 'button', 'aria-label': `Edit ${nameOf(r)}`, onclick: () => addForm(r) }, 'Edit') : null),
      h('div', { class: 'mut am' },
        at ? h('button', { class: 'co', type: 'button', onclick: () => { close(); selectCompany(at); } }, co) : co,
        at || r.source !== MANUAL || !co ? null : r.companyLinks ? [' · ', ext(r.companyLinks.careers ?? r.companyLinks.website, r.companyLinks.careers ? 'Careers page ↗' : 'Website ↗'), ' ', h('button', { class: 'lk sm', type: 'button', 'aria-label': `Edit the links of ${co}`, onclick: () => addCompany.open({ name: co, ...r.companyLinks }, { sure: true }) }, 'Edit links')]
          : [' ', h('button', { class: 'lk sm', type: 'button', title: `${co} is not on Borderless yet`, 'aria-label': `Add the company ${co}`, onclick: () => addCompany.open({ name: co }, { sure: true }) }, '+ Add company')],
        meta ? `${co ? ' · ' : ''}${meta}` : '',
        also.length ? h('span', { title: 'The same role, opened from another list or source: shown once' }, ` · also tracked ${also.length === 1 ? 'once more' : `${also.length} more times`}`) : null),
      h('div', { class: 'jbs' }, jobActions(jobOf(r), { tracker, openPosting, onChange: () => {} })),
      docs || openWork ? h('div', { class: 'docrow' }, quick && st !== 'submitted' ? h('button', { class: 'jb', type: 'button', title: 'Makes this application ready: what its form asks, your details, a résumé and the letter. You read it, approve it, and send it on the employer’s page.', onclick: () => openQuick(jobOf(r)) }, '⚡ Quick apply') : null, openWork ? h('button', { class: 'jb', type: 'button', title: 'The posting beside your résumé: compare, edit and save a version for this role', onclick: () => openWork(jobOf(r)) }, '✎ Work on it') : null,
        openPrep && cur !== 'rejected' ? h('button', { class: 'jb' + (cur === 'interview' ? ' on' : ''), type: 'button', title: 'What to say, what they may probe, what to ask and what to review, with your own AI key', onclick: () => openPrep(jobOf(r)) }, '✦ Interview prep') : null,
        openCover && cur !== 'rejected' ? h('button', { class: 'jb', type: 'button', title: 'A letter for this role from your résumés and earlier letters, to change by hand and download', onclick: () => openCover(jobOf(r)) }, '✦ Cover letter') : null, docs?.pickers(r)) : null,
      st === 'submitted' || r.followUp ? followUpCtl(r) : null,
      h('details', { class: 'more', open: !!r.note || null }, h('summary', null, r.note ? 'Note and history' : 'Add a note · history'), note, history(r)));
  }

  function render() {
    ids = new Map(companies().map((c) => [c.name.toLowerCase(), c.id]));
    const L = workspace(tracker.data);
    const tabs: [key: keyof AppLists, label: string][] = [['saved', 'Saved'], ['preparing', 'Preparing'], ['submitted', 'Submitted'], ['due', 'Follow-up due']];
    let list = L[Q.tab as keyof AppLists] ?? [];
    const closed = Q.tab === 'submitted' ? list.filter((x) => currentOutcome(eventsOf(x.r)) === 'rejected').length : 0;
    if (closed && !Q.showClosed) list = list.filter((x) => currentOutcome(eventsOf(x.r)) !== 'rejected');
    const empty = {
      saved: 'Nothing saved. Use ☆ Save on any role to keep it here without applying.',
      preparing: 'Nothing in preparation. Start ⏱ Prep on a role to time your application; it shows here until you mark it applied.',
      submitted: 'No applications yet. After you apply on the company’s site, press “Mark applied” (or “Yes, I applied” when Borderless asks). Applied somewhere else? Use “+ Add an application”.',
      due: 'No follow-ups due. Set a follow-up day on a submitted application and it shows here when it comes.',
    }[Q.tab as keyof AppLists];
    const timeline = Q.tab === 'timeline';
    // Follow-ups due keep their own order: the longest due first.
    const canSort = list.length > 1 && ['saved', 'preparing', 'submitted'].includes(Q.tab);
    if (canSort) list = sorted(list, A.sort, coName);
    // The lines grow once, when you open the tab, not on every change behind it.
    const grow = timeline && !Q.drawn;
    Q.drawn = timeline;
    goals?.draw();
    if (goals && goals.el.parentElement !== el) el.prepend(goals.el);
    // It stays in place, so that a goal you are typing is not lost when the list changes. So does Quick apply, with what you type there.
    if (Q.tab === 'quick' && !quickNow) withQuick(() => {});
    const kept = Q.tab === 'quick' && quickEl.parentElement === el ? quickEl : null;
    for (const c of [...el.children]) if (c !== goals?.el && c !== kept) c.remove();
    const parts = [
      h('div', { class: 'segs apps-tabs' }, h('div', { class: 'tabl', role: 'tablist', 'aria-label': 'Applications' }, tabs.map(([k, l]) => h('button', { class: 'sg sm' + (Q.tab === k ? ' on' : '') + (k === 'due' && L.due.length ? ' due' : ''), type: 'button', role: 'tab', 'aria-selected': String(Q.tab === k),
        onclick: () => { Q.tab = k; render(); } }, l, h('span', { class: 'n' }, ` ${L[k].length}`))),
        h('button', { class: 'sg sm' + (timeline ? ' on' : ''), type: 'button', role: 'tab', 'aria-selected': String(timeline), title: 'A line for each application, from the day you applied to what came back', onclick: () => { Q.tab = 'timeline'; render(); } }, 'Timeline'),
        docs ? h('button', { class: 'sg sm' + (Q.tab === 'works' ? ' on' : ''), type: 'button', role: 'tab', 'aria-selected': String(Q.tab === 'works'), title: 'The lines of the résumés you sent, with the interviews and rejections that followed', onclick: () => { Q.tab = 'works'; render(); } }, 'What works') : null,
        quick ? h('button', { class: 'sg sm qa-tab' + (Q.tab === 'quick' ? ' on' : ''), type: 'button', role: 'tab', 'aria-selected': String(Q.tab === 'quick'), title: 'Saved roles made ready for their application forms, all at once. You read each, approve it, and send it on the employer’s page.', onclick: () => openQuick() }, '⚡ Quick apply', quickNow?.count() ? h('span', { class: 'n' }, ` ${quickNow.count()}`) : null) : null),
        h('button', { class: 'sg sm add-btn', type: 'button', title: 'Enter a job you applied to outside Borderless, so its history is here too', onclick: () => addForm() }, '+ Add an application')),
      canSort ? h('label', { class: 'apps-sort mut' }, 'Sort ', h('select', { class: 'se sm', 'aria-label': 'Sort applications', onchange: (e: Event & { target: HTMLSelectElement }) => { A.sort = e.target.value; saveA(); render(); } }, APP_SORTS.map(([k, t]) => h('option', { value: k, selected: k === (A.sort ?? 'new') }, t)))) : null,
      closed ? h('p', { class: 'mut apps-note' }, `${closed} turned down. They stay in your records. `, h('button', { class: 'lk', type: 'button', onclick: () => { Q.showClosed = !Q.showClosed; render(); } }, Q.showClosed ? 'Hide them' : 'Show them')) : null,
      kept ? null : Q.tab === 'quick' ? quickEl : Q.tab === 'works' ? recordView(tracker.data.jobs, docs!.get, Q.record, { redraw: render, openDocs: () => docs!.open() }) : timeline ? timelineView(L.submitted.map((x) => x.r), { nameOf, coOf: coName, animate: grow }) : list.length ? h('ul', { class: 'apps-list' }, list.map(row)) : h('p', { class: 'mut apps-empty' }, empty)].filter(Boolean) as Node[];
    if (kept) kept.before(...parts); else el.append(...parts);
    renderButton(L);
  }

  function renderButton(L = workspace(tracker.data)) {
    const due = L.due.length;
    button.textContent = due ? `▦ Applications · ${due} due` : '▦ Applications';
    button.classList.toggle('has', due > 0);
  }

  function open(tab?: string) {
    if (tab) Q.tab = tab;
    // Where Applications is an area of its own (#147, #149), the reminders open it there.
    if (openView?.(Q.tab)) { render(); return; }
    render();
    dialog.replaceChildren(h('div', { class: 'shead' }, h('h2', { class: 'h' }, 'Applications'), h('button', { class: 'jb', type: 'button', onclick: () => dialog.close() }, 'Close')),
      h('p', { class: 'mut snote' }, 'Kept in this browser only. Only roles you confirm count as applied; opening a posting or saving it never does. Export it in ⇅ Your data.'), el);
    if (!dialog.open) dialog.showModal();
  }
  function close() { if (dialog.open) dialog.close(); }

  // ---------- the note on return, and follow-up reminders ----------
  function show(kind: string, ...kids: (HTMLElement | null)[]) {
    banner.className = `focus-banner apps-banner ${kind}`;
    banner.replaceChildren(...kids.filter(Boolean) as HTMLElement[]);
    banner.hidden = false;
  }
  function renderBanner() {
    if (undo) {
      return show('done', h('span', null, h('strong', null, 'Marked applied: '), undo.title, '.'),
        h('button', { class: 'sg sm', type: 'button', onclick: () => { tracker.restore(undo!.key, undo!.snapshot); undo = null; renderBanner(); } }, 'Undo'),
        h('button', { class: 'sg sm', type: 'button', onclick: () => { undo = null; open('submitted'); renderBanner(); } }, 'Set a follow-up'),
        h('button', { class: 'lk dismiss', type: 'button', 'aria-label': 'Dismiss', onclick: () => { undo = null; renderBanner(); } }, '×'));
    }
    const asks = pendingAsks(tracker.data);
    if (asks.length) {
      const r = asks[0], job = { key: r.key };
      const title = `${nameOf(r)}${coName(r) ? ` at ${coName(r)}` : ''}`;
      return show('ask', h('span', null, h('strong', null, 'Did you apply? '), `You opened ${title}.`, asks.length > 1 ? ` (${asks.length - 1} more)` : ''),
        h('button', { class: 'sg sm on', type: 'button', onclick: () => { const snap = structuredClone(r); delete snap.askAt; undo = { key: r.key, snapshot: snap, title }; tracker.setApplied(job, true); renderBanner(); } }, 'Yes, I applied'),
        h('button', { class: 'sg sm', type: 'button', title: 'Keep it in Applications → Saved', onclick: () => { tracker.setSaved(job, true); tracker.setDecision(r.key, 'planning'); renderBanner(); } }, 'Planning to apply'),
        // Why not (#217): one pick, counted by category in Analytics.
        h('select', { class: 'se sm ask-no', 'aria-label': 'No, I didn’t apply: why?', title: 'Why you didn’t apply. Counted in ▤ Analytics, in this browser only.',
          onchange: (e: Event & { target: HTMLSelectElement }) => { if (e.target.value) { tracker.setDecision(r.key, e.target.value); renderBanner(); } } },
          h('option', { value: '' }, 'No, because…'),
          Object.entries(DECISIONS).filter(([k]) => k !== 'planning' && k !== 'unsure').map(([k, [label]]) => h('option', { value: k }, label.replace(/^No, /, '')))),
        h('button', { class: 'sg sm', type: 'button', title: 'Not decided: stop asking for now', onclick: () => { tracker.setDecision(r.key, 'unsure'); renderBanner(); } }, 'Not sure yet'),
        h('button', { class: 'lk dismiss', type: 'button', 'aria-label': 'Dismiss', title: 'Stop asking about this role', onclick: () => { tracker.clearAsk(r.key); renderBanner(); } }, '×'));
    }
    const due = workspace(tracker.data).due.length;
    if (due && A.remindedDay !== localDay()) {
      return show('remind', h('span', null, h('strong', null, `${due} follow-up${due === 1 ? '' : 's'} due.`), ' A short, polite note is enough.'),
        h('button', { class: 'sg sm on', type: 'button', onclick: () => open('due') }, 'Open'),
        h('button', { class: 'sg sm', type: 'button', onclick: () => { A.remindedDay = localDay(); saveA(); renderBanner(); } }, 'Later today'));
    }
    banner.hidden = true;
  }

  async function init() {
    const saved = await store.get('kv', 'applications').catch(() => null);
    if (saved && typeof saved === 'object') A = { ...A, ...saved };
    // Ask only after you have been away from the page: a link opened in a new tab hides it.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') hiddenSince = Date.now();
      else if (hiddenSince) { hiddenSince = null; renderBanner(); }
    });
    docs?.load().then(() => { if (el.isConnected) render(); });
    docs?.onChange(() => { if (dialog.open || el.isConnected) render(); });
    tracker.onChange(() => { renderButton(); if (dialog.open || el.isConnected) render(); if (!banner.hidden || undo) renderBanner(); });
    renderButton();
    renderBanner();
    setInterval(() => { if (document.visibilityState === 'visible' && banner.hidden) renderBanner(); }, 60_000);
  }

  return { el, render, button, dialog, banner, open, close, init, openQuick };
}
