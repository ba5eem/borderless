// The keys of the issue form (issue.ts). They are heard from the start; the form itself loads for who is signed in.

type KeyPress = Pick<KeyboardEvent, 'code' | 'altKey' | 'shiftKey' | 'metaKey' | 'ctrlKey'>;
const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
/** The shortcut, as it is written on this computer. */
export const SHORTCUT = mac ? '⌥⇧I' : 'Alt+Shift+I';
export const SUBMIT_SHORTCUT = mac ? '⌘↩' : 'Ctrl+Enter';

/** True for the key press that opens a new issue: Alt+Shift+I, which browsers leave alone. */
export const isIssueShortcut = (e: KeyPress) => e.code === 'KeyI' && e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey;

/** Alt+Shift+P: straight to picking on the page, from the form or from anywhere in the app (#259). */
export const PICK_SHORTCUT = mac ? '⌥⇧P' : 'Alt+Shift+P';
export const isPickShortcut = (e: KeyPress) => e.code === 'KeyP' && e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey;
