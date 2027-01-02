// What the pages about your own applications say (web/apps-insight-ui.ts, bullets-ui.ts, insights-ui.ts, apps-csv-ui.ts):
// nothing is concluded from too little, each line says what it is, and what a button does is kept.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { data, settled } from './fake-idb.ts';
import { page, seen } from './fake-dom.ts';
import { idle, job, part, until } from './make.ts';
import type { InsightViewContext } from '../../web/apps-insight-ui.ts';
import type { Doc, JobRecord, OutcomePick } from '../../web/types.ts';

page();
const { createInsightView } = await import('../../web/apps-insight-ui.ts');
const { createInsightStore } = await import('../../web/apps-insight-store.ts');
const { createCareer } = await import('../../web/career.ts');
const { createTracker } = await import('../../web/tracker.ts');
const { recordView } = await import('../../web/bullets-ui.ts');
const { createInsightsPart } = await import('../../web/insights-ui.ts');
const { createInsights } = await import('../../web/insights-store.ts');
const { createCsvImport, newRows } = await import('../../web/apps-csv-ui.ts');
const { readCsv } = await import('../../web/apps-csv.ts');
const { localDay } = await import('../../web/browser-safe.ts');

const at = (day: string) => `${day}T12:00:00.000Z`, day = (n: number) => new Date(Date.UTC(2026, 9, 1 + n)).toISOString().slice(0, 10);
/** One application on day `n`, and what came back four days later. */
const sent = (n: number, back: '' | 'rejected' | 'interview' | 'no_reply' = '', more: Partial<JobRecord> = {}): JobRecord => job({ key: `mine:${n}`, source: 'you', title: 'Backend Engineer', company: null, companyName: `Co ${n}`, appliedAt: at(day(n)),
  events: [{ type: 'submitted', at: at(day(n)) }, ...(back ? [{ type: back, at: at(day(n + 4)) }] : [])], ...more });
const many = (n: number, back: Parameters<typeof sent>[1] = '', from = 0) => Array.from({ length: n }, (_, i) => sent(from + i, back));
const resume = (text: string, more: Partial<Doc> = {}): Doc => ({ id: 'r1', name: 'Main', kind: 'resume', size: 1, text, addedAt: at('2026-01-01'), updatedAt: at('2026-01-01'), ...more });
beforeEach(async () => { await settled(); for (const k of data.get('kv')?.keys() ?? []) if (k !== 'dbGeneration') data.get('kv')!.delete(k); page(); globalThis.confirm = () => true; });

// ---------- Application insights ----------
async function insightPage(records: JobRecord[], more: Partial<InsightViewContext> = {}) {
  const tracker = createTracker(), store = createInsightStore(), career = createCareer(), calls: string[] = [];
  for (const r of records) tracker.data.jobs[r.key] = r;
  const ctx: InsightViewContext = { tracker, store, career, docs: { load: async () => {}, list: () => [resume('Node.js developer.')], onChange: () => () => {} } as unknown as InsightViewContext['docs'], capture: { run: async () => 0, busy: 0 }, getKey: () => '', addSpend: () => {}, openKey: () => calls.push('key'), redraw: () => {}, addApplication: () => { calls.push('add'); }, importCsv: () => { calls.push('csv'); }, ...more };
  const view = createInsightView(ctx);
  await until(() => seen(view.view()).className !== 'loading', 'the saved data is read');
  return { store, career, calls, draw: () => seen(view.view()) };
}

test('insights: no applications is a start, not a page of zeros', async () => {
  const p = await insightPage([job({ appliedAt: undefined })]), v = p.draw();
  assert.match(v.textContent, /No applications yet/);
  assert.equal(v.querySelector('.ins-funnel'), null);
  v.button('+ Add an application').click(); v.button('Import a CSV file').click();
  assert.deepEqual(p.calls, ['add', 'csv']);
});

test('insights: a few are counted, and nothing is made of them', async () => {
  const v = (await insightPage([sent(1, 'rejected'), sent(2, 'rejected'), sent(3)])).draw();
  const row = (label: string) => v.get('.overview').querySelectorAll('li').find((l) => l.children[0].textContent === label)!;
  assert.deepEqual(['Sent', 'Waiting', 'Turned down', 'Interviews'].map((l) => row(l).get('b').textContent), ['3', '1', '2', '0']);
  assert.match(row('Interviews').textContent, /Too few answers for a rate: 2 of 5/);
  assert.match(v.get('.recs').textContent, /3 applications so far.*one unlucky answer/);
  assert.equal(v.querySelector('.ins-rec'), null);
  assert.match(v.get('.ins-little').textContent, /^Too little to go on yet\./);
});

