// What is kept for the suggestions (#414), in this browser only: whether they are on, the numbers you set, when
// you worked on a résumé for which role, and which suggestions were shown. The rules are in insights.ts.
//
//   kv 'insights' { on, set, work: [{ at, key, kind }], shown: [{ at, kind, key, end }], rest }
//
// Turned off, nothing more is written down.

import * as store from './store.ts';
import { PATTERNS, addWork, cleanInsights, clampN, noteEnd, noteShown } from './insights.ts';
import { jobKey } from './tracker.ts';
import type { Insights, Pattern, PatternSetting, Signal, WorkKind } from './insights.ts';
import type { Tracker } from './tracker.ts';
import type { Job } from './types.ts';

declare module './store.ts' {
  interface KvSchema { insights: Insights; }
}

export type InsightsStore = ReturnType<typeof createInsights>;
/** Read again before each write, so that two tabs keep each other's. */
export function createInsights() {
  let H: Insights = cleanInsights(null), loaded: Promise<Insights> | null = null;
  const listeners = new Set<() => void>();
  const reload = () => store.get('kv', 'insights').then((x) => (H = cleanInsights(x))).catch(() => H);
  const load = () => (loaded ??= reload());
  /** fn returns false when it changed nothing worth telling. */
  async function write(fn: (h: Insights) => unknown) {
    await load();
    let told = true;
    await store.update('kv', 'insights', (x) => { const next = cleanInsights(x); told = fn(next) !== false; H = next; return next; });
    if (told) for (const f of listeners) f();
  }
  return {
    load, reload,
    get data() { return H; },
    /** You worked on a résumé or letter for this role. */
    async note(tracker: Pick<Tracker, 'touch'>, job: Job, kind: WorkKind) {
      await load();
      if (!H.on) return;
      // A record of the role, so that a suggestion can name it.
      if (job.title) tracker.touch(job);
      await write((h) => h.on && addWork(h, jobKey(job), kind)).catch((err) => { if (!store.isReset(err)) console.warn('Suggestions:', err); });
    },
    shown: (s: Pick<Signal, 'kind' | 'key'>) => write((h) => noteShown(h, s)),
    end: (s: Pick<Signal, 'kind' | 'key'>, how: 'acted' | 'later') => write((h) => noteEnd(h, s, how)),
    turn: (on: boolean) => write((h) => { h.on = on; }),
    /** One pattern's switch or number. Setting it ends its rest: you asked for it. */
    set: (k: Pattern, patch: Partial<PatternSetting>) => write((h) => { h.set[k] = { on: patch.on ?? h.set[k].on, n: patch.n === undefined ? h.set[k].n : clampN(k, patch.n) }; delete h.rest[k]; }),
    /** Deletes what was noticed; the switches and numbers stay. */
    forget: () => write((h) => { h.work = []; h.shown = []; h.rest = {}; }),
    defaults: () => write((h) => { const d = cleanInsights(null); for (const k of PATTERNS) h.set[k] = d.set[k]; h.rest = {}; }),
    onChange: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
  };
}
/** The one the page uses. */
export const insights = createInsights();
