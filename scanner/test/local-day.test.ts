// A time is shown by the day it was where you are, not by its day in UTC (#490).
process.env.TZ = 'Asia/Manila';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtDay } from '../../web/dom.ts';
import { limitState, limitText } from '../../web/avoid.ts';
import { localDay } from '../../web/tracker.ts';
import { changesFor } from '../../web/watchlist.ts';
import { part } from './make.ts';

// 7:30 in the morning of 11 December in Manila; still the 10th in UTC.
const at = '2026-12-10T23:30:00.000Z';

test('a time is shown by your own day, and a day stays the day it is (#490)', () => {
  assert.deepEqual([localDay(at), fmtDay(at), fmtDay('2026-12-10'), fmtDay(''), fmtDay(null)], ['2026-12-11', 'Dec 11', 'Dec 10', '', '']);
  // An employer's limit: free again when the application leaves the window, January 10 at 7:30.
  const s = limitState({ max: 1, days: 30 }, [{ appliedAt: at }], Date.parse('2026-12-20T12:00:00Z'));
  assert.equal(s!.next, '2027-01-10');
  assert.match(limitText(s), /You can apply again from Jan 10\./);
  const [f] = changesFor(part({ id: 'acme', status: null }), null, null, { asOf: '2026-12-31', now: Date.parse('2026-12-31T12:00:00Z'), applications: [part({ key: 'a', title: 'Engineer', appliedAt: at })] });
  assert.deepEqual([f.kind, f.day], ['followup', '2026-12-11']);
});

test('west of UTC an evening is not the next day (#490)', () => {
  process.env.TZ = 'America/Los_Angeles';
  assert.deepEqual([fmtDay('2026-12-11T04:00:00.000Z'), fmtDay('2026-12-11')], ['Dec 10', 'Dec 11']);
});
