// Which résumé lines came before an interview (web/bullets.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bulletsOf, trackRecord, verdict, verdictFor, recordFor, kindOf, ENOUGH } from '../../web/bullets.ts';
import { part } from './make.ts';

const API = 'Built a Node.js billing API that handles 2 million invoices a month';
const CI = 'Migrated 40 Jenkins pipelines to GitHub Actions for six teams';
const BOTH = 'Mentored three junior engineers through their first year';
const doc = (id: string, ...lines: string[]) => ({ id, text: lines.map((l) => `- ${l}`).join('\n') });
const DOCS: Record<string, { id: string; text: string }> = { api: doc('api', API, BOTH), ci: doc('ci', CI, BOTH), none: { id: 'none', text: '' } };
/** Applications as "résumé, title, what came back": [n, resume, title, ...events]. */
type Row = [n: number, resume: string | null, title: string, ...ends: string[]];
const hunt = (...rows: Row[]): any => Object.fromEntries(rows.flatMap(([n, resume, title, ...ends], i) => Array.from({ length: n }, (_, k) => [`${i}-${k}`,
  { key: `${i}-${k}`, title, appliedAt: `2026-11-${10 + i}T09:00:00Z`, docs: resume ? { resume } : undefined, events: [{ type: 'submitted', at: null }, ...ends.map((type) => ({ type, at: null }))] }])));
const record = (...rows: Row[]) => trackRecord(hunt(...rows), (id) => DOCS[id] ?? null);

test('the lines of a résumé: bullets, wrapped ones joined, no lists of skills, dates or contact lines', () => {
  assert.deepEqual(bulletsOf({ text: `Jordan Sample\njordan@samplemail.org\n• ${API},\n  for 30 countries\n▪ ${CI}\n* ${BOTH}\n- Languages: JavaScript, SQL, Go, Rust\n- SQL\nUmbrella Health, Mar 2020 - Present` }),
    [`${API}, for 30 countries`, CI, BOTH]);
  // No bullets at all: its sentences.
  assert.deepEqual(bulletsOf({ text: `Jordan Sample\nUmbrella Health, Backend Engineer, 2020 - 2024\n${API}. ${CI}.\nBSc Computer Science, University of Lisbon, 2017` }), [`${API}.`, `${CI}.`]);
  assert.deepEqual(bulletsOf({ text: 'x', resume: part({ experience: [{ bullets: [API] }], other: [{ items: [CI] }] }) }), [API, CI]);
  assert.deepEqual(bulletsOf(null), []);
});

test('nearly the same words are one line; other work is not', () => {
  const rec = record([1, 'api', 'Backend Engineer', 'interview']);
  assert.equal(rec.find('Built a Node.js billing API, handling 2,000,000 invoices a month')?.text, API);
  assert.equal(rec.find('Built a React dashboard that handles alerts for support')?.text, undefined);
  assert.equal(rec.lines.length, 2);
});

test('one rejection says nothing; one interview counts at once, also when a rejection followed', () => {
  const no = record([1, 'api', 'Backend Engineer', 'rejected'], [1, 'ci', 'Backend Engineer']);
  assert.ok(no.lines.every((l) => verdict(no, l) === ''));
  const yes = record([1, 'api', 'Backend Engineer', 'interview', 'rejected'], [2, 'ci', 'Backend Engineer', 'rejected']);
  assert.equal(verdict(yes, yes.find(API)!), 'better');
  assert.deepEqual(yes.find(API)!.all, { used: 1, interview: 1, rejected: 0, noReply: 0, waiting: 0 });
  assert.equal(verdict(yes, yes.find(CI)!), '');
  assert.equal(verdict(yes, yes.find(BOTH)!), '', 'sent every time: nothing to compare it with');
});

test('rejections count only after enough answers for the same kind of job; silence never does', () => {
  const run = (n: number, end: string) => record([3, 'api', 'Backend Engineer', 'interview'], [n, 'ci', 'Senior Backend Developer', end]);
  const few = run(ENOUGH - 1, 'rejected'), many = run(ENOUGH, 'rejected'), silent = run(30, 'no_reply');
  assert.equal(verdict(few, few.find(CI)!), '');
  assert.equal(verdict(many, many.find(CI)!), 'weaker');
  assert.equal(verdict(silent, silent.find(CI)!), '');
  assert.equal(verdictFor(many, many.find(CI)!, 'back'), 'weaker');
  assert.equal(verdictFor(many, many.find(CI)!, 'front'), '', 'not held against it for another kind of job');
  // Few answers of any kind of good: a run of rejections is just how it goes.
  const cold = record([1, 'api', 'Backend Engineer', 'interview'], [ENOUGH, 'ci', 'Backend Engineer', 'rejected']);
  assert.equal(verdict(cold, cold.find(CI)!), '');
});

test('kinds of software jobs are told apart, and a line can do well in one only', () => {
  assert.deepEqual(['Senior Full-Stack Engineer', 'React Developer', 'Node.js Developer', 'Site Reliability Engineer', 'Software Engineer', 'Head of Vibes'].map(kindOf), ['full', 'front', 'back', 'ops', 'swe', '']);
  const rec = record([4, 'api', 'React Developer', 'interview'], [4, 'ci', 'React Developer', 'rejected'], [8, 'api', 'DevOps Engineer', 'rejected'], [4, 'ci', 'DevOps Engineer', 'interview']);
  assert.equal(verdictFor(rec, rec.find(API)!, 'front'), 'better');
  assert.equal(verdictFor(rec, rec.find(API)!, 'ops'), 'weaker');
});

test('what is not counted is said, and Claude hears only of lines the given résumés hold', () => {
  const rec = record([1, 'api', 'Backend Engineer', 'interview'], [1, 'ci', 'Backend Engineer', 'rejected'], [2, null, 'Backend Engineer'], [1, 'gone', 'Backend Engineer'], [1, 'none', 'Backend Engineer']);
  assert.deepEqual([rec.applied, rec.counted, rec.noResume, rec.noText], [6, 2, 3, 1]);
  assert.deepEqual(recordFor(rec, [DOCS.api.text], 'Backend Engineer'), [{ bullet: API, record: 'better', interviews: 1, answered: 1 }]);
  assert.deepEqual(recordFor(rec, [DOCS.ci.text], 'Backend Engineer'), []);
  assert.deepEqual(recordFor(trackRecord({}, () => null), [DOCS.api.text], 'x'), []);
});

test('two hundred long résumés are counted quickly', () => {
  const text = (i: number) => Array.from({ length: 25 }, (_, k) => `- Did thing${i * 25 + k} with tool${k} for team${i} and cut cost by ${k}%`).join('\n');
  const jobs = hunt(...Array.from({ length: 200 }, (_, i): Row => [1, `r${i}`, 'Backend Engineer', 'rejected']));
  const t = performance.now(), rec = trackRecord(jobs, (id) => ({ id, text: text(Number(id.slice(1))) }));
  assert.equal(rec.counted, 200);
  assert.ok(performance.now() - t < 3000);
});

test('a no because of your region does not count against the lines you sent (#407)', () => {
  const jobs = hunt([1, 'api', 'Backend Engineer', 'interview'], [ENOUGH, 'ci', 'Backend Engineer', 'rejected']);
  for (const r of Object.values<any>(jobs)) if (r.docs.resume === 'ci') r.events[1].why = 'region';
  const rec = trackRecord(jobs, (id) => DOCS[id] ?? null);
  assert.equal(rec.find(CI), null);
  assert.deepEqual([rec.applied, rec.counted, rec.outside], [ENOUGH + 1, 1, ENOUGH]);
});
