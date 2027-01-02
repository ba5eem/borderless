// Requests to an AI service that ended without an answer (#598). The service may have done the work and charge for
// it, and nobody here can know: so they are counted beside the month's cost, which would otherwise look exact.

import * as store from '../store.ts';

declare module '../store.ts' {
  interface KvSchema {
    /** How many requests ended without an answer, by month. */
    lost: Record<string, number>;
  }
}
/** heard: told the count of every month after each one. */
export const lost: { heard: (months: Record<string, number>) => void } = { heard: () => {} };
/** Adds one. It never fails: what it stands beside is an error already. */
export async function recordLost(now = new Date()): Promise<void> {
  const month = now.toISOString().slice(0, 7);
  let all: Record<string, number> = {};
  try { await store.update('kv', 'lost', (was) => (all = { ...was, [month]: (was?.[month] ?? 0) + 1 })); } catch { return; }
  lost.heard(all);
}
/** This month's, in words, to stand after what was spent; '' when there are none. */
export const lostText = (months: Record<string, number>, month = new Date().toISOString().slice(0, 7)): string => { const n = months[month] ?? 0; return n ? `${n} without an answer` : ''; };
export const LOST_WHY = 'These requests to your AI service ended without an answer. It may still charge for them, and nobody here can know: its own page shows what it charged.';
