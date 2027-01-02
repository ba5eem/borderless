// Browser storage for everything personal (PROJECT.md §15.4). It lives in this browser's
// IndexedDB and is never sent to the Borderless server.
//
//   kv      settings, profile, watchlist/applied/notes, spend, last visit
//   labels  worldwide check per posting version   key `${postingId}:${hash}`
//   fits    fit score per posting version+profile key `${postingId}:${hash}:${profileHash}`
//   pages   roles read from a careers page         key `${companyId}:${pageHash}`

import { FORMAT, VERSION, STORES, NOT_IN_BACKUP, validateBackup, mergeKv, withoutKeys, withKeysOf, looseFiles } from './backup.ts';
import { pruneExpiredJobs } from './sources.ts';
import type { Weights } from './effort.ts';
import type { Chats } from './chat/talks.ts';
import type { BackupFile, Prefer, StoreName } from './backup.ts';
import type { NewRole } from './newjobs.ts';
import type { LocalResearch } from './research/local.ts';
import type { LegacySettings, ResearchSettings } from './research/research.ts';
import type { HabitData } from './breaks.ts';
import type { FocusData } from './focus.ts';
import type { ProviderConfig, ProviderId } from './llm/providers.ts';
import type { WatchlistData } from './watchlist.ts';
import type { LayoutPrefs } from './layout.ts';
import type { SavedSearch } from './searches.ts';
import type { Career } from './career.ts';
import type { QuickApplyData } from './apply/types.ts';
import type { DiscData } from './disc-store.ts';
import type { Experiment, SavedIdeas, Snapshot } from './apps-insight-store.ts';
import type { Insights } from './insights.ts';
import type { SavedPrep } from './interview.ts';
import type { AiLabel, Day, Doc, Draft, Fit, IsoTime, Job, LegacyMine, Mine, PageRead, Profile, Sealed, Settings, TrackerData } from './types.ts';

/** The browser cache with the last hiring data (pulse.ts, #405). Named here because erasing everything deletes it. */
export const PULSE_CACHE = 'borderless-pulse';

/** What is under each key of the `kv` store. Anything read may come from an older version. */
export interface KvSchema {
  dbGeneration: string;
  settings: Settings;
  vaultKey: CryptoKey;
  llm: LlmChoice;
  profile: Partial<Profile>;
  mine: Partial<Mine> & LegacyMine;
  tracker: Partial<TrackerData>;
  spend: Record<string, number>;
  lastVisit: Day;
  lastRun: LastRun;
  documents: Record<string, Doc>;
  workspace: Record<string, Draft>;
  interviewPrep: Record<string, SavedPrep>;
  career: Career;
  quickApply: QuickApplyData;
  chats: Chats;
  /** The words of the postings you applied to, and the changes you are trying (apps-insight-store.ts, #416). */
  snapshots: Record<string, Snapshot>;
  experiments: Record<string, Experiment>;
  insightIdeas: SavedIdeas | null;
  disc: DiscData;
  insights: Insights;
  applications: { remindedDay: Day | null; sort?: string };
  watchlist: Partial<WatchlistData>;
  layout: LayoutPrefs;
  layoutViews: Record<string, LayoutPrefs>;
  savedSearches: Record<string, SavedSearch>;
  /** What counts how much in Overall opportunity (effort.ts, #501). */
  effortWeights: Weights;
  setup: { at: IsoTime; how?: string; steps?: string[] };
  tourSeen: IsoTime;
  focus: Partial<FocusData>;
  habits: HabitData;
  closeness: { on: boolean };
  newJobsMark: number;
  newJobsSeen: number;
  newJobsRecent: NewRole[];
  research: Partial<Omit<ResearchSettings, 'modes'>> & { modes?: Partial<ResearchSettings['modes']> };
  researchSeen: [key: string, at: number][];
  researchTokens: Record<string, Sealed>;
  researchLocal: Partial<LocalResearch>;
  hiringcafe: LegacySettings;
  hiringcafeSeen: string[];
  [file: `docfile:${string}`]: { type: string; data: string };
}
/** The AI service chosen in Settings, and what was typed for each (ai-ui.ts). */
export interface LlmChoice { provider: ProviderId; services: Partial<Record<ProviderId, LlmService>> }
export interface LlmService { sealed?: Sealed; fast?: string; strong?: string; prices?: ProviderConfig['prices'] }
export interface LastRun { at: IsoTime; usd: number; counts: { labels: number; fits: number; pages: number }; skipped: number; stopped: string | null }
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

