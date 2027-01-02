// A backup out of this browser's storage and back into it (#158). Loaded with ⇅ Your data (data-ui.ts), not as the app
// starts (#554). What is in one, and how it meets what is here, is in backup.ts.

import { STORES, all, looseFiles, notExpired, rewrite } from './store.ts';
import { FORMAT, VERSION, NOT_IN_BACKUP, validateBackup, mergeKv, withoutKeys, withKeysOf } from './backup.ts';
import { pruneExpiredJobs } from './sources.ts';
import type { StoreName } from './store.ts';
import type { BackupFile, Prefer } from './backup.ts';
import type { Settings } from './types.ts';

const isPlainObject = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v);

// Kept out of backups (backup.ts NOT_IN_BACKUP): the browser's own encryption key and anything
// sealed with it (they would not open in another browser anyway), research tokens for MCP
// servers, and the database generation. The AI service you chose goes in, without its keys (#395).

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
  let n = 0;
  await rewrite((tx) => {
    for (const s of STORES) {
      const os = tx.objectStore(s);
      if (mode === 'replace') { os.clear(); if (s === 'kv') for (const k of NOT_IN_BACKUP) if (current.kv[k] !== undefined && k !== 'dbGeneration') os.put(current.kv[k], k); }
      const entries = Object.entries(s === 'kv' ? kv : incoming[s]);
      if (mode === 'merge' && s !== 'kv' && prefer === 'local') for (let i = entries.length - 1; i >= 0; i--) if (entries[i][0] in current[s]) entries.splice(i, 1);
      for (const [k, v] of entries) os.put(v, k);
      n += entries.length;
    }
  }, { lock });
  return n;
}
