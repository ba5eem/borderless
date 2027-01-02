// Keeps one value of the browser's store in step with what the page holds (#459, #460). The tracker, your
// marks and notes (mine.ts), the watchlist, your profile, layout and focus each hold their value in memory. Here
// is what that needs to be safe:
//
//   - A read that failed is not an empty store. Nothing is written until a read has worked.
//   - A write that failed is not done. It is tried again, and the page says so until it worked.
//   - Another tab may have changed the value since (#535). Only what this tab changed is put into what
//     is stored at that moment, and the other tabs are told and take it over, so none writes an old copy back.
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
/** How long before the next try, after `tries` that failed. The last wait goes on. */
const waitOf = (waits: number[], tries: number) => waits[tries] ?? waits.at(-1) ?? 0;
/** A store that gives no answer for this long is trouble as well. What it answers later still counts. */
const SLOW_MS = 10_000;
/** A timer that does not keep a test running. */
const later = (fn: () => unknown, ms: number) => { const t = setTimeout(fn, ms); (t as { unref?(): void }).unref?.(); return t; };

// ---------- two tabs, one value (#535) ----------
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
// An employer's id can be a word every plain object knows, such as "constructor" (#471).
const own = (o: unknown, k: string) => (isObj(o) && Object.hasOwn(o, k) ? o[k] : undefined);
const keysOf = (...os: unknown[]) => [...new Set(os.flatMap((o) => (isObj(o) ? Object.keys(o) : [])))];
/** The same value. A field that is undefined is one that is not there. */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]));
  return isObj(a) && isObj(b) && keysOf(a, b).every((k) => same(own(a, k), own(b, k)));
}
/** The fields of a form that are not as they were when it was drawn: only what you changed is saved over what another tab did meanwhile. */
export const edited = <T extends object>(now: T, was: T): Partial<T> => Object.fromEntries(Object.entries(now).filter(([k, v]) => !same(v, was[k as keyof T]))) as Partial<T>;
/** A list in the order of `mine`, without what the other side took out and with what it added. */
function mergeList(base: unknown[], mine: unknown[], stored: unknown[]) {
  const set = (l: unknown[]) => new Set(l.map((x) => JSON.stringify(x))), was = set(base), here = set(mine), there = set(stored);
  return [...mine.filter((x) => { const k = JSON.stringify(x); return there.has(k) || !was.has(k); }), ...stored.filter((x) => { const k = JSON.stringify(x); return !here.has(k) && !was.has(k); })];
}
/**
 * What `mine` and `stored` each changed since `base`, the value both began with, in one. It is that older value which
 * tells a star taken off here from one put on elsewhere, so nothing extra is stored for what was removed.
 *   depth: how many levels of objects are merged field by field; what is deeper, a list too, counts as one thing.
 *   pick: decides where both changed the same thing. Otherwise an edit goes before a removal, then `mine`, the later one.
 */
export function merge3<T>(base: unknown, mine: T, stored: unknown, depth: number, pick: (mine: unknown, stored: unknown) => unknown = (x) => x): T {
  if (same(mine, base)) return stored as T;
  if (same(stored, base) || same(mine, stored) || stored === undefined) return mine;
  if (mine === undefined) return stored as T;
  if (depth > 0 && Array.isArray(mine) && Array.isArray(stored)) return mergeList(Array.isArray(base) ? base : [], mine, stored) as T;
  if (depth <= 0 || !isObj(mine) || !isObj(stored)) return pick(mine, stored) as T;
  const out: Record<string, unknown> = Object.create(null);
  for (const k of keysOf(mine, stored)) { const v = merge3(own(base, k), own(mine, k), own(stored, k), depth - 1, pick); if (v !== undefined) out[k] = v; }
  return out as T;
}
export interface Sync<V> {
  /** See merge3. */
  depth: number;
  pick?(mine: unknown, stored: unknown): unknown;
  /** Another tab changed something: what the page holds from now on, its own unsaved changes included. */
  adopt(now: V): unknown;
  /** Marks what is about to be stored, when it has something new: on the merged value, and on what the page holds. */
  stamp?(next: V, was: V | undefined): void;
}

