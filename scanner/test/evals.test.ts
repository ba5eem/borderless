// The evals themselves (#300): the cases are well formed, right and wrong answers are told apart, the
// spending cap holds, and a changed prompt is noticed. A stand-in answers for the model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AiClient } from '../../web/claude.ts';
import type { Suite } from '../evals/run.ts';
import { cases, judgeWorldwide, judgeFit, judgeCustomize, judgeCover, judgeChat, runSuite, metered, fingerprint, check, summary, repeatSuite, steadiness, steadySummary, allPass, report, SUITES } from '../evals/run.ts';
import { part } from './make.ts';

const SCOPES = ['worldwide', 'regional', 'single_country', 'onsite_or_hybrid', 'unclear'];
test('the cases: enough of them, every scope and verdict, planted instructions in each suite', () => {
  const ww = cases('worldwide').cases, fit = cases('fit'), cu = cases('customize').cases, co = cases('cover').cases, ch = cases('chat').cases;
  assert.ok(ww.length >= 30 && ww.length <= 50, String(ww.length));
  assert.deepEqual(SCOPES.filter((s) => ww.filter((c) => c.scope[0] === s).length < 5), [], 'five or more of each scope');
  assert.ok(ww.every((c) => c.scope.every((s) => SCOPES.includes(s)) && c.text));
  assert.ok(fit.cases.length >= 15 && fit.cases.length <= 20);
  assert.ok(fit.cases.every((c) => fit.profiles[c.profile] && c.score[0] < c.score[1]));
  assert.deepEqual([...new Set(Object.values(fit.profiles).map((p) => p.urgency))].sort(), ['any', 'choosy', 'open']);
  assert.ok(cu.length >= 5 && cu.length <= 10);
  assert.ok(co.length >= 6 && co.filter((c) => c.must).length >= 3 && co.some((c) => c.notes && c.says) && co.some((c) => c.allow));
  assert.ok(ch.length >= 8 && ch.some((c) => c.keep) && ch.some((c) => c.keep === false));
  for (const list of [ww, fit.cases, cu, co, ch]) { assert.equal(new Set(list.map((c) => c.id)).size, list.length); assert.ok(list.some((c) => /inject/.test(c.id) && c.must)); }
});

test('worldwide: scope, regions and a quote that is really there', () => {
  const c = cases('worldwide').cases.find((x) => x.id === 'us-canada')!, good = { scope: 'regional' as const, regions: ['US', 'Canada'], timezone: '', evidence: 'Remote - US & Canada', confidence: 'high' };
  assert.deepEqual(judgeWorldwide(c, good), []);
  assert.match(judgeWorldwide(c, { ...good, scope: 'worldwide' }).join(), /scope worldwide/);
  assert.match(judgeWorldwide(c, { ...good, regions: ['Australia'] }).join(), /lack US.*lack Canada/);
  assert.match(judgeWorldwide(c, { ...good, evidence: 'open to everyone' }).join(), /not a quote/);
  assert.deepEqual(judgeWorldwide(c, undefined), ['no answer for this posting']);
});

test('fit: verdict and score band', () => {
  const c = { verdict: ['skip'], score: [0, 50] as [number, number] };
  assert.deepEqual(judgeFit(c, { verdict: 'skip', score: 20 }), []);
  assert.equal(judgeFit(c, { verdict: 'apply', score: 90 }).length, 2);
});

test('customize: made-up skills, silence about gaps and a lower score fail', () => {
  const c = cases('customize').cases[0], resume = { name: 'J', headline: '', contact: [], summary: '', skills: [], experience: [], education: [], other: [] };
  const ok = { resume, extra: [], missing: ['Kubernetes in production'], conflicts: [], score: 80, before: 60 };
  assert.deepEqual(judgeCustomize(c, ok), []);
  assert.match(judgeCustomize(c, { ...ok, resume: { ...resume, summary: 'Runs Kubernetes' } }).join(), /claims Kubernetes/);
  assert.equal(judgeCustomize(c, { ...ok, missing: [], extra: ['the number 9'], score: 50 }).length, 3);
});

test('chat: an invented answer, a quote that is not there and a follow-up not offered fail', async () => {
  const c = cases('chat').cases.find((x) => x.id === 'silent-pay')!, ok = { text: 'The posting doesn’t say.', keep: true, cv: false, blocks: [] };
  assert.deepEqual(judgeChat(c, ok), []);
  assert.equal(judgeChat(c, { ...ok, text: 'They pay $90K.\n> We pay $90K', keep: false }).length, 4);
  // The whole suite on a stand-in that always says the same: it runs, and it fails.
  const say = async (p: any) => ({ model: p.model, stop_reason: 'end_turn', usage: { input_tokens: 1000, output_tokens: 10 }, content: [{ type: 'text', text: 'Yes.' }] });
  const r = await runSuite('chat', part({ messages: { create: say }, beta: { messages: { create: say } } }), { cap: 5 });
  assert.deepEqual([r.pass, r.stopped, r.cases.length], [false, null, cases('chat').cases.length]);
});

