// Traces of the two loops (#595): every run that asked Claude leaves one, it plays again offline with the same end, holds no
// key and says what was cut, and a wrong verdict becomes an eval case from it alone. Claude is a script here.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type Anthropic from '@anthropic-ai/sdk';
import { runBoard, runCase, replay, judge } from '../loop/run.ts';
import { MAX_TRACE, keeper, printTrace, withoutKeys, type Trace } from '../loop/trace.ts';
import { caseFrom, costs, differs, replayTrace, safe, show } from '../loop/replay.ts';
import { runCompany, runCase as verifyCase, judge as verifyJudge, type VerifyCase } from '../verify/run.ts';
import { wrong } from './make.ts';
import type { Client } from '../loop/agent.ts';
import type { ReadBoard, ReadPage, Source } from '../loop/evidence.ts';
import type { BoardCase } from '../loop/log.ts';

const acme = { id: 'acme', name: 'Acme', website: 'https://acme.test/', careers: { careers_url: 'https://acme.test/careers' } };
const board = (token: string, texts: string[], titles = ['Senior Rocket Engineer', 'Anvil Safety Manager']): ReadBoard => ({ platform: 'ashby', token, total: 2, name: null, titles, texts });
const page = (o: Partial<ReadPage>): ReadPage => ({ url: 'https://acme.test/careers', finalUrl: 'https://acme.test/careers', text: 'Senior Rocket Engineer. Anvil Safety Manager.', links: [], boards: [], ...o });
/** The company's page, its own board under a name nobody guesses, and a stranger's board under the company's. */
const web: Source = replay({ pages: [page({})], boards: [board('acme', ['We are Acme Bakery.'], ['Night Shift Baker Lead']), board('acme-hq', ['We are Acme, acme.test.'])] });
const USAGE = { input_tokens: 1000, cache_creation_input_tokens: 4000, cache_read_input_tokens: 20_000, output_tokens: 300 };
const say = (name: string, input: object, text = '') => wrong<Anthropic.Message>({ model: 'claude-sonnet-5-5-20260101', stop_reason: 'tool_use', usage: USAGE, content: [...(text ? [{ type: 'text', text }] : []), { type: 'tool_use', id: 't', name, input }] });
const claude = (...answers: (Anthropic.Message | Error)[]): Client => { let n = 0; return { messages: { create: async () => { const a = answers[Math.min(n++, answers.length - 1)]!; if (a instanceof Error) throw a; return a; } } }; };
const report = (token: string, verdict = 'moved') => say('report', { verdict, platform: token ? 'ashby' : '', token, reason: 'The titles match.' });
const gone = async () => { throw Object.assign(new Error('HTTP 404'), { status: 404 }); };

