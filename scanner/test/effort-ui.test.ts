// How the scores of effort.ts are shown (web/effort-ui.ts, #501): the column, the line under a role and the section of a
// company. Above all: what is not known is said, and never looks like a number.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import './fake-idb.ts';
import { page, seen } from './fake-dom.ts';
import { company, part, role, until } from './make.ts';
import type { AI } from '../../web/ai-ui.ts';
import type { Kid } from '../../web/dom.ts';
import type { CompanyDetail, FormField, OpenRoles, Profile, RoleAsks } from '../../web/types.ts';

page();
const { createEffortUI } = await import('../../web/effort-ui.ts');
const { h } = await import('../../web/dom.ts');
const store = await import('../../web/store.ts');
const { WEIGHTS } = await import('../../web/effort.ts');

const asks = (o: Partial<RoleAsks> = {}): RoleAsks => ({ years: null, degree: null, cover: null, test: null, stages: null, extra: [], reader: null, baseline: false, skills: [], ...o });
const me = { stack: ['React'], level: 'senior', categories: [], languages: [], livesIn: 'Philippines' } as unknown as Profile;
const acme = company({ sizeIdx: 1, size: '11-50', open: 3 });
const ROLES = [
  role({ id: 1, title: 'Support Agent', location: 'Worldwide', platform: 'greenhouse', asks: asks({ years: 1, cover: 'no' }) }),
  role({ id: 2, title: 'Senior React Engineer', location: 'Worldwide', platform: 'ashby', asks: asks({ years: 5, cover: 'asked', skills: ['react'] }) }),
  role({ id: 3, title: 'Principal Engineer', location: 'Worldwide', asks: asks({ years: 12, test: 'takehome', stages: 6, degree: { level: 'phd', need: 'required' } }) }),
];
/** The scores over these roles; `state` can be changed by a test. */
function make(open: typeof ROLES | null = ROLES, profile: Profile | null = me, detail: CompanyDetail | null = null) {
  const state = { open: open && Object.assign([...open], { pages: {} }) as OpenRoles | null, error: '', redraws: 0, prefs: 0, opened: [] as number[] };
  const ai = part<AI>({ data: { get open() { return state.open; }, get error() { return state.error; }, revision: 1 } as never, get profile() { return profile as never; }, labelOf: () => null, fitOf: () => null, openPosting: (async (id: number) => { state.opened.push(id); }) as never });
  const ui = createEffortUI({ ai: () => ai, today: () => '2027-01-02', companies: () => [acme], cat: () => 'all', detail: () => detail, openPrefs: () => { state.prefs++; }, redraw: () => { state.redraws++; } });
  return { ui, state, show: (k: Kid) => seen(h('div', null, k)) };
}
beforeEach(async () => { await store.del('kv', 'effortWeights'); });

test('the column: a number with its word and why, and "?" with the reason where nothing is known', () => {
  const { ui } = make(), c = ui.cell(acme, 'easy');
  assert.equal(c.metric, 'difficulty');
  assert.ok(c.value! > 0 && c.text === String(c.value) && c.word);
  assert.match(c.tip, /^Application difficulty: \d+ of 100, \w+.*The middle of 3 roles, which go from \d+ to \d+\. (?:High|Medium|Low) confidence\. An estimate/);
  assert.match(ui.cell(acme, 'quick').text, /^\d+\+$/, 'minutes are at least that many');
  assert.match(ui.cell(acme, 'worth').tip, /Its best role, from 3 roles/);
  assert.equal(ui.cell(acme, 'name').metric, 'difficulty', 'any other sort shows the difficulty');
  const none = ui.cell(company({ id: 'zed', open: 0 }), 'easy');
  assert.deepEqual([none.value, none.text, none.word, none.good], [null, '?', '', null]);
  assert.match(none.tip, /Not known: no open roles\./);
  assert.match(ui.cell(company({ id: 'zed', open: 4 }), 'easy').tip, /no remote role of it could be read/);
  assert.match(make(ROLES, null).ui.cell(acme, 'match').tip, /add your skills, level and role types/);
});

test('while the roles are on their way, and when they could not be loaded, no number is shown', () => {
  const { ui, state, show } = make(null);
  assert.deepEqual([ui.state(), ui.cell(acme, 'easy').text, ui.keyLine(acme)], ['reading', '…', 'Reading the open roles…']);
  state.error = 'offline';
  assert.deepEqual([ui.state(), ui.cell(acme, 'easy').text], ['failed', '?']);
  assert.match(show(ui.section(acme)).textContent, /could not be loaded, so there are no scores/);
  assert.equal(ui.roleLine(1, acme), null);
});

