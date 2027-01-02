// What Quick apply keeps (#415), in this browser only and never on the Borderless server:
//
//   kv 'quickApply' { details: { firstName, email, … },                      what you typed once (details.ts)
//                     answers: { [question]: { q, a, at } },                  answers you approved, to use again
//                     prepared: { [job key]: { job, system, url, form, resume, cover, answers, approved?, submitted?, log } }
//                     out: { [job key]: when }                                roles you took out of Quick apply
//                     quiet: ['fill', 'hand'] }                               the steps you asked not to see again (#506)
//
// Read again before each write, so that two tabs keep each other's. It is part of a backup file.

import * as store from '../store.ts';
import { keep } from '../keeper.ts';
import { cleanData, cleanDetails, qKey } from './details.ts';
import type { Details, HowTo, LogEntry, Prepared, QuickApplyData } from './types.ts';

declare module '../store.ts' {
  interface KvSchema { quickApply: QuickApplyData; }
}

/** The newest this many prepared applications are kept; the ones you sent longest ago go first. */
export const MAX_PREPARED = 300;
const MAX_LOG = 60;

/** Adds a line to an application's trail. */
export function logged(p: Prepared, what: string, at = new Date().toISOString()): Prepared {
  const log: LogEntry[] = [...p.log, { at, what }];
  return { ...p, log: log.slice(-MAX_LOG) };
}
/** Drops the oldest beyond the limit: sent ones first, then the ones prepared longest ago. Pure. */
export function pruned(prepared: QuickApplyData['prepared'], max = MAX_PREPARED): QuickApplyData['prepared'] {
  const all = Object.values(prepared);
  if (all.length <= max) return prepared;
  const keep = all.sort((a, b) => Number(!!a.submitted) - Number(!!b.submitted) || String(b.submitted?.at ?? b.preparedAt).localeCompare(String(a.submitted?.at ?? a.preparedAt))).slice(0, max);
  return Object.fromEntries(keep.map((p) => [p.key, p]));
}

export type ApplyStore = ReturnType<typeof createApplyStore>;
export function createApplyStore() {
  let D: QuickApplyData = { details: {}, answers: {}, prepared: {}, out: {} }, loaded: Promise<QuickApplyData> | null = null;
  const listeners = new Set<() => void>(), now = () => new Date().toISOString();
  const load = () => (loaded ??= store.get('kv', 'quickApply').then((x) => (D = cleanData(x))).catch(() => D));
  function write(fn: (d: QuickApplyData) => void): Promise<void> {
    return load().then(() => keep('quickApply', () => store.update('kv', 'quickApply', (x) => { D = cleanData(x); fn(D); D.prepared = pruned(D.prepared); return D; }).then(() => queueMicrotask(() => { for (const f of listeners) f(); }))));
  }
  return {
    load,
    get data() { return D; },
    setDetails: (d: Partial<Details>) => write((x) => { x.details = cleanDetails(d); }),
    /** Keeps an answer you approved, under its question. An empty one forgets it. */
    saveAnswer: (q: string, a: string | string[]) => write((x) => {
      const k = qKey(q), empty = Array.isArray(a) ? !a.length : !a.trim();
      if (!k) return;
      if (empty) delete x.answers[k]; else x.answers[k] = { q: q.slice(0, 600), a, at: now() };
    }),
    removeAnswer: (key: string) => write((x) => { delete x.answers[key]; }),
    put: (p: Prepared) => write((x) => { x.prepared[p.key] = p; delete x.out[p.key]; }),
    /** Changes one prepared application as it is now, whichever tab wrote it last. */
    change: (key: string, fn: (p: Prepared) => Prepared) => write((x) => { if (x.prepared[key]) x.prepared[key] = fn(x.prepared[key]); }),
    /** Takes a role out of Quick apply: what was prepared is forgotten, and the role is not offered there again by itself. */
    remove: (key: string) => write((x) => { delete x.prepared[key]; x.out[key] = now(); }),
    /** Undoes that. */
    putBack: (key: string, p?: Prepared) => write((x) => { delete x.out[key]; if (p) x.prepared[key] = p; }),
    /** Shows the steps before a form opens, or not any more. */
    setQuiet: (k: HowTo, on: boolean) => write((x) => { x.quiet = [...(x.quiet ?? []).filter((q) => q !== k), ...(on ? [k] : [])]; }),
    onChange: (fn: () => void) => { listeners.add(fn); return () => listeners.delete(fn); },
  };
}
/** The one the page uses: Quick apply and Chat (#418) see each other's changes at once. */
let shared: ApplyStore | null = null;
export const applyStore = () => (shared ??= createApplyStore());
