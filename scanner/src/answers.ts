// One company's detail and history, kept in memory for a while (#345): they take six queries each, and
// everyone who opens the same company gets the same answer. Kept as JSON with its gzip, until a scan
// or a change to the catalog, a minute at most, and never more than MAX_BYTES in all.

import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { companyDetail, dataWatch, type DataWatch, type ReadOptions } from './api.ts';
import { companyHistory } from './intel.ts';
import type { Queryable } from './types.ts';

const gzip = promisify(zlib.gzip);
const KEEP_MS = 60_000; // a scan saves board by board, so an answer can change before it ends
const MAX_ANSWERS = 500, MAX_BYTES = 64 * 1024 * 1024;

export interface Answer { body: string; gz: Buffer }
interface Kept { made: Promise<Answer | null>; at: number; bytes: number }

/**
 * Keeps answers by name, the ones not asked for the longest going first. Everyone who asks while
 * an answer is being made gets that one. `fresh` makes a new one (ReadOptions).
 */
export function answerCache({ watch = dataWatch(), max = MAX_ANSWERS, maxBytes = MAX_BYTES, keepMs = KEEP_MS }: { watch?: DataWatch; max?: number; maxBytes?: number; keepMs?: number } = {}) {
  const kept = new Map<string, Kept>();
  let scan = '', bytes = 0;
  const drop = (name: string, k: Kept) => { if (kept.get(name) === k) { kept.delete(name); bytes -= k.bytes; } };
  return async (db: Queryable, name: string, make: () => Promise<object | null>, opts?: ReadOptions): Promise<Answer | null> => {
    const mark = await watch(db, opts);
    if (mark.scan !== scan) { kept.clear(); bytes = 0; scan = mark.scan; }
    const old = kept.get(name);
    if (old && !opts?.fresh && performance.now() - old.at < keepMs) {
      kept.delete(name); kept.set(name, old); // the newest asked for
      return old.made;
    }
    if (old) drop(name, old);
    const mine: Kept = {
      at: performance.now(), bytes: 0,
      made: make().then(async (d) => { if (!d) return null; const body = JSON.stringify(d); return { body, gz: await gzip(body) }; }),
    };
    kept.set(name, mine);
    try {
      const a = await mine.made;
      if (!a) drop(name, mine); // an unknown company is one quick query: not worth a place
      else if (kept.get(name) === mine) {
        bytes += mine.bytes = a.body.length * 2 + a.gz.length;
        for (const [n, k] of kept) { if (kept.size <= max && bytes <= maxBytes) break; drop(n, k); }
      }
      return a;
    } catch (err) {
      drop(name, mine);
      throw err;
    }
  };
}

/** A company's detail and history as the server sends them. */
export function companyAnswers(watch?: DataWatch) {
  const keep = answerCache({ watch });
  return {
    detail: (db: Queryable, id: string, opts?: ReadOptions) => keep(db, id, () => companyDetail(db, id), opts),
    history: (db: Queryable, id: string, days: number, opts?: ReadOptions) => keep(db, `${id}/${days}`, () => companyHistory(db, id, { days }), opts),
  };
}
export type CompanyAnswers = ReturnType<typeof companyAnswers>;
