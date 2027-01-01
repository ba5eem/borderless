// The side panel of the Career area (web/career-aside.ts, #403).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextSteps } from '../../web/career-aside.ts';
import type { JobRecord } from '../../web/types.ts';

const TODAY = '2026-12-18';
const sent = (key: string, day: string, o: Partial<JobRecord> = {}): JobRecord => ({ key, title: key, companyName: `Co ${key}`, appliedAt: `${day}T12:00:00`, events: [{ type: 'submitted', at: `${day}T12:00:00` }], prepMs: 0, ...o }) as JobRecord;
const jobs = (...list: JobRecord[]) => ({ jobs: Object.fromEntries(list.map((r) => [r.key, r])) });

test('an application is quiet after two weeks without an answer, unless a follow-up is set', () => {
  const x = nextSteps(jobs(sent('new', '2026-12-05'), sent('edge', '2026-12-04'), sent('old', '2026-11-01'),
    sent('planned', '2026-11-01', { followUp: { due: '2026-12-30' } }), sent('due', '2026-11-01', { followUp: { due: '2026-12-10' } }),
    sent('no', '2026-11-01', { outcome: 'rejected', events: [{ type: 'submitted', at: '2026-11-01T12:00:00' }, { type: 'rejected', at: '2026-11-05T12:00:00' }] }),
    sent('unknown', '2026-11-01', { appliedAt: 'unknown', events: [] })), [], TODAY);
  assert.deepEqual(x.quiet.map((q) => [q.r.key, q.days]), [['edge', 14], ['old', 47]]);
  assert.deepEqual(x.due.map((r) => r.key), ['due']);
  assert.equal(x.sent, 7);
  assert.equal(x.latest[0].key, 'new');
  assert.ok(!x.latest.some((r) => r.key === 'unknown'), 'a day that is not known is not guessed');
});

test('only skills you were not asked about are asked, and a résumé counts once it is linked', () => {
  const w = (key: string, have: boolean, said: boolean | null) => ({ key, label: key, n: 2, have, said, interviews: 0, answered: 0 });
  const x = nextSteps(jobs(sent('a', '2026-12-17', { docs: { resume: 'd1' } }), sent('b', '2026-12-17')), [w('have', true, null), w('yes', false, true), w('no', false, false), w('open', false, null)], TODAY);
  assert.deepEqual(x.missing.map((m) => m.key), ['open']);
  assert.equal(x.noResume, 1);
  assert.deepEqual(nextSteps({ jobs: {} }, [], TODAY), { sent: 0, due: [], quiet: [], latest: [], noResume: 0, missing: [] });
});
