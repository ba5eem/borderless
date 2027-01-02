// Pick parts of the page for a new issue (#213). While picking, the page is covered by a
// transparent layer: moving over it outlines the element underneath, a click picks that element
// and a drag picks an area. Nothing on the page is clicked, typed into or navigated, because the
// layer takes every pointer event. Esc, or Cancel, leaves without changes.
//
// What is kept for each pick is plain facts: the element's kind, its label, a CSS selector, the
// section it is in and its box. Field values are never read, what is yours on the page reads [private], and
// emails, phone numbers and keys are blanked out (private.ts), so nothing of it ends up in a public issue.

import { h, popups } from './dom.ts';
import { modes } from './modes.ts';
import { PRIVATE, publicText, viewOf, withoutPersonal } from './private.ts';

export interface PickRect { x: number; y: number; w: number; h: number }
/** One picked element or area. */
export interface Pick {
  kind: 'element' | 'area';
  rect: PickRect;
  type?: string;
  label?: string;
  selector?: string;
  section?: string;
  shadow?: boolean;
  /** The labelled things inside an area. */
  contains?: string[];
  /** Its picture, a data URL, or that none could be made. */
  shot?: string;
  noShot?: boolean;
  shooting?: boolean;
}
export interface PickerOptions {
  picks?: Pick[];
  done: (picks: Pick[]) => void;
  cancel?: () => void;
  camera?: { grab: (rect: PickRect, away: (on: boolean) => void) => Promise<string>; stop: () => void } | null;
  maxShots?: number;
}

const MAX = 10;

/** Text that is safe to show in a public issue: short, no emails, no keys, no phone numbers. */
export const redact = (s: unknown, n = 80): string => withoutPersonal(String(s ?? '').replace(/\s+/g, ' ').trim()).slice(0, n);

/** What an element is called: its label, or its words. In a place about you, and on a button that shows a word of yours, a label can hold it too ("Remove Jordan.pdf"), so there only the words of the page count. */
function nameOf(el: Element): string {
  const open = viewOf(el) === 'open' && !publicText(el).includes(PRIVATE), own = open && (el.getAttribute('aria-label') || el.getAttribute('title'));
  if (own) return own;
  if (!/^(input|textarea|select)$/.test(el.localName)) return publicText(el);
  const label = (el as HTMLInputElement).labels?.[0];
  return (label && publicText(label)) || el.getAttribute('placeholder') || (el as HTMLInputElement).name || '';
}

/** A short, readable CSS selector for `el`, within its own root (document or shadow root). */
export function selectorOf(el: Element | null): string {
  const parts: string[] = [];
  for (let e: Element | null = el, i = 0; e && e.nodeType === 1 && i < 5; e = e.parentElement, i++) {
    let s = e.localName;
    // An id with a number in it can be of one of your records (the role an application is for).
    if (e.id && /^[A-Za-z][\w-]*$/.test(e.id) && !(/\d/.test(e.id) && viewOf(e) !== 'open')) { parts.unshift(`${s}#${e.id}`); break; }
    const sec = e.getAttribute('data-sec');
    if (sec) s += `[data-sec="${sec}"]`;
    const cls = [...e.classList].filter((c) => /^[A-Za-z][\w-]*$/.test(c) && !/^(sel|on|open|w|hid|ap|busy|pick-)/.test(c)).slice(0, 2);
    if (cls.length) s += '.' + cls.join('.');
    parts.unshift(s);
  }
  return parts.join(' > ');
}

const TYPES: Record<string, string> = { a: 'link', button: 'button', input: 'input', select: 'select', textarea: 'text area', img: 'image', svg: 'image', canvas: 'chart', table: 'table', tr: 'table row', td: 'table cell', th: 'table cell', dialog: 'popup', summary: 'menu' };

