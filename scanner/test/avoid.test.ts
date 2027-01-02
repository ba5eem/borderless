// Hiding employers and their application limits (#296), and the order of Applications (#295).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanLimit, limitState, limitText } from '../../web/avoid.ts';
import { sorted } from '../../web/applications.ts';
import { mergeKv } from '../../web/backup.ts';
import { job, wrong } from './make.ts';

const now = Date.parse('2026-12-31T12:00:00Z'), app = (appliedAt: string) => ({ appliedAt });

test('a limit is two sensible numbers or nothing', () => {
  assert.deepEqual(cleanLimit('3', '60'), { max: 3, days: 60 });
  for (const [m, d] of [['0', '60'], ['3', ''], ['x', '5'], ['100', '5'], ['3', '-1']]) assert.equal(cleanLimit(m, d), null);
});

test('where you stand: only applications inside the window count, and undated ones are said, not guessed', () => {
  const s = limitState({ max: 2, days: 60 }, [app('2026-12-20'), app('2026-12-01'), app('2026-09-01'), app('unknown')], now)!;
  assert.deepEqual([s.used, s.full, s.next, s.undated], [2, true, '2027-01-30', 1]);
  assert.match(limitText(s), /Limit reached: 2 of 2 .* 1 more with no date is not counted/);
  assert.match(limitText(limitState({ max: 2, days: 60 }, [app('2026-12-20')], now)), /^1 of 2 applications used/);
  assert.equal(limitState(null, [], now), null);
});

test('applications: newest, oldest or by employer; ones with no date go last', () => {
  const list = [['a', 'Zed', '2026-12-01'], ['b', 'Acme', '2026-12-20'], ['c', 'Acme', 'unknown'], ['d', 'Mid', '2026-11-01']].map(([id, companyName, appliedAt]) => ({ r: job({ id: wrong(id), companyName, appliedAt }) })), ids = (by: string) => sorted(list, by).map((x) => x.r.id).join('');
  assert.equal(ids('new'), 'badc');
  assert.equal(ids('old'), 'dabc');
  assert.equal(ids('company'), 'bcda');
});

test('a backup brings back hidden employers and limits, and keeps the ones added since', () => {
  const T = (away: object, limits: object) => ({ tracker: { jobs: {}, away, limits } });
  const mine = T({ acme: { at: '1' } }, { acme: { max: 1, days: 9 } }), file = T({ zed: { at: '2' } }, { acme: { max: 5, days: 9 } });
  const kv = (m: any) => (m.out ?? m.kv ?? m).tracker;
  const a = kv(mergeKv(mine, file)), b = kv(mergeKv(mine, file, 'local'));
  assert.deepEqual(Object.keys(a.away).sort(), ['acme', 'zed']);
  assert.deepEqual([a.limits.acme.max, b.limits.acme.max], [5, 1]);
});
