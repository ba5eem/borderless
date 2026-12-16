// Browser storage for everything personal (PROJECT.md §15.4). It lives in this browser's
// IndexedDB and is never sent to the Borderless server.
//
//   kv      settings, profile, watchlist/applied/notes, spend, last visit
//   labels  worldwide check per posting version   key `${postingId}:${hash}`
//   fits    fit score per posting version+profile key `${postingId}:${hash}:${profileHash}`
//   pages   roles read from a careers page         key `${companyId}:${pageHash}`

const NAME = 'borderless';
const STORES = ['kv', 'labels', 'fits', 'pages'];
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(NAME, 1);
    req.onupgradeneeded = () => { for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { dbp = null; reject(req.error); };
    req.onblocked = () => { dbp = null; reject(new Error('IndexedDB open blocked')); };
  });
  return dbp;
}

const done = (req) => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
const txDone = (tx) => new Promise((resolve, reject) => {
  tx.oncomplete = resolve;
  tx.onerror = () => reject(tx.error);
  tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
});

export async function get(store, key) {
  const db = await open();
  return done(db.transaction(store).objectStore(store).get(key));
}

export async function put(store, key, value) {
  const db = await open();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).put(value, key);
  return txDone(tx);
}

export async function putMany(store, entries) {
  if (!entries.length) return;
  const db = await open();
  const tx = db.transaction(store, 'readwrite');
  const os = tx.objectStore(store);
  for (const [k, v] of entries) os.put(v, k);
  return txDone(tx);
}

export async function del(store, key) {
  const db = await open();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).delete(key);
  return txDone(tx);
}

/** Every entry of a store as a Map. */
export async function all(store) {
  const db = await open();
  const os = db.transaction(store).objectStore(store);
  const [keys, values] = await Promise.all([done(os.getAllKeys()), done(os.getAll())]);
  return new Map(keys.map((k, i) => [k, values[i]]));
}

// Kept out of backups: the browser's own encryption key and anything sealed with it (they
// would not open in another browser anyway), and research tokens for MCP servers.
const NOT_IN_BACKUP = ['vaultKey', 'researchTokens'];

/** Everything, for a backup file. The Claude key is left out unless passed in (in plain text). */
export async function exportAll({ apiKey = '' } = {}) {
  const out = { format: 'borderless-backup', version: 1, exportedAt: new Date().toISOString() };
  for (const s of STORES) out[s] = Object.fromEntries(await all(s));
  for (const k of NOT_IN_BACKUP) delete out.kv[k];
  if (out.kv.settings) out.kv.settings = { ...out.kv.settings, apiKey: apiKey || undefined, apiKeySealed: undefined };
  return out;
}

const isPlainObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Restores a backup. Existing entries with the same key are replaced; others are kept. */
export async function importAll(data) {
  if (!isPlainObject(data) || data.format !== 'borderless-backup') throw new Error('Not a Borderless backup file');
  for (const s of STORES) {
    if (data[s] !== undefined && !isPlainObject(data[s])) throw new Error(`Invalid backup store: ${s}`);
  }
  let n = 0;
  for (const s of STORES) {
    const entries = Object.entries(data[s] ?? {});
    if (s === 'kv') {
      // Keep the key already saved here if the backup has none.
      const settings = entries.find(([k]) => k === 'settings');
      if (settings && isPlainObject(settings[1])) {
        const cur = await get('kv', 'settings');
        settings[1] = { ...settings[1], apiKeySealed: cur?.apiKeySealed };
        if (!settings[1].apiKey && cur?.apiKey) settings[1].apiKey = cur.apiKey;
        else if (settings[1].apiKey) settings[1].apiKeySealed = undefined; // sealed again on load
      }
      // Never take these from a file.
      for (let i = entries.length - 1; i >= 0; i--) if (NOT_IN_BACKUP.includes(entries[i][0])) entries.splice(i, 1);
    }
    await putMany(s, entries);
    n += entries.length;
  }
  return n;
}

/** Deletes everything this site keeps in this browser: every IndexedDB store, plus the
 *  session-only key and any lock in localStorage. The owner's server session is not touched. */
export async function clearAll() {
  const db = await open();
  const tx = db.transaction(STORES, 'readwrite');
  for (const s of STORES) tx.objectStore(s).clear();
  await txDone(tx);
  try { sessionStorage.clear(); } catch { /* blocked */ }
  try { localStorage.clear(); } catch { /* blocked */ }
}
