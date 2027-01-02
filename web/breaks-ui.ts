// The break itself (#413, #516): the whole screen, one thing to do each minute, until its time is up, and the part of
// Focus with your habits. Loaded when it is first needed; what there is to do and what you did is in breaks.ts.

import { ACTIVITIES, BREAK_CATS, EVERY, MAX_OWN, progress } from './breaks.ts';
import { h, mountDialog } from './dom.ts';
import { localDay } from './tracker.ts';
import { itemAt } from './sure.ts';
import type { Activity, BreakCat, Habits } from './breaks.ts';
import type { Day } from './types.ts';

export interface BreakOptions {
  /** Why now, in a sentence. */
  why: string;
  /** What each minute is for; empty when every idea is turned off. */
  plan: Activity[];
  minutes: number;
  /** When it ends, as Date.now() has it: sooner than its minutes after a reload. */
  until: number;
}
export interface BreaksContext { habits: Habits; at(): { day: Day; s: number }; searched(): Day[] }

const CHEERS = ['Good. That counts.', 'Nicely done.', 'Your future self says thanks.', 'That was time well spent.', 'Look at you, looking after yourself.'];
const clock = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
const s = (tag: string, attrs: Record<string, string | number>, ...kids: Node[]) => { const el = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v)); el.append(...kids); return el; };
const R = 54, ROUND = 2 * Math.PI * R;

const REST: Activity = { id: '', cat: 'mine', icon: '☕', title: 'Rest', text: 'Every idea is turned off in Focus, so this time is yours to fill. Away from the screen, if you can.' };

export type BreaksUI = ReturnType<typeof createBreaksUI>;
export function createBreaksUI(ctx: BreaksContext) {
  const dialog = h('dialog', { class: 'brk', 'aria-labelledby': 'brk-title', tabindex: '-1', closedby: 'none' });
  let over: (() => void) | null = null, done = false;
  // It ends when its time is up, not before (#516). A browser may close a dialog at the second Escape whatever the page says: then it opens again.
  dialog.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !done) e.preventDefault(); });
  dialog.addEventListener('cancel', (e) => { if (!done) e.preventDefault(); });
  dialog.addEventListener('close', () => { if (!over) return; if (done) { const f = over; over = null; f(); } else show(); });
  const show = () => { dialog.showModal(); dialog.focus({ preventScroll: true }); };

  /** Shows the break and counts it down. Resolves when its time is up and you go back. */
  function open(o: BreakOptions): Promise<void> {
    if (over) return Promise.resolve();
    mountDialog(dialog);
    done = false;
    const total = o.minutes * 60_000, plan = o.plan.length ? o.plan : [REST];
    // By two clocks, whichever is sooner: setting the computer's time back must not lock you out for hours, and the
    // other one may stand still while the computer sleeps.
    const until = performance.now() + Math.min(total, Math.max(0, o.until - Date.now()));
    const leftNow = () => Math.max(0, Math.min(until - performance.now(), o.until - Date.now()));
    const ring = s('circle', { class: 'brk-ring', cx: 60, cy: 60, r: R, 'stroke-dasharray': ROUND, 'stroke-dashoffset': 0 }), icon = h('span');
    const art = h('div', { 'aria-hidden': 'true' }, s('svg', { viewBox: '0 0 120 120' }, s('circle', { class: 'brk-track', cx: 60, cy: 60, r: R }), ring), icon);
    const title = h('h2', { id: 'brk-title' }), text = h('p', { class: 'brk-text' }), time = h('p', { class: 'brk-time m', role: 'timer' }), next = h('p', { class: 'brk-why' });
    const which = h('p', { class: 'brk-step' });
    let at = -1;
    const stepOf = (left: number) => Math.min(o.minutes - 1, Math.floor((total - left) / 60_000));
    const end = () => {
      clearInterval(timer);
      done = true;
      dialog.classList.remove('breathe', 'on');
      const last = plan.at(-1), p = last?.id ? progress(ctx.habits.data, null, ctx.searched(), localDay()) : null;
      const back = h('button', { class: 'sg on', type: 'button', onclick: () => dialog.close() }, 'Back to it');
      dialog.replaceChildren(h('div', { class: 'brk-in' }, h('h2', { id: 'brk-title' }, CHEERS[Math.floor(Math.random() * CHEERS.length)]),
        h('p', { role: 'status' }, 'Your break is over.', p && p.row > 1 ? ` Breaks on ${p.row} days of searching in a row.` : ''), h('div', { class: 'brk-row' }, back)));
      back.focus({ preventScroll: true });
    };
    const look = () => {
      const left = leftNow(), i = stepOf(left);
      // A minute counts once it is over and was on the screen from its start, or nearly.
      if (at >= 0 && (i !== at || !left)) { const was = plan[at % plan.length]; if (was?.id && whole) void ctx.habits.did(was.id, localDay()); }
      if (!left) { end(); return; }
      if (i !== at) {
        whole = at >= 0 ? i === at + 1 : total - left - i * 60_000 < 5_000;
        at = i;
        const a = itemAt(plan, i % plan.length), then = plan.length > 1 && i + 1 < o.minutes ? plan[(i + 1) % plan.length] : null;
        if (a.id) void ctx.habits.shown(a.id, ctx.at());
        dialog.className = `brk full on${a.breathe ? ' breathe' : ''}`; art.className = `brk-art k-${a.cat}`;
        icon.textContent = a.icon; title.textContent = a.title; text.textContent = a.text;
        which.textContent = `Minute ${i + 1} of ${o.minutes}`; next.textContent = then ? `Next: ${then.title}` : '';
      }
      time.textContent = clock(Math.ceil(left / 1000));
      ring.setAttribute('stroke-dashoffset', String(ROUND * (1 - left / total)));
    };
    let whole = false;
    dialog.replaceChildren(h('div', { class: 'brk-in' }, h('p', { class: 'brk-why' }, o.why), art, h('div', { class: 'brk-do', role: 'status' }, which, title, text), time, next));
    const timer = setInterval(look, 250);
    look();
    return new Promise((ok) => { over = ok; show(); if (done) dialog.querySelector('button')?.focus(); });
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
        h('p', { class: 'mut hint' }, 'A break starts with a minute of breathing and a stretch, then has another small thing each minute. Turn off what is not for you. A day without a search does not end a row.'),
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
