// Browser storage for everything personal (PROJECT.md §15.4). It lives in this browser's
// IndexedDB and is never sent to the Borderless server.
//
//   kv      settings, profile, watchlist/applied/notes, spend, last visit
//   labels  worldwide check per posting version   key `${postingId}:${hash}`
//   fits    fit score per posting version+profile key `${postingId}:${hash}:${profileHash}`
//   pages   roles read from a careers page         key `${companyId}:${pageHash}`

import type { AiLabel, Fit, Job, PageRead } from './types.ts';

export type StoreName = 'kv' | 'labels' | 'fits' | 'pages';
export const STORES: StoreName[] = ['kv', 'labels', 'fits', 'pages'];

/** The browser cache with the last hiring data (pulse.ts, #405). Named here because erasing everything deletes it. */
export const PULSE_CACHE = 'borderless-pulse';

/**
 * What is under each key of the `kv` store. Anything read may come from an older version. Each feature adds its own
 * keys where it keeps them (`declare module './store.ts'`), so that this file knows none of them (#554).
 */
export interface KvSchema {
  dbGeneration: string;
}
type Key<S extends StoreName> = S extends 'kv' ? keyof KvSchema : string;
type Value<S extends StoreName, K> = S extends 'labels' ? AiLabel : S extends 'fits' ? Fit : S extends 'pages' ? PageRead : K extends keyof KvSchema ? KvSchema[K] : never;

const NAME = 'borderless';
let dbp: Promise<IDBDatabase> | null = null;

// Reset everything in one tab must not be undone by another tab that still holds the old data
// in memory (#118). The database carries a random generation id, and every write checks, in
// the same transaction, that it is still the one this tab opened. After a reset it is not: the
// write is dropped, and the tab is told (onReset) so it can stop and reload.
const GEN = 'dbGeneration';
let gen: string | null = null, stale = false;
type ResetWhy = 'reset' | 'restored';
const resetFns = new Set<(why: ResetWhy) => void>();
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('borderless-store') : null;
(channel as { unref?(): void } | null)?.unref?.(); // Node's, so a test can end
if (channel) channel.onmessage = (e) => { if (e.data === 'reset' || e.data === 'restored') markStale(e.data); };
function markStale(why: ResetWhy = 'reset') {
  if (stale) return;
  stale = true;
  for (const fn of resetFns) fn(why);
}
/** Calls fn once, when Reset everything (fn('reset')) or a restore (fn('restored')) has run in another tab. */
export const onReset = (fn: (why: ResetWhy) => void) => { resetFns.add(fn); };

