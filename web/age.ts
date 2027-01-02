// How long ago a role was posted, for the filters that ask it (#512). The employer's own day first; one counted back
// from "Posted 3 days ago" counts too; with neither, the day Borderless first saw the role, where that was after the
// first read of its board. A role that was already there then has no known age, and no filter takes it for new; nor one
// of which that is not known.

import type { Day } from './types.ts';

/** What the filters offer: the value is the most days ago. */
export const AGES: [value: string, label: string][] = [['all', 'Posted any time'], ['1', 'Last day'], ['2', 'Last 2 days'], ['3', 'Last 3 days'], ['4', 'Last 4 days'], ['5', 'Last 5 days'], ['6', 'Last 6 days'],
  ['7', 'Last week'], ['14', 'Last 2 weeks'], ['21', 'Last 3 weeks'], ['30', 'Last month']];
export const AGE_NAME = 'Posted in the last';
export const AGE_TIP = 'Only roles posted this recently, by the employer’s date, or the day Borderless first saw the role when it gives none. A role with no known date is left out.';

export interface Aged { posted?: Day | null; firstSeen?: Day | null; asks?: { baseline?: boolean } | null }
const DAY = 86_400_000;
/** Whole days from the day it was posted to `today`, or null when that day is not known. */
export function daysOld(r: Aged, today: Day): number | null {
  const day = r.posted ?? (r.asks && !r.asks.baseline ? r.firstSeen : null);
  const days = Math.round((Date.parse(today) - Date.parse(String(day ?? '').slice(0, 10))) / DAY);
  return Number.isFinite(days) ? Math.max(0, days) : null;
}
/** Whether a role passes the filter `age`, a value of AGES. */
export function ageShows(r: Aged, age: string, today: Day = new Date().toISOString().slice(0, 10)): boolean {
  if (age === 'all') return true;
  const days = daysOld(r, today);
  return days !== null && days <= Number(age);
}

/** From this many years on, a source about where a company hires is stale: on the site (evidence.ts) and in the owner's review queue (scanner/src/review.ts, #551). */
const STALE_YEARS = 2;
/** The newest day that is stale on `asOf`. A source's own day, or its month, is compared with it as text. */
export const staleUpTo = (asOf: Day): Day => new Date(Date.parse(asOf) - STALE_YEARS * 365.25 * DAY).toISOString().slice(0, 10);
