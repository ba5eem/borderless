// The popup “Help me choose” (web/choose-ui.ts, #414). Which role comes first is in choose.test.ts; here: that the one
// shown can still be applied to, what its buttons keep, and what you see when something could not be loaded.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import './fake-idb.ts';
import { page, seen } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';
import { role, until } from './make.ts';
import type { ChooserContext } from '../../web/choose-ui.ts';
import type { Doc, Job, OpenRole, PostingDetail } from '../../web/types.ts';

page();
const { createChooser } = await import('../../web/choose-ui.ts');
const { createTracker } = await import('../../web/tracker.ts');
const { createInsights } = await import('../../web/insights-store.ts');
const { DEFAULT_PROFILE } = await import('../../web/filters.ts');

const DAY = ['2026-12-20', '2026-12-19', '2026-12-18'];
const ROLES = ['First Engineer', 'Second Engineer', 'Third Engineer'].map((title, i) => role({ id: i + 1, title, location: 'Worldwide', firstSeen: DAY[i], companies: ['acme'] }));
const posting = (id: number, more: Partial<PostingDetail> = {}) => ({ id, title: ROLES[id - 1]?.title ?? 'Gone', url: `https://jobs.example.com/${id}`, companies: ['acme'], location: 'Worldwide', workplace: 'remote', description: 'Requirements\nReact and Kubernetes.', facts: null, closed_on: null, ...more });
let replies: Record<number, Partial<PostingDetail> | 'fails'> = {}, asked: number[] = [];
const real = globalThis.fetch;
beforeEach(() => {
  page(); replies = {}; asked = [];
  globalThis.fetch = async (u) => { const id = Number(String(u).split('/').pop()); asked.push(id); const r = replies[id]; return r === 'fails' ? new Response('', { status: 500 }) : Response.json(posting(id, r)); };
});
test.after(() => { globalThis.fetch = real; });

function make(open: OpenRole[] | null = ROLES, resumes: Partial<Doc>[] = []) {
  const tracker = createTracker(), calls: string[] = [], state = { open, error: open ? '' : 'offline' };
  const c = createChooser({
    ai: { data: { get open() { return state.open; }, get candidates() { return state.open ?? []; }, get error() { return state.error; } }, profile: { ...DEFAULT_PROFILE, categories: [], include: [], exclude: [], livesIn: 'Philippines' }, labelOf: () => null, fitOf: () => null, refresh: async () => { state.open = ROLES; state.error = ''; }, openPosting: (id) => calls.push(`read ${id}`) },
    places: () => null, tracker, insights: createInsights(), drafts: async () => ({}), hiddenHere: () => false, companyName: () => 'Acme Inc', openWork: () => {}, openCover: () => {}, openPrefs: () => calls.push('prefs'), openRoles: () => calls.push('roles'),
    docs: { load: async () => {}, sources: () => ({ use: resumes }), generals: () => resumes, open: () => calls.push('docs'), onChange: () => () => {} } as unknown as ChooserContext['docs'],
  });
  const d = seen(c.dialog);
  document.body.append(c.dialog);
  const ready = async (job?: Job) => { await c.open(job); return d; };
  return { d, tracker, calls, ready, title: () => d.get('h3').textContent };
}
const pressed = async (p: ReturnType<typeof make>, name: string, title: string) => { p.d.button(name).click(); await until(() => p.d.querySelector('h3')?.textContent === title, `“${title}” is shown`); };
const row = (d: FakeElement, label: string) => d.querySelectorAll('.ch-why div').find((x) => x.querySelector('dt')?.textContent.includes(label))!;

test('one role, with why and what is left; a closed one is never the one', async () => {
  replies[1] = { closed_on: '2026-12-21' };
  const p = make(); await p.ready();
  assert.equal(p.title(), 'Second Engineer');
  assert.match(p.d.textContent, /Start with this one.*Acme Inc · Worldwide.*First seen Dec 19\./);
  assert.equal(document.activeElement, p.d.get('h3') as unknown as Element);
  await pressed(p, 'Show me another', 'Third Engineer');
  p.d.button('That was the last one').click();
  await until(() => p.d.textContent.includes('Those were all of them'));
  assert.ok(!p.d.textContent.includes('First Engineer'));
});

test('a posting that could not be read says “not known”, and is asked for again next time', async () => {
  replies[1] = 'fails';
  const p = make([ROLES[0]]); await p.ready();
  assert.match(row(p.d, 'Pay').textContent, /not|unknown/i);
  delete replies[1]; asked = [];
  await p.ready();
  assert.deepEqual(asked, [1]);
});

test('“Not for me” goes on to the next one, and can be undone exactly', async () => {
  const p = make(); await p.ready();
  await pressed(p, 'Not for me', 'Second Engineer');
  await until(() => p.d.querySelector('.ch-gone'));
  assert.ok(p.tracker.data.jobs['1'].decision);
  p.d.get('.ch-gone').button('Undo').click();
  assert.equal(p.title(), 'First Engineer');
  assert.equal(p.tracker.data.jobs['1'], undefined, 'it was not in the tracker before');
  assert.equal(p.d.querySelector('.ch-gone'), null);
});

test('the steps: what you did is ticked, and the next one is the one to press', async () => {
  const p = make(ROLES, [{ id: 'r1', name: 'General', kind: 'resume', text: 'React developer' }]); await p.ready();
  const now = () => p.d.get('.ch-steps .now').textContent;
  assert.match(now(), /Read it/);
  p.d.get('.ch-steps').button('Read it').click();
  assert.deepEqual(p.calls, ['read 1']);
  assert.match(now(), /Use “General”/);
  p.d.get('.ch-steps').button('Use “General”').click();
  assert.equal(p.tracker.data.jobs['1'].docs?.resume, 'r1');
  p.d.get('.ch-steps').button('Mark applied').click();
  assert.match(p.d.textContent, /Applied\. It is in Applications/);
  assert.ok(p.tracker.data.jobs['1'].appliedAt);
  assert.throws(() => p.d.button('Not for me'), 'no longer a question');
  assert.deepEqual(p.d.querySelectorAll('.ch-skills li').map((l) => l.className), ['have', ''], 'React is in the résumé, Kubernetes is not');
});

test('roles that could not be loaded: said, and tried again', async () => {
  const p = make(null); await p.ready();
  assert.match(p.d.textContent, /could not be loaded\. Nothing of yours is lost/);
  await pressed(p, 'Try again', 'First Engineer');
});

test('nothing passes your filters: the way to change them', async () => {
  const p = make([]); await p.ready();
  assert.match(p.d.textContent, /Nothing to choose from yet/);
  p.d.button('Change my preferences').click();
  assert.deepEqual([p.calls, p.d.open], [['prefs'], false]);
});

test('closed while it was still loading: nothing is drawn into it afterwards', async () => {
  const p = make(), opening = p.ready();
  p.d.close();
  const before = p.d.textContent;
  await opening;
  assert.equal(p.d.textContent, before);
});

test('where you stand on one role: only that one, also when it came from elsewhere', async () => {
  const p = make(); await p.ready({ id: null, source: 'you', url: 'https://else.example.com/job', title: 'Their Engineer', companyName: 'Else' } as Job);
  assert.match(p.d.textContent, /Where you stand.*Their Engineer.*Else/);
  assert.deepEqual(asked, [], 'Borderless has no posting of it');
  assert.equal(p.d.get('.ch-steps a').getAttribute('href'), 'https://else.example.com/job');
  assert.throws(() => p.d.button('Show me another'));
  p.d.button('Not for me').click();
  assert.equal(p.d.open, false);
});
