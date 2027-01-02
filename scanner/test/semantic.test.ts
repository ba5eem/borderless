// "Closest to you first" (#299): the tokenizer, joining two orders, and what a full run then costs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { split, near } from '../../web/semantic/embed.ts';
import { fuse, piecesOf, termsOf, wordScore, rank, personVector } from '../../web/semantic/hybrid.ts';
import { answer, remembered, rolesOf } from '../../web/semantic/worker.ts';
import { TOP, createCloseness } from '../../web/semantic/closeness.ts';
import { plan } from '../../web/run.ts';
import { load, measure } from '../evals/semantic.ts';
import type { PersonRank, RankMessage, RolePair } from '../../web/semantic/worker.ts';

const m = load();
test('words are cut as the model expects', () => {
  assert.deepEqual(split('Développeur C++/C# (H/F)'), ['developpeur', 'c', '+', '+', '/', 'c', '#', '(', 'h', '/', 'f', ')']);
  // Checked against the Hugging Face tokenizer on 6,004 titles; these three are kept here.
  assert.deepEqual(m.tokens('Senior Engineer'), m.tokens('SENIOR  engineer'));
  assert.equal(m.embed(''), null);
  assert.equal(m.embed('😀'), null);
  assert.ok(Math.abs(near(m.embed('Data Engineer')!, m.embed('Data Engineer')!) - 1) < 1e-5);
});

test('close in meaning, in other words', () => {
  const c = (a: string, b: string) => near(m.embed(a)!, m.embed(b)!);
  assert.ok(c('Attorney', 'Lawyer') > c('Attorney', 'Backend Engineer') + 0.2);
  assert.ok(c('Customer Support Specialist', 'Client Service Representative') > c('Customer Support Specialist', 'Data Scientist'));
});

test('joining two orders: high in both beats first in one; equal scores share a place', () => {
  assert.deepEqual(fuse([['a', 9], ['b', 8], ['c', 1]] as any, [['b', 5], ['c', 4]] as any).map(([id]) => id), ['b', 'c', 'a']);
  const [x, y] = fuse([['p', 3], ['q', 3]] as any);
  assert.equal(x[1], y[1]);
});

const profile = { about: 'I build APIs with Node.js and PostgreSQL', stack: ['node.js', 'postgresql'], categories: [] };
test('the person: contact lines are left out, shared words are named', () => {
  const p = piecesOf(profile, 'Jordan Sample\njordan@samplemail.org, +1 415 555 2671, Lisbon, Portugal\n- Built a billing API for two million invoices');
  assert.deepEqual(p.map((x) => x.what), ['About you', 'Your skills', 'Your résumé']);
  assert.ok(!JSON.stringify(p).includes('samplemail'));
  assert.deepEqual(wordScore('Senior Node.js Engineer', termsOf(profile)).hit[0], 'Node.js');
  assert.equal(personVector([], m.embed, m.dim), null);
});

test('the worker’s answer: closest first, with why', () => {
  const roles: RolePair[] = [[1, 'Pastry Chef'], [2, 'Backend Engineer (Node.js)'], [3, 'API Developer'], [4, '😀']];
  const out = answer(m, { person: { profile, resume: '' }, roles }) as PersonRank;
  assert.deepEqual([out[0][0], out[1][0], out.length], [2, 3, 4]);
  assert.ok(out[0][1]!.includes('Node.js') && out[0][2]!.text && out[0][2]!.near > 20);
  assert.equal(answer(m, { q: 'server side developer', roles })[0][0] === 1, false);
  assert.deepEqual(answer(m, { person: { profile: { about: '', stack: [] }, resume: '' }, roles }), []);
});

test('a full run looks at the closest roles only, and costs less', async () => {
  const was = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ pages: [] }) }) as any;
  try {
    const open = Array.from({ length: 900 }, (_, i) => ({ id: i, title: 'Backend Engineer', hash: 'h', location: 'Remote', workplace: 'remote', companies: ['a'] }));
    const a = { candidates: open, profile: { ...profile, titleInclude: [], titleExclude: [], remoteOnly: false }, profHash: 'x', labels: new Map(), fits: new Map(), pages: new Map() } as any;
    const all = await plan(a), some = await plan({ ...a, order: new Map(open.map((p): [number, { place: number }] => [p.id, { place: 900 - p.id }])) });
    assert.deepEqual([all.needLabel.length, some.needLabel.length, some.left], [900, TOP, 900 - TOP]);
    assert.equal(some.needLabel[0].id, 899);
    assert.ok(some.est.total < all.est.total / 4);
    // What was closest and is done makes room for the next.
    const done = new Map(some.needLabel.map((p) => [`${p.id}:h`, { scope: 'onsite_or_hybrid', regions: [] }]) as any);
    assert.equal((await plan({ ...a, labels: done, order: new Map(open.map((p): [number, { place: number }] => [p.id, { place: 900 - p.id }])) })).needLabel[0].id, 899 - TOP);
  } finally { globalThis.fetch = was; }
});

test('the benchmark runs', () => {
  const r = measure([{ id: 1, title: 'Backend Engineer', day: '2026-01-01', text: 'Node.js, PostgreSQL, React and AWS. '.repeat(20) }, { id: 2, title: 'Chef', day: '2026-01-02', text: 'Cook for guests every day. '.repeat(20) }], m);
  assert.equal(r.roles, 2);
  assert.equal(r.seekers['backend, JavaScript'].orders.both.forHalf, 1);
});

test('the worker gets a list of roles once, and only the last thing you typed meanwhile is asked (#555)', async () => {
  const was = globalThis.Worker, got: RankMessage[] = [];
  let reply: (out: unknown) => void = () => {};
  globalThis.Worker = class {
    onmessage: ((e: { data: unknown }) => void) | null = null;
    postMessage(x: RankMessage) { got.push(structuredClone(x)); reply = (out) => this.onmessage?.({ data: { id: x.id, out } }); }
    terminate() {}
  } as unknown as typeof Worker;
  try {
    const c = createCloseness({ profile: () => profile, resume: async () => '', onChange() {} });
    await c.ready; await c.set(true);
    const roles = [{ id: 1, title: 'Cook' }, { id: 2, title: 'Backend Engineer' }];
    let told = 0;
    const like = (q: string, list = roles) => c.like(q, list, () => { told++; });
    for (const q of ['ser', 'serv', 'serve', 'server']) assert.equal(like(q), null);
    const answered = async (out: unknown) => { reply(out); await new Promise((done) => setTimeout(done)); };
    await answered([[1, 0.1]]);
    assert.equal(told, 0); // an answer to what you no longer look for changes nothing
    await answered([[2, 0.9]]);
    assert.equal(told, 1);
    assert.deepEqual(like('server'), [[2, 0.9]]);
    assert.deepEqual(got.map((x) => [x.q, x.roles?.length]), [['ser', 2], ['server', undefined]]);
    // Newer lists push the oldest out, here and in the worker.
    for (let i = 0; i < 3; i++) { like('server', [...roles]); await answered([]); }
    assert.equal(got.at(-1)!.gone, got[0].list);
  } finally { globalThis.Worker = was; }
});

test('the worker forgets the titles of a list that is gone (#555)', () => {
  answer(m, { q: 'cook', roles: rolesOf({ list: 1, roles: [[1, 'Only in the first list'], [2, 'In both lists']] }) });
  answer(m, { q: 'cook', roles: rolesOf({ list: 2, roles: [[2, 'In both lists']] }) });
  rolesOf({ list: 2, gone: 1 });
  assert.equal(remembered(), 1);
});
