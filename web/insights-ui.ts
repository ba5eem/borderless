// "How you work", in Career (#414): the hours you search, how far roles get, and where they stop, each once there is
// enough to say it; and what Borderless notices to offer a next step, with every switch and number in plain
// sentences. Counted from your own activity here, in this browser. The rules are in insights.ts.

import { BLOCKS, BLOCK_H, LIMITS, PATTERNS, workStyle } from './insights.ts';
import { h, num } from './dom.ts';
import { RULE } from './nudge.ts';
import { itemAt } from './sure.ts';
import { durText } from './tracker.ts';
import type { InsightsStore } from './insights-store.ts';
import type { Stop, WorkStyle } from './insights.ts';
import type { Kid } from './dom.ts';
import type { Tracker } from './tracker.ts';
import type { Draft } from './types.ts';

export interface InsightsPartContext { insights: InsightsStore; tracker: Tracker; drafts(): Promise<Record<string, Draft>>; choose(): unknown; redraw(): void }
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const s = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
const hour = (n: number) => `${String(n % 24).padStart(2, '0')}:00`;
const span = (b: number) => `${hour(b * BLOCK_H)} to ${hour((b + 1) * BLOCK_H)}`;
const long = (ms: number) => (ms < 48 * 3600e3 ? durText(ms) : `${Math.round(ms / 86400e3)} days`);
const STOP: Record<Stop, string> = { start: 'before a résumé was ready', resume: 'with the résumé ready, before the employer’s form', site: 'after you opened the employer’s page' };

/** The week as a grid: when you search, and when applications went out. */
function rhythm(x: WorkStyle['rhythm']): Kid {
  const sent = x.sent.flat().reduce((a, b) => a + b, 0);
  return h('div', { class: 'hw-week' }, h('h4', null, 'Your week'),
    h('p', null, x.best ? [`Most of your time here is on `, h('strong', null, `${DAYS[x.best.day]}s`), ` and, over the week, from `, h('strong', null, span(x.best.block)), '. A good time to keep for the harder applications.'] : x.seconds ? `Used on ${s(x.days, 'day')} so far. From five days and two hours on, it says when you search most.` : 'It fills in as you use Borderless.'),
    h('table', null, h('caption', { class: 'vh' }, 'Time on Borderless by weekday and hour, over the last four months'),
      h('thead', null, h('tr', null, h('td'), Array.from({ length: BLOCKS }, (_, b) => h('th', { scope: 'col' }, h('span', { class: 'vh' }, span(b)), h('span', { 'aria-hidden': 'true' }, b % 3 ? '' : hour(b * BLOCK_H).slice(0, 2)))))),
      h('tbody', null, x.cells.map((row, d) => { const day = itemAt(DAYS, d); return h('tr', null, h('th', { scope: 'row' }, h('span', { 'aria-hidden': 'true' }, day.slice(0, 2)), h('span', { class: 'vh' }, day)), row.map((v, b) => {
        const n = x.sent[d]?.[b] ?? 0, text = `${day}, ${span(b)}: ${v ? durText(v * 1000) : 'no time'} here${n ? `, ${s(n, 'application')} sent` : ''}`, level = v ? Math.max(1, Math.ceil(v / x.max * 5)) : 0;
        return h('td', { class: `l${level}${n ? ' sent' : ''}`, title: text }, h('span', { class: 'vh' }, `${v ? durText(v * 1000) : '0'}${n ? `, ${s(n, 'application')} sent` : ''}`));
      })); }))),
    h('p', { class: 'hw-key mut' }, 'Less ', [0, 1, 2, 3, 4, 5].map((l) => h('i', { class: `l${l}` })), ' more time', sent ? [h('i', { class: 'l2 sent' }), ' an application went out'] : null));
}
/** How far the roles you found here got. */
function path(x: WorkStyle): Kid {
  const P = x.path, rows: [string, number][] = [['Read', P.read], ['Saved or started', P.picked], ['Applied', P.applied], ['Heard back', P.answered]];
  return h('div', { class: 'hw-path' }, h('h4', null, 'How far roles get'),
    h('p', null, P.read ? 'Of the roles you opened here. Most should drop out along the way: saying no is part of choosing.' : 'It starts with the first role you open.'),
    P.read ? h('ul', null, rows.map(([label, n], i) => h('li', null, h('span', null, label), h('span', { class: 'hw-bar' }, h('i', { class: `p${i}`, style: { width: `${n / P.read * 100}%` } })), h('span', { class: 'm' }, num(n))))) : null);
}
function facts(x: WorkStyle): Kid {
  const b = (t: string) => h('strong', null, t);
  const rows: [label: string, text: Kid, need: string][] = [
    ['From finding to applying', x.toApply && [b(long(x.toApply.ms)), `, for the middle one of ${s(x.toApply.n, 'application')}.`], 'how long you take to apply (from three applications to roles you opened here)'],
    ['Finishing what you start', x.finish && [b(`${x.finish.done} of ${x.finish.of}`), ' applications you started were sent. What you began in the last two weeks is not counted.'], 'how many you finish (from four you started)'],
    ['Where they stop', x.stops.length > 0 && [x.stops.map((t, i) => [i ? ', ' : '', b(num(t.n)), ` ${STOP[t.at]}`]), '. It does not say why.'], 'where they stop (from three that did)'],
    ['Time on a résumé', x.sessions && [b(s(x.sessions.n, 'session')), ` before it is sent, for the middle one of ${s(x.sessions.of, 'application')}.`], 'time on a résumé (from three you worked on here and sent)'],
    ['What you go for', x.kind && [b(x.kind.label), `: ${x.kind.n} of ${s(x.kind.of, 'application')}. Help me choose takes it into account.`], 'the kind of job you go for (from three applications)']];
  const missing = rows.filter(([, text]) => !text).map(([, , need]) => need);
  return h('dl', { class: 'hw-facts' }, rows.filter(([, text]) => text).map(([label, text]) => h('div', null, h('dt', null, label), h('dd', null, text))),
    missing.length ? h('div', null, h('dt', null, 'Not enough yet'), h('dd', { class: 'mut' }, `To say ${missing.join(', ')}.`)) : null);
}

