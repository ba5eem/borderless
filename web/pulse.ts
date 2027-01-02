// The hiring data the whole page is drawn from (/api/pulse), and the last copy of it kept in this browser (#405),
// so that coming back from another page of the site draws at once. The server is still asked every time; what it
// says replaces the copy. It is the same public data for everyone: nothing about the person is in it, so it is
// not in a backup. Erase everything deletes it (store.clearAll).

import { PULSE_CACHE } from './store.ts';
import type { Pulse } from './types.ts';

/** Older than this, a copy is not shown, not even for a moment. */
export const KEEP_MS = 7 * 24 * 3_600_000;
/**
 * Goes up by one when /api/pulse changes in a way that older data would break the page: a copy of another
 * shape is not used. Not the app's version: that made everyone wait for the server after every release (#432).
 * test/pulse-shape.test.ts fails when the types of the data change and this does not.
 */
export const PULSE_SHAPE = 1;
const SEEN = 'borderless.drawn';

/** As the server sent it, to tell whether anything changed. */
export interface PulseText { text: string; pulse: Pulse }
const KEY = `/api/pulse?shape=${PULSE_SHAPE}`;
/** The browser's file cache; not there without HTTPS, or where storage is blocked. */
const box = async () => { try { return typeof caches === 'undefined' ? null : await caches.open(PULSE_CACHE); } catch { return null; } };
const read = (text: string): PulseText => ({ text, pulse: JSON.parse(text) as Pulse });

/** The last copy, or null when there is none to use. */
export async function keptPulse(now = Date.now()): Promise<PulseText | null> {
  try {
    const r = await (await box())?.match(KEY);
    const age = now - Number(r?.headers.get('x-kept'));
    if (!r || !(age >= 0 && age < KEEP_MS)) return null;
    const d = read(await r.text());
    return Array.isArray(d.pulse?.companies) ? d : null;
  } catch { return null; }
}

async function keep(text: string, now = Date.now()) {
  try {
    const c = await box();
    if (!c) return;
    for (const old of await c.keys()) if (!old.url.endsWith(KEY)) await c.delete(old);
    await c.put(KEY, new Response(text, { headers: { 'content-type': 'application/json', 'x-kept': String(now) } }));
  } catch { /* full or blocked: the next visit waits for the server, as before */ }
}

/** From the server, and kept for next time. */
export async function fetchPulse(): Promise<PulseText> {
  const r = await fetch('/api/pulse');
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const d = read(await r.text());
  void keep(d.text);
  return d;
}

/** This tab has shown the app: theme.js then holds back the grey outline for a moment on the way back to it. */
export function markDrawn() { try { sessionStorage.setItem(SEEN, '1'); } catch { /* blocked: the outline shows at once */ } }

/** Takes the oldest entries out of a cache until it holds `max`, except those that `stays` names (#555). */
export function trimOldest<K, V>(map: Map<K, V>, max: number, stays: (key: K, value: V) => boolean) {
  for (const [k, v] of map) {
    if (map.size <= max) return;
    if (!stays(k, v)) map.delete(k);
  }
}
