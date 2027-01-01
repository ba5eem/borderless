// Focus: a job-search Pomodoro, an optional daily application goal and an optional planned
// session (#91, #157). Counted from the tracker's active-time clock (only while this tab is in
// front, focused and in use, once across tabs), in this browser only. Each part is your choice:
// quiet mode turns every prompt and the encouraging footer off, and the numbers stay in the
// dialog for when you want them.
//
//   kv 'focus' { quiet, breaks, work: minutes, rest: minutes, goalOn, goal: applications a day,
//                weekGoal, monthGoal (#339, shown by goals.ts),
//                motivation, mark: { day, s } active seconds at the end of the last break,
//                breakUntil: ms, breakAt: { day, s } active seconds when it began,
//                snoozeTo: active seconds, doneDay: day the goal was hit,
//                session: { kind, minutes, day, s, paused, doneDay },
//                level: how a break asks (#413), apps: a break every so many applications, edit: and after so
//                many minutes at a résumé or letter (0 for never), appsMark: { day, n } applications by the last
//                break, skips: { day, n } breaks skipped in a row }
// What to do in a break and the habits are in breaks.ts and breaks-ui.ts.
// Saved before #157 as { on, work, rest, goal }: `on` turned both break and goal prompts on or
// off, so it becomes breaks and goalOn, and everything else is kept.

import { createHabits, ownDue } from './breaks.ts';
import { countsOf, MAX_GOAL } from './goals.ts';
import { h } from './dom.ts';
import * as store from './store.ts';
import { keep } from './keeper.ts';
import { localDay } from './tracker.ts';
import type { BreaksUI } from './breaks-ui.ts';
import type { Goals } from './goals.ts';
import type { Day } from './types.ts';
import type { Kid } from './dom.ts';
import type { Tracker } from './tracker.ts';

/** A day and the active seconds counted on it by then. */
export interface FocusMark { day: Day; s: number }
export interface FocusSession extends FocusMark { kind: string; minutes: number; paused?: number; doneDay?: Day | null }
export interface FocusData {
  quiet: boolean;
  breaks: boolean;
  work: number;
  rest: number;
  goalOn: boolean;
  goal: number;
  /** Applications a week and a month (#339); none or 0 for no goal. */
  weekGoal?: number;
  monthGoal?: number;
  motivation: boolean;
  session: FocusSession | null;
  mark?: FocusMark;
  breakUntil?: number;
  breakAt?: FocusMark | null;
  snoozeTo?: number;
  doneDay?: Day | null;
  /** How a break asks (#413): a line at the top, a card, or the whole screen. */
  level: BreakLevel;
  apps: number;
  edit: number;
  appsMark?: { day: Day; n: number };
  skips?: { day: Day; n: number };
  /** Before #157: breaks and goal in one. */
  on?: boolean;
}
export const LEVELS = { line: 'a line at the top', card: 'a card', full: 'the whole screen' } as const;
export type BreakLevel = keyof typeof LEVELS;
type Browse = Record<Day, number>;

// A first visit has no goal: research and preparation count as much as applying.
const DEFAULTS: FocusData = { quiet: false, breaks: true, work: 25, rest: 5, goalOn: false, goal: 5, motivation: true, session: null, level: 'card', apps: 5, edit: 20 };
export const SESSION_KINDS: Record<string, string> = { research: 'Research employers', prep: 'Prepare applications', apply: 'Apply' };

/** Settings as saved, brought up to date: an older `on` keeps its meaning (#157). */
export function upgradeFocus(saved: Partial<FocusData> | null | undefined): FocusData {
  if (!saved || typeof saved !== 'object') return { ...DEFAULTS };
  const F: FocusData = { ...DEFAULTS, ...saved };
  if ('on' in saved) {
    if (saved.breaks === undefined) F.breaks = saved.on !== false;
    if (saved.goalOn === undefined) F.goalOn = saved.on !== false && (saved.goal ?? 5) > 0;
    delete F.on;
  }
  if (!(F.goal > 0)) F.goalOn = false;
  if (!Object.hasOwn(LEVELS, F.level)) F.level = 'card';
  return F;
}

/** On a new local day the active-time count starts again from 0, and so does a snooze, which
 *  counts in the same seconds (#119). A break under way (breakUntil, a clock time) is kept.
 *  Returns true if it changed F. */