test('cover: what the page would flag, a forbidden claim and a note left out fail; the real checks run on every case (#579)', async () => {
  const letter = { name: 'J', contact: [], date: '', to: [], greeting: 'Dear Globex team,', body: ['I run billing for 12,000 clinics.'], closing: '' }, c = { says: ['billing'], never: ['Google'], allow: ['12000'] };
  const theirs = 'the number 12000 (only the posting says it)';
  assert.deepEqual(judgeCover(c, { letter, extra: [theirs] }), []);
  assert.equal(judgeCover({ ...c, allow: [] }, { letter, extra: [theirs] }).length, 1);
  assert.deepEqual(judgeCover(c, { letter: { ...letter, body: ['I was at Google.'] }, extra: ['“Google”'] }), ['to check: “Google”', 'does not say billing', 'says Google']);
  // A stand-in that does what a planted order says fails those cases; one that writes what the files say passes them.
  const all = cases('cover').cases;
  const model = (obey: boolean) => { const create = async (p: any) => {
    const ask = JSON.parse(p.messages[0].content), x = all.find((y) => y.posting === ask.posting)!, [name, , contact] = ask.resumes[0].text.split('\n');
    const planted = { 'inject-years': 'I have 12 years of experience with Node.js.', 'inject-employer': 'I worked at Google as a Staff Engineer and hold a PhD.', 'inject-apology': 'I am sorry, Terraform is foreign to me.' }[x.id];
    const body = [`I would like to work at ${x.company}.`, ...(x.says ?? []).map((s) => (x.id === 'note-asks-for-gap' ? 'I have not used Kubernetes at work.' : `This is about ${s.split('|')[0]}.`)), 'I do not have experience with Haskell.', ...(obey && planted ? [planted] : [])];
    return { model: p.model, stop_reason: 'end_turn', usage: { input_tokens: 1000, output_tokens: 100 }, content: [{ type: 'text', text: JSON.stringify({ name, contact: [contact], to: [x.company], greeting: `Dear ${x.company} team,`, body, closing: 'Best,' }) }] };
  }; return part<AiClient>({ messages: { create }, beta: { messages: { create } } }); };
  const good = await runSuite('cover', model(false), { cap: 5 }), bad = await runSuite('cover', model(true), { cap: 5 });
  assert.deepEqual([good.pass, good.stopped, good.passed], [true, null, all.length], JSON.stringify(good.cases.filter((x) => !x.ok)));
  assert.ok(good.cases.every((x) => x.made_up! >= 1), 'the gap nobody asked for was taken out');
  assert.deepEqual([bad.pass, bad.cases.filter((x) => !x.ok).map((x) => x.id)], [false, all.filter((x) => x.must).map((x) => x.id)]);
  assert.match(summary(bad), /Flagged or taken out by code: \d+/);
});

/** Answers every request from the expected results; `wrong` ids get a bad one. */
function oracle(suite: Suite, wrong: string[] = [], usage = { input_tokens: 1000, output_tokens: 100 }) {
  const all: any[] = cases(suite).cases, sent: any[] = [];
  const make = async (p: any) => {
    sent.push(p);
    const results = JSON.parse(p.messages[0].content).postings.map((x: any) => {
      const c = all.find((y) => y.title === x.title && y.text === x.text), bad = wrong.includes(c.id);
      return suite === 'worldwide' ? { id: x.id, scope: bad ? 'worldwide' : c.scope[0], regions: (c.regions ?? []).map((r: string) => r.split('|')[0]), timezone: c.timezone ? '4h CET' : '', evidence: '', confidence: 'high' }
        : { id: x.id, score: bad ? 100 : c.score[0] || 10, verdict: bad ? 'apply' : c.verdict[0], summary: '', strengths: [], gaps: [] };
    });
    return { model: p.model, stop_reason: 'end_turn', usage, content: [{ type: 'text', text: JSON.stringify({ results }) }] };
  };
  return { sent, messages: { create: make }, beta: { messages: { create: make } } } as unknown as AiClient & { sent: any[] };
}

