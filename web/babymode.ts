// How Baby mode is turned on (#447): its keys, and whether it starts with the app. Apart from handsfree.ts, which does the
// work and is loaded only when it is on.

const KEY = 'borderless.babymode';
const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const BABY_SHORTCUT = mac ? '⌥⇧V' : 'Alt+Shift+V';
/** Alt+Shift+V, for voice. */
export const isBabyShortcut = (e: Pick<KeyboardEvent, 'code' | 'altKey' | 'shiftKey' | 'metaKey' | 'ctrlKey'>) => e.code === 'KeyV' && e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey;

/** Whether it starts when Borderless opens, in this browser. */
export function startsInBabyMode() { try { return localStorage.getItem(KEY) === 'start'; } catch { return false; } }
export function setStartsInBabyMode(on: boolean) { try { if (on) localStorage.setItem(KEY, 'start'); else localStorage.removeItem(KEY); } catch { /* private mode */ } }
