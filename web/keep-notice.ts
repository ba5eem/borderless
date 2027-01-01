// The notice that stays while this browser does not keep what you do (#459, #460).

import { h } from './dom.ts';
import { onTrouble, retryNow } from './keeper.ts';
import type { Trouble } from './keeper.ts';

const TEXT: Record<Trouble, string> = {
  read: 'Borderless could not read what this browser keeps for you, so your applications, notes, watchlist or preferences may look empty here. Nothing is written over them. Borderless keeps trying.',
  write: 'Your latest changes are not saved yet: this browser did not store them, perhaps because its disk is full. Keep this tab open. Borderless keeps trying.',
  none: 'This browser does not let Borderless store anything. What you do here is gone when you close this tab.',
};

/** Shows it when something fails and takes it away once all of it worked. `back` runs when the kept data could be read after all. */
export function keepNotice(back: () => void) {
  let el: HTMLElement | null = null, shown: Trouble | null = null;
  const close = () => { el?.remove(); el = null; };
  onTrouble((now, was) => {
    if (was === 'read' && now !== 'read') back();
    if (now === shown) return;
    shown = now;
    close();
    if (!now) return;
    el = h('div', { class: 'toast kept in', role: 'alert' }, h('span', null, TEXT[now]),
      now === 'none' ? null : h('button', { class: 'jb', type: 'button', onclick: () => { retryNow(); } }, 'Try again'),
      h('button', { class: 'jb', type: 'button', onclick: close }, 'Hide'));
    // In the top layer, over an open dialog, as the short notices are (issue.ts toast).
    if (typeof el.showPopover === 'function') el.popover = 'manual';
    document.body.append(el);
    el.showPopover?.();
  });
}
