// Employers that were listed twice and are one entry now (#497), by the id that is gone. What you saved under that
// one (a ★, a note, a hidden employer, a role, a link) is read as the one that stays. companies.json has the same list
// under `duplicates`, with the reasons; a test keeps the two in step.
import type { LegacyMine, Mine, TrackerData } from './types.ts';

declare module './store.ts' {
  interface KvSchema { mine: Partial<Mine> & LegacyMine; }
}

export const MERGED_IDS: Record<string, string> = {
  'bird-formerly-messagebird': 'messagebird',
  recharge: 'recharge-payments',
  carto: 'cartodb',
  'filecloud-codelathe': 'codelathe',
  'xapo-bank': 'xapo',
};
/** The id a company has now. */
export const currentId = (id: string) => (Object.hasOwn(MERGED_IDS, id) ? MERGED_IDS[id] : undefined) ?? id;

/** Moves what a map holds under an id that is gone. Where both have something, `both` decides. */
function move<T>(map: Record<string, T>, both: (kept: T, gone: T) => T = (kept) => kept) {
  for (const [gone, id] of Object.entries(MERGED_IDS)) {
    if (!Object.hasOwn(map, gone)) continue;
    const was = map[gone] as T; // it is there: T can have an undefined of its own
    map[id] = Object.hasOwn(map, id) ? both(map[id] as T, was) : was;
    delete map[gone];
  }
}
export function mergeMine(mine: Pick<Mine, 'watch' | 'notes'>) {
  move(mine.watch);
  move(mine.notes, (kept, gone) => (kept.trim() && gone.trim() && kept !== gone ? `${kept}\n${gone}` : kept.trim() ? kept : gone));
}
export function mergeTracker<T extends Pick<TrackerData, 'jobs' | 'away' | 'limits'>>(t: T): T {
  move(t.away); move(t.limits);
  for (const j of Object.values(t.jobs)) if (j.company) j.company = currentId(j.company);
  return t;
}