function open(): Promise<IDBDatabase> {
  if (dbp) return dbp;
  dbp = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(NAME, 1);
    req.onupgradeneeded = () => { for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('IndexedDB open blocked'));
  }).then(async (db) => {
    // The browser can close it by itself (disk trouble). The next use opens it again (#459).
    db.onclose = () => { dbp = null; };
    // The generation this tab works in: the one stored, or a new one if there is none yet.
    const tx = db.transaction('kv', 'readwrite');
    const os = tx.objectStore('kv');
    const r = os.get(GEN);
    r.onsuccess = () => {
      // Opened again after everything was reset or restored elsewhere: this tab's copy is old (#118).
      if (gen !== null && r.result !== gen) return markStale(r.result === undefined ? 'reset' : 'restored');
      gen = r.result;
      if (typeof gen !== 'string') os.put(gen = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`, GEN);
    };
    await txDone(tx);
    return db;
  }).catch((err) => { dbp = null; throw err; });
  return dbp;
}

/** A transaction. Safari can lose the connection without saying so: then the next try opens it again (#459). */
function begin(db: IDBDatabase, stores: StoreName | readonly StoreName[], mode: IDBTransactionMode = 'readonly') {
  try { return db.transaction(stores, mode); } catch (err) { if ((err as Error).name === 'InvalidStateError') dbp = null; throw err; }
}
const done = <R>(req: IDBRequest<R>) => new Promise<R>((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
const txDone = (tx: IDBTransaction) => new Promise<unknown>((resolve, reject) => {
  tx.oncomplete = resolve;
  tx.onerror = () => reject(tx.error);
  tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
});

export async function get<S extends StoreName, K extends Key<S>>(store: S, key: K): Promise<Value<S, K> | undefined> {
  const db = await open();
  return done(begin(db, store).objectStore(store).get(key as string));
}

/** What a write fails with when it is dropped because of a reset or a restore: expected, the tab is about to reload. */
const dropped = () => Object.assign(new Error('Borderless was reset in another tab'), { name: 'ResetError' });
export const isReset = (err: unknown) => (err as Error | undefined)?.name === 'ResetError';

/** Runs fn(tx) in a write transaction, unless Reset everything has run since this tab opened the database. */
async function write(stores: StoreName[], fn: (tx: IDBTransaction) => void) {
  const db = await open();
  if (stale) throw dropped();
  const tx = begin(db, [...new Set<StoreName>(['kv', ...stores])], 'readwrite');
  const r = tx.objectStore('kv').get(GEN);
  let old = false;
  r.onsuccess = () => { if (r.result === gen) fn(tx); else { old = true; tx.abort(); markStale(r.result === undefined ? 'reset' : 'restored'); } };
  return txDone(tx).catch((err) => { throw old ? dropped() : err; });
}

export const put = <S extends StoreName, K extends Key<S>>(store: S, key: K, value: Value<S, K>) => write([store], (tx) => { tx.objectStore(store).put(value, key as string); });

export async function putMany<S extends Exclude<StoreName, 'kv'>>(store: S, entries: [string, Value<S, string>][]) {
  if (!entries.length) return;
  return write([store], (tx) => { const os = tx.objectStore(store); for (const [k, v] of entries) os.put(v, k); });
}

export const del = <S extends StoreName>(store: S, key: Key<S>) => write([store], (tx) => { tx.objectStore(store).delete(key as string); });

/** Stores value unless a valid one is there already, in one transaction, so two tabs doing this
 *  at once agree on one. Returns what is stored. */
export async function putIfAbsent<S extends StoreName, K extends Key<S>>(store: S, key: K, value: Value<S, K>, valid: (v: unknown) => boolean = (v) => v !== undefined): Promise<Value<S, K>> {
  let out: Value<S, K>;
  await write([store], (tx) => {
    const os = tx.objectStore(store);
    const r = os.get(key as string);
    r.onsuccess = () => { if (valid(r.result)) out = r.result; else os.put(out = value, key as string); };
  });
  return out!;
}

/**
 * Changes one value in place: fn gets what is stored now, whichever tab wrote it, and returns what
 * to store. also: other entries of the same store to write or delete with it, all or nothing (#381).
 */
export const update = <S extends StoreName, K extends Key<S>>(store: S, key: K, fn: (was: Value<S, K> | undefined) => Value<S, K>, also: { put?: [Key<S>, Value<S, Key<S>>][]; del?: Key<S>[] } = {}) => {
  let bad: { err: unknown } | null = null;
  return write([store], (tx) => {
    const os = tx.objectStore(store), r = os.get(key as string);
    r.onsuccess = () => {
      let next: Value<S, K>;
      try { next = fn(r.result); } catch (err) { bad = { err }; tx.abort(); return; }
      os.put(next, key as string);
      for (const [k, v] of also.put ?? []) os.put(v, k as string);
      for (const k of also.del ?? []) os.delete(k as string);
    };
  }).catch((err) => { throw bad ? Object.assign(new Error((bad.err as Error).message, { cause: bad.err }), { name: 'ChangeError' }) : err; });
};
/** The function given to update() failed, not the store. */
export const isBadChange = (err: unknown) => (err as Error | undefined)?.name === 'ChangeError';

const isPlainObject = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** The `docfile:` keys of files no document names (#381). None when the list itself cannot be read. */
export function looseFiles(documents: unknown, keys: string[]): string[] {
  if (documents !== undefined && !isPlainObject(documents)) return [];
  return keys.filter((k) => k.startsWith('docfile:') && !Object.hasOwn(documents ?? {}, k.slice(8)));
}
/** Deletes the files no document names any more, which a failed write could leave before #381. */
export const pruneFiles = () => write(['kv'], (tx) => {
  const os = tx.objectStore('kv'), docs = os.get('documents'), keys = os.getAllKeys();
  keys.onsuccess = () => { for (const k of looseFiles(docs.result, keys.result as string[])) os.delete(k); };
});

/** Every entry of a store as a Map. */
export async function all<S extends StoreName>(store: S): Promise<Map<string, Value<S, Key<S>>>> {
  const db = await open();
  const os = db.transaction(store).objectStore(store);
  const [keys, values] = await Promise.all([done(os.getAllKeys()), done(os.getAll())]);
  return new Map(keys.map((k, i): [string, Value<S, Key<S>>] => [k as string, values[i]]));
}

/** False for a research result whose provider's retention has run out (expiresAt). */
export const notExpired = (p: Pick<Job, 'expiresAt'> | null | undefined, now = Date.now()) => !(p?.expiresAt && Date.parse(p.expiresAt) < now);

/**
 * One write over every store, all or nothing, for a restore (backup-io.ts). lock: a new generation, so writes other tabs
 * still hold from before are dropped, and they reload; and nothing this tab still holds in memory is written over it.
 */
export async function rewrite(fn: (tx: IDBTransaction) => void, { lock = false } = {}) {
  const next = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
  await write(STORES, (tx) => { fn(tx); if (lock) tx.objectStore('kv').put(next, GEN); });
  if (lock) { gen = next; stale = true; channel?.postMessage('restored'); }
}

/** Deletes everything this site keeps in this browser: every IndexedDB store, plus the
 *  session-only key and any lock in localStorage. The owner's server session is not touched. */
export async function clearAll() {
  const db = await open();
  const tx = db.transaction(STORES, 'readwrite');
  for (const s of STORES) tx.objectStore(s).clear();
  await txDone(tx);
  // Nothing more is written from this tab, and the others stop too.
  stale = true;
  channel?.postMessage('reset');
  try { sessionStorage.clear(); } catch { /* blocked */ }
  try { localStorage.clear(); } catch { /* blocked */ }
  try { await caches.delete(PULSE_CACHE); } catch { /* none kept */ }
}
