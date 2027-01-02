// Opens and leaves Chat (#418) over the rest of the page, and remembers which of the two you use. Small, because every
// visit loads it; Chat itself (ui.ts) loads when it is first opened.

import { modes } from '../modes.ts';
import { sure } from '../sure.ts';
import type { Chat } from './ui.ts';

const MODE_KEY = 'borderless.mode';
const mode = () => { try { return localStorage.getItem(MODE_KEY); } catch { return null; } };
const setMode = (m: 'chat' | 'advanced') => { try { localStorage.setItem(MODE_KEY, m); } catch { /* not remembered */ } };
/** Whether this visit begins in Chat: you used it last, and the address asks for nothing else. theme.js draws the outline by the same rule. */
export const startsInChat = (saved: string | null, hash: string, search: string): boolean => saved === 'chat' && hash.length < 2 && !/[?&](compare|tour)\b/.test(search);
export const beginsInChat = typeof location !== 'undefined' && startsInChat(mode(), location.hash, location.search);

function loadStyle(): Promise<void> {
  return new Promise((ok, bad) => {
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = '/chat/chat.css';
    l.onload = () => ok(); l.onerror = () => { l.remove(); bad(new Error('chat.css did not load')); };
    document.head.append(l);
  });
}

export interface HostContext {
  load(): Promise<Chat>;
  /** Draws the rest of the page again after Chat covered it. */
  redraw(): void;
  failed(): void;
}
export function createChatHost(ctx: HostContext) {
  let chat: Chat | null = null, ready: Promise<Chat> | null = null, on = false, hash = '', state: unknown = null, out: (() => void) | null = null;
  const html = document.documentElement;
  const get = () => (ready ??= Promise.all([ctx.load(), loadStyle()]).then(([c]) => { sure(document.getElementById('app'), 'the page').append(c.el); return chat = c; }).catch((err) => { ready = null; throw err; }));
  /** push: Back leads to where you were. */
  async function enter({ push = true } = {}) {
    if (on) return;
    on = true;
    out = modes.enter('chat', () => leave());
    try {
      // The outline stays until Chat is here on a visit that begins in it.
      if (!push) html.classList.add('chat-on');
      const c = await get();
      if (!on) return;
      setMode('chat');
      hash = location.hash; state = history.state;
      const url = location.pathname + location.search;
      if (push) history.pushState({ chat: 'list' }, '', url); else if (!history.state?.chat) history.replaceState({ chat: 'list' }, '', url);
      html.classList.add('chat-on');
      html.removeAttribute('data-chat');
      await c.open();
    } catch (err) { console.warn('Chat:', err); on = false; out?.(); html.classList.remove('chat-on'); ctx.redraw(); ctx.failed(); }
  }
  function leave({ push = true } = {}) {
    if (!on) return;
    on = false;
    out?.();
    setMode('advanced');
    html.classList.remove('chat-on');
    chat?.close();
    if (push) history.pushState(state, '', location.pathname + location.search + hash);
    ctx.redraw();
  }
  addEventListener('popstate', () => { if (on && !history.state?.chat) leave({ push: false }); else if (!on && history.state?.chat) enter({ push: false }); });
  return { enter, leave, get isOpen() { return on; }, refresh: () => chat?.refresh() };
}
