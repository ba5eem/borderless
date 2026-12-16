// Local persistence (IndexedDB). Data never leaves this browser profile.
const DB = 'eleve-ats'; const VERSION = 1;
let dbP = null;
function db() {
  return (dbP ||= new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, VERSION);
    r.onupgradeneeded = () => { const d = r.result; for (const s of ['scans', 'library', 'settings']) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: 'id' }); };
    r.onsuccess = () => {
      const d = r.result;
      d.onclose = () => { dbP = null; };
      d.onversionchange = () => { d.close(); dbP = null; };
      resolve(d);
    };
    r.onerror = () => { dbP = null; reject(r.error); };
    r.onblocked = () => { dbP = null; reject(new Error('IndexedDB open was blocked by another tab.')); };
  }));
}
const tx = async (store, mode, fn) => {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(store, mode);
    const s = t.objectStore(store);
    const out = fn(s);
    t.oncomplete = () => resolve(out?.result ?? out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('IndexedDB transaction aborted'));
  });
};
export const put = (store, v) => tx(store, 'readwrite', (s) => s.put(v));
export const del = (store, id) => tx(store, 'readwrite', (s) => s.delete(id));
export const clear = (store) => tx(store, 'readwrite', (s) => s.clear());
export const all = async (store) => { const d = await db(); return new Promise((resolve, reject) => { const r = d.transaction(store).objectStore(store).getAll(); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); }); };
export const get = async (store, id) => { const d = await db(); return new Promise((resolve, reject) => { const r = d.transaction(store).objectStore(store).get(id); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); }); };
export async function wipeAll() {
  if (dbP) { try { const d = await dbP; d.close(); } catch { /* ignore broken db handle */ } dbP = null; }
  await new Promise((res, rej) => { const r = indexedDB.deleteDatabase(DB); r.onsuccess = res; r.onerror = () => rej(r.error); r.onblocked = res; });
}
