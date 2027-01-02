// The guided tour: a spotlight that walks through the app on the real data. It starts from
// ? Help or /?tour and can be replayed any number of times; a first visit gets the short setup
// instead (setup.ts, #148). Some steps ask you to try the thing; the spotlit area stays
// clickable for those, and a step only says it worked once the saved state shows it did. Esc
// leaves it, and focus goes back where it was. Whether you have seen it is kept in this
// browser's IndexedDB, like everything else personal.

import { h } from './dom.ts';
import type { Kid } from './dom.ts';
import { modes } from './modes.ts';
import * as store from './store.ts';
import type { AppState, Company } from './types.ts';

/** What the tour needs of the app (desktop.ts). */
export interface TourContext {
  S: AppState;
  set: (patch: Partial<AppState>) => void;
  select: (id: string) => void;
  companies: () => Company[];
  isWatched?: (id: string) => boolean;
  onEnd?: () => void;
}
type Target = Element | null | (Element | null)[];
/** Something to try, when `match` says what to click; otherwise a note. `check` says whether it worked. */
interface Task { text: string; match?: string; check?: (ctx: TourContext) => boolean; doneText?: string; failText?: string }
interface Step {
  title: string;
  nextLabel?: string;
  /** A step is skipped while its part of the page is missing. */
  need?: () => boolean;
  before?: (ctx: TourContext) => void;
  target?: (ctx: TourContext) => Target;
  task?: Task | ((ctx: TourContext) => Task);
  body: (ctx: TourContext) => (HTMLElement | string)[];
  block?: ScrollLogicalPosition;
  pad?: number;
}
/** The edges of what the spotlight shows. */
interface Edges { top: number; left: number; bottom: number; right: number }
type Timer = ReturnType<typeof setTimeout>;
export type Tour = ReturnType<typeof createTour>;

const SEEN_KEY = 'tourSeen';
const GAP = 12;
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (sel: string) => document.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)];

/** Rect around one element or several, clipped to the viewport; null if nothing is visible. */
function rectOf(t: Target): Edges | null {
  const els = (Array.isArray(t) ? t : [t]).filter(Boolean) as Element[];
  if (!els.length) return null;
  let top = Infinity, left = Infinity, bottom = -Infinity, right = -Infinity;
  for (const el of els) {
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) continue;
    top = Math.min(top, r.top); left = Math.min(left, r.left); bottom = Math.max(bottom, r.bottom); right = Math.max(right, r.right);
  }
  if (top === Infinity) return null;
  const vw = window.innerWidth, vh = window.innerHeight;
  const c = { top: Math.max(0, top), left: Math.max(0, left), bottom: Math.min(vh, bottom), right: Math.min(vw, right) };
  if (c.bottom - c.top < 4 || c.right - c.left < 4) return null;
  return c;
}

/**
 * ctx: { S, set(patch), select(id), companies(), isWatched(id) } from desktop.ts.
 */
