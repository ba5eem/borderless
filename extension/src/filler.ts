// Runs on the application pages of Greenhouse and Lever, also where an employer shows one inside its
// own site. It asks the background part whether an application is waiting for this very form, fills
// it, shows what happened, and tells Borderless. On any other page it does nothing.

import { formAt, type Packet } from '../../web/apply/packet.ts';
import { fillForm, formIsThere } from './fill.ts';
import { showPanel } from './panel.ts';
import type { TakeAnswer, ToBackground, ToPage, WhereAnswer } from './messages.ts';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
async function waiting(): Promise<Packet | null> {
  // The tab opens a moment before the background part has put the application down: ask a few times.
  for (let i = 0; i < 4; i++) {
    const a = await chrome.runtime.sendMessage({ type: 'take' }).catch(() => null) as TakeAnswer | null;
    if (a && 'packet' in a) return a.packet;
    await sleep(400);
  }
  return null;
}
let busy = false;
/** Fills once. A press while it is filling does nothing: two at a time would open and close each other's lists (#561). */
async function run(p: Packet) {
  if (busy) return;
  busy = true;
  try {
    const report = await fillForm(p);
    showPanel(p, report, () => { run(p).catch((err) => console.warn(err)); });
    await chrome.runtime.sendMessage({ type: 'done', report }).catch(() => {});
  } finally { busy = false; }
}
/** In this page's memory, for “Fill again”: the background part has let go of it once the form is filled. */
let given: Packet | null = null;
// This page goes away. The form may load again (an error, a next step) and has to be filled anew, so the background part gets it back, for seconds (#580).
// Twice: that part may be asleep, and wakes too late for what a page says as it goes (pagehide); beforeunload comes while the next page is still on its way.
for (const going of ['beforeunload', 'pagehide']) window.addEventListener(going, () => {
  if (given) try { chrome.runtime.sendMessage({ type: 'back', packet: given } satisfies ToBackground).catch(() => {}); } catch { /* the extension was taken out or updated */ }
});
// Woken only then, the background part can take longer to start than the next page takes to come, and what was said to it is lost with this page.
// So it is woken before: by your press, which comes before every send, next step or reload, or when the pointer leaves the page for the browser's own buttons.
let woken = 0;
const wake = (e: Event) => {
  if (!given || !e.isTrusted || Date.now() - woken < 1000) return;
  woken = Date.now();
  try { chrome.runtime.sendMessage({ type: 'awake' } satisfies ToBackground).catch(() => {}); } catch { /* as above */ }
};
for (const sign of ['pointerdown', 'keydown']) window.addEventListener(sign, wake, { capture: true, passive: true });
document.documentElement.addEventListener('pointerleave', wake);
// The toolbar popup asks what this page is. Only a form answers; the role's title is the only thing it says of the application.
chrome.runtime.onMessage.addListener((message, _sender, respond) => {
  const m = message as ToPage | null, at = formAt(location.href);
  if (!at) return;
  if (m?.type === 'where') respond({ at: 'form', system: at.system, title: given?.title ?? null } satisfies WhereAnswer);
  if (m?.type === 'again' && given) run(given).catch((err) => console.warn(err));
});
async function start() {
  if (!formAt(location.href)) return;
  const p = given = await waiting();
  if (!p) return;
  for (let i = 0; i < 60 && !formIsThere(p.system); i++) await sleep(500);
  if (!formIsThere(p.system)) return;
  await sleep(1200); // the page finishes drawing its boxes
  await run(p);
}
start().catch((err) => console.warn(err));
