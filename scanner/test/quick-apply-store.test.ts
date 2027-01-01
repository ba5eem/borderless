// Quick apply (#415): preparing one role or many, what is kept of it in this browser, and that a backup carries it.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { data, settled } from './fake-idb.ts';
import { followed, prepareMany, prepareOne, type PrepareContext } from '../../web/apply/batch.ts';
import { readiness } from '../../web/apply/ready.ts';
import { createApplyStore, logged, pruned } from '../../web/apply/store.ts';
import { mergeKv, summarize, validateBackup } from '../../web/backup.ts';
import type { ApplyForm, Doc, Job, PostingForm } from '../../web/types.ts';
import type { Prepared } from '../../web/apply/types.ts';

const saved = () => data.get('kv')?.get('quickApply');
beforeEach(async () => { await settled(); data.get('kv')?.delete('quickApply'); });

const AT = '2027-01-01T00:00:00.000Z';
const FORM: ApplyForm = { platform: 'greenhouse', applyUrl: 'https://boards.test/acme/jobs/7', from: 'feed', readAt: AT, fields: [{ name: 'email', label: 'Email', type: 'text', required: true, group: 'main' }, { name: 'question_1', label: 'Dutch?', type: 'select', options: ['Yes', 'No'], required: true, group: 'main' }] };
const answer = (over: Partial<PostingForm> = {}): PostingForm => ({ id: 7, platform: 'greenhouse', url: 'https://boards.test/acme/jobs/7', closed: false, form: FORM, why: null, ...over });
const doc = (id: string, over: Partial<Doc> = {}): Doc => ({ id, name: `${id}.pdf`, kind: 'resume', size: 1, text: 'Node.js', addedAt: AT, updatedAt: AT, ...over });
const ctx = (over: Partial<PrepareContext> = {}): PrepareContext => ({ formOf: async () => answer(), postingOf: async () => '', docs: { list: (kind) => [doc('cv'), doc('letter', { kind: 'cover', forJob: '7' })].filter((d) => !kind || d.kind === kind) }, record: () => null, old: () => null, now: () => AT, ...over });
const job = (over: Partial<Job> = {}): Job => ({ id: 7, title: 'Backend Engineer', company: 'acme', companyName: 'Acme', platform: 'greenhouse', ...over });

test('a role from the employer’s own board is prepared with its form, your résumé and the letter written for it', async () => {
  const p = await prepareOne(job(), ctx());
  assert.deepEqual({ ...p, job: null }, { key: '7', job: null, system: 'greenhouse', url: 'https://boards.test/acme/jobs/7', form: FORM, resume: 'cv', resumeWhy: 'Your only résumé.', cover: 'letter', answers: {}, preparedAt: AT, log: [{ at: AT, what: 'Prepared: 2 fields read from Greenhouse.' }] });
  assert.deepEqual([p.job.title, p.job.companyName, p.job.id, p.job.url], ['Backend Engineer', 'Acme', 7, 'https://boards.test/acme/jobs/7']);
  assert.ok(followed(job()) && !followed(job({ source: 'hiringcafe' })) && !followed(job({ id: null })));
});

test('what could not be found out is said, never made up', async () => {
  const why = async (j: Job, over: Partial<PrepareContext> = {}) => { const p = await prepareOne(j, ctx(over)); return [p.noForm, p.system, p.url, p.form]; };
  assert.deepEqual(await why(job({ platform: 'ashby' }), { formOf: async () => answer({ platform: 'ashby', url: 'https://jobs.ashbyhq.com/acme/1', form: null, why: 'unsupported' }) }), ['unsupported', 'ashby', 'https://jobs.ashbyhq.com/acme/1/application', null]);
  assert.deepEqual(await why(job(), { formOf: async () => answer({ form: null, why: 'closed', closed: true }) }), ['closed', 'greenhouse', 'https://boards.test/acme/jobs/7', null]);
  assert.deepEqual(await why(job({ url: 'https://boards.test/acme/jobs/7' }), { formOf: async () => { throw new Error('offline'); } }), ['failed', 'greenhouse', 'https://boards.test/acme/jobs/7', null]);
  assert.deepEqual(await why(job({ url: 'https://boards.test/acme/jobs/7' }), { formOf: async () => null }), ['failed', 'greenhouse', 'https://boards.test/acme/jobs/7', null]);
  // Found through a search source: the system is known by its link, but the form is not read.
  assert.deepEqual(await why({ title: 'Engineer', source: 'hiringcafe', url: 'https://jobs.lever.co/acme/abc' }), ['not-followed', 'lever', 'https://jobs.lever.co/acme/abc/apply', null]);
  assert.deepEqual(await why({ title: 'Engineer', source: 'you', url: 'https://acme.test/careers/1' }), ['unknown-system', null, 'https://acme.test/careers/1', null]);
  assert.deepEqual(await why({ title: 'Engineer', source: 'you' }), ['no-link', null, null, null]);
  assert.deepEqual(await why({ title: 'Engineer', source: 'you', url: 'javascript:alert(1)' }), ['no-link', null, null, null]);
});

