// The break itself (#413): one thing to do, as a card or over the whole screen, and the part of Focus with your
// habits. Loaded when it is first needed; what there is to do and what you did is in breaks.ts.

import { ACTIVITIES, BREAK_CATS, EVERY, MAX_OWN, nextActivity, progress } from './breaks.ts';
import { h } from './dom.ts';
import { localDay } from './tracker.ts';
import type { Activity, BreakCat, Habits } from './breaks.ts';
import type { Day } from './types.ts';

export interface BreakOptions {
  /** Why now, in a sentence. */
  why: string;
  full: boolean;
  /** One of your own, when it is the reason. */
  id?: string | null;
  /** Minutes of rest offered afterwards. */
  rest: number;
}
/** How a break ended. Closing it any other way asks again in a few minutes. */
export type BreakEnd = 'back' | 'rest' | 'skip' | 'later';
export interface BreaksContext { habits: Habits; at(): { day: Day; s: number }; searched(): Day[] }

const CHEERS = ['Good. That counts.', 'Nicely done.', 'Your future self says thanks.', 'That was time well spent.', 'Look at you, looking after yourself.'];
const clock = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
const s = (tag: string, attrs: Record<string, string | number>, ...kids: Node[]) => { const el = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v)); el.append(...kids); return el; };
const R = 54, ROUND = 2 * Math.PI * R;

