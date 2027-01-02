// What a public issue may show of the page (#578). An issue goes to GitHub, where everyone can read it, so a picture of the
// page (redraw.ts) and the words written down about a picked part (picker.ts) leave out what is yours: what you typed
// anywhere, your files and letters, your notes, your conversations, the jobs you applied to, and addresses, phone numbers and keys wherever
// they stand. What belongs to the page stays (boxes, buttons, labels, headings), because that is what the issue is about.
//
// The places are named here and not next to each element, so that the whole list can be read, and a part that several
// places use needs no mark of its own. A popup is a place about you unless it is named as one that is not. `data-private` marks
// anything else, such as a file's name on a button or the words you searched for. The test fails when a name here is gone from web/.

import { redact as withoutKeys } from './redact.ts';

/** Places about you: only the words of the page itself (WORDS) show there. */
export const AREAS = ['.docs-dlg', '.docpick', '.customize', '.workspace', '.interview', '.choose', '.focus', '.focus-banner', '.prefs', '.setup', '.stats', '.goals',
  '.qa', '.qa-dlg', '.qa-how', '.apps', '.apps-dlg', '.add-app', '.csv-imp', '.tlrows', '.searches', '.cp', '.dx', '.hw', '.ins', '.ca-list', '.why4', '.copilot', '.owner', '.co-limit', '.away-note',
  '[data-sec="note"]', '[data-sec="prepare"]', '[data-sec="project"]'];
/** Yours whatever it stands in, also on a button or in a heading. */
export const YOURS = ['[data-private]', '[contenteditable]', '.paper', '.doch', '.docp', '.cz-use li', '.cp-chip', '.cp-no', '.dx-name', '.dx-proof', '.dx-q', '.wkl',
  '.qa-val', '.qa-q', '.qa-title', '.qa-for', '.qa-roles', '.qa-multi', '.at', '.am', '.ws-skills', '.ws-ai', '.ins-exp', '.pro', '.con', '.sum', '.job .why',
  '.ask-dlg h2', '.osay', '.olive', '.cp-m', '.cp-glance b', '.ch-who', '.ins-rec h4', '.ws-t', '.ssn', '.hs-you', '.ct-m', '.ct-last', '.ct-asks li', '.ct-copy dd', '.ct-file', '.ct-form .ct-sub'];
/** The page's own words in such a place. */
const WORDS = 'button, label, legend, summary, h1, h2, h3, h4, dt, caption, thead th, .lbl, .h, span.wk';
/** Yours in such a place, though it stands in a button or a heading: what a folded part says in one line, the employer a row is about. */
const NAMES = '.fold-key, .co';
/** The popups that are not about you. Every other one is a place about you, also one that is made later. */
export const OPEN_POPUPS = ['.themes', '.keys-dlg', '.help-dlg', '.layout-dlg', '.arcade', '.newjobs', '.posting', '.issue-dlg'];
const AREA = AREAS.join(', '), OWN = YOURS.join(', '), PUBLIC = OPEN_POPUPS.join(', ');

/** open: shown. area: a place about you. words: the page's own words in one. yours: nothing of it is shown. */
export type View = 'open' | 'area' | 'words' | 'yours';
export const masked = (v: View) => v === 'area' || v === 'yours';
/** What holds for an element, from what holds for the one around it. */
export function within(el: Element, around: View): View {
  if (around === 'yours' || el.matches(OWN)) return 'yours';
  if (el.matches(AREA) || (el.localName === 'dialog' && !el.matches(PUBLIC))) return 'area';
  if (around !== 'open' && el.matches(NAMES)) return 'yours';
  return around === 'area' && el.matches(WORDS) ? 'words' : around;
}
/** The same for an element anywhere on the page, also inside the phone layout (shadow DOM). */
export function viewOf(el: Element): View {
  const up = (el as HTMLElement).assignedSlot ?? el.parentElement ?? (el.getRootNode() as Partial<ShadowRoot>).host ?? null;
  return within(el, up ? viewOf(up) : 'open');
}

const MAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, CODE = /\b(?:gh[pousr]_|github_pat_)\S*/gi;
/** Digits as people write a phone number; a day (2027-01-02) and a span of years are none. */
const PHONE = /(?<![\d-])(?!\d{4}-\d\d-\d\d(?!\d)|(?:19|20)\d\d\s*-\s*(?:19|20)\d\d(?![\d\s().-]*\d))\d(?=(?:[\s().-]*\d){6})[\d\s().-]{7,}\d/g;
/** Text without addresses, phone numbers and keys, wherever it stands. */
export const withoutPersonal = (text: string) => withoutKeys(text.replace(MAIL, '[email]').replace(CODE, '[key]')).replace(PHONE, '[number]');
/** Whether the word at this place in a text is part of one of those. */
export function personalAt(text: string): (from: number, to: number) => boolean {
  if (withoutPersonal(text) === text) return () => false;
  const spots = [MAIL, CODE, PHONE, /\bbearer\s+\S+/gi].flatMap((re) => [...text.matchAll(re)].map((m) => [m.index, m.index + m[0].length] as const));
  return (from, to) => withoutPersonal(text.slice(from, to)) !== text.slice(from, to) || spots.some(([a, b]) => from < b && to > a);
}

/** What stands for your words in a text. */
export const PRIVATE = '[private]';
const FIELD = /^(?:input|textarea|select)$/, UNSAID = /^(?:script|style|template|noscript)$/;
/** The words of an element, with [private] for those that are yours. What is in a field is never read. */
export function publicText(el: Element, v: View = viewOf(el)): string {
  const read = (e: Element, at: View): string => (FIELD.test(e.localName) || UNSAID.test(e.localName) ? '' : [...e.childNodes].map((n) => (n.nodeType === 1 ? read(n as Element, within(n as Element, at)) : n.nodeType === 8 ? '' : !n.textContent?.trim() ? n.textContent ?? '' : masked(at) ? ` ${PRIVATE} ` : n.textContent)).join(''));
  return read(el, v).replace(/\s+/g, ' ').replace(/\[private\](?: \[private\])+/g, PRIVATE).trim();
}
