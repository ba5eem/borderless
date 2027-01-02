// Turns Baby mode on and off (handsfree.ts), which loads the first time.

import { isBabyShortcut, startsInBabyMode } from './babymode.ts';
import { toast } from './toast.ts';
import { shell } from './shell.ts';
import type { HandsFree } from './handsfree.ts';
import type { Handoff } from './nav.ts';

// Baby mode (#447): say a number or a name instead of pressing. Loaded when it is first turned on.
let hands: Promise<HandsFree> | null = null, handsNow: HandsFree | null = null;
export const babyMode = (on?: boolean, { listen = false } = {}) => { (hands ??= import('./handsfree.ts').then((m) => m.createHandsFree({ roots: () => shell?.roots() ?? [] }))).then((x) => { handsNow = x; x.toggle(on); if (listen) x.listen(); }).catch((err) => { hands = null; console.warn('Baby mode:', err); toast('Baby mode could not be loaded. Check your connection and try again.', { ms: 6000 }); }); };
/** At the start: when you set it so, or when it was on before the page loaded itself again (#544). */
export const startBaby = (before: Handoff['baby']) => { if (startsInBabyMode() || before) babyMode(true, { listen: before === 'listening' }); };
/** How it is now, for a reload. */
export const babyState = (): Handoff['baby'] => (handsNow?.on() ? (handsNow.listening() ? 'listening' : 'on') : undefined);
// Before the box for what you say, which keeps its keys to itself.
document.addEventListener('keydown', (e) => { if (!isBabyShortcut(e) || e.repeat) return; e.preventDefault(); e.stopPropagation(); babyMode(); }, true);