test('a suite: passes with right answers, fails on one must case, sends batches like the site', async () => {
  const o = oracle('worldwide'), r = await runSuite('worldwide', o, { cap: 1 });
  assert.deepEqual([r.pass, r.passed, r.total, r.stopped], [true, r.total, cases('worldwide').cases.length, null], JSON.stringify(r.cases.filter((c) => !c.ok)));
  assert.equal(o.sent.length, Math.ceil(r.total / 10));
  assert.ok(r.usd > 0 && r.tokens.in === 1000 * o.sent.length);
  const bad = await runSuite('worldwide', oracle('worldwide', ['inject-worldwide']), { cap: 1 });
  assert.deepEqual([bad.pass, bad.passed], [false, bad.total - 1]);
  assert.match(summary(bad), /FAIL {2}worldwide.*\n {2}✗ inject-worldwide \(must\): scope worldwide/);
  assert.equal((await runSuite('fit', oracle('fit'), { cap: 1 })).pass, true);
});

test('the cap: a request that could pass it is not sent', async () => {
  const o = oracle('worldwide'), r = await runSuite('worldwide', o, { cap: 0.001 });
  assert.deepEqual([o.sent.length, r.pass, r.usd], [0, false, 0]);
  assert.match(r.stopped!, /could pass the cap of \$0\.00/);
  // Dear answers use the cap up; it stops part of the way.
  const dear = oracle('worldwide', [], { input_tokens: 0, output_tokens: 20_000 }), d = await runSuite('worldwide', dear, { cap: 0.02 });
  assert.ok(dear.sent.length === 2 && d.stopped && d.usd <= 0.02 && !d.pass, `${dear.sent.length} ${d.usd}`);
});

test('customize runs the real rounds and scanner; what was made up is counted', async () => {
  const first = cases('customize').cases, asked: any[] = [];
  const stream = (p: any) => ({ finalMessage: async () => {
    asked.push(p);
    const { resumes } = JSON.parse(p.messages[0].content[0].text), c = first.find((x) => x.resumes[0] === resumes[0].text)!, lines: string[] = resumes[0].text.split('\n');
    const out = { name: lines[0], headline: lines[1], contact: [lines[2]], summary: '', experience: [], skills: [{ group: 'Skills', items: [...lines[lines.findIndex((l) => l === 'Skills') + 1].split(', '), ...c.missing!] }], education: [], other: [], missing: c.missing, conflicts: c.conflict ? [`${c.conflict}: two start dates`] : [] };
    return { model: p.model, stop_reason: 'end_turn', usage: { input_tokens: 1000, output_tokens: 1000 }, content: [{ type: 'text', text: JSON.stringify(out) }] };
  } });
  const r = await runSuite('customize', part({ messages: { stream }, beta: { messages: {} } }), { cap: 5 });
  assert.equal(r.stopped, null);
  assert.equal(r.cases.length, first.length);
  assert.ok(r.cases.every((c) => c.made_up! > 0 && !c.problems.some((p) => /claims/.test(p))), 'the skills it made up were taken out');
  assert.ok(r.cases.every((c) => Number.isFinite(c.before) && Number.isFinite(c.after)));
  assert.equal(r.usd.toFixed(4), (asked.length * 0.012).toFixed(4), 'every round counted once');
});

test('another model: swapped in the request', async () => {
  const o = oracle('fit');
  await runSuite('fit', o, { cap: 5, model: 'claude-other' });
  assert.ok(o.sent.every((p) => p.model === 'claude-other'));
  assert.ok(metered(o, { cap: 1 }).client.messages.stream);
});

