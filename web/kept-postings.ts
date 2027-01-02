// The words of the postings you applied to, kept in this browser.

import { tracker } from './mine.ts';
import * as store from './store.ts';
import type { JobRecord } from './types.ts';

/** What you pasted for a role in its workspace. */
export const pastedPosting = async (key: string) => (await store.get('kv', 'workspace').catch(() => null))?.[key]?.posting ?? '';
// The words of a posting are kept when you apply to it (#416): it may be closed and gone when you look back.
// Only for applications of the last two days; Insights reads the older ones when it is opened.
const keptPostings = () => import('./apps-insight-store.ts').then(async (m) => { await m.insightStore.load(); return m; });
let keepTimer: ReturnType<typeof setTimeout> | undefined, keeper: { run(records: JobRecord[], o: { since: number }): Promise<number> } | null = null;
function keepPostings() {
  const since = Date.now() - 2 * 86400000;
  if (!Object.values(tracker.data.jobs).some((r) => r.appliedAt && r.appliedAt !== 'unknown' && Date.parse(r.appliedAt) >= since)) return;
  clearTimeout(keepTimer);
  keepTimer = setTimeout(() => keptPostings().then((m) => (keeper ??= m.createCapture(m.insightStore, { pasted: pastedPosting, posting: m.postingText })).run(Object.values(tracker.data.jobs), { since })).catch(() => {}), 2500);
}
tracker.onChange(keepPostings);
/** What a posting said: the copy kept when you applied, or what you pasted for it. */
export const postingWords = async (key: string) => (await keptPostings().then((m) => m.insightStore.text(key), () => '')) || pastedPosting(key);
