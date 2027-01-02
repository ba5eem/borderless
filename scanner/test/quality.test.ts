// The numbers on /quality come from web/data/quality.json, which scripts/quality.ts counts from GitHub.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { count, fill, fromGitHub, WAVES } from '../../scripts/quality.ts';

const read = (f: string) => fs.readFileSync(new URL(`../../web/${f}`, import.meta.url), 'utf8');
const Q = JSON.parse(read('data/quality.json'));

test('the page says what its data says', () => {
  for (const page of ['quality.html', 'security.html']) assert.equal(fill(read(page), Q), read(page), 'run node scripts/quality.ts');
  assert.equal(Q.waves.reduce((n: number, w: any) => n + w.security, 0), Q.security.total);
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
  // A new issue belongs to the last wave without an end: the audits between were each filed in one go.
  assert.deepEqual(q.waves.filter((w) => w.bugs).map((w) => [w.name, w.bugs]), [['Using it, round three', 1]]);
  assert.equal(q.medianHours, Q.medianHours);
});

test('a wave with no issues yet is counted as empty, dated the day of the count (#383)', () => {
  const q = count([{ number: 901, title: 't', created_at: '2027-01-02T00:00:00Z', closed_at: null, labels: [] }], Q, '2027-01-03T01:00:00Z');
  assert.deepEqual([q.waves[0].count, q.waves[0].medianHours, q.waves[0].first], [0, null, '2027-01-03T01:00:00Z']);
});

test('while nothing is closed the page shows a dash, and a number is never put over half of what was there (#563)', () => {
  const none = { ...Q, medianHours: null };
  assert.equal(fill('<b data-q="median">1 h</b>', none), '<b data-q="median">–</b>');
  assert.equal(fill('<b data-q="median">1 h</b>', { ...Q, medianHours: 2 }), '<b data-q="median">2 h</b>');
  assert.throws(() => fill('<span data-q="total">1 <span>of</span> 2</span>', Q), /holds another <span>/);
});

test('reading GitHub ends: at the last page, or with an error when there is always one more (#563)', async (t) => {
  let pages = 0, last = 3;
  t.mock.method(globalThis, 'fetch', async () => { pages++; return Response.json(Array(pages === last ? 7 : 100).fill({ number: 1 })); });
  assert.deepEqual([(await fromGitHub()).length, pages], [207, 3]);
  last = Infinity; pages = 0;
  await assert.rejects(fromGitHub(), /still had more issues/);
  assert.equal(pages, 100);
});