test('a role on a board nobody reads any more is prepared, and says that it may be gone (#487)', async () => {
  const p = await prepareOne(job(), ctx({ formOf: async () => answer({ trackedUntil: '2026-12-20' }) }));
  assert.equal(p.trackedUntil, '2026-12-20');
  const notes = (x: Prepared) => readiness(x, { details: {}, answers: {}, doc: () => null }).checks.filter((c) => c.text.includes('No longer tracked')).map((c) => [c.state, c.text]);
  assert.deepEqual(notes(p), [['note', 'No longer tracked: last seen on its job board Dec 20, so whether it is still open is not known. Check on the employer’s page first.']]);
  const back = await prepareOne(job(), ctx({ old: () => p }));
  assert.deepEqual([back.trackedUntil, notes(back)], [undefined, []], 'its board is read again');
});

test('the posting is read only where there is a résumé to choose, and the choice says why', async () => {
  let asked = 0;
  const two = { list: (kind?: string) => [doc('node', { text: 'Node.js and React' }), doc('py', { text: 'Python and Django' })].filter(() => kind !== 'cover') };
  const p = await prepareOne(job(), ctx({ docs: two, postingOf: async () => { asked++; return 'We build with Python and Django.'; } }));
  assert.deepEqual([asked, p.resume, p.resumeWhy, p.cover], [1, 'py', 'It names 2 of the 2 skills this posting asks for, the most of your 2 résumés.', null]);
  await prepareOne(job(), ctx({ postingOf: async () => { asked++; return ''; } }));
  await prepareOne(job(), ctx({ docs: two, record: () => ({ key: '7', docs: { resume: 'node' } }), postingOf: async () => { asked++; return ''; } }));
  assert.equal(asked, 1);
  assert.deepEqual((await prepareOne(job(), ctx({ docs: { list: () => [] } }))).resume, null);
});

test('preparing again keeps your answers to questions the form still asks, your approval and the trail', async () => {
  const old: Prepared = { ...(await prepareOne(job(), ctx())), answers: { question_1: { value: 'No', at: AT }, gone: { value: 'x', at: AT } }, approved: { at: AT, mark: 'abc' }, resume: 'cv' };
  const p = await prepareOne(job(), ctx({ old: () => old, now: () => '2027-01-02T00:00:00.000Z' }));
  assert.deepEqual(p.answers, { question_1: { value: 'No', at: AT } });
  assert.deepEqual(p.approved, { at: AT, mark: 'abc' });
  assert.deepEqual(p.log.map((l) => l.at), [AT, '2027-01-02T00:00:00.000Z']);
});

test('many roles: three at a time, each saved when done, and one that fails does not stop the rest', async (t) => {
  t.mock.method(console, 'warn', () => {});
  let now = 0, most = 0;
  const steps: string[] = [], out: string[] = [];
  const jobs = Array.from({ length: 8 }, (_, i) => job({ id: i + 1 }));
  const n = await prepareMany(jobs, ctx({ formOf: async (id) => { most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, 3)); now--; return answer({ id }); } }),
    { save: async (p) => { if (p.key === '4') throw new Error('storage is full'); out.push(p.key); }, onStep: (s) => steps.push(`${s.done}/${s.of}`) });
  assert.deepEqual([n, most, out.length, steps.at(-1)], [7, 3, 7, '8/8']);
  assert.ok(!out.includes('4'));
  // Stopped: the ones under way finish, no new one starts.
  let count = 0;
  await prepareMany(jobs, ctx(), { save: async () => { count++; }, stopped: () => count >= 2 });
  assert.ok(count < 8 && count >= 2, String(count));
  assert.equal(await prepareMany([], ctx(), { save: async () => {} }), 0);
});

test('the store keeps details, approved answers and prepared applications, and two tabs keep each other’s', async () => {
  const a = createApplyStore(), b = createApplyStore();
  let changes = 0; a.onChange(() => changes++);
  await a.setDetails({ firstName: ' Ana ', email: 'ana@example.com', relocate: 'no' });
  await b.saveAnswer('Are you fluent in Dutch?', 'No');
  await a.saveAnswer('Which languages?', ['English']);
  const p = await prepareOne(job(), ctx());
  await b.put(p);
  await a.change('7', (x) => logged({ ...x, answers: { question_1: { value: 'No', at: AT } } }, 'Answered: Dutch?', AT));
  assert.deepEqual(saved().details, { firstName: 'Ana', email: 'ana@example.com', relocate: 'no' });
  assert.deepEqual(Object.keys(saved().answers).sort(), ['are you fluent in dutch', 'which languages']);
  assert.deepEqual(saved().prepared['7'].answers, { question_1: { value: 'No', at: AT } });
  assert.deepEqual(saved().prepared['7'].log.map((l: { what: string }) => l.what), ['Prepared: 2 fields read from Greenhouse.', 'Answered: Dutch?']);
  assert.equal(a.data.prepared['7'].resume, 'cv');
  assert.equal(changes, 3);
  await a.saveAnswer('Which languages?', []);
  await a.removeAnswer('are you fluent in dutch');
  await a.change('nope', (x) => x);
  await a.remove('7');
  assert.deepEqual([saved().answers, saved().prepared], [{}, {}]);
  assert.deepEqual((await createApplyStore().load()).details.firstName, 'Ana');
});