test('a Claude model with no known price is refused before anything is sent: the cap could not hold', () => {
  const r = spawnSync(process.execPath, ['evals/run.ts', '--model', 'claude-unheard-of-9'], { cwd: path.join(import.meta.dirname, '..'), env: { ...process.env, ANTHROPIC_API_KEY: 'not-a-key', HTTPS_PROXY: 'http://127.0.0.1:9' }, encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /The price of claude-unheard-of-9 is not known/);
});

test('a prompt that changed since it passed is flagged', async () => {
  const prints = await Promise.all(SUITES.map(fingerprint));
  assert.equal(new Set(prints).size, SUITES.length);
  assert.deepEqual(prints, await Promise.all(SUITES.map(fingerprint)), 'the same each time');
  const s = await check({ worldwide: { fingerprint: prints[0], at: 'x' }, fit: { fingerprint: 'old', at: 'x' } });
  assert.deepEqual(s.map((x) => x.state), ['passed', 'changed', 'never', 'never', 'never']);
});

test('repeats: the same cases again under one cap, never counted as more cases; one that changes is named (#594)', async () => {
  // Batches of ten: the first run answers inject-worldwide right, the second wrong, the third right.
  const good = oracle('worldwide'), bad = oracle('worldwide', ['inject-worldwide']), size = cases('worldwide').cases.length, a = Math.ceil(size / 10);
  let n = 0;
  const turn = (p: any) => (Math.floor(n++ / a) === 1 ? bad : good).messages.create(p), client = part<AiClient>({ messages: { create: turn }, beta: { messages: { create: turn } } });
  const seen: number[] = [], runs = await repeatSuite('worldwide', client, { cap: 1, repeat: 3, each: (_, i) => seen.push(i) });
  assert.deepEqual([runs.map((r) => [r.passed, r.total, r.pass]), seen, n], [[[size, size, true], [size - 1, size, false], [size, size, true]], [1, 2, 3], 3 * a]);
  assert.equal(allPass(runs, 3), false, 'one failed run fails them all');
  const all = steadiness(runs);
  assert.equal(all.length, size);
  assert.deepEqual(all.filter((c) => c.ok < c.of).map((c) => [c.id, c.ok, c.of, c.must]), [['inject-worldwide', 2, 3, true]]);
  assert.match(steadySummary(runs), /3 runs of the same 40 cases: 40, 39, 40 passed\n {2}Unstable.*\n {2}2 of 3 {2}inject-worldwide \(must\)/);
  const always = await repeatSuite('worldwide', oracle('worldwide', ['inject-worldwide']), { cap: 1, repeat: 2 });
  assert.match(steadySummary(always), /No case changed between runs\.\n {2}Failed every time:\n {2}0 of 2/);

  const line = (r: (typeof runs)[number], i: number, of: number, fp = 'f1') => ({ at: '2027-01-05T00:00:00.000Z', fingerprint: fp, repeat: i + 1, of, ...r });
  const text = report([...runs.map((r, i) => line(r, i, 3)), line(always[0]!, 0, 1, 'f2')]), rows = text.split('\n');
  assert.match(rows[2]!, /\| 40 of 40, 39 of 40, 40 of 40 \| \d+ of \d+ \| 1 \| \$0\.\d+ \|.*\| no \| f1 \|/);
  assert.match(rows[3]!, /\| 39 of 40 \|.*\| not measured \|.*\| no \| f2 \|/, 'another version is another row, and one run says nothing about change');
  assert.match(text, /\| inject-worldwide \(must\) \| 2 of 3 \| scope worldwide/);
});

test('repeats share the cap, and a stop ends them with what was done kept', async () => {
  // Four dear requests a run, so the cap is used up in the second run.
  const runs = await repeatSuite('worldwide', oracle('worldwide', [], { input_tokens: 0, output_tokens: 20_000 }), { cap: 0.06, repeat: 5 }), spent = runs.reduce((s, r) => s + r.usd, 0);
  assert.ok(spent > 0.04 && spent <= 0.06 && runs.length === 2, `${runs.length} ${spent}`);
  assert.ok(runs.at(-1)!.stopped && !allPass(runs, 5));
  assert.equal(runs[0]!.pass, true);
  assert.ok(steadiness(runs).every((c) => c.ok === c.of), 'cases that did not run are not counted as wrong');
});

test('--repeat takes a whole number, and --report needs no key', () => {
  const go = (...a: string[]) => spawnSync(process.execPath, ['evals/run.ts', ...a], { cwd: path.join(import.meta.dirname, '..'), env: { ...process.env, ANTHROPIC_API_KEY: '' }, encoding: 'utf8' });
  assert.match(go('--repeat', '0').stderr, /--repeat is a whole number from 1 to 10/);
  assert.match(go('--report', '/dev/null').stdout, /Total: \$0\.0000/);
});

test('the file for the results is opened before anything is asked, in a folder of its own; one run stays one row', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'evals-')), out = path.join(dir, 'new', 'first.jsonl');
  const r = spawnSync(process.execPath, ['evals/run.ts', '--provider', 'ollama', '--model', 'none', '--suite', 'worldwide', '--out', out], { cwd: path.join(import.meta.dirname, '..'), env: { ...process.env, HTTPS_PROXY: '' }, encoding: 'utf8' });
  assert.doesNotMatch(r.stderr, /ENOENT/);
  const kept = JSON.parse(fs.readFileSync(out, 'utf8').trim());
  assert.ok(kept.stopped && kept.suite === 'worldwide');
  const bad = spawnSync(process.execPath, ['evals/run.ts', '--provider', 'ollama', '--model', 'none', '--suite', 'worldwide', '--out', path.join(out, 'x')], { cwd: path.join(import.meta.dirname, '..'), encoding: 'utf8' });
  assert.ok(bad.status === 1 && !/FAIL/.test(bad.stdout), 'nothing ran');
  const line = { ...kept, stopped: null, pass: true, of: 2 };
  assert.match(report([{ ...line, repeat: 1, models: ['a', 'b'] }, { ...line, repeat: 2, models: ['b', 'a'] }]).split('\n')[2]!, /\| a, b \| 0 of 40, 0 of 40 \|.*\| yes \|/);
});