export function createTour(ctx: TourContext) {
  const steps = buildSteps(ctx);
  let i = 0, open = false, raf = 0, last = '', out: (() => void) | null = null, done = false, advanceTimer: Timer | 0 = 0, task: Task | null = null, failed = false, returnTo: HTMLElement | null = null;
  const stepTimers: Timer[] = [];

  const side = (k: 't' | 'r' | 'b' | 'l') => h('div', { class: 'tb tb-' + k }), bt = side('t'), br = side('r'), bb = side('b'), bl = side('l');
  const cover = h('div', { class: 'tcover' });
  const ring = h('div', { class: 'tring' });
  const count = h('span', { class: 'tcount m' });
  const dots = h('div', { class: 'tdots', 'aria-hidden': 'true' });
  const title = h('h2', { id: 'tour-title' });
  const body = h('div', { class: 'tbody' });
  const taskEl = h('div', { class: 'ttask', 'aria-live': 'polite' });
  const back = h('button', { class: 'sg', type: 'button', onclick: () => go(i - 1) }, 'Back');
  const next = h('button', { class: 'sg on', type: 'button', onclick: () => go(i + 1) }, 'Next');
  const skip = h('button', { class: 'tskip', type: 'button', onclick: () => end() }, 'Skip tour');
  const card = h('div', { class: 'tcard', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'tour-title' },
    h('div', { class: 'thead' }, count, dots, skip), title, body, taskEl, h('div', { class: 'tnav' }, back, next));
  const root = h('div', { class: 'tour', hidden: true }, bt, br, bb, bl, cover, ring, card);
  document.body.append(root);

  function onKey(e: KeyboardEvent) {
    if (!open) return;
    if (e.key === 'Escape') { e.preventDefault(); end(); }
    else if (e.key === 'ArrowRight' && !/input|textarea|select/i.test((e.target as Element).tagName)) { e.preventDefault(); go(i + 1); }
    else if (e.key === 'ArrowLeft' && !/input|textarea|select/i.test((e.target as Element).tagName)) { e.preventDefault(); go(i - 1); }
    else if (e.key === 'Tab') {
      // Keep focus in the card, or in the spotlit area on a try-it step.
      if (task?.match) return;
      const f = [...card.querySelectorAll('button')].filter((b) => !b.hidden);
      const at = f.indexOf(document.activeElement as HTMLButtonElement);
      e.preventDefault();
      f[(at + (e.shiftKey ? -1 : 1) + f.length) % f.length]?.focus();
    }
  }
  function onClick(e: MouseEvent) {
    const step = steps[i], t = task;
    if (!open || !t?.match || done || card.contains(e.target as Node)) return;
    if (!(e.target as Element).closest?.(t.match)) return;
    clearTimeout(advanceTimer);
    // Let the app re-render and save from the click first, then check what actually changed.
    advanceTimer = setTimeout(() => {
      if (!open || steps[i] !== step) return;
      if (t.check && !t.check(ctx)) { failed = true; renderTask(); return; }
      done = true; failed = false; renderTask();
      advanceTimer = setTimeout(() => { if (open && steps[i] === step) go(i + 1); }, 900);
    }, 250);
  }

  function start(at = 0) {
    if (open) return;
    open = true;
    out = modes.enter('tour', end); // Chat covers the page this walks through, so it is left first
    returnTo = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    for (const d of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) d.close();
    root.hidden = false;
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('click', onClick, true);
    for (const [on, type] of MOVES) on.addEventListener(type, moved, { capture: true, passive: true });
    redrawn.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'open'] });
    go(at);
  }

  function end() {
    if (!open) return;
    open = false;
    clearTimeout(advanceTimer);
    stepTimers.splice(0).forEach(clearTimeout);
    cancelAnimationFrame(raf); raf = 0;
    root.hidden = true;
    out?.(); out = null;
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('click', onClick, true);
    for (const [on, type] of MOVES) on.removeEventListener(type, moved, { capture: true });
    redrawn.disconnect(); sized.disconnect(); watched = [];
    store.put('kv', SEEN_KEY, new Date().toISOString().slice(0, 10)).catch(() => {});
    const t = returnTo; returnTo = null;
    (t?.isConnected ? t : document.querySelector<HTMLElement>('header .search'))?.focus({ preventScroll: true });
    ctx.onEnd?.();
  }

  function go(n: number): void {
    clearTimeout(advanceTimer);
    stepTimers.splice(0).forEach(clearTimeout);
    if (n < 0) return;
    if (n >= steps.length) return end();
    const dir = n >= i ? 1 : -1;
    // Skip steps whose part of the page is missing (for example a company with no job board).
    while (steps[n]?.need?.() === false) n += dir;
    const step = steps[n];
    if (!step) return n < 0 ? undefined : end();
    i = n; done = false; failed = false; last = '';
    step.before?.(ctx);
    try { task = typeof step.task === 'function' ? step.task(ctx) : step.task ?? null; } catch { task = null; }
    const total = steps.length;
    count.textContent = `${i + 1} / ${total}`;
    dots.replaceChildren(...steps.map((_, k) => h('i', { class: k === i ? 'on' : k < i ? 'past' : '' })));
    title.textContent = step.title;
    body.replaceChildren(...[step.body(ctx)].flat().filter(Boolean).map((x) => (typeof x === 'string' ? h('p', null, x) : x)));
    renderTask();
    back.hidden = i === 0;
    next.textContent = step.nextLabel ?? (i === total - 1 ? 'Start exploring' : 'Next');
    skip.hidden = i === total - 1;
    card.classList.toggle('center', !step.target);
    card.classList.remove('ready');
    // Let the app render whatever `before` changed, then bring the target into view.
    requestAnimationFrame(() => {
      const t = resolve(step);
      const first = Array.isArray(t) ? t[0] : t;
      // On a phone the card is a sheet at the bottom, so bring the target to the top instead.
      const narrow = window.innerWidth < 640;
      first?.scrollIntoView?.({ block: narrow ? 'start' : step.block ?? 'nearest', inline: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
      // A step left or a tour closed before these fire must not move or focus the card (#102).
      const at = i, still = () => open && i === at;
      if (narrow && first) stepTimers.push(setTimeout(() => { if (still()) window.scrollBy({ top: -16 }); }, reduced() ? 0 : 300));
      stepTimers.push(setTimeout(() => { if (!still()) return; place(true); card.classList.add('ready'); next.focus({ preventScroll: true }); }, reduced() ? 0 : 320));
    });
  }

  function renderTask() {
    if (!task) { taskEl.hidden = true; return; }
    taskEl.hidden = false;
    taskEl.classList.toggle('done', done);
    if (!task.match) { taskEl.replaceChildren(h('span', { class: 'tk' }, 'i'), h('span', null, task.text)); return; }
    taskEl.replaceChildren(h('span', { class: 'tk' }, done ? '✓' : '→'), h('span', null, done ? task.doneText ?? 'Nice.' : failed ? task.failText ?? ['Not yet. ', task.text] : ['Try it: ', task.text]));
  }

  const resolve = (step: Step) => {
    try { return step.target ? step.target(ctx) : null; } catch { return null; }
  };

  // The spotlight is put in place again when something can have moved what it shows, once a frame, and not while nothing happens (#543).
  const MOVES: [EventTarget, string][] = [[window, 'resize'], [window, 'scroll'], [document, 'toggle'], [document, 'load'], [document, 'transitionend'], [document, 'animationend']];
  function moved() { if (open && !raf) raf = requestAnimationFrame(() => { raf = 0; if (open) place(false); }); }
  const redrawn = new MutationObserver((all) => { if (all.some((m) => !root.contains(m.target))) moved(); });
  const sized = new ResizeObserver(moved);
  let watched: Element[] = [];
  /** What grows or shrinks by itself: the targets of this step, drawn again or not. */
  function watchSize(els: Element[]) {
    if (els.length === watched.length && els.every((e, k) => e === watched[k])) return;
    sized.disconnect(); watched = els;
    for (const e of els) sized.observe(e);
  }

  /** Puts the hole, ring and card where the current target is. Cheap when nothing moved. */
  function place(force: boolean) {
    const step = steps[i];
    if (!step) return;
    const t = step.target ? resolve(step) : null, r = rectOf(t);
    watchSize([t].flat().filter((e): e is Element => !!e));
    const key = r ? `${r.top}|${r.left}|${r.bottom}|${r.right}|${window.innerWidth}|${window.innerHeight}` : `none|${window.innerWidth}|${window.innerHeight}`;
    if (!force && key === last) return;
    last = key;
    const vw = window.innerWidth, vh = window.innerHeight, pad = step.pad ?? 6;
    const hole = r ? { top: Math.max(0, r.top - pad), left: Math.max(0, r.left - pad), bottom: Math.min(vh, r.bottom + pad), right: Math.min(vw, r.right + pad) } : null;
    if (!hole) {
      Object.assign(bt.style, { top: '0', left: '0', width: '100%', height: '100%' });
      for (const b of [br, bb, bl]) b.style.height = '0';
      ring.hidden = true; cover.hidden = true;
    } else {
      Object.assign(bt.style, { top: '0', left: '0', width: '100%', height: hole.top + 'px' });
      Object.assign(bb.style, { top: hole.bottom + 'px', left: '0', width: '100%', height: Math.max(0, vh - hole.bottom) + 'px' });
      Object.assign(bl.style, { top: hole.top + 'px', left: '0', width: hole.left + 'px', height: (hole.bottom - hole.top) + 'px' });
      Object.assign(br.style, { top: hole.top + 'px', left: hole.right + 'px', width: Math.max(0, vw - hole.right) + 'px', height: (hole.bottom - hole.top) + 'px' });
      const box = { top: hole.top + 'px', left: hole.left + 'px', width: (hole.right - hole.left) + 'px', height: (hole.bottom - hole.top) + 'px' };
      Object.assign(ring.style, box); ring.hidden = false;
      // On a try-it step the spotlit area stays clickable; otherwise it is look-only.
      Object.assign(cover.style, box); cover.hidden = !!task?.match;
    }
    positionCard(hole, vw, vh);
  }

  function positionCard(hole: Edges | null, vw: number, vh: number) {
    if (!hole || vw < 640) {
      card.classList.toggle('sheet', !!hole);
      Object.assign(card.style, { top: '', left: '', bottom: '', right: '', width: '' });
      return;
    }
    card.classList.remove('sheet');
    const cw = Math.min(380, vw - 2 * GAP), ch = card.offsetHeight;
    const clampX = (x: number) => Math.max(GAP, Math.min(vw - cw - GAP, x));
    const clampY = (y: number) => Math.max(GAP, Math.min(vh - ch - GAP, y));
    const midX = (hole.left + hole.right) / 2 - cw / 2, midY = (hole.top + hole.bottom) / 2 - ch / 2;
    let top, left;
    if (vh - hole.bottom >= ch + 2 * GAP) { top = hole.bottom + GAP; left = clampX(midX); }
    else if (hole.top >= ch + 2 * GAP) { top = hole.top - GAP - ch; left = clampX(midX); }
    else if (vw - hole.right >= cw + 2 * GAP) { left = hole.right + GAP; top = clampY(midY); }
    else if (hole.left >= cw + 2 * GAP) { left = hole.left - GAP - cw; top = clampY(midY); }
    else { left = vw - cw - 2 * GAP; top = vh - ch - 2 * GAP; } // big target: sit inside its corner
    Object.assign(card.style, { top: top + 'px', left: left + 'px', bottom: 'auto', right: 'auto', width: cw + 'px' });
  }

  /** Starts the tour for /?tour and says whether it did. A first visit gets setup.ts instead. */
  async function maybeAutoStart() {
    const params = new URLSearchParams(location.search);
    if (!params.has('tour')) return false;
    params.delete('tour');
    const q = params.toString();
    history.replaceState(null, '', location.pathname + (q ? '?' + q : '') + location.hash);
    start();
    return true;
  }

  return { start, end, maybeAutoStart, get open() { return open; } };
}

// ---------- the steps ----------
function buildSteps(ctx: TourContext): Step[] {
  const firstRows = () => $$('.mx tbody tr').slice(0, 6);
  const selected = () => ctx.companies().find((c) => c.id === ctx.S.sel);
  const b = (t: string) => h('strong', null, t);
  const p = (...k: Kid[]) => h('p', null, ...k);

  return [
    {
      title: 'Welcome to Borderless',
      nextLabel: 'Show me around',
      body: () => [
        p('This page answers one question: ', b('which companies that hire worldwide are hiring right now?')),
        p(`It follows ${ctx.companies().length} companies with a record of hiring internationally and checks their own job boards about every hour.`),
        p('It looks like a lot at first. This tour takes about 90 seconds and uses the real data. Esc leaves it; replay it any time from ', b('? Help'), '.'),
      ],
    },
    {
      title: 'One row per company',
      target: () => firstRows().flatMap((r) => [...r.children].slice(0, 4)),
      before: () => { if (ctx.S.view !== 'matrix') ctx.set({ view: 'matrix' }); const m = $('.main'); if (m) m.scrollTop = 0; },
      body: () => [
        p('Each row is a company. The dot is its worldwide status: ', b('filled blue'), ' = the evidence says worldwide (brighter = more confident), ', b('hollow'), ' = not proven yet, ', b('orange'), ' = probably regional.'),
        p('The bars after the name show how fresh that evidence is, the company size, and how many of ', b('your'), ' stack tags it uses.'),
        p(b('Hover'), ' (or tap, on a phone) anything on the page to see what it means.'),
      ],
    },
    {
      title: 'The squares are hiring, month by month',
      // On a phone the matrix scrolls sideways; show the months.
      before: () => { const m = $('.main'), th = $('.mx thead th.w3'); if (m && th) m.scrollLeft = window.innerWidth < 640 ? th.offsetLeft - 8 : 0; },
      target: () => {
        const rows = firstRows();
        return rows.length ? [...$$('.mx thead th.w3'), ...rows.flatMap((r) => [...r.querySelectorAll('.hc'), r.lastElementChild])] : null;
      },
      body: () => [
        p('Each square is one month. ', b('Darker = few roles posted, gold = lots.'), ' Striped squares mean the company has no readable job board, so it is unknown rather than zero.'),
        p('The last column, ', b('Open'), ', is how many roles were live on their board at the last check. ', b('0'), ' means the board was read and lists nothing; ', b('?'), ' means it could not be read. Hover any square for the exact number.'),
      ],
    },
    {
      title: 'Narrow it down',
      target: () => $('header'),
      body: () => [
        p('Search by name, or filter by worldwide status (', b('Sourced'), ', ', b('Unproven'), ', ', b('Regional'), '), ', b('role type'), ' (support, sales, operations, teaching and 60 more, not only engineering), tech stack, size and remote model.'),
        p('The count next to each status tells you how many companies are in it. Each filter you apply shows under the header with an ', b('×'), ' to remove it, and ', b('Clear all'), ' resets them at once. ', b('⌕ Searches'), ' saves a set of filters under a name.'),
      ],
    },
    {
      title: 'Only companies hiring now',
      target: () => $('[data-tour="toggles"]'),
      task: {
        text: 'click “Hiring now” to see the quiet companies too. Click it again later to hide them.', match: '[data-tour="toggles"] button',
        check: () => !ctx.S.fHiring, doneText: 'The list now has the companies with nothing open too.', failText: '“Hiring now” is on. Click it to see the companies with nothing open, or press Next.',
      },
      body: () => [
        p(b('Hiring now'), ' is on from the start: companies with nothing open are left out, though a search and your watchlist still find them. ', b('★ Watchlist'), ' shows only companies you star. ', b('Roles for me'), ' leaves out the grey ones: they hire, but have no role for where you can work.'),
      ],
    },
    {
      title: 'Sort the list',
      before: () => { const m = $('.main'); if (m) m.scrollLeft = 0; },
      target: () => $('.mx thead th.co'),
      body: () => [
        p('Sort by open roles, ', b('new in the last 30 days'), ', roles posted in the last 3 months, ', b('fit with your stack'), ', evidence date or size, smallest first if you like.'),
        p('“New in 30 days” is a good way to spot companies that just started hiring.'),
      ],
    },
    {
      title: 'Open a company',
      target: () => firstRows().map((r) => r.querySelector('th')),
      task: { text: 'click any company row.', match: '.mx tbody tr', check: () => !!ctx.S.sel, doneText: 'Its details are open on the right.' },
      body: () => [p('Click anywhere on a row to see everything about that company in the side panel.')],
    },
    {
      title: 'The company panel',
      target: () => $('aside .hdr'),
      before: () => {
        // The next steps need a company with a job board; pick one if the open one has none.
        if (selected()?.tracked !== 'board') {
          const c = ctx.companies().filter((x) => x.tracked === 'board' && (x.open ?? 0) > 0).sort((a, z) => (z.open ?? 0) - (a.open ?? 0))[0];
          if (c) ctx.select(c.id);
        }
        const a = $('aside'); if (a) a.scrollTop = 0;
      },
      body: () => [
        p('Links to their website, careers and culture pages, where they are based (the globe turns there) and the worldwide status with its confidence. Right below come their open roles.'),
        p('Under the roles, each section is one line. Click it to open it: a project to show them, open and closed roles over the last 30 days, their news, and the evidence behind the worldwide status.'),
      ],
    },
    {
      title: 'Watch the ones you like',
      target: () => $('aside .hdr .wbtns .jb') ?? $('aside .hdr .jb'),
      // What the step asks depends on what is saved: clicking ★ on a company you already watch
      // would remove it, so the step says so instead of asking for the click.
      task: () => {
        const c = selected();
        if (c && ctx.isWatched?.(c.id)) return { text: `${c.name} is already on your watchlist. Clicking ★ Watching would remove it, so leave it and press Next.` };
        return {
          text: 'click ★ Watch. Click it again any time to stop watching.', match: 'aside .hdr .wbtns .jb, aside .hdr .jb',
          check: () => { const c = selected(); return !!(c && ctx.isWatched?.(c.id)); },
          doneText: 'Saved in this browser: it stays on your watchlist after a reload.', failText: 'It is not on your watchlist now. Click ★ Watch to add it, or press Next to leave it.',
        };
      },
      body: () => [p('Starred companies get a ★ in the list and show in the ', b('Watchlist'), ' panel at the top, with their open roles, including employers with none open right now. Saved in this browser only.')],
    },
    {
      title: 'Every open role, straight from their board',
      target: () => $('aside [data-tour="roles"]'),
      need: () => !!$('aside [data-tour="roles"]'),
      body: () => [
        p('Click a title to read it and apply ', b('on the company’s own site'), '. ', b('Customize résumé'), ' writes one for that posting from all the résumés you have saved, and gives it an ATS score. ', b('Mark applied'), ' keeps track; office and hybrid roles are hidden unless you turn off ', b('Remote only'), '.'),
      ],
    },
    {
      title: 'Private notes',
      target: () => $('aside #note'),
      need: () => !!$('aside #note'),
      // The section is one line until it is opened (#436).
      before: () => { const d = $('aside [data-sec="note"] details') as HTMLDetailsElement | null; if (d) d.open = true; },
      body: () => [p('Who you know there, when to check back, what you sent. Notes never leave this browser.')],
    },
    {
      title: 'The big picture',
      target: () => $('.top:not([hidden])'),
      need: () => !!$('.top:not([hidden])'),
      before: () => { const m = $('.app'); if (m) m.scrollTop = 0; window.scrollTo({ top: 0 }); },
      body: () => [
        p(b('Left:'), ' roles posted per month, split by department, for the companies shown. ', b('Middle:'), ' your watchlist with open roles (green = new this week). ', b('Right:'), ' roles opened and closed each day.'),
        p('Filters change these charts too, so you can compare, say, small companies against large ones.'),
      ],
    },
    {
      title: 'Make it yours',
      // Layout, Theme, Settings and Help are in the ☰ More menu since the areas (#147).
      target: () => $('.navmenu > summary') ?? $('.viewbar .layout-btn'),
      need: () => !!($('.navmenu > summary') ?? $('.viewbar .layout-btn')),
      body: () => [p(b('▦ Layout'), ' (in ', b('☰ More'), ') hides the parts you don’t use, reorders them, resizes the charts and the side panel, and saves the arrangement as named views. Drag the side panel’s edge to resize it too.')],
    },
    {
      title: 'Claude is optional',
      target: () => $('.viewbar'),
      body: () => [
        p('Everything so far works ', b('with no AI and no account'), '. Your citizenship, the roles you want and your skills are in ', b('☰ More → ⚙ Preferences'), ', no key needed.'),
        p(b('✦ Matches'), ' (under ', b('Opportunities'), ') lists the roles that fit your preferences and says why, also without a key. If you want more, open ', b('☰ More → ✦ AI'), ' and add your own API key (Claude or another): your browser can then check where roles can really be done from and score a shortlist against your profile. It shows the cost before it runs. The key goes only to the service it belongs to, never to this server.'),
      ],
    },
    {
      title: 'You’re set',
      body: () => [
        p('A simple routine:'),
        h('ol', { class: 'tlist' },
          h('li', null, 'Filter to ', b('Sourced'), ' + your stack; ', b('Hiring now'), ' is already on.'),
          h('li', null, 'Sort by ', b('new, 30 days'), ' and ★ watch the companies that fit.'),
          h('li', null, 'Come back every few days and open ', b('Watchlist'), ' to see what changed since you last looked. Job boards are checked about every hour.')),
        p('Want it simpler? ', b('Chat'), ' shows the same jobs as conversations: ask, then keep, pass or apply.'),
        p('Replay this tour any time from ', b('? Help'), '. More in ', h('a', { href: '/about' }, 'About'), ' and ', h('a', { href: '/privacy' }, 'Privacy'), '.'),
      ],
    },
  ];
}