/** Deletes the files no document names any more, which a failed write could leave before #381. */
export const pruneFiles = () => write(['kv'], (tx) => {
  const os = tx.objectStore('kv'), docs = os.get('documents'), keys = os.getAllKeys();
  keys.onsuccess = () => { for (const k of looseFiles(docs.result, keys.result as string[])) os.delete(k); };
});

const isPlainObject = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Every entry of a store as a Map. */
export async function all<S extends StoreName>(store: S): Promise<Map<string, Value<S, Key<S>>>> {
  const db = await open();
  const os = db.transaction(store).objectStore(store);
  const [keys, values] = await Promise.all([done(os.getAllKeys()), done(os.getAll())]);
  return new Map(keys.map((k, i): [string, Value<S, Key<S>>] => [k as string, values[i]]));
}

// Kept out of backups (backup.ts NOT_IN_BACKUP): the browser's own encryption key and anything
// sealed with it (they would not open in another browser anyway), research tokens for MCP
// servers, and the database generation. The AI service you chose goes in, without its keys (#395).

/** False for a research result whose provider's retention has run out (expiresAt). */
export const notExpired = (p: Pick<Job, 'expiresAt'> | null | undefined, now = Date.now()) => !(p?.expiresAt && Date.parse(p.expiresAt) < now);

/** Everything, for a backup file. The Claude key is left out unless passed in (in plain text). */
export async function exportAll({ apiKey = '' } = {}) {
  const out = { format: FORMAT, version: VERSION, exportedAt: new Date().toISOString() } as BackupFile & Record<StoreName, Record<string, any>>;
  for (const s of STORES) out[s] = Object.fromEntries(await all(s));
  for (const k of [...NOT_IN_BACKUP, ...looseFiles(out.kv.documents, Object.keys(out.kv))]) delete out.kv[k];
  if (out.kv.llm) out.kv.llm = withoutKeys(out.kv.llm);
  // Research results past their retention are hidden, so they are not exported either (#120),
  // nor tracked roles from them you never acted on (#156).
  if (Array.isArray(out.kv.newJobsRecent)) out.kv.newJobsRecent = out.kv.newJobsRecent.filter((p) => notExpired(p));
  if (out.kv.tracker?.jobs) pruneExpiredJobs(out.kv.tracker);
  if (out.kv.settings) out.kv.settings = { ...out.kv.settings, apiKey: apiKey || undefined, apiKeySealed: undefined };
  return out;
}

export interface ImportOptions {
  restoreKey?: ((key: string, keyMode?: Settings['keyMode']) => Partial<Settings> | Promise<Partial<Settings>>) | null;
  mode?: 'merge' | 'replace';
  prefer?: Prefer;
  /** This tab holds a Claude key of its own (“This tab only”), which storage does not show. */
  tabKey?: boolean;
  lock?: boolean;
}
/**
 * Restores a backup (#158). The whole file is checked first (backup.ts validateBackup) and
 * written in one transaction, so a damaged file or a failed write leaves everything as it was.
 *   mode 'merge' (default): adds to what is here; where both have an entry, `prefer` says which
 *     wins: 'backup' or 'local'. Applications, watchlist, notes and saved views merge entry by entry.
 *   mode 'replace': this browser's data is replaced by the file's (its own keys and tokens stay).
 * A Claude key in the file is never stored here in plain text (#124): it goes to
 * restoreKey(key, keyMode), which keeps it for this tab or seals it and returns the settings
 * fields to store with it. Without restoreKey it is dropped. A file without a key never changes
 * the key, or how it is kept, in this browser; nor does one with a key when this browser has its
 * own and `prefer` is 'local' (#363). With `lock` (Settings, which reloads next), other
 * open tabs reload and this tab writes nothing more, so no copy held in memory goes over it.
 */