test('a role taken out stays out until you put it back or prepare it again (#430)', async () => {
  const s = createApplyStore(), p = await prepareOne(job(), ctx());
  await s.put(p);
  await s.remove('7');
  assert.deepEqual([Object.keys(s.data.prepared), Object.keys(s.data.out)], [[], ['7']]);
  await s.putBack('7', p);
  assert.deepEqual([Object.keys(s.data.prepared), s.data.out], [['7'], {}]);
  await s.remove('7');
  await s.put(p);
  assert.deepEqual(s.data.out, {});
});

test('only the newest prepared applications are kept, and the ones you sent go first', () => {
  const p = (key: string, preparedAt: string, sent?: string): Prepared => ({ key, job: {}, system: null, url: null, form: null, resume: null, resumeWhy: '', cover: null, answers: {}, preparedAt, log: [], ...(sent ? { submitted: { at: sent, method: 'on-the-employers-page' as const } } : {}) });
  const all = { a: p('a', '2027-01-01'), b: p('b', '2027-01-02', '2027-01-05'), c: p('c', '2027-01-03'), d: p('d', '2027-01-04', '2027-01-06') };
  assert.deepEqual(Object.keys(pruned(all, 3)).sort(), ['a', 'c', 'd']);
  assert.deepEqual(Object.keys(pruned(all, 2)).sort(), ['a', 'c']);
  assert.equal(pruned(all, 4), all);
  assert.equal(logged({ ...p('a', ''), log: Array.from({ length: 80 }, (_, i) => ({ at: '', what: String(i) })) }, 'last').log.length, 60);
});

test('a backup carries Quick apply: counted, warned about, and merged answer by answer and role by role', () => {
  const prep = (key: string, title: string) => ({ key, job: { title }, answers: {}, log: [] });
  const here = { quickApply: { details: { firstName: 'Ana', email: 'here@example.com' }, answers: { dutch: { q: 'Dutch?', a: 'No', at: AT } }, prepared: { 1: prep('1', 'Here'), 2: prep('2', 'Both, here') } } };
  const file = { quickApply: { details: { firstName: 'Ana', email: 'file@example.com', phone: '+1 555' }, answers: { dutch: { q: 'Dutch?', a: 'Yes', at: AT }, relocate: { q: 'Relocate?', a: 'No', at: AT } }, prepared: { 2: prep('2', 'Both, file'), 3: prep('3', 'File') } } };
  assert.deepEqual(summarize({ kv: file }).filter(([k]) => k.startsWith('apply')).map(([k, , n]) => [k, n]), [['applyDetails', 3], ['applyAnswers', 2], ['applyPrepared', 2]]);
  assert.ok(validateBackup({ format: 'borderless-backup', version: 2, kv: file }).warnings.some((w) => /application details/.test(w)));
  assert.equal(validateBackup({ format: 'borderless-backup', version: 2, kv: { quickApply: [] } }).ok, false);
  const a = mergeKv(here, file, 'backup');
  assert.deepEqual(a.kv.quickApply.details, { firstName: 'Ana', email: 'file@example.com', phone: '+1 555' });
  assert.deepEqual([a.kv.quickApply.answers.dutch.a, Object.keys(a.kv.quickApply.answers).length], ['Yes', 2]);
  assert.deepEqual(Object.values(a.kv.quickApply.prepared).map((p: any) => p.job.title), ['Here', 'Both, file', 'File']);
  assert.equal(a.conflicts.quickApply, 3);
  const b = mergeKv(here, file, 'local');
  assert.deepEqual(b.kv.quickApply.details, { firstName: 'Ana', email: 'here@example.com', phone: '+1 555' });
  assert.deepEqual([b.kv.quickApply.answers.dutch.a, b.kv.quickApply.prepared[2].job.title, Object.keys(b.kv.quickApply.prepared).length], ['No', 'Both, here', 3]);
  assert.deepEqual(mergeKv({}, file).kv.quickApply, file.quickApply);
  assert.equal(mergeKv(here, here).conflicts.quickApply, undefined);
});