test('insights: with enough, each recommendation says its basis, its evidence and how sure it is', async () => {
  const v = (await insightPage([...many(10, 'rejected'), ...many(2, 'interview', 20)])).draw();
  assert.equal(v.get('.overview').querySelectorAll('li').find((l) => l.children[0].textContent === 'Interviews')!.children[3].textContent, '17% of the 12 with an answer');
  for (const r of v.querySelectorAll('.recs .ins-rec')) {
    assert.match(r.get('.ins-k').textContent, /^(?:Fact|Pattern|Possible|Employer said)$/);
    assert.ok(r.querySelectorAll('dd li').length, 'what it rests on');
    assert.match(r.textContent, /(?:Low|Medium|High) · \d+ applications? behind it/);
  }
  assert.match(v.get('.ins-sec.no').textContent, /10 rejections.*The middle wait was 4 days/);
});

test('insights: an experiment is saved, compared from its first day, ended and removed', async () => {
  const p = await insightPage(many(6, 'rejected'));
  p.draw().button('+ Start an experiment').click();
  p.draw().get('.ins-form').fire('submit');
  assert.match(p.draw().get('.ins-form .err').textContent, /Give it a name/);
  p.draw().get('#ins-x-name').enter('Shorter résumé');
  p.draw().get('#ins-x-start').enter('2026-10-04');
  p.draw().get('.ins-form').fire('submit');
  await until(() => p.store.experiments.length);
  const row = p.draw().get('.ins-exp');
  assert.equal(p.draw().querySelector('.ins-form'), null);
  assert.deepEqual(row.querySelectorAll('tbody tr').map((t) => t.children[1].textContent), ['3', '3'], 'sent before, and since');
  assert.match(row.textContent, /Since Oct 04 2026/);
  row.button('End Shorter résumé today').click();
  await until(() => p.store.experiments[0].end);
  assert.equal(p.store.experiments[0].end, localDay());
  globalThis.confirm = () => false;
  p.draw().button('Remove Shorter résumé').click(); await idle();
  assert.equal(p.store.experiments.length, 1, 'asked first');
  globalThis.confirm = () => true;
  p.draw().button('Remove Shorter résumé').click();
  await until(() => !p.store.experiments.length);
});

test('insights: a skill the postings want is asked about, and only your answer puts it in the profile', async () => {
  const p = await insightPage(many(5, 'rejected'));
  for (const r of many(5)) await p.store.keep(r.key, 'Requirements\nKubernetes in production and Node.js.', 'you');
  const row = () => p.draw().get('.gaps').querySelectorAll('tbody tr').find((t) => t.children[0].textContent === 'Kubernetes')!;
  assert.deepEqual(row().children.slice(1, 4).map((c) => c.textContent), ['5 of 5', '5 of 5', '5 of 5']);
  assert.match(row().textContent, /Not in your résumé/);
  assert.deepEqual(p.career.data.skills, {});
  row().button('I have not used Kubernetes yet').click();
  await until(() => Object.keys(p.career.data.skills).length);
  assert.match(row().textContent, /You said: not yet/);
  assert.equal(p.draw().get('.gaps').querySelectorAll('tbody tr').find((t) => t.children[0].textContent === 'Node.js')!.children[4].textContent, 'In your résumé');
});

// ---------- What works: the lines of your résumés ----------
test('résumé lines: nothing to count is explained, and an interview says more than a few rejections', () => {
  const V = { kind: null, more: false }, calls: string[] = [], on = { redraw: () => calls.push('draw'), openDocs: () => calls.push('docs') };
  const docs: Record<string, Doc> = { a: resume('Experience\n- Built the billing service that pays 4,000 employers each month.\n- Cut the time a release takes from two days to one hour.', { id: 'a' }), b: resume('Experience\n- Cut the time a release takes from two days to one hour.', { id: 'b' }) };
  const draw = (list: JobRecord[]) => seen(recordView(Object.fromEntries(list.map((r) => [r.key, r])), (id) => docs[id], V, on));
  assert.match(draw([]).textContent, /After you apply, pick the résumé you sent/);
  const bare = draw([sent(1)]);
  assert.match(bare.textContent, /of your 1 application, 1 has no résumé attached/);
  bare.button('Open 📄 Résumés & letters').click();
  const used = (n: number, doc: string, back: Parameters<typeof sent>[1], from = 0) => many(n, back, from).map((r) => ({ ...r, docs: { resume: doc } }));
  const few = draw([...used(1, 'a', 'interview'), ...used(3, 'b', 'rejected', 10)]);
  assert.match(few.textContent, /4 applications: 1 interview, 3 not a fit, 0 no reply, 0 waiting/);
  assert.match(few.textContent, /Only 4 answered so far: read this as a hint/);
  assert.ok(!few.textContent.includes('Weaker so far'), 'three rejections count against nothing');
  assert.match(few.querySelectorAll('.wkl li')[0].textContent, /^Built the billing service/, 'the line that was sent before the interview comes first');
  assert.deepEqual(calls, ['docs']);
  // Two kinds of jobs: one can be picked, and a kind that is gone is not kept.
  const two = draw([...used(2, 'a', 'rejected'), { ...used(1, 'b', '', 30)[0], title: 'Customer Support Agent' }]), pick = two.get('select');
  assert.equal(pick.querySelectorAll('option').length, 3);
  pick.enter(pick.querySelectorAll('option')[1].value);
  assert.ok(V.kind !== null && calls.at(-1) === 'draw');
  draw([sent(1)]);
  assert.equal(V.kind, null);
});

