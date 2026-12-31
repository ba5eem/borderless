// The numbers on /quality come from web/data/quality.json, which scripts/quality.mjs counts from GitHub.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { count, fill, WAVES } from '../../scripts/quality.mjs';

const read = (f: string) => fs.readFileSync(new URL(`../../web/${f}`, import.meta.url), 'utf8');
const Q = JSON.parse(read('data/quality.json'));

test('the page says what its data says', () => {
  assert.equal(fill(read('quality.html'), Q), read('quality.html'), 'run node scripts/quality.mjs');
  assert.equal(Q.issues.length, Q.total);
  assert.equal(Q.waves.reduce((n: number, w: any) => n + w.count, 0), Q.total);
  assert.equal(Q.waves.length, WAVES.length);
});

test('counting: pull requests and the loop switch are left out, open issues have no time to close', () => {
  const list = Q.issues.map(([number, created_at, closed_at, , title]: any[]) => ({ number, created_at, closed_at, title, labels: [] }));
  const issue = (number: number, extra?: object) => ({ number, title: 't', created_at: '2027-01-02T00:00:00Z', closed_at: null, labels: [{ name: 'bug' }], ...extra });
  const q = count([...list, issue(270), issue(900, { pull_request: {} }), issue(901)], Q, '2027-01-02T01:00:00Z');
  assert.equal(q.total, Q.total + 1);
  assert.equal(q.open, Q.open + 1);
  assert.equal(q.waves.at(-1)!.bugs, 1);
  assert.equal(q.medianHours, Q.medianHours);
});