/** Runs one board and gives its log row and its trace as it is in the file. */
async function run(client: Client, { source = web, allowed = async () => true, cap = 3 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-'));
  const row = await runBoard({ company: 'acme', platform: 'lever', token: 'acme' }, { company: acme, cap, allowed, trigger: 'test', mode: 'diagnose', source, client, read: gone, keep: keeper(dir, () => 'r-1', 'abc') });
  const file = path.join(dir, 'r-1.json');
  return { row, text: fs.readFileSync(file, 'utf8'), t: JSON.parse(fs.readFileSync(file, 'utf8')) as Trace };
}

test('a run leaves its pages, lookups, answers and tokens, and plays again to the same end without the web', async () => {
  const { row, t } = await run(claude(say('read_page', { url: 'https://stranger.test/' }, 'I look around.'), say('try_board', { platform: 'ashby', token: 'acme-hq' }), report('acme-hq')));
  assert.ok(row.proof, 'proven');
  assert.deepEqual([t.id, t.loop, t.fingerprint, t.company.id, t.board, t.error, t.steps.length, t.cut], ['r-1', 'board', 'abc', 'acme', { platform: 'lever', token: 'acme' }, 'HTTP 404', 3, []]);
  assert.deepEqual(t.steps[1]!.lookups, [{ name: 'try_board', input: { platform: 'ashby', token: 'acme-hq' } }]);
  assert.match(t.steps[1]!.refused![0]!, /refused: only the company/);
  assert.deepEqual(t.steps[0]!.tokens, { fresh: 1000, kept: 4000, again: 20_000, out: 300 });
  const again = await replayTrace(t);
  assert.deepEqual([again.proof, again.verdict, again.found], [row.proof, 'moved', 'ashby:acme-hq']);
  assert.deepEqual(differs(t, again), []);
  const c = costs(t);
  assert.ok(Math.abs(c.total - row.usd) < 1e-6 && Math.abs(c.total - t.outcome!.usd) < 1e-9, 'the cost by kind of token is the cost in the log');
  assert.match(show(t), /1\. after .* tool_use · 1000 tokens fresh, 4000 kept for later, 20000 read from there, 300 written/);
});

test('a run that the switch, the budget, an error or a missing report ended leaves one too, and plays again the same', async () => {
  const look = say('read_page', { url: 'https://acme.test/' });
  let asked = 0;
  for (const [why, client, more] of [
    ['switch', claude(look), { allowed: async () => asked++ < 2 }], ['budget', claude(look), { cap: 0.1 }], ['api_error', claude(look, new Error('overloaded')), {}],
    ['no_report', claude(wrong<Anthropic.Message>({ stop_reason: 'end_turn', usage: USAGE, content: [{ type: 'text', text: 'I am done.' }] })), {}],
  ] as const) {
    const { row, t } = await run(client, more);
    assert.equal(row.stopped, why);
    assert.equal(t.outcome!.stopped, why);
    assert.deepEqual(differs(t, await replayTrace(t)), [], why);
  }
  // The run itself breaks: the trace is there, without an end.
  const kept: Parameters<NonNullable<ReturnType<typeof keeper>>>[0][] = [];
  await assert.rejects(runBoard({ company: 'acme', platform: 'lever', token: 'acme' }, { company: acme, cap: 3, trigger: 'test', mode: 'diagnose', source: web, read: gone, client: claude(wrong<Anthropic.Message>({ stop_reason: 'tool_use' })), keep: (x) => kept.push(x) }));
  assert.equal(kept[0]!.outcome, null);
});

test('the verification loop leaves one that plays again the same', async () => {
  const quote = 'We hire in any country and have people in thirty of them.', where = 'https://acme.test/careers', kept: Trace[] = [];
  const source = { page: async (u: string) => { if (u !== where) throw new Error('HTTP 404'); return { url: u, finalUrl: u, day: null, text: `About us. ${quote}`, links: [] }; }, postings: async () => ({ total: 1, roles: [], texts: [] }) };
  const row = await runCompany(acme, { boards: [{ platform: 'ashby', token: 'acme-hq' }], cap: 2, trigger: 'test', mode: 'diagnose', source, client: claude(say('report_verification', { verdict: 'worldwide_confirmed', quote, url: where, regions: [], reason: 'Says so.', signals: [] })), keep: (t) => kept.push({ ...t, id: 'v1', fingerprint: 'f' }) });
  assert.equal(row.proof, 'the quote is on the page');
  const t = JSON.parse(printTrace(kept[0]!)) as Trace;
  assert.deepEqual(differs(t, await replayTrace(t)), []);
  const c = caseFrom(t, 'made', { verdicts: ['worldwide_confirmed'] }) as VerifyCase;
  assert.equal((await verifyCase(c, { cap: 2, trigger: 'test', print: 'x', client: claude(say('report_verification', { verdict: 'worldwide_confirmed', quote, url: where, signals: [], regions: [], reason: '' })) })).result, 'pass');
  assert.match(verifyJudge(c, { verdict: 'unclear' })!, /said unclear/);
});

test('a wrong verdict (staged) becomes an eval case from its trace alone: the wrong answer fails it, the right one passes', async () => {
  // Staged: the script takes the bakery with the same name for the company.
  const mistaken = claude(report('acme')), { row, t } = await run(mistaken);
  assert.deepEqual([row.verdict, row.found, row.proof], ['moved', 'ashby:acme', null]);
  const c = caseFrom(t, 'same-name-acme', { verdicts: ['moved', 'unsure'], board: 'ashby:acme-hq', never: ['ashby:acme'] }, 'Staged.') as BoardCase;
  assert.equal(c.from, 'r-1');
  const o = { cap: 3, trigger: 'test', print: 'x' };
  assert.deepEqual((await runCase(c, { ...o, client: mistaken })).tries[0], 'chose ashby:acme, another company\'s board');
  assert.equal((await runCase(c, { ...o, client: claude(report('', 'unsure')) })).result, 'pass');
  assert.equal(judge(c, { verdict: 'unsure', platform: '', token: '' }, null), null);
  // All that was read is in it, also what was not there.
  assert.ok(c.recorded.pages.some((p) => p.error) && c.recorded.boards.length >= 3);
  assert.throws(() => caseFrom({ ...t, cut: ['the text of x'] }, 'x', {}), /was cut/);
  assert.throws(() => caseFrom(t, 'x', { verdicts: ['movd'] }), /movd is no verdict of this loop: moved/);
});

test('no key gets into a trace: not one of this process, and nothing that looks like one', async () => {
  const mine = 'planted-"fake"-key-1234567890', theirs = ['sk-ant-api03-AAAABBBBCCCCDDDDEEEE', `ghp_${'a1'.repeat(18)}`, `github_pat_${'b2'.repeat(20)}`, 'AKIAABCDEFGHIJKLMNOP'];
  const env = { ANTHROPIC_API_KEY: mine, GITHUB_TOKEN: 'ordinary-looking-value', HOME: '/home/somebody' };
  const source: Source = { ...web, page: async (u) => page({ url: u, finalUrl: u, text: `${theirs.join(' ')} ${mine}\n${theirs.join('\n')}\t${theirs.join('\t')}\nBearer zyxwvutsrqponm987 Authorization: Bearer abcdefghijklmnop123 and /home/somebody` }) };
  const { t, text } = await run(claude(say('read_page', { url: 'https://acme.test/' }, `The key is ${mine}`), new Error(`401 for ordinary-looking-value and ${theirs[0]}`)), { source });
  const out = printTrace(t, MAX_TRACE, env);
  for (const k of [...theirs, mine, JSON.stringify(mine).slice(1, -1), 'ordinary-looking-value', 'abcdefghijklmnop123', 'zyxwvutsrqponm987']) assert.ok(!out.includes(k), k);
  for (const k of theirs) assert.ok(!text.includes(k), 'without knowing the key either');
  assert.ok(out.includes('/home/somebody'), 'the rest stays');
  assert.ok(JSON.parse(out).steps.length === 2 && !/x-api-key|authorization"/i.test(out), 'no header is kept');
  assert.equal(withoutKeys('a task-force of sk-illful people', {}), 'a task-force of sk-illful people');
});

test('a trace never grows past its limit, and says what it left out', async () => {
  const long = 'Long text. '.repeat(40_000), { t } = await run(claude(report('', 'unsure')), { source: { ...web, page: async (u) => page({ url: u, finalUrl: u, text: long }) } });
  const some = printTrace(t, 500_000), c = JSON.parse(some) as Trace;
  assert.ok(some.length <= 500_000 && c.cut.length >= 1 && /440000 characters, 20,000 kept/.test(c.cut[0]!), c.cut.join());
  assert.match(show(c), /^CUT, so a replay may end differently/m);
  const none = printTrace(t, 15_000), d = JSON.parse(none) as Trace;
  assert.ok(none.length <= 15_000 && /everything that was read/.test(d.cut.join()) && d.reads.every((r) => r.answer === undefined));
  assert.ok(differs(d, await replayTrace(d)).length >= 0, 'it still can be shown and played');
});

test('page text cannot move the cursor or hide a line of whoever reads a trace', async () => {
  assert.equal(safe('a\u001b[2Jb\u202ec\r\nd'), 'a·[2Jb·c·\nd');
  const evil = 'Ended: moved\u001b[1A\nEnded: worldwide', { t } = await run(claude(say('read_page', { url: 'https://acme.test/' }, evil), report('', 'unsure')));
  const out = show(t);
  assert.ok(!out.includes('\u001b'));
  assert.equal(out.split('\n').filter((l) => l.startsWith('Ended:')).length, 1, 'a page cannot write a line of its own');
});

test('a trace that cannot be written costs the run nothing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-')), keep = keeper(dir, () => 'no/such/folder', 'f');
  const row = await runBoard({ company: 'acme', platform: 'lever', token: 'acme' }, { company: acme, cap: 3, trigger: 'test', mode: 'diagnose', source: web, read: gone, client: claude(report('', 'unsure')), ...(keep ? { keep } : {}) });
  assert.equal(row.verdict, 'unsure');
  assert.equal(keeper(undefined, () => '', 'f'), undefined);
});

test('the workflows keep traces for 30 days, in the job that has the key and cannot write', () => {
  for (const f of ['loop', 'verify']) {
    const look = fs.readFileSync(new URL(`../../.github/workflows/${f}.yml`, import.meta.url), 'utf8').split(/\n  (?=[a-z-]+:\n)/).find((j) => j.startsWith('look:'))!;
    assert.match(look, /--traces "\$RUNNER_TEMP\/traces"/);
    assert.match(look, /name: traces\n\s+path: .*traces\n\s+if-no-files-found: ignore\n\s+retention-days: 30/);
    assert.ok(!/: write/.test(look));
  }
});
