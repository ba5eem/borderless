// One suggestion in the message bar when a pattern shows (#414): what was counted, one easy next step, why it is
// shown, and how to stop it. The bar is Focus's own (focus.ts), so that there is never a second voice; quiet mode
// and its other messages come first. The ticks are the real days, or roles, behind the words.

import { LIMITS, decide } from './insights.ts';
import { h } from './dom.ts';
import { dayPlus } from './applications.ts';
import type { InsightsStore } from './insights-store.ts';
import type { Pattern, Signal } from './insights.ts';
import type { Kid } from './dom.ts';
import type { Tracker } from './tracker.ts';
import type { Draft, Job, JobRecord } from './types.ts';

export interface NudgeContext {
  insights: InsightsStore;
  tracker: Tracker;
  drafts(): Promise<Record<string, Draft>>;
  /** “Did you apply?” is up: one question at a time. */
  asking(): boolean;
  /** A popup covers the page: nothing new under it. */
  covered(): boolean;
  choose(): unknown;
  stand(job: Job): unknown;
  work(job: Job): unknown;
  saved(): unknown;
  settings(): unknown;
  /** The bar should look again. */
  changed(): void;
}
const s = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const nameOf = (r: JobRecord | null) => r?.title || 'this role';
const at = (r: JobRecord | null) => `${nameOf(r)}${r?.companyName ? ` at ${r.companyName}` : ''}`;
const jobOf = (r: JobRecord): Job => ({ ...r });

/** What it says: what was counted, then an offer. Never a reason why. */
export function wordsOf(x: Signal): { head: string; ask: string; why: string; trace: string } {
  const last = 'the last 14 days, today at the end';
  switch (x.kind) {
    case 'browse': return { head: `You’ve read ${s(x.n, 'role')} today.`, ask: 'Want help picking one to start with?', trace: `${s(x.n, 'role')} read today`,
      why: `You opened ${s(x.n, 'role')} today and marked none as applied. Roles you said no to or hid are not counted.` };
    case 'revisit': return { head: `You’ve come back to ${at(x.r)} on ${s(x.n, 'day')}.`, ask: 'Want to see where you stand?', trace: `The days you opened it, in ${last}`,
      why: `Each lit tick is a day you opened it, in ${last}. However often in one day, it counts once.` };
    case 'edits': return { head: `You’ve worked on your résumé for ${nameOf(x.r)} ${x.n} times.`, ask: 'It may be closer to ready than it feels.', trace: `The days you worked on it, in ${last}`,
      why: `Each lit tick is a day you changed or scored a résumé for this role, in ${last}. Changes within half an hour count as one time.` };
    case 'stalled': return { head: `You last worked on ${at(x.r)} ${s(x.n, 'day')} ago.`, ask: 'Pick it up where you left it?', trace: `The days you worked on it, in the last ${x.trace.length} days, today at the end`,
      why: `You last worked on it ${s(x.n, 'day')} ago, and it is not marked as applied. Each lit tick is a day you worked on it.` };
  }
}
/** The row of ticks. For a day's reading, one is left open: the application still to come. */
export function traceEl(x: Pick<Signal, 'kind' | 'trace'>, label: string): HTMLElement {
  return h('span', { class: `trace t-${x.kind}`, role: 'img', 'aria-label': label, title: label }, x.trace.map((on, i) => h('i', { class: on ? 'on' : '', style: { animationDelay: `${i * 22}ms` } })), x.kind === 'browse' ? h('i', { class: 'next' }) : null);
}
/** The rule in words, for the settings and the reason. */
export const RULE: Record<Pattern, [before: string, after: string]> = {
  browse: ['I have read', 'roles in a day and applied to none'],
  revisit: ['I have come back to one role on', 'separate days'],
  edits: ['I have worked on the résumé for one role', 'times in two weeks'],
  stalled: ['I have left an application I started for', 'days'],
};

