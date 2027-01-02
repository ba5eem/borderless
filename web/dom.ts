// Small DOM helpers shared by the Pulse modules. No innerHTML anywhere: text from job boards
// and from Claude is always set as text, never parsed as HTML.

import { localDay } from './browser-safe.ts';

/** What h() takes as a child: text, numbers, elements, lists of them; null, undefined and false add nothing. */
export type Kid = Node | string | number | boolean | null | undefined | Kid[];
type StyleValue = Partial<Record<keyof CSSStyleDeclaration, string | number>> | null | undefined | false;
/** Attributes and listeners for h(). `on…` listens to that event; `class`, `style`, `value` and `checked` set the property. */
export type Attrs<E extends Element = HTMLElement> = {
  // `any` on purpose: a listener says which event and target it expects, as it is written next to the element it is for.
  [K in `on${string}`]?: ((this: E, e: any) => unknown) | null | false;
} & { style?: StyleValue } & { [name: string]: unknown };

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Attrs<HTMLElementTagNameMap[K]> | null, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v as string;
    else if (k === 'style') Object.assign(el.style, v as object);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'value') (el as HTMLInputElement).value = v as string;
    else if (k === 'checked') (el as HTMLInputElement).checked = !!v;
    else el.setAttribute(k, v === true ? '' : v as string);
  }
  for (const k of (kids as unknown[]).flat(Infinity) as Exclude<Kid, Kid[]>[]) if (k !== null && k !== undefined && k !== false) el.append(k instanceof Node ? k : String(k));
  return el;
}

/**
 * Puts a popup where all of them are (#559): beside the page and not in it, so that whatever is drawn, hidden or switched
 * off on the page leaves an open one alone. Calling it again changes nothing.
 */
export function mountDialog(...dialogs: HTMLDialogElement[]) {
  let home = document.getElementById('dialogs');
  if (!home) {
    document.body.append(home = h('div', { id: 'dialogs' }));
    // Which one opened last is on top, wherever it stands in here (#567).
    if (typeof MutationObserver !== 'undefined') new MutationObserver((all) => {
      for (const { target: d } of all) if (d instanceof HTMLDialogElement) { const i = opened.indexOf(d); if (i >= 0) opened.splice(i, 1); if (d.open) opened.push(d); }
    }).observe(home, { subtree: true, attributeFilter: ['open'] });
  }
  for (const d of dialogs) if (d.parentNode !== home) home.append(d);
}

const opened: HTMLDialogElement[] = [];
/** The popups that cover the page, in the order they opened: the last one is on top. */
export const popups = (): HTMLDialogElement[] => [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].filter((d) => { try { return d.matches(':modal'); } catch { return true; } }).sort((a, b) => opened.indexOf(a) - opened.indexOf(b));

export const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const safeUrl = (u: unknown): string | null => (typeof u === 'string' && /^https?:\/\//i.test(u) ? u : null);
export const ext = (href: string | null | undefined, text: Kid) => (safeUrl(href) ? h('a', { href: safeUrl(href), target: '_blank', rel: 'noopener noreferrer' }, text) : null);
export const host = (u: string | null | undefined) => (u || '').replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
/** "Dec 10" of a day, or of a time: then the day it was where you are, not in UTC (#490). */
export const fmtDay = (v: string | null | undefined) => { const d = v && /^\d{4}-\d{2}-\d{2}T/.test(v) && Number.isFinite(Date.parse(v)) ? localDay(v) : v; return d ? `${MON[+d.slice(5, 7) - 1]} ${d.slice(8, 10)}` : ''; };
export const usd = (n: number) => (n < 0.01 && n > 0 ? '<$0.01' : `$${n.toFixed(2)}`);
export const num = (n: number) => n.toLocaleString('en-US');