export interface KeeperOptions<K extends keyof KvSchema> {
  /** Called once, with what the first working read found. What you did before it goes on top (#394). */
  take(saved: KvSchema[K] | undefined): unknown;
  /** What to store now. */
  value(): KvSchema[K];
  /** Called after each write that worked. */
  stored?(): void;
  waits?: number[];
  /** Changes made in several tabs at once are all kept. */
  sync: Sync<KvSchema[K]>;
}
export type Keeper = ReturnType<typeof createKeeper>;
export function createKeeper<K extends keyof KvSchema>(key: K, { take, value, stored, waits = WAITS, sync }: KeeperOptions<K>) {
  type V = KvSchema[K];
  /** What is stored, as this tab last knew it. */
  let base: V | undefined;
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(`borderless-kv:${key}`) : null;
  (channel as { unref?(): void } | null)?.unref?.(); // Node's, so a test can end
  if (channel) channel.onmessage = () => { void reread(); };
  /** `now` is stored. What the page changed since it held `from` stays, on top of it. */
  function settle(from: V | undefined, now: V) {
    base = now;
    const live = value(), next = merge3(from, live, now, sync.depth, sync.pick);
    if (!same(live, next)) sync.adopt(structuredClone(next));
  }
  /** Puts what this tab changed into what is stored at that moment. */
  async function mergeIn() {
    let mine!: V, next!: V, news = true;
    await store.update('kv', key, ((was: V | undefined) => {
      mine = structuredClone(value());
      next = merge3(base, mine, was, sync.depth, sync.pick) ?? mine;
      news = !same(next, was);
      if (news) sync.stamp?.(next, was);
      return next;
    }) as never);
    settle(mine, next);
    if (news) channel?.postMessage('changed');
  }
  /**
   * Takes over what another tab stored. The browser answers reads and writes of one store in the order they were asked
   * for, so what this finds is never older than `base`.
   */
  async function reread() {
    if (reading) await reading;
    if (!ready) return;
    let now: V | undefined;
    try { now = await store.get('kv', key) as V | undefined; } catch { return; } // no harm: the next write starts from what is stored
    if (now !== undefined) settle(base, now);
  }
  let ready = false, dirty = false, asked = 0, tries = 0, reading: Promise<void> | null = null, queued: Promise<unknown> | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const again = () => { clearTimeout(timer ?? undefined); timer = null; return ready ? (dirty ? save() : undefined) : load(); };
  function failed(err: unknown, t: 'read' | 'write') {
    // Another tab erased or restored everything: this one is about to reload, and its copy must not go back.
    if (store.isReset(err)) return;
    if (!timer) timer = later(again, waitOf(waits, tries++));
    mark(key, t);
  }
  const worked = () => { clearTimeout(timer ?? undefined); timer = null; tries = 0; mark(key, null); };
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
    base = structuredClone(saved);
    await take(saved);
    if (dirty) save();
  }
  /** Reads what is stored. Settles after the first try, also when that failed: the page goes on without it. */
  const load = (): Promise<void> => (reading ??= read().finally(() => { reading = null; }));

  /** Stores the value as it is now, or as soon as that is possible. Never rejects. */
  async function save(): Promise<unknown> {
    dirty = true;
    if (reading) return (queued ??= reading.then(() => { queued = null; return ready && dirty ? save() : undefined; }));
    if (!ready) return undefined; // the next read that works writes it
    if (typeof indexedDB === 'undefined') return mark(key, 'none');
    const n = ++asked;
    try { await slow('write', mergeIn()); } catch (err) { return failed(err, 'write'); }
    if (n === asked) { dirty = false; worked(); }
    stored?.();
    return undefined;
  }
  retries.add(again);
  return {
    load, save, reread,
    /** A read has worked, so what the page holds is all there is. */
    get ready() { return ready; },
    /** Something is not stored yet. */
    get dirty() { return dirty; },
  };
}

/** What is still to be written for each key, oldest first, and when it is tried again. */
interface Queue { todo: (() => Promise<unknown>)[]; busy: Promise<void> | null; timer: ReturnType<typeof setTimeout> | null; tries: number }
const queues = new Map<string, Queue>();
/**
 * A write for what is kept outside a keeper (chats, habits, layout, Quick apply, ...): when it fails the page says so
 * and it is tried again, before later ones for the same key (#459). Settles after the first try and never rejects.
 * `whole`: it writes all of the value, so it replaces the ones before it. Otherwise it is a change made with
 * store.update to what is stored then, and each one counts.
 */
export function keep(key: string, write: () => Promise<unknown>, { whole = false, waits = WAITS } = {}): Promise<void> {
  const had = queues.get(key), first = !had, q: Queue = had ?? { todo: [], busy: null, timer: null, tries: 0 };
  if (first) queues.set(key, q);
  if (typeof indexedDB === 'undefined') { mark(key, 'none'); return Promise.resolve(); }
  const run = (): Promise<void> => (q.busy ??= (async () => {
    clearTimeout(q.timer ?? undefined); q.timer = null;
    for (let next = q.todo[0]; next; next = q.todo[0]) {
      try { await next(); } catch (err) {
        // Erased or restored in another tab: this one is about to reload, and its changes must not go back.
        if (store.isReset(err)) { q.todo = []; return; }
        // The change itself is wrong, not the store: trying again would hold up the others for ever.
        if (store.isBadChange(err)) { console.error(err); q.todo.shift(); continue; }
        q.timer = later(run, waitOf(waits, q.tries++));
        mark(key, 'write');
        return;
      }
      const at = q.todo.indexOf(next);
      if (at >= 0) q.todo.splice(at, 1); // a newer whole value may have replaced it meanwhile
    }
    q.tries = 0;
    mark(key, null);
  })().finally(() => { q.busy = null; }));
  if (first) retries.add(() => (q.todo.length ? run() : undefined));
  if (whole) q.todo = [write]; else q.todo.push(write);
  return q.busy ? q.busy.then(() => (q.todo.includes(write) && !q.timer ? run() : undefined)) : run();
}