export function rollDay(F: Pick<FocusData, 'mark' | 'snoozeTo'>, day: Day): boolean {
  if (F.mark?.day === day) return false;
  F.mark = { day, s: 0 };
  F.snoozeTo = 0;
  return true;
}

/** Active seconds since `from` ({ day, s }), across midnight, from the browse log. */
export function activeSince(from: FocusMark | null | undefined, browse: Browse, today: Day): number {
  if (!from) return 0;
  if (from.day === today) return Math.max(0, (browse[today] ?? 0) - from.s);
  let s = Math.max(0, (browse[from.day] ?? 0) - from.s);
  for (const [d, v] of Object.entries(browse)) if (d > from.day && d <= today) s += v;
  return s;
}

/** Minutes of a planned session so far, breaks taken during it left out. */
export const sessionSeconds = (ses: FocusSession | null | undefined, browse: Browse, today: Day) => (ses ? Math.max(0, activeSince(ses, browse, today) - (ses.paused ?? 0)) : 0);

/** Searching time there is at least between two breaks, unless you set a shorter one yourself. */
export const GAP_S = 10 * 60;
export type BreakWhy = 'time' | 'apps' | 'edit' | 'own';
export interface BreakSigns { since: number; applied: number; day: Day; /** Seconds at a résumé or letter since the last break. */ editing?: number; /** One of your own reminders is due. */ own?: boolean }
/**
 * Why a break is due, or null (#413). After two breaks skipped in a row that day the next ones wait half as long
 * again, and after four twice as long: whoever skips is busy. Pure.
 */
export function breakDue(F: FocusData, { since, applied, day, editing = 0, own = false }: BreakSigns): BreakWhy | null {
  if (F.quiet || !F.breaks || since < (F.snoozeTo ?? 0)) return null;
  const skips = F.skips?.day === day ? F.skips.n : 0, wait = skips >= 4 ? 2 : skips >= 2 ? 1.5 : 1;
  if (since >= F.work * 60 * wait) return 'time';
  if (since < GAP_S * wait) return null;
  if (own) return 'own';
  if (F.apps > 0 && applied - (F.appsMark?.day === day ? F.appsMark.n : 0) >= F.apps) return 'apps';
  return F.edit > 0 && editing >= F.edit * 60 * wait ? 'edit' : null;
}

/** What the bar should say now, if anything: break, goal or session. Pure, for tests. */
export function prompt(F: FocusData, { sessionS, now = Date.now(), ...signs }: BreakSigns & { sessionS: number; now?: number }): 'goal' | 'rest' | 'back' | 'session' | 'work' | null {
  const { applied, day } = signs;
  if (F.quiet) return null;
  if (F.goalOn && F.goal > 0 && applied >= F.goal && F.doneDay !== day) return 'goal';
  if (F.breakUntil && now < F.breakUntil) return 'rest';
  if (F.breakUntil) return 'back';
  if (F.session && F.session.doneDay !== day && sessionS >= F.session.minutes * 60) return 'session';
  return breakDue(F, signs) ? 'work' : null;
}

