// Analytics (#212): the top 40 from the tracker, and the usage counts behind them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analytics, seniorityOf, titleCore } from '../../web/analytics.ts';
import { addActivity, usageOf, featureName, SESSION_GAP_MS } from '../../web/tracker.ts';

const NOW = Date.parse('2026-12-16T15:00:00Z');
const iso = (msAgo: number) => new Date(NOW - msAgo).toISOString();
const H = 3600e3, D = 24 * H;

test('there are 40, in four groups, and an empty tracker says why for each that has nothing', () => {
  const g = analytics({ jobs: {}, opens: [], browse: {} }, { now: NOW });
  assert.deepEqual(g.map((x) => x.rows.length), [8, 12, 10, 10]);
  for (const r of g.flatMap((x) => x.rows)) assert.ok(r.missing || r.value !== undefined, r.label);
});

test('outcomes show only once one is recorded', () => {
  const T: any = { jobs: { a: { key: 'a', title: 'Engineer', appliedAt: iso(2 * D), opened: iso(3 * D) } }, opens: [], browse: {} };
  const row = () => analytics(T, { now: NOW })[2].rows.find((r) => r.label === 'Application status distribution')!;
  assert.ok(row().missing);
  T.jobs.a.events = [{ type: 'submitted', at: T.jobs.a.appliedAt }, { type: 'interview', at: iso(D) }];
  assert.match(row().value!, /Interviewing 1/);
});

test('time to apply, prep and conversion come from the records', () => {
  const T: any = {
    jobs: {
      a: { key: 'a', title: 'Senior Backend Engineer', cats: ['eng'], company: 'x', opened: iso(5 * D), appliedAt: iso(3 * D), prepMs: 30 * 60e3, prepStartedAt: iso(4 * D) },
      b: { key: 'b', title: 'Support Specialist', cats: ['support'], company: 'y', opened: iso(20 * D), prepMs: 10 * 60e3 },
      c: { key: 'c', title: 'Staff Engineer', company: 'x', opened: iso(D), savedAt: iso(D) },
    },
    opens: [{ at: iso(5 * D), key: 'a', kind: 'read' }, { at: iso(4 * D), key: 'a', kind: 'apply' }, { at: iso(20 * D), key: 'b', kind: 'read' }],
    browse: {},
  };
  const rows = Object.fromEntries(analytics(T, { now: NOW, companyOf: (id) => ({ x: { size: '51-200', remote: 'Remote-first', tech: ['Node'] } })[id as 'x'] }).flatMap((g) => g.rows).map((r) => [r.label, r]));
  assert.equal(rows['Time to apply'].value, '48h');
  assert.equal(rows['Preparation-to-application rate'].value, '50%');
  assert.equal(rows['Preparation abandonment rate'].value, '50%');
  assert.equal(rows['Application conversion rate'].value, '33%');
  assert.equal(rows['Saved-to-application rate'].value, '0%');
  assert.equal(rows['Job revisit frequency'].value, '1');
  assert.match(rows['Technology preferences'].value!, /Node/);
  assert.match(rows['Seniority preferences'].value!, /Senior|Principal/);
});

test('active time goes by hour and a gap over 30 minutes starts a new session', () => {
  const u = usageOf({});
  const t0 = Date.parse('2026-12-16T09:00:00');
  addActivity(u, t0, t0 + 15e3);
  addActivity(u, t0 + 15e3, t0 + 30e3);
  assert.equal(u.sessions.length, 1);
  addActivity(u, t0 + SESSION_GAP_MS + 60e3, t0 + SESSION_GAP_MS + 75e3);
  assert.equal(u.sessions.length, 2);
  assert.equal(u.hours['2026-12-16T09'], 45);
});

test('feature names keep words, not numbers or a whole sentence', () => {
  assert.equal(featureName('★ Watchlist 12'), 'Watchlist');
  assert.equal(featureName('42'), null);
  assert.equal(featureName('x'.repeat(40)), null);
  assert.equal(seniorityOf('Sr. Data Engineer'), 'Senior');
  assert.equal(seniorityOf('Backend Engineer'), 'Mid-level');
  assert.equal(titleCore('Senior Backend Engineer - Remote'), 'Backend Engineer');
});

test('"Did you apply?" answers add up by category (#217)', async () => {
  const { decisions } = await import('../../web/analytics.ts');
  const T: any = { jobs: {
    a: { key: 'a', appliedAt: iso(D) },
    b: { key: 'b', decision: { reason: 'skills', at: iso(D) } },
    c: { key: 'c', decision: { reason: 'experience', at: iso(D) } },
    d: { key: 'd', decision: { reason: 'planning', at: iso(D) } },
    e: { key: 'e', decision: { reason: 'nonsense', at: iso(D) } },
    f: { key: 'f', appliedAt: iso(D), decision: { reason: 'unsure', at: iso(2 * D) } },
  } };
  const out = decisions(T);
  const by = Object.fromEntries(out.rows.map((r) => [r.cat, r.n]));
  assert.deepEqual(by, { Positive: 3, Qualifications: 2 });
  assert.equal(out.notApplied, 2);
});
