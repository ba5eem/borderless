// What a press on the extension's button in the toolbar shows (#506): what it does on the page in front,
// and the steps. The button is not needed to fill a form. It asks the extension's own part in that
// page, if there is one, so it needs no right to read your tabs; any other page is one it does nothing on.

import type { ToPage, WhereAnswer } from './messages.ts';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, ...kids: (Node | string)[]) => { const n = document.createElement(tag); n.append(...kids); return n; };
const NAME = { greenhouse: 'Greenhouse', lever: 'Lever' };
const button = (text: string, onclick: () => unknown) => { const b = el('button', text); b.type = 'button'; b.addEventListener('click', onclick); return b; };
/** The first site it was built for. */
const site = () => (chrome.runtime.getManifest().content_scripts ?? []).find((c) => (c.js ?? []).includes('bridge.js'))?.matches?.[0]?.replace(/\*$/, '');
const STEPS = () => el('ol',
  el('li', 'In Borderless, press ⚡ Quick apply on a role and go through its steps.'),
  el('li', 'Press “Looks right: fill the form for me”. The form opens in a new tab.'),
  el('li', 'It is filled by itself in a few seconds. Read it, do what is left, and press the form’s own Submit button.'));

export function view(w: WhereAnswer | null, act: { again(): unknown; open(): unknown }): Node[] {
  if (w?.at === 'form' && w.title !== null) return [el('h1', 'This form was filled from Borderless'), el('p', w.title), el('p', 'Look for the box in the corner: it says what was filled and what is left for you. Nothing was sent.'), button('Fill it again', act.again)];
  if (w?.at === 'form') return [el('h1', `A ${NAME[w.system]} form, which it can fill`), el('p', 'No application was handed over for this tab, so there is nothing to put in. Start from Borderless:'), STEPS(), button('Open Borderless', act.open)];
  if (w?.at === 'borderless') return [el('h1', 'Ready'), el('p', 'You do not need this button. Everything starts on the page:'), STEPS()];
  return [el('h1', 'Nothing to do on this page'), el('p', 'It fills application forms on Greenhouse and Lever, from what you approved in Borderless. Ashby, Workable and the others it does not know: there you copy your answers over from Quick apply.'), STEPS(), button('Open Borderless', act.open),
    Object.assign(el('p', 'Just installed it? Reload the Borderless tab once.'), { className: 'mut' })];
}

async function start() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const ask = (m: ToPage) => (tab?.id === undefined ? Promise.resolve(null) : chrome.tabs.sendMessage(tab.id, m).catch(() => null));
  const w = await ask({ type: 'where' }) as WhereAnswer | null;
  const note = Object.assign(el('p', `It never presses a form’s button. Version ${chrome.runtime.getManifest().version}.`), { className: 'mut' });
  document.getElementById('popup')?.replaceChildren(...view(w ?? null, {
    again: () => { void ask({ type: 'again' }); window.close(); },
    open: () => { const url = site(); if (url) void chrome.tabs.create({ url }); window.close(); },
  }), note);
}
start().catch((err) => console.warn(err));
