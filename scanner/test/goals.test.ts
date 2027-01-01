// Applications today, this week and this month beside your goals, and what is said about them (#339).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cheer, countsOf } from '../../web/goals.ts';
import type { JobRecord } from '../../web/types.ts';

// 2026-12-17 is a Thursday.
const TODAY = '2026-12-17';
const jobs = (...days: string[]) => Object.fromEntries(days.map((d, i) => [`k${i}`, { key: `k${i}`, title: `Role ${i}`, companyName: `Co ${i}`, appliedAt: d === 'unknown' ? d : `${d}T12:00:00`, prepMs: 0 } as JobRecord]));

test('applications are counted once, by local day, Monday week and calendar month', () => {
  const c = countsOf({ ...jobs('2026-12-17', '2026-12-17', '2026-12-14', '2026-12-13', '2026-12-01', '2026-11-17', '2026-11-18', 'unknown'),
    // The same role opened from another list is one application; a saved one is none.
    twin: { key: 'twin', source: 'greenhouse', title: 'Role 0', companyName: 'Co 0', appliedAt: '2026-12-17T12:00:00', prepMs: 0 } as JobRecord, saved: { key: 'saved', title: 'Later', savedAt: '2026-12-17T12:00:00', prepMs: 0 } as JobRecord }, TODAY);
  assert.deepEqual([c.day, c.week, c.month, c.total], [2, 3, 5, 8]);
  assert.deepEqual(c.week7, [1, 0, 0, 2, null, null, null]);
  assert.equal(c.weeks, 3, 'this week and the two before');
  assert.equal(c.lastMonth, 1, 'by Nov 17');
  assert.deepEqual(c.left, { week: 4, month: 15 });
  assert.equal(countsOf(jobs('2026-12-09'), TODAY).weeks, 1, 'a week that has only begun does not end a run');
  assert.equal(countsOf(jobs('2026-02-28'), '2026-03-31').lastMonth, 1, 'the 31st is beside all of February');
});

test('what it says: how far you have come, what is left, and congratulations', () => {
  const say = (days: string[], g = { day: 0, week: 0, month: 0 }, today = TODAY) => { const x = cheer(countsOf(jobs(...days), today), g); return `${x.head} ${x.text}`; };
  const T = (k: number) => Array.from({ length: k }, () => TODAY);
  assert.match(say(T(3), { day: 5, week: 0, month: 0 }), /^You’ve made it this far: three today\. Two more and today’s goal is done\./);
  assert.match(say(T(5), { day: 5, week: 20, month: 0 }), /^Congratulations: today’s goal is done\. Five applications sent\. Fifteen|15 more this week/);
  assert.match(say(T(7), { day: 5, week: 0, month: 0 }), /two more than you planned/);
  assert.match(say(T(4), { day: 5, week: 4, month: 0 }), /^Congratulations: this week’s goal is done/);
  assert.match(say(T(4), { day: 1, week: 1, month: 4 }), /^Congratulations: you reached your goal for the month/);
  assert.match(say(['2026-12-14'], { day: 0, week: 5, month: 0 }), /one this week\. Four more to your goal: about one a day/);
  assert.match(say([], { day: 0, week: 5, month: 0 }, '2026-12-20'), /About five a day/);
  assert.match(say([...Array.from({ length: 9 }, () => '2026-12-01'), TODAY]), /That also makes 10|10 in all/);
  // Nothing sent is never held against you.
  for (const g of [{ day: 5, week: 0, month: 0 }, { day: 0, week: 5, month: 20 }, { day: 0, week: 0, month: 0 }]) assert.doesNotMatch(say([], g), /behind|only|fail|missed|should/i);
});