/** The facts kept about one picked element. */
export function describe(el: Element, { shadow = false } = {}): Pick {
  const r = el.getBoundingClientRect();
  const secEl = el.closest('[data-sec], section, dialog, nav, aside, header');
  const head = secEl?.querySelector('h2, .h');
  const section = secEl?.getAttribute('data-sec') || secEl?.getAttribute('aria-label') || (head && publicText(head)) || secEl?.localName || '';
  return {
    kind: 'element',
    type: el.getAttribute('role') || TYPES[el.localName] || (el.children.length ? 'container' : 'text'),
    label: redact(nameOf(el)),
    selector: selectorOf(el),
    section: redact(section, 60),
    rect: { x: r.x, y: r.y, w: r.width, h: r.height },
    shadow,
  };
}

/** The deepest element at a point, looking inside shadow roots (the phone layout). */
function elementAt(x: number, y: number, layer: HTMLElement) {
  layer.style.pointerEvents = 'none';
  let el = document.elementFromPoint(x, y), shadow = false;
  while (el?.shadowRoot) { const inner: Element | null = el.shadowRoot.elementFromPoint(x, y); if (!inner || inner === el) break; el = inner; shadow = true; }
  layer.style.pointerEvents = '';
  return el && el !== document.documentElement && el !== document.body ? { el, shadow } : null;
}

/** The labelled things wholly inside an area, for describing it. */
function inside(rect: PickRect): string[] {
  const out: string[] = [];
  for (const el of document.querySelectorAll('h2, h3, button, a, th[scope=row], label, .nm, .t')) {
    const r = el.getBoundingClientRect();
    if (r.width && r.x >= rect.x && r.y >= rect.y && r.right <= rect.x + rect.w && r.bottom <= rect.y + rect.h) {
      const t = redact(nameOf(el), 50);
      if (t && !out.includes(t)) out.push(t);
      if (out.length >= 6) break;
    }
  }
  return out;
}

/** The open modal popup on top, or the page when there is none. */
const topPopup = () => popups().at(-1) ?? document.body;

/**
 * Starts picking. `picks` are the ones already made; `done(picks)` is called with the new list
 * when you press Done, `cancel()` when you leave without changes. With a `camera` (capture.ts) each
 * new pick gets a picture, `pick.shot`, until there are `maxShots`.
 */
