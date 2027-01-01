// Keeps one value of the browser's store in step with what the page holds (#459, #460). The tracker, your
// marks and notes (app.ts) and the watchlist each hold their value in memory and write all of it. Here is
// what that needs to be safe:
//
//   - A read that failed is not an empty store. Nothing is written until a read has worked.
//   - A write that failed is not done. It is tried again, and the page says so until it worked.
//
// keep-notice.ts shows the trouble. No page is needed here, so the tests run it in Node.

import * as store from './store.ts';
import type { KvSchema } from './store.ts';

/** What is wrong: 'read' (not read yet, so nothing is written), 'write' (changes not stored) or 'none' (this browser has no store at all). */
export type Trouble = 'read' | 'write' | 'none';
const troubles = new Map<string, Trouble>(), watchers = new Set<(now: Trouble | null, was: Trouble | null) => void>(), retries = new Set<() => unknown>();
/** The worst of it: an unread history matters most. */
export const trouble = (): Trouble | null => (['none', 'read', 'write'] as const).find((t) => [...troubles.values()].includes(t)) ?? null;
/** Calls fn whenever something fails or works again. */
export const onTrouble = (fn: (now: Trouble | null, was: Trouble | null) => void) => { watchers.add(fn); };
/** Tries everything that failed again, now. */
export const retryNow = () => Promise.all([...retries].map((fn) => fn()));
function mark(key: string, t: Trouble | null) {
  const was = trouble();
  if (t) troubles.set(key, t); else if (!troubles.delete(key)) return;
  for (const fn of watchers) fn(trouble(), was);
}

const WAITS = [2_000, 5_000, 15_000, 60_000];
/** A store that gives no answer for this long is trouble as well. What it answers later still counts. */
const SLOW_MS = 10_000;
/** A timer that does not keep a test running. */
const later = (fn: () => unknown, ms: number) => { const t = setTimeout(fn, ms); (t as { unref?(): void }).unref?.(); return t; };

export interface KeeperOptions<K extends keyof KvSchema> {
  /** Called once, with what the first working read found. What you did before it goes on top (#394). */
  take(saved: KvSchema[K] | undefined): unknown;
  /** What to store now. */
  value(): KvSchema[K];
  /** Called after each write that worked. */
  stored?(): void;
  waits?: number[];
}
export type Keeper = ReturnType<typeof createKeeper>;
export function createKeeper<K extends keyof KvSchema>(key: K, { take, value, stored, waits = WAITS }: KeeperOptions<K>) {
  let ready = false, dirty = false, asked = 0, tries = 0, reading: Promise<void> | null = null, queued: Promise<unknown> | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const again = () => { clearTimeout(timer!); timer = null; return ready ? (dirty ? save() : undefined) : load(); };
  function failed(err: unknown, t: 'read' | 'write') {
    // Another tab erased or restored everything: this one is about to reload, and its copy must not go back.
    if (store.isReset(err)) return;
    if (!timer) timer = later(again, waits[Math.min(tries++, waits.length - 1)]);
    mark(key, t);
  }
  const worked = () => { clearTimeout(timer!); timer = null; tries = 0; mark(key, null); };
  async function slow<T>(t: 'read' | 'write', p: Promise<T>): Promise<T> {
    const s = later(() => mark(key, t), SLOW_MS);
    try { return await p; } finally { clearTimeout(s); }
  }

  async function read() {
    let saved: KvSchema[K] | undefined;
    // With no store there is nothing that could be written over.
    if (typeof indexedDB !== 'undefined') {
      try { saved = await slow('read', store.get('kv', key) as Promise<KvSchema[K] | undefined>); } catch (err) { return failed(err, 'read'); }
    }
    ready = true;
    worked();
    await take(saved);
    if (dirty) save();
  }
  /** Reads what is stored. Settles after the first try, also when that failed: the page goes on without it. */
  const load = (): Promise<void> => (reading ??= read().finally(() => { reading = null; }));

  /** Stores the value as it is now, or as soon as that is possible. Never rejects. */
  async function save(): Promise<unknown> {
    dirty = true;
    if (reading) return (queued ??= reading.then(() => { queued = null; return ready && dirty ? save() : undefined; }));
    if (!ready) return; // the next read that works writes it
    if (typeof indexedDB === 'undefined') return mark(key, 'none');
    const n = ++asked;
    try { await slow('write', store.put('kv', key, value() as never)); } catch (err) { return failed(err, 'write'); }
    if (n === asked) { dirty = false; worked(); }
    stored?.();
  }
  retries.add(again);
  return {
    load, save,
    /** A read has worked, so what the page holds is all there is. */
    get ready() { return ready; },
    /** Something is not stored yet. */
    get dirty() { return dirty; },
    /** What is stored moved on and could not be read: take() gets it before the next write. */
    unread() { ready = false; failed(null, 'read'); },
  };
}
