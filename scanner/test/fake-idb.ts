// ---------- an in-memory IndexedDB: transactions run one at a time, writes land on commit ----------
import { part } from './make.ts';
export const data: Map<string, Map<any, any>> = new Map();
let turn = Promise.resolve();
const clone = (v: any) => { try { return structuredClone(v); } catch { return v; } };
const later = (fn: () => void) => setImmediate(fn);

function transaction(names: string | string[], mode = 'readonly') {
  names = ([] as string[]).concat(names);
  const ops: (() => void)[] = [];
  let stage: Map<string, Map<any, any>> = null!, aborted = false;
  const tx: any = { error: null, oncomplete: null, onerror: null, onabort: null, abort: () => { aborted = true; } };
  const request = (fn: () => unknown) => {
    const r: any = { result: undefined, error: null, onsuccess: null, onerror: null };
    ops.push(() => {
      try { r.result = fn(); } catch (err) { r.error = err; aborted = true; r.onerror?.(); return; }
      r.onsuccess?.();
    });
    return r;
  };
  const write = () => { if (mode !== 'readwrite') throw new Error('ReadOnlyError'); };
  tx.objectStore = (n: string) => ({
    get: (k: any) => request(() => clone(stage.get(n)!.get(k))),
    put: (v: any, k: any) => request(() => { write(); if (k === 'fail-here') throw new Error('QuotaExceededError'); stage.get(n)!.set(k, clone(v)); return k; }),
    delete: (k: any) => request(() => { write(); stage.get(n)!.delete(k); }),
    clear: () => request(() => { write(); stage.get(n)!.clear(); }),
    getAll: () => request(() => [...stage.get(n)!.values()].map(clone)),
    getAllKeys: () => request(() => [...stage.get(n)!.keys()]),
  });
  turn = turn.then(() => new Promise<void>((resolve) => {
    stage = new Map((names as string[]).map((n) => [n, new Map(data.get(n))]));
    const step = () => {
      if (aborted) { tx.error ??= new Error('AbortError'); tx.onabort?.(); return resolve(); }
      if (!ops.length) { if (mode === 'readwrite') for (const [n, m] of stage) data.set(n, m); tx.oncomplete?.(); return resolve(); }
      ops.shift()!();
      later(step);
    };
    later(step);
  }));
  return tx;
}

export const db = { objectStoreNames: { contains: (n: string) => data.has(n) }, createObjectStore: (n: string) => data.set(n, new Map()), transaction };
globalThis.indexedDB = part({
  open() {
    const req: any = { result: db, onupgradeneeded: null, onsuccess: null, onerror: null };
    later(() => { req.onupgradeneeded?.(); req.onsuccess?.(); });
    return req;
  },
});
/** Once every transaction begun so far is over. */
export const settled = () => turn;