export async function importAll(data: unknown, { restoreKey = null, mode = 'merge', prefer = 'backup', tabKey = false, lock = false }: ImportOptions = {}): Promise<number> {
  const check = validateBackup(data);
  if (!check.ok) throw new Error(check.errors[0]);
  const current = {} as Record<StoreName, Record<string, any>>;
  for (const s of STORES) current[s] = Object.fromEntries(await all(s));
  const incoming = {} as Record<StoreName, Record<string, any>>;
  for (const s of STORES) incoming[s] = { ...((data as BackupFile)[s] ?? {}) };
  for (const k of NOT_IN_BACKUP) delete incoming.kv[k];
  if (incoming.kv.llm) incoming.kv.llm = withoutKeys(incoming.kv.llm);

  // The key: decided here, before anything is written.
  const cur = current.kv.settings;
  let adopted: Partial<Settings> | null = null; // the file's key, where this browser has none
  if (isPlainObject(incoming.kv.settings)) {
    const { apiKey, apiKeySealed, ...rest } = incoming.kv.settings;
    const keep = { keyMode: cur?.keyMode ?? rest.keyMode, apiKey: cur?.apiKey, apiKeySealed: cur?.apiKeySealed };
    if (!apiKey) incoming.kv.settings = { ...rest, ...keep };
    else if (mode === 'merge' && prefer === 'local' && cur) {
      incoming.kv.settings = { ...rest, ...keep };
      if (!tabKey && !cur.apiKey && !cur.apiKeySealed && restoreKey) adopted = { ...rest, ...cur, keyMode: rest.keyMode ?? cur.keyMode, ...await restoreKey(String(apiKey), rest.keyMode) };
    }
    else incoming.kv.settings = { ...rest, ...(restoreKey ? await restoreKey(String(apiKey), rest.keyMode) : {}) };
  }

  let kv = incoming.kv;
  if (mode === 'merge') kv = mergeKv(current.kv, incoming.kv, prefer).kv;
  else if (kv.llm) kv.llm = withKeysOf(kv.llm, current.kv.llm);
  if (adopted) kv.settings = adopted;
  // Other tabs read the history back only if it is newer than theirs.
  if (isPlainObject(kv.tracker)) kv.tracker = { ...kv.tracker, rev: Math.max(current.kv.tracker?.rev ?? 0, kv.tracker.rev ?? 0) + 1 };
  if (mode === 'replace') {
    for (const k of [...NOT_IN_BACKUP, 'settings', 'llm']) if (current.kv[k] !== undefined && kv[k] === undefined) kv[k] = current.kv[k];
  }
  const next = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
  let n = 0;
  await write(STORES, (tx) => {
    for (const s of STORES) {
      const os = tx.objectStore(s);
      if (mode === 'replace') { os.clear(); if (s === 'kv') for (const k of NOT_IN_BACKUP) if (current.kv[k] !== undefined && k !== GEN) os.put(current.kv[k], k); }
      const entries = Object.entries(s === 'kv' ? kv : incoming[s]);
      if (mode === 'merge' && s !== 'kv' && prefer === 'local') for (let i = entries.length - 1; i >= 0; i--) if (entries[i][0] in current[s]) entries.splice(i, 1);
      for (const [k, v] of entries) os.put(v, k);
      n += entries.length;
    }
    // With lock, a new generation: writes other tabs still hold from before are dropped, and they reload.
    if (lock) tx.objectStore('kv').put(next, GEN);
  });
  // With lock (the page reloads next), nothing this tab still holds in memory is written over it.
  if (lock) { gen = next; stale = true; channel?.postMessage('restored'); }
  return n;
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
