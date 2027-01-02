// The short notices at the top right (#215, #280, #540): one stack for the page, over an open dialog as well.

import { h } from './dom.ts';
import type { Kid } from './dom.ts';

let stack: HTMLElement | null = null;
/** Puts a notice with the others, one under the other, and the lot over an open dialog as well (#280, #540). One that `stays` is the first. */
export function stackToast(el: HTMLElement, { stays = false } = {}) {
  stack ??= h('div', { class: 'toast-stack', popover: 'manual' });
  if (stays) stack.prepend(el); else stack.append(el);
  if (!stack.isConnected) document.body.append(stack);
  // The last one shown is the one in front: a dialog may have opened since.
  if (typeof stack.showPopover === 'function') { if (stack.matches(':popover-open')) stack.hidePopover(); stack.showPopover(); }
}
/** A notice that slides in at the top right and slides away by itself (#215). */
export function toast(content: Kid, { ms = 3500 } = {}) {
  const el = h('div', { class: 'toast', role: 'status' }, content);
  stackToast(el);
  requestAnimationFrame(() => el.classList.add('in'));
  let timer = setTimeout(go, ms);
  el.addEventListener('pointerenter', () => clearTimeout(timer));
  el.addEventListener('pointerleave', () => { timer = setTimeout(go, 1200); });
  function go() { el.classList.remove('in'); el.addEventListener('transitionend', () => el.remove(), { once: true }); setTimeout(() => el.remove(), 600); }
  return el;
}