export type BreaksUI = ReturnType<typeof createBreaksUI>;
export function createBreaksUI(ctx: BreaksContext) {
  const dialog = h('dialog', { class: 'brk', 'aria-labelledby': 'brk-title' });
  let timer: ReturnType<typeof setInterval> | null = null, end: ((e: BreakEnd) => void) | null = null, finished = false;
  const stop = () => { if (timer) clearInterval(timer); timer = null; };
  const finish = (e: BreakEnd) => { stop(); const f = end; end = null; if (dialog.open) dialog.close(); f?.(e); };
  // Escape: done stays done, anything else comes back later.
  dialog.addEventListener('close', () => { if (end) finish(finished ? 'back' : 'later'); });
  const btn = (text: string, onclick: () => void, on = false) => h('button', { class: `sg${on ? ' on' : ''}`, type: 'button', onclick }, text);

  function draw(a: Activity | null, o: BreakOptions) {
    stop();
    dialog.className = `brk${o.full ? ' full' : ''}${a?.breathe ? ' breathe' : ''}`;
    const body = (...kids: (HTMLElement | null)[]) => { dialog.replaceChildren(h('div', { class: 'brk-in' }, kids)); dialog.querySelector<HTMLElement>('.sg.on')?.focus({ preventScroll: true }); };
    if (!a) {
      body(h('p', { class: 'brk-why' }, o.why), h('h2', { id: 'brk-title' }, 'Time for a break'), h('p', null, 'Every idea is turned off in Focus, so this one is yours to fill.'),
        h('div', { class: 'brk-row' }, btn(`Rest ${o.rest} minutes`, () => finish('rest'), true), btn('Remind me in 5 minutes', () => finish('later')), btn('Skip', () => finish('skip'))));
      return;
    }
    ctx.habits.shown(a.id, ctx.at());
    const ring = s('circle', { class: 'brk-ring', cx: 60, cy: 60, r: R, 'stroke-dasharray': ROUND, 'stroke-dashoffset': 0 });
    const art = h('div', { class: `brk-art k-${a.cat}`, 'aria-hidden': 'true' }, s('svg', { viewBox: '0 0 120 120' }, s('circle', { class: 'brk-track', cx: 60, cy: 60, r: R }), ring), h('span', null, a.icon));
    const time = h('p', { class: 'brk-time m', role: 'timer' }, a.secs ? clock(a.secs) : ''), said = h('p', { class: 'vh', role: 'status' });
    const start = a.secs ? btn('Start', () => {
      const until = performance.now() + a.secs! * 1000;
      start!.hidden = true; dialog.classList.add('on'); done.focus({ preventScroll: true });
      timer = setInterval(() => {
        const left = Math.max(0, Math.ceil((until - performance.now()) / 1000));
        time.textContent = left ? clock(left) : 'That’s it.';
        ring.setAttribute('stroke-dashoffset', String(ROUND * (1 - left / a.secs!)));
        if (!left) { stop(); dialog.classList.remove('on'); said.textContent = 'The time is up.'; }
      }, 250);
    }, true) : null;
    const done = btn('I did it', () => {
      stop(); finished = true;
      ctx.habits.did(a.id, localDay());
      const p = progress(ctx.habits.data, a.cat, ctx.searched(), localDay());
      dialog.classList.remove('on');
      body(art, h('h2', { id: 'brk-title' }, CHEERS[Math.floor(Math.random() * CHEERS.length)]),
        h('p', { role: 'status' }, p.row > 1 ? `${BREAK_CATS[a.cat]}: ${p.row} days of searching in a row.` : 'One small thing for yourself today.'),
        h('div', { class: 'brk-row' }, btn('Back to it', () => finish('back'), true), btn(`Rest ${o.rest} more minutes`, () => finish('rest'))));
    }, !a.secs);
    const other = () => draw(nextActivity(ctx.habits.data), o);
    body(h('p', { class: 'brk-why' }, o.why), art, h('h2', { id: 'brk-title' }, a.title), h('p', { class: 'brk-text' }, a.text), a.secs ? time : null, said,
      h('div', { class: 'brk-row' }, start, done, btn('Something else', other)),
      h('div', { class: 'brk-row small' }, h('button', { class: 'lk', type: 'button', onclick: () => finish('later') }, 'Remind me in 5 minutes'), h('button', { class: 'lk', type: 'button', onclick: () => finish('skip') }, 'Skip this break'),
        h('button', { class: 'lk', type: 'button', title: 'Turn this one off. You can turn it on again in Focus.', onclick: () => { ctx.habits.setOn(a.id, false); other(); } }, 'Not for me')));
  }

  /** Shows one break. Resolves when it is over. */
  function open(o: BreakOptions): Promise<BreakEnd> {
    if (end) return Promise.resolve('later');
    if (!dialog.isConnected) document.body.append(dialog);
    finished = false;
    return new Promise((ok) => { end = ok; draw(nextActivity(ctx.habits.data, { id: o.id }), o); dialog.showModal(); dialog.querySelector<HTMLElement>('.sg.on')?.focus({ preventScroll: true }); });
  }

  /** The habits part of the Focus dialog. Every change here is saved at once. */
  function settings(): HTMLElement {
    const root = h('div', { class: 'habits' });
    const redraw = (keep = '') => {
      const H = ctx.habits.data, today = localDay(), searched = ctx.searched();
      const check = (id: string, on: boolean, text: string, set: (on: boolean) => unknown) => { const el = h('input', { type: 'checkbox', id, checked: on, onchange: () => { set(el.checked); redraw(id); } }); return h('label', { class: 'chk', for: id }, el, ` ${text}`); };
      const title = h('input', { class: 'inp', id: 'hb-title', maxlength: 120, autocomplete: 'off', placeholder: 'Call my mother, water the plants…' });
      const every = h('select', { class: 'se', id: 'hb-every', 'aria-label': 'When' }, EVERY.map((m) => h('option', { value: m }, m ? `after ${m} minutes of searching` : 'now and then, among the others')));
      const row = (c: BreakCat) => { const p = progress(H, c, searched, today); return h('tr', null, h('th', { scope: 'row' }, check(`hb-${c}`, !H.offCats.includes(c), BREAK_CATS[c], (on) => ctx.habits.setCat(c, on))), h('td', { class: 'm' }, p.times), h('td', { class: 'm' }, p.row > 1 ? p.row : '–')); };
      root.replaceChildren(h('h3', { class: 'h' }, 'What to do in a break'),
        h('p', { class: 'mut hint' }, 'Each break has one small thing to do, and not the same one each time. Turn off what is not for you. A day without a search does not end a row.'),
        h('table', { class: 'hb-t' }, h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Kind'), h('th', { scope: 'col', class: 'm' }, 'Last 30 days'), h('th', { scope: 'col', class: 'm' }, 'Days in a row'))), h('tbody', null, (Object.keys(BREAK_CATS) as BreakCat[]).map(row))),
        h('details', { open: keep.startsWith('hb-a-') }, h('summary', null, 'Choose one by one'), ACTIVITIES.map((a) => check(`hb-a-${a.id}`, !H.off.includes(a.id), `${a.icon} ${a.title}`, (on) => ctx.habits.setOn(a.id, on)))),
        h('h3', { class: 'h' }, 'Your own reminders'),
        H.mine.length ? h('ul', { class: 'hb-own' }, H.mine.map((m) => h('li', null, h('span', null, m.title, h('span', { class: 'mut' }, m.every ? ` · every ${m.every} minutes of searching` : ' · now and then')),
          H.off.includes(m.id) ? h('button', { class: 'lk', type: 'button', 'aria-label': `Turn on ${m.title}`, onclick: () => { ctx.habits.setOn(m.id, true); redraw(); } }, 'Turn on') : null,
          h('button', { class: 'lk', type: 'button', 'aria-label': `Remove ${m.title}`, onclick: () => { ctx.habits.remove(m.id); redraw('hb-title'); } }, 'Remove')))) : h('p', { class: 'mut hint' }, 'None yet.'),
        H.mine.length >= MAX_OWN ? h('p', { class: 'mut hint' }, `That is the most there can be: ${MAX_OWN}.`)
          : h('form', { class: 'row', onsubmit: (e: SubmitEvent) => { e.preventDefault(); if (!title.value.trim()) return; ctx.habits.add(title.value, Number(every.value), ctx.at()); redraw('hb-title'); } },
            h('label', { for: 'hb-title', class: 'vh' }, 'A reminder of your own'), title, every, h('button', { class: 'sg', type: 'submit' }, 'Add')));
      if (keep) root.querySelector<HTMLElement>(`#${keep}`)?.focus({ preventScroll: true });
    };
    redraw();
    return root;
  }
  return { open, settings };
}
