// The small box on the employer's form that says what was filled, what was not, and what is left
// for you. It is drawn in a corner of its own (a shadow root), so the form's styles do not reach it.
// It holds nothing the form does not: the names of the form's own boxes and the role's title.

import type { FillReport, Packet } from '../../web/apply/packet.ts';

const CSS_TEXT = `
:host { all: initial; }
.box { position: fixed; right: 16px; bottom: 16px; z-index: 2147483647; width: min(360px, calc(100vw - 32px)); max-height: min(70vh, 560px); overflow: auto;
  background: #0f141b; color: #e3e8ee; border: 1px solid #3a4a5c; box-shadow: 0 8px 28px rgba(0, 0, 0, .45); font: 400 13px/1.45 system-ui, -apple-system, 'Segoe UI', sans-serif; padding: 12px 14px; }
h2 { margin: 0 0 2px; font-size: 14px; font-weight: 600; }
.role { margin: 0 0 8px; color: #8e9baa; overflow-wrap: anywhere; }
h3 { margin: 10px 0 2px; font-size: 11px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: #c3ccd6; }
ul { margin: 0; padding-left: 18px; } li { margin: 1px 0; overflow-wrap: anywhere; }
.why { color: #8e9baa; }
.no h3 { color: #f0d27e; }
summary { margin: 10px 0 2px; font-size: 11px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: #4cc9b0; cursor: pointer; }
p { margin: 8px 0 0; }
.sure { background: #12261f; padding: 7px 9px; }
.row { display: flex; gap: 8px; margin-top: 10px; }
button { font: inherit; color: #e3e8ee; background: #141b24; border: 1px solid #3a4a5c; min-height: 32px; padding: 0 12px; cursor: pointer; }
button:hover, button:focus-visible { border-color: #e3e8ee; outline: none; }
`;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string | null, ...kids: (Node | string | null)[]) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  n.append(...kids.filter((k): k is Node | string => k !== null));
  return n;
};
const listOf = (items: (Node | string)[]) => el('ul', null, ...items.map((i) => el('li', null, i)));

let host: HTMLElement | null = null;
/** Shows the result on the page. again: fills once more, for a form that drew itself anew. */
export function showPanel(p: Packet, r: FillReport, again: () => void) {
  host?.remove();
  host = document.createElement('borderless-fill');
  const root = host.attachShadow({ mode: 'open' }), sheet = new CSSStyleSheet();
  sheet.replaceSync(CSS_TEXT);
  root.adoptedStyleSheets = [sheet];
  const close = el('button', null, 'Close'), more = el('button', null, 'Fill again');
  close.type = more.type = 'button';
  close.addEventListener('click', () => host?.remove());
  more.addEventListener('click', again);
  const box = el('section', 'box',
    el('h2', null, 'Borderless filled this form'),
    el('p', 'role', p.title),
    r.filled.length ? el('details', 'ok', el('summary', null, `Filled · ${r.filled.length}`), listOf(r.filled)) : null,
    r.failed.length ? el('div', 'no', el('h3', null, `Not filled · ${r.failed.length}`), listOf(r.failed.map((f) => el('span', null, f.label, el('span', 'why', ` · ${f.why}`))))) : null,
    r.left.length ? el('div', null, el('h3', null, `Left for you · ${r.left.length}`), listOf(r.left)) : null,
    el('p', 'sure', 'Nothing was sent. Check every box, answer what is left, and press the form’s own button yourself.'),
    el('div', 'row', more, close));
  box.setAttribute('role', 'status');
  box.setAttribute('aria-label', 'Borderless: what was filled in this form');
  root.append(box);
  document.documentElement.append(host);
}
