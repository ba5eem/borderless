// Focus: a job-search Pomodoro and a daily application goal (#91). Counted from the tracker's
// active-time clock (only while this tab is visible, focused and in use), in this browser only.
//
//   kv 'focus' { work: minutes, rest: minutes, goal: applications a day, on: boolean,
//                mark: { day, s }  active seconds at the end of the last break,
//                breakUntil: ms, snoozeTo: active seconds, doneDay: day the goal was hit }

import { h } from './dom.js';
import * as store from './store.js';
import { localDay } from './tracker.js';

const DEFAULTS = { on: true, work: 25, rest: 5, goal: 5 };

/** On a new local day the active-time count starts again from 0, and so does a snooze, which
 *  counts in the same seconds (#119). A break under way (breakUntil, a clock time) is kept.
 *  Returns true if it changed F. */
export function rollDay(F, day) {
  if (F.mark?.day === day) return false;
  F.mark = { day, s: 0 };
  F.snoozeTo = 0;
  return true;
}

export function createFocus({ tracker }) {
  let F = { ...DEFAULTS };
  let note = '';
  const button = h('button', { class: 'sg sm focus-btn', type: 'button', title: 'Pomodoro and today’s goal' });
  const banner = h('div', { class: 'focus-banner', role: 'status', 'aria-live': 'polite', hidden: true });
  const dialog = h('dialog', { class: 'settings focus', 'aria-label': 'Focus' });
  button.addEventListener('click', () => { render(); dialog.showModal(); });
  const save = () => store.put('kv', 'focus', F).catch(() => {});

  const activeToday = () => tracker.data.browse[localDay()] ?? 0;
  const appliedToday = () => Object.values(tracker.data.jobs).filter((r) => r.appliedAt && r.appliedAt !== 'unknown' && localDay(r.appliedAt) === localDay()).length;
  /** Active seconds since the last break ended (resets each day). */
  const sinceBreak = () => {
    if (rollDay(F, localDay())) save();
    return Math.max(0, activeToday() - F.mark.s);
  };
  const mins = (s) => Math.floor(s / 60);
  const tile = (label, value) => h('div', { class: 'kpi' }, h('div', { class: 'lbl' }, label), h('div', { class: 'kv' }, value));

  function endBreak() {
    F.breakUntil = 0; F.snoozeTo = 0;
    F.mark = { day: localDay(), s: activeToday() };
    save(); tick();
  }
  function startBreak() {
    F.breakUntil = Date.now() + F.rest * 60_000;
    save(); tick();
  }
  function snooze() { F.snoozeTo = sinceBreak() + 5 * 60; save(); tick(); }

  function show(kind, ...kids) {
    banner.className = `focus-banner ${kind}`;
    banner.replaceChildren(...kids);
    banner.hidden = false;
  }

  function tick() {
    const s = sinceBreak(), applied = appliedToday(), d = localDay();
    button.textContent = `⏲ ${mins(activeToday())}m · ${applied}/${F.goal}`;
    button.title = `Active job searching today: ${mins(activeToday())} min. Applied today: ${applied} of your goal of ${F.goal}.`;
    button.classList.toggle('done', applied >= F.goal && F.goal > 0);
    if (!F.on) { banner.hidden = true; return; }
    if (F.goal > 0 && applied >= F.goal && F.doneDay !== d) {
      return show('goal', h('strong', null, `Goal reached: ${applied} application${applied === 1 ? '' : 's'} today.`), ' You’re done for the day. Close the laptop and do something good for yourself.',
        h('button', { class: 'sg sm', type: 'button', onclick: () => { F.doneDay = d; save(); tick(); } }, 'Thanks'));
    }
    if (F.breakUntil && Date.now() < F.breakUntil) {
      const left = Math.ceil((F.breakUntil - Date.now()) / 60_000);
      return show('rest', h('strong', null, `Break: ${left} min left.`), ' Stand up, drink some water, look at something far away.',
        h('button', { class: 'sg sm', type: 'button', onclick: endBreak }, 'End break'));
    }
    if (F.breakUntil) {
      return show('back', h('strong', null, 'Break’s over.'), ' Back to it, one application at a time.',
        h('button', { class: 'sg sm', type: 'button', onclick: endBreak }, 'Start'));
    }
    if (s >= F.work * 60 && s >= (F.snoozeTo ?? 0)) {
      return show('work', h('strong', null, `You’ve been looking for a job for ${mins(s)} minutes.`), ` Take a ${F.rest}-minute break.`,
        h('button', { class: 'sg sm on', type: 'button', onclick: startBreak }, 'Take a break'),
        h('button', { class: 'sg sm', type: 'button', onclick: snooze }, '5 more minutes'));
    }
    banner.hidden = true;
  }

  function render() {
    const num = (id, v, min, max) => h('input', { id, class: 'inp n', type: 'number', min: String(min), max: String(max), value: String(v), style: { width: '5em' } });
    const on = h('input', { id: 'f-on', type: 'checkbox', checked: F.on });
    const work = num('f-work', F.work, 5, 120), rest = num('f-rest', F.rest, 1, 60), goal = num('f-goal', F.goal, 0, 100);
    const apply = () => {
      const clamp = (el, lo, hi, dflt) => { const n = Math.round(Number(el.value)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt; };
      F.on = on.checked; F.work = clamp(work, 5, 120, 25); F.rest = clamp(rest, 1, 60, 5); F.goal = clamp(goal, 0, 100, 5);
      if (F.doneDay === localDay() && appliedToday() < F.goal) F.doneDay = null;
      save(); note = 'Saved.'; render(); tick();
    };
    const s = sinceBreak();
    dialog.replaceChildren(
      h('div', { class: 'shead' }, h('h2', { class: 'h' }, '⏲ Focus'), h('button', { class: 'jb', type: 'button', onclick: () => dialog.close() }, 'Close')),
      h('section', null,
        h('div', { class: 'kpis', style: { padding: '0 0 8px' } },
          tile('Searching today', `${mins(activeToday())} min`), tile('Since your last break', `${mins(s)} min`), tile('Applied today', `${appliedToday()} / ${F.goal}`)),
        h('p', { class: 'mut hint' }, 'Time counts only while this tab is open, focused and in use. Everything stays in this browser.')),
      h('section', null,
        h('label', { class: 'chk', for: 'f-on' }, on, ' Remind me to take breaks and tell me when I hit my goal'),
        h('div', { class: 'row' }, h('label', { for: 'f-work' }, 'Break after '), work, h('span', null, ' minutes of searching, for '), rest, h('span', null, ' minutes')),
        h('div', { class: 'row' }, h('label', { for: 'f-goal' }, 'Today’s goal: apply to '), goal, h('span', null, ' jobs (0 = no goal)')),
        h('div', { class: 'row' }, h('button', { class: 'sg on', type: 'button', onclick: apply }, 'Save'),
          h('button', { class: 'sg', type: 'button', onclick: () => { dialog.close(); startBreak(); } }, 'Take a break now'),
          h('button', { class: 'sg', type: 'button', onclick: () => { endBreak(); render(); } }, 'Restart the timer')),
        note ? h('p', { class: 'mut' }, note) : null));
    note = '';
  }

  async function init() {
    const saved = await store.get('kv', 'focus').catch(() => null);
    if (saved && typeof saved === 'object') F = { ...DEFAULTS, ...saved };
    tick();
    setInterval(tick, 15_000);
    tracker.onChange(tick);
  }

  return { button, banner, dialog, init };
}