export type Nudge = ReturnType<typeof createNudge>;
export function createNudge(ctx: NudgeContext) {
  const { insights, tracker } = ctx;
  let cur: { x: Signal; sig: string; el: HTMLElement } | null = null, onScreen = false, timer: ReturnType<typeof setTimeout> | null = null, run = 0;
  const drop = () => { cur = null; onScreen = false; ctx.changed(); };
  const fail = (err: unknown) => console.warn('Suggestions:', err);

  function draw(x: Signal): HTMLElement {
    const W = wordsOf(x), first = !insights.data.shown.some((y) => y.end);
    /** Takes the suggestion up, and goes there. */
    const go = (fn: () => unknown) => () => { insights.end(x, 'acted').catch(fail); drop(); fn(); };
    const btn = (label: string, fn: () => unknown, on = false) => h('button', { class: `sg sm${on ? ' on' : ''}`, type: 'button', onclick: go(fn) }, label);
    const r = x.r, no = () => tracker.setDecision(x.key, 'decided');
    const saved = Object.values(tracker.data.jobs).filter((j) => j.savedAt && !j.appliedAt).length;
    const acts: Kid[] = x.kind === 'browse' ? [btn('Help me choose', ctx.choose, true), saved ? btn(`My saved roles · ${saved}`, ctx.saved) : null]
      : x.kind === 'revisit' ? [btn('See where you stand', () => ctx.stand(jobOf(r!)), true), btn('Work on it', () => ctx.work(jobOf(r!))), btn('Not for me', no)]
        : x.kind === 'edits' ? [btn('Compare with the posting', () => ctx.work(jobOf(r!)), true), btn('See what is left', () => ctx.stand(jobOf(r!)))]
          : [btn('Continue', () => ctx.work(jobOf(r!)), true), btn('Remind me tomorrow', () => tracker.setFollowUp(x.key, dayPlus(1))), btn('Not for me', no)];
    const off = () => { insights.turn(false).catch(fail); drop(); };
    const why = h('div', { class: 'ng-why', id: 'ng-why', hidden: true }, h('p', null, W.why),
      h('p', null, 'It only says what was counted. You may be reading, comparing or thinking, and that is part of the work.'),
      h('p', { class: 'ng-ctl' }, `Shown from ${insights.data.set[x.kind].n}${insights.data.set[x.kind].n === LIMITS[x.kind].n ? '' : ', as you set it'}. `, h('button', { class: 'lk', type: 'button', onclick: go(ctx.settings) }, 'Change what is noticed'), ' ', h('button', { class: 'lk', type: 'button', onclick: off }, 'Turn suggestions off')));
    const ask = h('button', { class: 'lk', type: 'button', 'aria-expanded': 'false', 'aria-controls': 'ng-why', onclick: () => { why.hidden = !why.hidden; ask.setAttribute('aria-expanded', String(!why.hidden)); } }, 'Why this?');
    return h('div', { class: `nudge n-${x.kind}` },
      h('div', { class: 'ng-main' }, traceEl(x, W.trace), h('p', { class: 'ng-t' }, h('strong', null, W.head), ' ', h('span', null, W.ask)),
        h('div', { class: 'ng-a' }, acts, ask, h('button', { class: 'lk', type: 'button', onclick: () => { insights.end(x, 'later').catch(fail); drop(); } }, 'Not now'))),
      first ? h('p', { class: 'ng-first' }, 'New here: Borderless can notice when a search gets stuck and offer a next step. It looks only at what you do here, and nothing leaves this browser. ', h('button', { class: 'lk', type: 'button', onclick: off }, 'Turn off')) : null, why);
  }

  /** Looks again at what there is to say. */
  async function look() {
    const n = ++run;
    const [, drafts] = await Promise.all([insights.reload(), ctx.drafts().catch(() => ({}))]);
    if (n !== run) return;
    const x = decide(tracker.data, insights.data, drafts);
    // Also when nothing is new: what was in its way may be gone.
    if (!x) { if (cur) drop(); return; }
    const sig = JSON.stringify([x.kind, x.key, x.n, x.trace, x.r?.title, x.r?.companyName]);
    if (cur?.sig === sig) { ctx.changed(); return; }
    // A number that goes up while you read it does not take the words, or an open reason, from under you.
    if (cur && onScreen && cur.x.kind === x.kind && cur.x.key === x.key) return;
    cur = { x, sig, el: draw(x) }; onScreen = false;
    ctx.changed();
  }
  const soon = () => { clearTimeout(timer!); timer = setTimeout(() => look().catch(fail), 700); };

  return {
    /** For the bar: the suggestion, or null. Counted as shown when the bar takes it. */
    el(): HTMLElement | null {
      if (!cur || !insights.data.on || ctx.asking() || (ctx.covered() && !onScreen)) return null;
      if (!onScreen) { onScreen = true; insights.shown(cur.x).catch(fail); }
      return cur.el;
    },
    init() {
      tracker.onChange(soon); insights.onChange(soon);
      setInterval(() => { if (document.visibilityState === 'visible') soon(); }, 60_000);
      soon();
    },
  };
}