// ---------- How you work ----------
test('how you work: what there is too little of is named, a switch turns all of it off, and deleting asks once', async () => {
  const insights = createInsights(), tracker = createTracker(), box = createInsightsPart({ insights, tracker, drafts: async () => ({}), choose: () => {}, redraw: () => {} }), draw = () => seen(box.view());
  await box.load();
  assert.match(draw().get('.hw-facts').textContent, /^Not enough yetTo say how long you take to apply.*how many you finish.*where they stop/);
  assert.match(draw().get('.hw-week').textContent, /It fills in as you use Borderless/);
  const was = insights.data.set.browse.n;
  draw().get('#hw-n-browse').enter('9999');
  await until(() => insights.data.set.browse.n !== was);
  assert.ok(insights.data.set.browse.n < 9999, 'kept within its limits');
  draw().button('Back to the usual numbers').click();
  await until(() => insights.data.set.browse.n === was);
  await insights.note(tracker, { key: 'x', title: 'Engineer' }, 'edit');
  assert.equal(insights.data.work.length, 1);
  draw().button('Delete what was noticed').click();
  assert.equal(insights.data.work.length, 1, 'not yet');
  draw().button('Yes, delete it').click();
  await until(() => !insights.data.work.length);
  draw().button('Turn all of this off').click();
  await until(() => !insights.data.on);
  await insights.note(tracker, { key: 'x', title: 'Engineer' }, 'edit');
  assert.match(draw().textContent, /^How you workTurned off\. Nothing is noticed/);
  assert.equal(insights.data.work.length, 0);
});

// ---------- a CSV file of applications ----------
const CSV = 'Company,Job title,Date applied,Status\nAcme,Engineer,2026-11-03,Rejected\nacme,ENGINEER,2026-11-03,Rejected\nZed,Designer,,Flurble\n,No company,2026-11-04,\n';
test('a CSV file: a row already here, or twice in the file, is added once', () => {
  const read = readCsv(CSV, { today: '2026-12-31' });
  const keys = (have: Parameters<typeof newRows>[1]) => { const { add, here } = newRows(read, have); return [add.map((r) => r.app!.companyName), here]; };
  assert.deepEqual(keys([]), [['Acme', 'Zed'], 1]);
  assert.deepEqual(keys([{ companyName: 'ACME', title: 'engineer', appliedAt: at('2026-11-03') }]), [['Zed'], 2]);
  assert.deepEqual(keys([{ companyName: 'Acme', title: 'Engineer', appliedAt: at('2026-11-05') }]), [['Acme', 'Zed'], 1], 'another day is another application');
  assert.deepEqual(keys([{ companyName: 'Acme', title: 'Engineer' }, { companyName: 'Zed', title: 'Designer', appliedAt: 'unknown' }]), [['Acme'], 2], 'only looked at is not applied to');
});

test('a CSV file is shown first; your reading of a status counts, and only then is it saved', async () => {
  const tracker = createTracker(), done: number[] = [], imp = createCsvImport({ tracker, store: { keep: async () => {} }, companyId: (n) => (n === 'Acme' ? 'acme' : undefined), done: (n) => done.push(n) }), d = seen(imp.dialog);
  document.body.append(imp.dialog);
  imp.open();
  const file = d.get('input[type=file]');
  Object.assign(file, { files: [new File([CSV], 'mine.csv')] });
  file.fire('change');
  await until(() => d.textContent.includes('mine.csv'));
  assert.match(d.textContent, /2 applications to add\. 1 already here.*1 row left out/);
  assert.match(d.textContent, /“Flurble” 1 row · not understood/);
  assert.deepEqual(Object.keys(tracker.data.jobs), [], 'nothing yet');
  const pick: OutcomePick = 'no_reply';
  d.querySelectorAll('.csv-status select')[d.querySelectorAll('.csv-status label').findIndex((l) => l.textContent.includes('Flurble'))].enter(pick);
  d.querySelectorAll('button').find((b) => /^Add/.test(b.textContent))!.click();
  await until(() => done.length);
  const jobs = Object.values(tracker.data.jobs), zed = jobs.find((j) => j.companyName === 'Zed')!, acme = jobs.find((j) => j.companyName === 'Acme')!;
  assert.deepEqual([done, jobs.length, d.open], [[2], 2, false]);
  assert.deepEqual([acme.company, acme.outcome, zed.company ?? null, zed.outcome, zed.appliedAt], ['acme', 'rejected', null, 'no_reply', 'unknown']);
});
