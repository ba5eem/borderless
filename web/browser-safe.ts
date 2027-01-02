// What a browser may refuse: Web Storage in a strict privacy mode throws as soon as it is touched, and
// WebCrypto is there only on HTTPS and on localhost. These stand-ins keep the app working without
// them (#355); keeping a key is vault.ts.

import type { Day } from './types.ts';

/** sessionStorage or localStorage, or this page's memory for what the browser would not take. */
function guarded(storage: () => Storage) {
  const memory = new Map<string, string>();
  return {
    get(key: string): string | null { try { return memory.get(key) ?? storage().getItem(key); } catch { return null; } },
    /** → false when it will be gone at the next reload. */
    set(key: string, value: string): boolean {
      try { storage().setItem(key, value); memory.delete(key); return true; } catch { memory.set(key, value); return false; }
    },
    del(key: string): void { memory.delete(key); try { storage().removeItem(key); } catch { /* blocked: nothing is there */ } },
    /** Whether what is under this key outlives a reload. */
    lasts: (key: string) => !memory.has(key),
  };
}
/** Kept for this tab only. */
export const tab = guarded(() => sessionStorage);
/** Kept in this browser, shared by its tabs. Never for a key. */
export const device = guarded(() => localStorage);

/** The local calendar day, YYYY-MM-DD, so "today" starts at midnight where you are. */
export const localDay = (t: Date | number | string = new Date()): Day => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** Whether this page can encrypt at all. */
export const canSeal = (): boolean => !!globalThis.crypto?.subtle;

/** A random id, also where crypto.randomUUID is missing. */
export function newId(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return [...b].map((x, i) => (i === 6 ? x & 15 | 64 : i === 8 ? x & 63 | 128 : x).toString(16).padStart(2, '0')).join('').replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
}

/** 16 hex digits that change when the text does, to notice changes with; nothing secret rests on it. */
export async function shortHash(text: string): Promise<string> {
  const hex = (n: number, width: number) => n.toString(16).padStart(width, '0');
  if (canSeal()) return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].slice(0, 8).map((b) => hex(b, 2)).join('');
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return hex(a >>> 0, 8) + hex(b >>> 0, 8);
}