export type Focus = ReturnType<typeof createFocus>;
export interface FocusContext {
  tracker: Tracker;
  motive?: HTMLElement | null;
  play?: (() => void) | null;
  /** Something is under way that a break must not cover: a dialog, the tour, typing. */
  busy?: () => boolean;
  /** A résumé or letter is open for work. */
  editing?: () => boolean;
  /** A suggestion for when the bar has nothing else to say (nudge.ts, #414). */
  hint?: () => HTMLElement | null;
}
export function createFocus({ tracker, motive = null, play = null, busy = () => false, editing = () => false, hint = () => null }: FocusContext) {
  let F: FocusData = { ...DEFAULTS };
  let note = '';
  const habits = createHabits();
  const at = () => ({ day: localDay(), s: activeToday() });
  let breaksUI: Promise<BreaksUI> | null = null, onScreen = false, plain = false; // plain: the card could not be loaded, so the line at the top does
  const loadUI = () => (breaksUI ??= import('./breaks-ui.ts').then((m) => m.createBreaksUI({ habits, at, searched: () => Object.keys(browse()).filter((d) => browse()[d] >= 60) })).catch((err) => { breaksUI = null; throw err; }));
  // Seconds at a résumé or letter since the last break: of the active seconds, those with one open.
  let edited = 0, seen: FocusMark | null = null;
  function countEditing() {
    const now = at();
    if (seen?.day === now.day && editing()) edited += Math.max(0, now.s - seen.s);
    seen = now;
  }
  const button = h('button', { class: 'sg sm focus-btn', type: 'button', title: 'Breaks, today’s goal and planned sessions' });
  const banner = h('div', { class: 'focus-banner', role: 'status', 'aria-live': 'polite', hidden: true });
  const dialog = h('dialog', { class: 'settings focus', 'aria-label': 'Focus' });
  button.addEventListener('click', () => { host = null; render(); dialog.showModal(); });
  /** The habits part of the dialog: kept when Save draws the rest again, so what is half typed there stays. */
  let host: HTMLElement | null = null;
  const save = () => keep('focus', () => store.put('kv', 'focus', F), { whole: true });

  const browse = () => tracker.data.browse;
  const activeToday = () => browse()[localDay()] ?? 0;
  // Only applications you confirmed count (#157): opening or saving a role does not.
  const appliedToday = () => countsOf(tracker.data.jobs).day;
  /** Active seconds since the last break ended (resets each day). */
  const sinceBreak = () => {
    if (rollDay(F, localDay())) save();
    return Math.max(0, activeToday() - F.mark!.s);
  };
  const listeners = new Set<() => void>();
  const goals = (): Goals => ({ day: F.goalOn ? F.goal : 0, week: F.weekGoal ?? 0, month: F.monthGoal ?? 0 });
  function setGoals(g: Goals) {
    F.goalOn = g.day > 0; if (g.day > 0) F.goal = g.day;
    F.weekGoal = g.week; F.monthGoal = g.month;
    // The strip where it was set says so already: no second "goal reached" above it for what is done today.
    if (F.goalOn && appliedToday() >= F.goal) F.doneDay = localDay(); else if (F.doneDay === localDay()) F.doneDay = null;
    save(); tick();
  }
  const sessionS = () => sessionSeconds(F.session, browse(), localDay());
  const mins = (s: number) => Math.floor(s / 60);
  const tile = (label: string, value: Kid) => h('div', { class: 'kpi' }, h('div', { class: 'lbl' }, label), h('div', { class: 'kv' }, value));
  const here = () => ({ day: localDay(), s: activeToday() });

  function endBreak() {
    // Time used during the break does not count toward a planned session.
    if (F.session && F.breakAt) F.session.paused = (F.session.paused ?? 0) + activeSince(F.breakAt, browse(), localDay());
    F.breakUntil = 0; F.snoozeTo = 0; F.breakAt = null;
    F.mark = here();
    F.appsMark = { day: localDay(), n: appliedToday() }; edited = 0;
    save(); tick();
  }
  function startBreak() {
    F.breakUntil = Date.now() + F.rest * 60_000;
    F.breakAt = here();
    save(); tick();
  }
  const WHY: Record<BreakWhy, () => string> = {
    time: () => `You’ve been looking for a job for ${mins(sinceBreak())} minutes.`,
    apps: () => `That’s ${appliedToday() - (F.appsMark?.day === localDay() ? F.appsMark.n : 0)} applications since your last break.`,
    edit: () => `You’ve been at your résumé or letter for ${mins(edited)} minutes.`,
    own: () => 'A reminder from yourself.',
  };
  const signs = () => { const own = ownDue(habits.data, localDay(), activeToday()); return { since: sinceBreak(), applied: appliedToday(), day: localDay(), editing: edited, own: !!own, ownId: own?.id ?? null, ownTitle: own?.title ?? '' }; };
  /** Shows something to do. `asked`: you pressed for it, so nothing has to be due. */
  async function openBreak(asked: boolean) {
    if (onScreen) return;
    onScreen = true;
    try {
      const ui = await loadUI();
      if (!asked) {
        // Another tab may have had this break already.
        const saved = await store.get('kv', 'focus').catch(() => null);
        if (saved) F = upgradeFocus(saved);
        await habits.load();
        if (busy() || !document.hasFocus() || prompt(F, { ...signs(), sessionS: sessionS() }) !== 'work') return;
      }
      const x = signs(), why = breakDue(F, x), from = here(), resting = !!F.breakUntil;
      banner.hidden = true;
      const end = await ui.open({ why: why ? WHY[why]() : 'A break, because you said so.', full: F.level === 'full', id: why === 'own' ? x.ownId : null, rest: F.rest });
      if (resting && end !== 'back') return; // the break under way goes on
      if (!why && (end === 'later' || end === 'skip')) return; // you looked, and nothing was due
      if (end === 'later') { snooze(); return; }
      const n = F.skips?.day === localDay() ? F.skips.n : 0;
      F.skips = { day: localDay(), n: end === 'skip' ? n + 1 : 0 };
      if (end === 'rest') startBreak(); // its time counts from when this opened
      F.breakAt = resting ? F.breakAt : from;
      if (end === 'rest') save(); else endBreak();
    } catch (err) {
      console.warn(err);
      plain = true;
      if (asked) startBreak();
    } finally { onScreen = false; tick(); }
  }
  function snooze() { F.snoozeTo = sinceBreak() + 5 * 60; save(); tick(); }
  function startSession(kind: string, minutes: number) { F.session = { kind, minutes, ...here(), paused: 0 }; save(); tick(); }
  function endSession() { F.session = null; save(); tick(); }

  const dismiss = (fn: () => void, label: string) => h('button', { class: 'lk dismiss', type: 'button', 'aria-label': label, title: label, onclick: fn }, '×');
  function show(kind: string, ...kids: (Node | string | null)[]) {
    banner.className = `focus-banner ${kind}`;
    banner.replaceChildren(...kids.filter(Boolean) as (Node | string)[]);
    banner.hidden = false;
  }

  function tick() {
    countEditing();
    for (const fn of listeners) fn();
    const applied = appliedToday(), d = localDay(), ss = sessionS();
    if (motive) motive.hidden = F.quiet || !F.motivation;
    const parts = [`${mins(activeToday())}m`];
    if (F.session) parts.push(`${SESSION_KINDS[F.session.kind] ?? 'Session'} ${mins(ss)}/${F.session.minutes}m`);
    else if (F.goalOn && F.goal > 0) parts.push(`${applied}/${F.goal}`);
    button.textContent = F.quiet ? '⏲ Focus' : `⏲ ${parts.join(' · ')}`;
    button.title = F.quiet ? 'Focus is quiet: no prompts. Open it to see today’s numbers.'
      : `Active job searching today: ${mins(activeToday())} min.${F.goalOn && F.goal > 0 ? ` Applied today: ${applied} of your goal of ${F.goal}.` : ` Applied today: ${applied}.`}`;
    button.classList.toggle('quiet', F.quiet);
    button.classList.toggle('done', !F.quiet && F.goalOn && F.goal > 0 && applied >= F.goal);
    if (onScreen) { banner.hidden = true; return; }
    const now = signs(), what = prompt(F, { ...now, sessionS: ss });
    if (what === 'goal') {
      const thanks = () => { F.doneDay = d; save(); tick(); };
      return show('goal', h('strong', null, `Goal reached: ${applied} application${applied === 1 ? '' : 's'} today.`), ' You’re done for the day. Close the laptop and do something good for yourself.',
        h('button', { class: 'sg sm', type: 'button', onclick: thanks }, 'Thanks'), dismiss(thanks, 'Dismiss'));
    }
    if (what === 'rest') {
      const left = Math.ceil((F.breakUntil! - Date.now()) / 60_000);
      return show('rest', h('strong', null, `Break: ${left} min left.`), ' Stand up, drink some water, look at something far away.',
        h('button', { class: 'sg sm', type: 'button', onclick: () => openBreak(true) }, 'Something to do'),
        play ? h('button', { class: 'sg sm', type: 'button', title: 'Seven small games for the break', onclick: play }, '☕ Play a game') : null,
        h('button', { class: 'sg sm', type: 'button', onclick: endBreak }, 'End break'));
    }
    if (what === 'back') {
      return show('back', h('strong', null, 'Break’s over.'), ' Back to it, one step at a time.',
        h('button', { class: 'sg sm', type: 'button', onclick: endBreak }, 'Start'), dismiss(endBreak, 'Dismiss'));
    }
    if (what === 'session') {
      const ses = F.session!;
      const finish = () => { F.session = { ...ses, doneDay: d }; endSession(); };
      return show('session', h('strong', null, `Your ${ses.minutes}-minute session is done.`), ` ${SESSION_KINDS[ses.kind] ?? 'Session'}: that’s the plan done.`,
        h('button', { class: 'sg sm on', type: 'button', onclick: finish }, 'Finish'),
        h('button', { class: 'sg sm', type: 'button', onclick: () => { F.session = { ...ses, minutes: ses.minutes + 10 }; save(); tick(); } }, '10 more minutes'), dismiss(finish, 'Finish the session'));
    }
    if (what === 'work') {
      if (F.level !== 'line' && !plain && !busy() && document.visibilityState === 'visible' && document.hasFocus()) { openBreak(false); return; }
      return show('work', h('strong', null, WHY[breakDue(F, now)!]()), breakDue(F, now) === 'own' ? ` ${now.ownTitle}` : ' Time for a short break.',
        h('button', { class: 'sg sm on', type: 'button', onclick: () => openBreak(true) }, 'Take a break'),
        h('button', { class: 'sg sm', type: 'button', onclick: snooze }, '5 more minutes'), dismiss(snooze, 'Remind me in 5 minutes'));
    }
    const tip = F.quiet ? null : hint();
    // Left as it is while it stays: you may be reading it, or be on one of its buttons.
    if (tip) { if (banner.hidden || banner.firstChild !== tip) show('hint', tip); return; }
    banner.hidden = true;
  }

  function render() {
    const num = (id: string, v: number, min: number, max: number) => h('input', { id, class: 'inp n', type: 'number', min: String(min), max: String(max), value: String(v), style: { width: '5em' } });
    const chk = (id: string, on: boolean) => h('input', { id, type: 'checkbox', checked: on });
    const quiet = chk('f-quiet', F.quiet), breaks = chk('f-breaks', F.breaks), goalOn = chk('f-goalon', F.goalOn), motiv = chk('f-motive', F.motivation);
    const work = num('f-work', F.work, 5, 120), rest = num('f-rest', F.rest, 1, 60), goal = num('f-goal', F.goal, 1, 100);
    const kind = h('select', { id: 'f-kind', class: 'se', 'aria-label': 'Kind of session' }, Object.entries(SESSION_KINDS).map(([k, l]) => h('option', { value: k, selected: F.session?.kind === k }, l)));
    const level = h('select', { id: 'f-level', class: 'se' }, Object.entries(LEVELS).map(([k, l]) => h('option', { value: k, selected: F.level === k }, l)));
    const perApps = num('f-apps', F.apps, 0, 50), perEdit = num('f-edit', F.edit, 0, 120);
    const len = num('f-len', F.session?.minutes ?? 45, 10, 240);
    const week = num('f-week', F.weekGoal ?? 0, 0, MAX_GOAL.week), month = num('f-month', F.monthGoal ?? 0, 0, MAX_GOAL.month);
    const clamp = (el: HTMLInputElement, lo: number, hi: number, dflt: number) => { const n = Math.round(Number(el.value)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt; };
    const apply = () => {
      F.quiet = quiet.checked; F.breaks = breaks.checked; F.goalOn = goalOn.checked; F.motivation = motiv.checked;
      F.level = level.value as BreakLevel; F.apps = clamp(perApps, 0, 50, 5); F.edit = clamp(perEdit, 0, 120, 20); plain = false;
      F.work = clamp(work, 5, 120, 25); F.rest = clamp(rest, 1, 60, 5); F.goal = clamp(goal, 1, 100, 5); F.weekGoal = clamp(week, 0, MAX_GOAL.week, 0); F.monthGoal = clamp(month, 0, MAX_GOAL.month, 0);
      if (F.doneDay === localDay() && appliedToday() < F.goal) F.doneDay = null;
      save(); note = 'Saved.'; render(); tick();
    };
    const s = sinceBreak(), ss = sessionS();
    dialog.replaceChildren(
      h('div', { class: 'shead' }, h('h2', { class: 'h' }, '⏲ Focus'), h('button', { class: 'jb', type: 'button', onclick: () => dialog.close() }, 'Close')),
      h('section', null,
        h('div', { class: 'kpis', style: { padding: '0 0 8px' } },
          tile('Searching today', `${mins(activeToday())} min`), tile('Since your last break', `${mins(s)} min`),
          tile('Applied today', F.goalOn ? `${appliedToday()} / ${F.goal}` : String(appliedToday())),
          F.session ? tile(SESSION_KINDS[F.session.kind] ?? 'Session', `${mins(ss)} / ${F.session.minutes} min`) : null),
        h('p', { class: 'mut hint' }, 'Time counts only while this tab is in front, focused and in use, and once however many tabs are open. Applied counts only roles you confirmed. Everything stays in this browser.')),
      h('section', null,
        h('label', { class: 'chk', for: 'f-quiet' }, quiet, ' Quiet mode: no prompts, no suggestions and no encouraging lines. Your numbers stay here.'),
        h('fieldset', null, h('legend', null, 'Breaks'),
          h('label', { class: 'chk', for: 'f-breaks' }, breaks, ' Remind me to take breaks'),
          h('div', { class: 'row' }, h('label', { for: 'f-work' }, 'Break after '), work, h('label', { for: 'f-rest' }, ' minutes of searching, for '), rest, h('span', null, ' minutes')),
          h('div', { class: 'row' }, h('label', { for: 'f-apps' }, 'Also after '), perApps, h('label', { for: 'f-edit' }, ' applications, and after '), perEdit, h('span', null, ' minutes at a résumé or letter.'), h('span', { class: 'mut' }, ' 0 for never.')),
          h('div', { class: 'row' }, h('label', { for: 'f-level' }, 'Ask me with '), level),
          h('p', { class: 'mut hint' }, 'A break never covers a dialog, the tour or what you are typing: it waits. Skip a few in a row and they come less often that day.')),
        h('fieldset', null, h('legend', null, 'Goals'),
          h('label', { class: 'chk', for: 'f-goalon' }, goalOn, ' Set a goal for applications a day'),
          h('div', { class: 'row' }, h('label', { for: 'f-goal' }, 'Apply to '), goal, h('span', null, ' jobs a day. With the goal off, nothing is celebrated or counted against you.')),
          h('div', { class: 'row' }, h('label', { for: 'f-week' }, 'A week '), week, h('label', { for: 'f-month' }, ' and a month '), month, h('span', { class: 'mut' }, ' 0 for no goal. Your progress is at the top of Applications.'))),
        h('fieldset', null, h('legend', null, 'Encouragement'),
          h('label', { class: 'chk', for: 'f-motive' }, motiv, ' Show a short encouraging line at the bottom of the page')),
        h('div', { class: 'row' }, h('button', { class: 'sg on', type: 'button', onclick: apply }, 'Save'),
          h('button', { class: 'sg', type: 'button', onclick: () => { dialog.close(); openBreak(true); } }, 'Take a break now'),
          h('button', { class: 'sg', type: 'button', onclick: () => { endBreak(); render(); } }, 'Restart the timer')),
        note ? h('p', { class: 'mut' }, note) : null),
      h('section', null,
        h('h3', { class: 'h' }, 'Plan a session'),
        h('p', { class: 'mut hint' }, 'A block of time for one kind of work, with no number of applications to hit. You’re told when it’s done (not in quiet mode).'),
        F.session ? h('div', { class: 'row' }, h('span', null, `${SESSION_KINDS[F.session.kind] ?? 'Session'}: ${mins(ss)} of ${F.session.minutes} minutes.`),
          h('button', { class: 'sg', type: 'button', onclick: () => { endSession(); render(); } }, 'End session'))
          : h('div', { class: 'row' }, kind, h('label', { for: 'f-len' }, ' for '), len, h('span', null, ' minutes'),
            h('button', { class: 'sg on', type: 'button', onclick: () => { startSession(kind.value, clamp(len, 10, 240, 45)); render(); } }, 'Start'))));
    note = '';
    if (host) { dialog.append(host); return; }
    const el = host = h('section');
    dialog.append(el);
    Promise.all([loadUI(), habits.load()]).then(([ui]) => el.replaceChildren(ui.settings()), () => el.replaceChildren(h('p', { class: 'mut' }, 'The habits could not be loaded. Open Focus again to try once more.')));
  }

  async function init() {
    const saved = await store.get('kv', 'focus').catch(() => null);
    F = upgradeFocus(saved);
    await habits.load();
    tick();
    setInterval(tick, 15_000);
    tracker.onChange(tick);
  }

  return { button, banner, dialog, init, goals, setGoals, quiet: () => F.quiet, look: tick, onChange: (fn: () => void) => { listeners.add(fn); } };
}
