// The Career profile page (web/career-ui.ts) and its DISC part (web/disc-ui.ts): what you add and correct there is kept as
// you said it, every statement says what it is, and nothing leaves the browser by itself.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { data, settled } from './fake-idb.ts';
import { page, seen } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';
import { idle, job, until } from './make.ts';
import type { CareerViewContext } from '../../web/career-ui.ts';
import type { Doc, JobRecord } from '../../web/types.ts';

page();
const { createCareerView } = await import('../../web/career-ui.ts');
const { createCareer } = await import('../../web/career.ts');
const { createDisc, newest } = await import('../../web/disc-store.ts');
const { createInsights } = await import('../../web/insights-store.ts');
const { createTracker } = await import('../../web/tracker.ts');
const { NOTE, dimTip, discCard } = await import('../../web/disc-ui.ts');
const { analyze, inputOf } = await import('../../web/disc.ts');

const RESUME = `Experience
- Led a team of 8 engineers and hired 3 of them.
- Cut page load time by 45% for the largest shops we had, in Node.js.
- Mentored two junior developers through their first year.
- Tested every release and documented the API for the other teams.
- Negotiated the hosting contract.`;
const doc = (more: Partial<Doc> = {}): Doc => ({ id: 'd1', name: 'General.docx', kind: 'resume', size: 1, text: RESUME, addedAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-01T00:00:00Z', ...more });
const applied = (n: number, more: Partial<JobRecord> = {}) => job({ key: `mine:${n}`, source: 'you', companyName: `Co ${n}`, appliedAt: `2026-11-0${n}T12:00:00Z`, events: [{ type: 'submitted', at: `2026-11-0${n}T12:00:00Z` }], ...more });
const fetched: string[] = [], realFetch = globalThis.fetch;
beforeEach(async () => {
  await settled();
  for (const k of ['career', 'disc', 'insights']) data.get('kv')?.delete(k);
  page(); globalThis.confirm = () => true; fetched.length = 0;
  globalThis.fetch = async (u) => { fetched.push(String(u)); return Response.json({ description: 'Requirements\nNode.js and Kubernetes.' }); };
});
test.after(() => { globalThis.fetch = realFetch; });

async function career(docs: Doc[], jobs: JobRecord[] = [], more: Partial<CareerViewContext> = {}) {
  const store = createCareer(), disc = createDisc(), tracker = createTracker(), calls: string[] = [];
  for (const r of jobs) tracker.data.jobs[r.key] = r;
  const ctx: CareerViewContext = { career: store, disc, tracker, insights: createInsights(), drafts: async () => ({}), choose: () => {}, getKey: () => '', addSpend: () => {}, openKey: () => calls.push('key'), postingOf: async () => 'Requirements\nNode.js and Kubernetes.', rerender: () => {},
    docs: { load: async () => {}, list: (kind?: string) => docs.filter((d) => !kind || d.kind === kind), get: (id: string) => docs.find((d) => d.id === id), open: () => calls.push('docs'), onChange: () => () => {} } as unknown as CareerViewContext['docs'],
    side: { companyName: (x) => x, openApps: () => {}, openRoles: () => {} }, ...more };
  const view = createCareerView(ctx), draw = (): FakeElement => seen(view.view());
  await until(() => draw().className !== 'loading', 'the saved data is read');
  return { store, disc, calls, draw, tracker };
}
const texts = (list: FakeElement[]) => list.map((x) => x.textContent);

test('an empty start: nothing is claimed about you, and no request is made', async () => {
  const p = await career([]), v = p.draw();
  assert.deepEqual(texts(v.get('.cp-glance').querySelectorAll('b')), ['Not read yet', '0', '0', '0', '0']);
  assert.match(v.get('.strengths').textContent, /Nothing to say yet/);
  assert.match(v.get('.behavior').textContent, /starts with your first application/);
  v.get('#cp-skills').button('Open 📄 Résumés & letters').click();
  assert.deepEqual([p.calls, fetched], [['docs'], []]);
});

test('a skill: added by you, told how you used it, moved, and taken out again', async () => {
  const p = await career([]), chips = () => p.draw().querySelectorAll('[data-skill]');
  const add = p.draw().get('.cp-add');
  add.get('input').value = '  Figma ';
  add.fire('submit');
  await until(() => chips().length === 1);
  assert.equal(chips()[0].title, 'You told us; not in a résumé yet');
  chips()[0].click();
  const edit = p.draw().get('.cp-edit'), cat = edit.querySelectorAll('#cp-cat option').at(-1)!.value;
  edit.get('#cp-where').value = 'Drew the checkout at Acme';
  edit.get('#cp-cat').value = cat;
  edit.fire('submit');
  await until(() => Object.values(p.store.data.skills)[0]?.where);
  const kept = Object.values(p.store.data.skills)[0];
  assert.deepEqual([kept.name, kept.have, kept.where, kept.cat], ['Figma', true, 'Drew the checkout at Acme', cat]);
  assert.equal(p.draw().querySelector('.cp-edit'), null, 'closed once saved');
  chips()[0].click();
  p.draw().get('.cp-edit').button('Remove').click();
  await until(() => !chips().length);
});

test('a skill from your résumé can be explained, not removed: the file says it', async () => {
  const p = await career([doc()]), chip = p.draw().querySelectorAll('[data-skill]').find((c) => c.textContent === 'Node.js')!;
  assert.equal(chip.title, 'Read from your résumés');
  chip.click();
  assert.throws(() => p.draw().get('.cp-edit').button('Remove'));
  assert.match(p.draw().get('.cp-edit').textContent, /From your résumés/);
});

test('what postings ask for: how many were read, and your “I have this” is remembered without changing the résumé', async () => {
  const p = await career([doc()], [applied(1), applied(2), applied(3)]);
  await until(() => p.draw().querySelector('.cp-want'));
  const row = (name: string) => p.draw().get('.cp-want').querySelectorAll('li').find((l) => l.children[0].textContent === name)!;
  assert.match(p.draw().get('.cp-want').textContent, /Read in 3 of the 3 postings you applied to/);
  assert.match(row('Node.js').textContent, /3 of 3In your résumé/);
  row('Kubernetes').button('I have experience with Kubernetes').click();
  await until(() => row('Kubernetes').textContent.includes('You have it; not in your résumé'));
  assert.deepEqual(fetched, [], 'these were pasted by you');
});

test('an answer “not yet” can be taken back', async () => {
  const p = await career([doc()]);
  await p.store.setSkill('Kafka', { have: false });
  p.draw().button('Ask me about Kafka again').click();
  await until(() => !Object.keys(p.store.data.skills).length);
  await p.store.setSkill('Kafka', { have: false });
  p.draw().button('I have done Kafka').click();
  await until(() => p.draw().querySelectorAll('[data-skill]').some((c) => c.textContent.startsWith('Kafka')));
});

test('the page you type in is not drawn away under you', async () => {
  const p = await career([doc()]), shown = p.draw(), box = shown.get('.cp-add input');
  document.body.append(shown as unknown as Node);
  box.focus(); box.value = 'Fig';
  assert.ok(p.draw().get('.cp-add input') === box);
});

test('without a key the AI part only offers one, and the rest is there', async () => {
  const p = await career([doc()], [1, 2, 3, 4, 5].map((n) => applied(n)));
  await until(() => p.draw().querySelector('.cp-ai'));
  p.draw().get('.cp-ai').button('Add your AI key for guesses').click();
  assert.deepEqual(p.calls, ['key']);
  for (const li of p.draw().querySelectorAll('.cp-list li')) assert.match(li.textContent, /^(?:Fact|Pattern)/, 'no AI guess without an AI');
});

// ---------- DISC ----------
test('DISC: the card says how sure it is, and opens to your own lines', () => {
  const card = seen(discCard(RESUME));
  assert.ok(card.textContent.includes(NOTE));
  const shares = card.querySelectorAll('.dx-n .m').map((x) => Number.parseInt(x.textContent, 10));
  assert.equal(shares.reduce((a, b) => a + b, 0), 100);
  assert.equal(card.querySelectorAll('.dx-proof').length, 0, 'made only when it is opened');
  card.get('.dx-fold summary').click();
  card.get('.dx-traits summary').click();
  const quotes = texts(card.querySelectorAll('.dx-proof li')).map((t) => t.match(/“(.+?)…?”/)![1]);
  assert.ok(quotes.length);
  for (const q of quotes) assert.ok(RESUME.includes(q), q);
});

test('DISC: too little text gives no percentages', () => {
  const r = analyze(inputOf('resume', 'Experience\n- Worked at Acme.')), card = seen(discCard('Experience\n- Worked at Acme.'));
  assert.equal(r.shares, null);
  assert.equal(card.querySelector('.dx-bars'), null);
  assert.match(dimTip(r, 'D'), /No line speaks of it\.$/);
  assert.doesNotMatch(dimTip(r, 'D'), /%/);
});

test('DISC on the page: reading twice changes nothing, a deleted reading is gone, and letters made for a role are not you', async () => {
  const p = await career([doc(), doc({ id: 'd2', name: 'For Acme', forJob: '7' })]), all = () => newest(p.disc.data), part = () => p.draw().get('#cp-disc');
  part().button('Read them').click();
  await until(() => all().length === 1);
  await until(() => part().textContent.includes('1 new reading.'));
  assert.deepEqual(all().map((s) => s.name), ['General.docx']);
  part().button('Read again').click();
  await until(() => part().textContent.includes('Nothing changed since the last time'));
  assert.equal(all().length, 1);
  assert.notEqual(p.draw().get('.cp-glance b').textContent, 'Not read yet');
  globalThis.confirm = () => false;
  part().button('Delete all readings').click(); await idle();
  assert.equal(all().length, 1, 'asked first');
  part().get('.dx-hist').querySelectorAll('button').find((b) => b.textContent === 'Delete')!.click();
  await until(() => !all().length);
});

test('DISC: LinkedIn text is kept when you save it, set beside the résumé, and removed with its readings', async () => {
  const p = await career([doc()]), part = () => p.draw().get('#cp-disc');
  part().button('Read them').click();
  await until(() => newest(p.disc.data).length === 1);
  part().button('Add your LinkedIn profile').click();
  const save = part().get('.dx-li').button('Save and read it');
  assert.equal(save.disabled, true);
  part().get('#dx-li').enter('About\nI like to help people grow.\n\nExperience\n- Mentored new colleagues and ran the weekly workshop.');
  assert.equal(p.disc.data.linkedin, undefined, 'not before you save');
  part().get('.dx-li').querySelectorAll('button').find((b) => b.textContent === 'Save and read it')!.click();
  await until(() => p.disc.data.linkedin);
  await until(() => part().querySelector('.dx-cmp'));
  assert.match(part().get('.dx-cmp').textContent, /Two side by side/);
  part().button('Change LinkedIn text').click();
  assert.match(part().get('#dx-li').value, /^About/);
  part().button('Remove it and its readings').click();
  await until(() => !p.disc.data.linkedin);
  assert.deepEqual(newest(p.disc.data).map((s) => s.ref), ['d1']);
  assert.deepEqual(fetched, [], 'none of it left the browser');
});