export function createInsightsPart(ctx: InsightsPartContext) {
  const { insights } = ctx;
  let drafts: Record<string, Draft> = {}, sure = false;
  const load = () => Promise.all([insights.load(), ctx.drafts().then((d) => { drafts = d; }, () => {})]);
  const keep = (p: Promise<unknown>) => p.catch((err) => console.warn('Suggestions:', err));

  function notices(): Kid {
    const H = insights.data, changed = PATTERNS.some((k) => !H.set[k].on || H.set[k].n !== LIMITS[k].n);
    return h('div', { class: 'hw-set' }, h('h4', null, 'When Borderless speaks up'),
      h('p', null, 'It offers a next step, at most twice a day, in the bar at the top. Quiet mode in ⏲ Focus silences it too.'),
      h('ul', null, (['browse', 'revisit', 'edits', 'stalled'] as const).map((k) => {
        const S = H.set[k], [before, after] = RULE[k], rest = H.rest[k]?.until;
        return h('li', { class: S.on ? '' : 'off' }, h('input', { type: 'checkbox', id: `hw-${k}`, checked: S.on, 'aria-label': `${before} ${S.n} ${after}`, onchange: (e: Event & { target: HTMLInputElement }) => keep(insights.set(k, { on: e.target.checked })) }),
          h('div', null, h('p', null, h('label', { for: `hw-${k}` }, before), ' ', h('input', { class: 'inp n', type: 'number', id: `hw-n-${k}`, min: String(LIMITS[k].min), max: String(LIMITS[k].max), value: String(S.n), disabled: !S.on, 'aria-label': `${before} … ${after}`, onchange: (e: Event & { target: HTMLInputElement }) => keep(insights.set(k, { n: Number(e.target.value) })) }), ` ${after}`),
            S.on && rest && Date.parse(rest) > Date.now() ? h('p', { class: 'mut' }, `Resting until ${new Date(rest).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}, as you said “Not now” twice. `, h('button', { class: 'lk', type: 'button', onclick: () => keep(insights.set(k, {})) }, 'Start again now')) : null));
      })),
      changed ? h('button', { class: 'lk', type: 'button', onclick: () => keep(insights.defaults()) }, 'Back to the usual numbers') : null);
  }
  function kept(): Kid {
    const H = insights.data, n = H.work.length, m = H.shown.length;
    return h('div', { class: 'hw-kept' }, h('h4', null, 'What is kept for this'),
      h('p', null, `When you worked on a résumé (${s(n, 'time')} so far) and which suggestions were shown (${num(m)}), for four months. The rest is counted each time from your own applications and the roles you opened. Never your mouse, other tabs or other apps. It stays in this browser and goes in your backup file.`),
      h('div', { class: 'row' }, sure ? [h('button', { class: 'sg', type: 'button', id: 'hw-yes', onclick: () => { sure = false; keep(insights.forget()); } }, 'Yes, delete it'), h('button', { class: 'sg', type: 'button', id: 'hw-del', onclick: () => { sure = false; ctx.redraw(); } }, 'Keep it')] : n || m ? h('button', { class: 'sg', type: 'button', id: 'hw-del', onclick: () => { sure = true; ctx.redraw(); } }, 'Delete what was noticed') : null,
        h('button', { class: 'sg', type: 'button', id: 'hw-turn', onclick: () => keep(insights.turn(false)) }, 'Turn all of this off')));
  }
  function view(): HTMLElement {
    const H = insights.data, title = h('h3', null, 'How you work');
    if (!H.on) return h('section', { class: 'hw', id: 'cp-insights' }, title, h('p', null, 'Turned off. Nothing is noticed, suggested or written down here.'), h('button', { class: 'sg on', type: 'button', id: 'hw-turn', onclick: () => keep(insights.turn(true)) }, 'Turn it on'));
    const x = workStyle(ctx.tracker.data, H, drafts);
    return h('section', { class: 'hw', id: 'cp-insights' }, h('div', { class: 'hw-head' }, h('div', null, title, h('p', { class: 'mut' }, 'Counted from what you do here. There is no right way to search; this is yours.')), h('button', { class: 'sg on', type: 'button', onclick: () => ctx.choose() }, 'Help me choose a role')),
      h('div', { class: 'hw-two' }, rhythm(x.rhythm), path(x)), facts(x), h('div', { class: 'hw-two hw-ctl', id: 'hw-ctl' }, notices(), kept()));
  }
  return { load, view };
}
