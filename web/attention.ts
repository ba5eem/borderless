// Whether the person is in the middle of something: nothing may then open by itself, take what is typed or cover what is read.

import { build } from './layout-switch.ts';
import { modes } from './modes.ts';
import { apps, chat, layout } from './parts.ts';
import { shell } from './shell.ts';

/** The tour, explaining a chart, picking parts for an issue, or a sheet of the phone layout is over the page (#545). */
export const modeOn = () => modes.on('tour', 'help', 'pick') || !!shell?.sheetOpen();
/**
 * In the middle of a conversation in Chat. Chat can be open all day, so it alone does not hold a break back for ever: a
 * break waits until you have not pressed or typed anything there for a minute.
 */
let touchedAt = 0;
for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, () => { touchedAt = Date.now(); }, { capture: true, passive: true });
const chatting = () => !!chat?.isOpen && Date.now() - touchedAt < 60_000;
/** When a break must wait (#413): a dialog, a mode or a question is open, you are in a conversation, the layout is being changed, or you typed just now. */
let typedAt = 0;
// What stays in sight in a popup stays right under its header, however tall a narrow screen or a long title makes it (#557).
// The popup itself is what scrolls: a box of its own inside would lose its place each time the popup is drawn again.
document.addEventListener('scroll', (e) => {
  const head = e.target instanceof HTMLDialogElement ? e.target.querySelector<HTMLElement>('.shead') : null;
  if (head) (e.target as HTMLElement).style.setProperty('--shead', `${head.offsetHeight}px`);
}, { capture: true, passive: true });
document.addEventListener('input', (e) => { if (!(e.target instanceof HTMLInputElement && /^(?:checkbox|radio|range)$/.test(e.target.type))) typedAt = Date.now(); }, true);
export const underWay = () => !!document.querySelector('dialog[open]') || modeOn() || chatting() || !!layout?.editing || !!build?.stale || apps?.banner.hidden === false || typing();
/** You are writing: nothing may open by itself now and take what you type (#475). */
export const typing = () => Date.now() - typedAt < 20_000;
/** A résumé or letter is open for work. */
export const atResume = () => !!document.querySelector('dialog[open]:is(.docs-dlg, .workspace, .customize)');