export function startPicker({ picks = [], done, cancel, camera = null, maxShots = 0 }: PickerOptions) {
  const list = picks.slice();
  const shots: Promise<void>[] = []; // pictures still being taken (#287)
  const box = h('div', { class: 'pick-box', hidden: true });
  const marks = h('div', { class: 'pick-marks' });
  const count = h('span', { class: 'm' });
  const layer = h('div', { class: 'pick-layer', 'aria-hidden': 'true' });
  const bar = h('div', { class: 'pick-bar', role: 'toolbar', 'aria-label': 'Pick parts of the page' },
    h('span', null, 'Click a part of the page, or drag over an area. Enter when done. '), count,
    h('button', { class: 'sg sm', type: 'button', onclick: () => { list.pop(); paint(); } }, 'Undo'),
    h('button', { class: 'sg sm', type: 'button', onclick: () => end(false) }, 'Cancel'),
    h('button', { class: 'sg sm on', type: 'button', onclick: () => end(true) }, 'Done'));
  let ended = false, start: { x: number; y: number } | null = null, hover: ReturnType<typeof elementAt> = null;

  function paint() {
    count.textContent = `${list.length} picked${list.length >= MAX ? ' (the most)' : ''}`;
    marks.replaceChildren(...list.map((p, i) => h('div', { class: 'pick-mark' + (p.kind === 'area' ? ' area' : ''), style: { left: `${p.rect.x}px`, top: `${p.rect.y}px`, width: `${p.rect.w}px`, height: `${p.rect.h}px` } }, h('span', null, String(i + 1)))));
  }
  const show = (r: PickRect | DOMRect | undefined) => { if (!r) { box.hidden = true; return; } box.hidden = false; Object.assign(box.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${(r as DOMRect).width ?? (r as PickRect).w}px`, height: `${(r as DOMRect).height ?? (r as PickRect).h}px` }); };

  const onMove = (e: PointerEvent) => {
    if (start) {
      const x = Math.min(start.x, e.clientX), y = Math.min(start.y, e.clientY);
      show({ x, y, w: Math.abs(e.clientX - start.x), h: Math.abs(e.clientY - start.y) });
      return;
    }
    hover = elementAt(e.clientX, e.clientY, layer);
    show(hover?.el.getBoundingClientRect());
  };
  const onDown = (e: PointerEvent) => { e.preventDefault(); start = { x: e.clientX, y: e.clientY }; layer.setPointerCapture?.(e.pointerId); };
  const onUp = (e: PointerEvent) => {
    e.preventDefault();
    if (!start) return;
    const w = Math.abs(e.clientX - start.x), hgt = Math.abs(e.clientY - start.y);
    const x = Math.min(start.x, e.clientX), y = Math.min(start.y, e.clientY);
    start = null;
    if (list.length >= MAX) return;
    let taken: Pick | null = null;
    if (w > 12 && hgt > 12) taken = { kind: 'area', rect: { x, y, w, h: hgt }, contains: inside({ x, y, w, h: hgt }) };
    else { const t = elementAt(e.clientX, e.clientY, layer); if (t) taken = describe(t.el, { shadow: t.shadow }); }
    if (taken) { list.push(taken); shoot(taken); }
    paint(); onMove(e);
  };
  function shoot(p: Pick) {
    if (!camera || list.filter((x) => x.shot || x.shooting).length >= maxShots) return;
    p.shooting = true;
    // One at a time: each hides the picking tools for a moment so that they are not in the picture.
    const last = shots.at(-1) ?? Promise.resolve();
    shots.push(last.then(() => camera.grab(p.rect, (on) => root.classList.toggle('away', on))).then((url) => { p.shot = url; }, (err) => { console.warn('No picture of this pick:', err); p.noShot = true; }).then(() => { delete p.shooting; }));
  }
  // Enter is Done, unless a button of the bar has the focus and takes it (#259).
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && !e.isComposing && !(bar.contains(e.target as Node) && (e.target as Element).closest('button'))) { e.preventDefault(); e.stopPropagation(); end(true); return; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(false); }
  };
  // The layer takes the pointer, so no click reaches the page; this stops anything that slips by.
  const swallow = (e: Event) => { if (!bar.contains(e.target as Node)) { e.preventDefault(); e.stopPropagation(); } };

  layer.addEventListener('pointermove', onMove);
  layer.addEventListener('pointerdown', onDown);
  layer.addEventListener('pointerup', onUp);
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('click', swallow, true);
  const root = h('div', { class: 'picker' }, marks, box, layer, bar);
  // An open popup (Analytics, Settings…) sits in the top layer and makes the rest of the page
  // inert, so a layer in the page could neither be seen nor clicked over it (#229). Inside the
  // topmost popup, the layer covers it and can pick what is in it.
  const out = modes.enter('pick', () => { void end(false); });
  topPopup().append(root);
  document.documentElement.classList.add('picking');
  paint();

  async function end(ok: boolean) {
    if (ended) return;
    ended = true;
    out();
    if (ok) await Promise.all(shots);
    camera?.stop();
    root.remove();
    document.documentElement.classList.remove('picking');
    document.removeEventListener('keydown', onKey, true);
    // Removed after this click has finished, so the click that pressed Done reaches nothing.
    setTimeout(() => document.removeEventListener('click', swallow, true), 0);
    if (ok) done(list); else cancel?.();
  }
  return { end };
}

/** Where the issue was written: page, window size and browser, without any personal details. */
export function environment() {
  const ua = navigator.userAgent;
  const m = (re: RegExp, name: string) => { const x = re.exec(ua); return x ? `${name} ${x[1]}` : null; };
  const browser = m(/Edg\/(\d+)/, 'Edge') || m(/Firefox\/(\d+)/, 'Firefox') || m(/Chrome\/(\d+)/, 'Chrome') || m(/Version\/(\d+).*Safari/, 'Safari') || 'Other browser';
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'other';
  return { url: redact(location.pathname + location.hash, 200), viewport: { w: innerWidth, h: innerHeight, dpr: devicePixelRatio }, browser: `${browser} · ${os}` };
}
