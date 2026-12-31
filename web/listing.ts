// Which employers the list shows and in what order, where the rule needs saying once for the
// desktop page and the phone (issues #258, #261).

import type { Company, Filters } from './types.ts';

/** Whether anything is known to be open: a count read from a board or a careers page. */
export const hasOpenings = (c: Pick<Company, 'open'> | null | undefined) => (c?.open ?? 0) > 0;

/**
 * "Hiring now", on from the start (#261): an employer with no open role, or none anyone could
 * read, is left out of the list. A name you search for and your own watchlist always show.
 */
export const hiringShows = (c: Pick<Company, 'open'>, S: Pick<Filters, 'fHiring' | 'q' | 'fWatch'>) => !S.fHiring || hasOpenings(c) || !!String(S.q ?? '').trim() || !!S.fWatch;

const UNKNOWN_SIZE = 7;
/** Size order for sort(): biggest first, or smallest first; employers of unknown size come last both ways. */
export function bySize(a: Pick<Company, 'sizeIdx'>, b: Pick<Company, 'sizeIdx'>, { smallest = false } = {}) {
  const ua = a.sizeIdx === UNKNOWN_SIZE, ub = b.sizeIdx === UNKNOWN_SIZE;
  if (ua || ub) return (ua as unknown as number) - (ub as unknown as number);
  return smallest ? a.sizeIdx - b.sizeIdx : b.sizeIdx - a.sizeIdx;
}

/** Sort choices, in menu order: [key, name]. */
export const SORTS: [key: string, name: string][] = [
  ['open', 'open roles'], ['new', 'new, 30 days'], ['recent', 'posted, 3 months'], ['fit', 'stack fit'], ['updated', 'evidence date'],
  ['size', 'size, biggest first'], ['sizeUp', 'size, smallest first'], ['name', 'name'],
];