test('the section: each score, and behind it what it was made of and what was not known', () => {
  const { ui, state, show } = make(), box = show(ui.section(acme));
  assert.match(box.textContent, /From its 3 remote roles\./);
  assert.deepEqual(box.querySelectorAll('.ef-m .ef-n').map((x) => x.textContent), ['Overall opportunity', 'Application difficulty', 'Time to apply', 'Match with you', 'Hiring competitiveness', 'Human review likelihood']);
  const part = box.querySelectorAll('.ef-m')[1];
  assert.equal(part.get('.ef-in').textContent, '', 'made only when it is opened');
  part.get('summary').click();
  assert.match(part.textContent, /For example, the role nearest the middle: Senior React Engineer/);
  assert.match(part.get('.ef-miss').textContent, /^Not known, so not counted: /);
  part.get('.ef-in').button('Senior React Engineer').click();
  assert.deepEqual(state.opened, [2]);
  // Drawn again, it is open as it was.
  const again = show(ui.section(acme)).querySelectorAll('.ef-m');
  assert.deepEqual(again.map((x) => x.open), [false, true, false, false, false, false]);
  assert.match(again[1].textContent, /nearest the middle/);
});

test('without a profile there is no match, and one press away from adding it', () => {
  const { ui, state, show } = make(ROLES, null), box = show(ui.section(acme));
  assert.match(box.querySelectorAll('.ef-m')[3].get('.ef-s').textContent, /^Not known$/);
  box.button('Add your skills, level and role types').click();
  assert.equal(state.prefs, 1);
});

test('the line under a role, with the employer’s own words for what it asks', () => {
  const detail = part<CompanyDetail>({ open: [{ id: 3, facts: { asks: { degree: { level: 'phd', need: 'required', quote: 'A PhD is required.' }, cover: null, test: { kind: 'takehome', quote: 'a short take-home' }, stages: null, extra: [], reader: null } } }] });
  const { ui, show } = make(ROLES, me, detail), line = show(ui.roleLine(3, acme));
  assert.match(line.get('summary').textContent, /^Very hard to apply · \d+ · \d+\+ min · match \d+ · overall \d+$/);
  line.get('summary').click();
  const hard = line.querySelectorAll('.ef-m')[1];
  hard.get('summary').click();
  assert.deepEqual(hard.querySelectorAll('q').map((q) => q.textContent).sort(), ['A PhD is required.', 'a short take-home']);
  assert.equal(ui.roleLine(99, acme), null, 'not in the list');
});

test('a role you cannot be hired for says so, and has no overall score', () => {
  const { ui, show } = make([role({ id: 5, title: 'Engineer', location: 'Germany only', limit: { where: 'Germany' }, asks: asks({ years: 3 }) })]), line = show(ui.roleLine(5, acme));
  assert.doesNotMatch(line.get('summary').textContent, /overall/);
  line.get('summary').click();
  assert.match(line.get('.ef-block').textContent, /so it has no overall score/);
  assert.ok(!line.querySelectorAll('.ef-n').some((x) => x.textContent === 'Overall opportunity'));
});

test('reading the form makes the time exact; a form that cannot be read changes nothing', async () => {
  const { ui, state, show } = make(), real = globalThis.fetch, open = (id: number) => { const l = show(ui.roleLine(id, acme)); if (!l.get('details').open) l.get('summary').click(); return l; };
  const name = 'Read its form for a closer estimate', before = open(1).get('summary').textContent;
  assert.ok(!open(2).textContent.includes(name), 'only for the systems whose forms can be read');
  try {
    globalThis.fetch = async () => new Response('', { status: 502 });
    const b = open(1).button(name);
    b.click();
    assert.deepEqual([b.disabled, b.textContent], [true, 'Reading the form…']);
    await until(() => !b.disabled);
    assert.match(document.body.textContent!, /could not be read\. The estimate stays as it was/);
    assert.equal(open(1).get('summary').textContent, before);
    const fields: FormField[] = [{ name: 'n', label: 'Name', type: 'text', required: true, group: 'main' }], asked: string[] = [];
    globalThis.fetch = async (u) => { asked.push(String(u)); return Response.json({ form: { fields } }); };
    open(1).button(name).click();
    await until(() => state.redraws, 'the form is read');
    assert.deepEqual(asked, ['/api/postings/1/form']);
    assert.match(open(1).get('summary').textContent, / · \d+ min · /, 'no longer "at least"');
    assert.ok(!open(1).textContent.includes(name));
  } finally { globalThis.fetch = real; }
});

test('what you weigh is kept, changes the order, and can be put back', async () => {
  const { ui, state, show } = make(), worth = () => ui.cell(acme, 'worth').value, was = worth();
  const form = () => { const d = show(ui.section(acme)).get('.ef-w'); if (!d.open) d.get('summary').click(); return d; };
  for (const k of ['match', 'effort', 'competition', 'fresh', 'place']) form().get(`input[data-w=${k}]`).enter('0');
  assert.notEqual(worth(), was);
  assert.ok(state.redraws >= 5);
  await until(async () => (await store.get('kv', 'effortWeights'))?.place === 0, 'it is stored');
  const other = make();
  await other.ui.load();
  assert.equal(other.ui.cell(acme, 'worth').value, worth(), 'the next visit has them too');
  form().button('Put back the usual weights').click();
  assert.equal(worth(), was);
  await until(async () => (await store.get('kv', 'effortWeights'))?.place === WEIGHTS.place);
});
