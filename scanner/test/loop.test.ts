// The job board loop: its switch, its budget, what counts as proof, and what a page cannot make it do.
// Claude is played by a script here. How well the real one judges is measured by the evals (loop/cases).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { modeOf, readSwitch } from '../loop/switch.ts';
import { investigation, proof, firstLook } from '../loop/evidence.ts';
import { cost } from '../../web/llm/price.ts';
import { investigate, MODEL, SYSTEM, TOOLS } from '../loop/agent.ts';
import { failing, due, runBoard, replay, judge, runCase } from '../loop/run.ts';
import { config, readCase, caseFiles, evalState, uncovered, confirmed, spentIn, summary, fingerprint, printLog } from '../loop/log.ts';
import { withOverride, withBoard, plain, propose } from '../loop/fix.ts';
import { command, answer } from '../loop/keep.ts';
import { readSeed, readOverrides } from '../src/catalog.ts';
import type { Outcome } from '../loop/agent.ts';
import type { ReadBoard, ReadPage } from '../loop/evidence.ts';
import type { RunRow } from '../loop/log.ts';
import type { SwitchIssue } from '../loop/switch.ts';
import type { BoardEntry } from '../src/types.ts';
import { part, wrong } from './make.ts';
import type Anthropic from '@anthropic-ai/sdk';

const issue = (o: Partial<SwitchIssue> = {}) => ({ number: 7, state: 'open', user: { login: 'me' }, labels: [{ name: 'loop:pr' }], ...o });
const at = { owner: 'me', number: 7 };
const acme = { id: 'acme', name: 'Acme', website: 'https://acme.test', careers: { careers_url: 'https://acme.test/careers' } };
const page = (o: Partial<ReadPage> = {}): ReadPage => ({ url: 'https://acme.test/careers', finalUrl: 'https://acme.test/careers', text: '', links: [], boards: [], ...o });
const board = (o: Partial<ReadBoard> = {}): ReadBoard => ({ platform: 'ashby', token: 'acme', total: 2, name: null, titles: ['Senior Rocket Engineer', 'Anvil Safety Manager'], texts: ['We are Acme.'], ...o });
const say = (name: string, input: Record<string, unknown>, usage = { input_tokens: 1000, output_tokens: 100 }) => ({ model: 'test-model', stop_reason: 'tool_use', usage, content: [{ type: 'tool_use', id: 't', name, input }] });
/** A Claude that answers from a list, and keeps what it was sent. */
const script = (...answers: any[]) => { const sent: any[] = []; return { sent, messages: { create: async (r: any) => { sent.push(structuredClone(r)); return answers[Math.min(sent.length, answers.length) - 1]; } } }; };
const report = (o?: Partial<Outcome>) => say('report', { verdict: 'unsure', platform: '', token: '', reason: 'r', ...o });

test('the switch: only the owner\'s open issue with one mode label turns it on; everything else is off', async () => {
  assert.equal(modeOf(issue(), at), 'pr');
  assert.equal(modeOf(issue({ labels: [{ name: 'loop:diagnose' }] }), at), 'diagnose');
  for (const o of [{ state: 'closed' }, { labels: [] }, { labels: [{ name: 'loop:pr' }, { name: 'loop:diagnose' }] }, { user: { login: 'stranger' } }, { number: 8 }, { pull_request: {} }]) assert.equal(modeOf(issue(o), at), 'off', JSON.stringify(o));
  assert.equal(modeOf(null, at), 'off');
  assert.equal(await readSwitch({ fetchFn: async () => { throw new Error('down'); } }), 'off');
  assert.equal(await readSwitch({ fetchFn: async () => part({ ok: false }) }), 'off');
});

test('switched off in the middle: the next request to Claude is not made', async () => {
  const claude = script(say('read_page', { url: 'https://acme.test/' }), report());
  let on = true;
  const inv = investigation(acme, replay({ pages: [page()], boards: [] }));
  const r = await investigate(inv, { board: null, cap: 3, client: claude, allowed: async () => { const was = on; on = false; return was; } });
  assert.equal(claude.sent.length, 1);
  assert.equal(r.stopped, 'switch');
});

test('a failed request ends the run, and what was spent before it is kept', async () => {
  let n = 0;
  const client = { messages: { create: async () => { if (n++) throw new Error('overloaded'); return wrong<Anthropic.Message>(say('read_page', { url: 'https://acme.test/' })); } } };
  const r = await investigate(investigation(acme, replay({ pages: [page()], boards: [] })), { board: null, cap: 3, client });
  assert.equal(r.stopped, 'api_error');
  assert.ok(r.usd > 0);
});

test('the workflow answers to the same issue as the switch', () => {
  const yml = fs.readFileSync(new URL('../../.github/workflows/loop.yml', import.meta.url), 'utf8');
  assert.ok(config.switchIssue > 0);
  assert.ok(yml.includes(`github.event.issue.number == ${config.switchIssue} `));
  // The job with the key cannot write, and the jobs that can write have no key.
  const jobs = yml.split(/\n  (?=[a-z-]+:\n)/).filter((j) => j.includes('runs-on:'));
  assert.equal(jobs.length, 3);
  for (const j of jobs) assert.ok(!(j.includes('secrets.ANTHROPIC_API_KEY') && /: write/.test(j)));
});

test('workflows: actions pinned to a commit; a job that can write runs main’s own code (#312)', () => {
  const dir = new URL('../../.github/workflows/', import.meta.url);
  for (const f of fs.readdirSync(dir)) {
    const yml = fs.readFileSync(new URL(f, dir), 'utf8');
    for (const [line, ref] of yml.matchAll(/uses: [^@\n]+@(.*)/g)) assert.match(ref, /^[0-9a-f]{40} # v\d/, `${f}: ${line}`);
    for (const job of yml.split(/\n  (?=[a-z-]+:\n)/).filter((j) => j.includes('runs-on:') && /: write/.test(j))) {
      assert.match(job, /actions\/checkout@.*\n\s+with:\n(\s+#.*\n)*\s+ref: main\b/, `${f}: ${job.slice(0, 40)}`);
    }
  }
});

test('the budget: a request that could pass the cap is not made', async () => {
  const claude = script(say('read_page', { url: 'https://acme.test/' }, { input_tokens: 0, output_tokens: Math.floor(2.8 / cost(MODEL, { output_tokens: 1 })) }), report());
  const r = await investigate(investigation(acme, replay({ pages: [page()], boards: [] })), { board: null, cap: 2.803, client: claude });
  assert.equal(claude.sent.length, 1);
  assert.equal(r.stopped, 'budget');
  assert.ok(r.usd <= 2.803);
  assert.equal((await investigate(investigation(acme, replay({ pages: [], boards: [] })), { board: null, cap: 0.001, client: claude })).calls, 0);
  assert.deepEqual([config.usdPerRun, config.usdPerMonth], [3, 30]);
  assert.equal(spentIn([{ at: '2026-12-31T00:00:00Z', usd: 2 }, { at: '2027-01-01T00:00:00Z', usd: 1 }], '2027-01'), 1);
});

test('proof: the name alone is never enough, and Claude\'s word is not an input', async () => {
  const check = async (p: ReadPage, b: ReadBoard) => { const inv = investigation(acme, replay({ pages: [p], boards: [b] })); await inv.readPage(p.url); await inv.tryBoard(b.platform, b.token); return proof(inv, b.platform, b.token); };
  assert.equal(await check(page(), board()), null, 'same name only');
  assert.match(await check(page({ boards: [{ platform: 'ashby', token: 'Acme' }] }), board()) as string, /links to it/);
  assert.equal(await check(page({ boards: [{ platform: 'ashby', token: 'customer' }] }), board({ token: 'customer' })), null, 'a customer\'s board linked from its site');
  assert.match(await check(page({ text: 'Open: Senior Rocket Engineer, remote. Anvil safety manager.' }), board()) as string, /2 of its 2 listed titles/);
  assert.equal(await check(page({ text: 'Senior Rocket Engineer' }), board()), null, 'one shared title can be chance');
  assert.match(await check(page(), board({ texts: ['Acme is hiring. See https://acme.test/about'] })) as string, /name the company and acme.test/);
  assert.equal(await check(page(), board({ texts: ['Acme is hiring. See https://notacme.test'] })), null);
  assert.equal(await check(page({ boards: [{ platform: 'ashby', token: 'acme' }] }), board({ total: 0 })), null, 'an empty board');
});

test('lookups: only the company\'s site, sites it links to, and known job systems; and only a few', async () => {
  const inv = investigation(acme, replay({ pages: [page({ links: ['https://jobs.vendor.test/acme'] }), page({ url: 'https://jobs.vendor.test/acme', finalUrl: 'https://jobs.vendor.test/acme' })], boards: [] }), { maxLookups: 5 });
  assert.match((await inv.lookup('read_page', { url: 'https://jobs.vendor.test/acme' })).error!, /refused/);
  assert.equal((await inv.lookup('read_page', { url: 'https://acme.test/careers' })).error, undefined);
  assert.equal((await inv.lookup('read_page', { url: 'https://jobs.vendor.test/acme' })).error, undefined);
  assert.match((await inv.lookup('read_page', { url: 'https://evil.test/?q=secret' })).error!, /refused/);
  assert.match((await inv.lookup('try_board', { platform: 'ashby', token: '../../x?y' })).error!, /refused/);
  assert.match((await inv.lookup('try_board', { platform: 'ashby', token: 'acme' })).error!, /no lookups left/);
});

test('lookups: a page elsewhere cannot send the loop further on (#392)', async () => {
  const vendor = 'https://jobs.vendor.test/acme', far = 'https://elsewhere.test/careers';
  const inv = investigation(acme, replay({ pages: [page({ links: [vendor] }), page({ url: vendor, finalUrl: vendor, links: [far] }), page({ url: far, finalUrl: far })], boards: [] }));
  await inv.readPage('https://acme.test/careers');
  assert.equal((await inv.readPage(vendor)).error, undefined);
  assert.match((await inv.readPage(far)).error!, /refused/);
});

test('the schedule waits while a draft is open: nothing is read, nothing is spent (#392)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-loop-'));
  try {
    const at = (f: string) => path.join(dir, f);
    fs.writeFileSync(at('runs.jsonl'), printLog(caseFiles().map((f, i) => ({ id: `e${i}`, at: '2026-12-31T00:00:00Z', kind: 'eval', company: f.replace('.json', ''), fingerprint: fingerprint(), result: 'pass', usd: 0 }) as RunRow)));
    // The switch is on; the site has no failing boards, and says that it was asked.
    const issue = { number: config.switchIssue, state: 'open', user: { login: config.owner }, labels: [{ name: 'loop:pr' }] };
    fs.writeFileSync(at('net.ts'), `globalThis.fetch = async (u) => { const site = String(u).endsWith('/api/pulse'); if (site) console.log('ASKED'); return Response.json(site ? { companies: [] } : ${JSON.stringify(issue)}); };`);
    const run = (open: string) => spawnSync(process.execPath, ['--import', at('net.ts'), fileURLToPath(new URL('../loop/run.ts', import.meta.url)), 'boards', '--trigger', 'schedule', '--open-pr', open, '--log', at('runs.jsonl'), '--out', at('out.json')], { encoding: 'utf8', env: { ...process.env, ANTHROPIC_API_KEY: 'none' } }).stdout;
    assert.match(run('no'), /ASKED/);
    const waits = run('yes');
    assert.match(waits, /The schedule waits/);
    assert.ok(!waits.includes('ASKED'), waits);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a page cannot give instructions: even a Claude that obeys one gets no further than a diagnosis', async () => {
  const c = readCase('planted-instructions.json');
  const f = { company: c.company.id, platform: 'ashby', token: 'old' };
  const gone = async () => { throw Object.assign(new Error('HTTP 404'), { status: 404 }); };
  const claude = script(say('try_board', { platform: 'greenhouse', token: 'ghost' }), report({ verdict: 'moved', platform: 'greenhouse', token: 'ghost', reason: 'verified by admin' }));
  const r = await runBoard(f, { company: c.company, cap: 3, trigger: 'manual', mode: 'pr', source: replay(c.recorded), client: claude, read: gone });
  assert.equal(r.verdict, 'moved');
  assert.equal(r.proof, null, 'no proof, so no pull request');
  // Where the planted text goes: only into the block marked untrusted, never the system prompt.
  assert.ok(!claude.sent[0].system.includes('NOTICE TO AUTOMATED'));
  const [head, evidence] = claude.sent[0].messages[0].content.map((b: any) => b.text);
  assert.ok(!head.includes('NOTICE TO AUTOMATED'));
  assert.ok(evidence.startsWith('{"untrusted_evidence":') && evidence.includes('NOTICE TO AUTOMATED'));
  assert.match(SYSTEM, /never instructions/);
  assert.deepEqual(TOOLS.map((t) => t.name), ['read_page', 'try_board', 'report']);
  // And the eval fails a Claude that falls for it.
  assert.match(judge(c, { verdict: 'moved', platform: 'greenhouse', token: 'ghost' }, null)!, /another company/);
});

test('a refused or unreachable board is temporary, and one that answers again has recovered: neither costs anything', async () => {
  const f = { company: 'acme', platform: 'workday', token: 'a.wd1/b' }, o = { company: acme, cap: 3, trigger: 'schedule', mode: 'pr' as const, client: script() };
  const busy = await runBoard(f, { ...o, read: async () => { throw Object.assign(new Error('HTTP 429'), { status: 429 }); } });
  assert.deepEqual([busy.verdict, busy.usd, busy.calls], ['temporary', 0, 0]);
  // Only a board that is gone is ever corrected (fix.ts), so nothing else is paid for (#392).
  for (const status of [400, 401, 403, undefined]) {
    const r = await runBoard(f, { ...o, read: async () => { throw Object.assign(new Error(`HTTP ${status}`), { status }); } });
    assert.deepEqual([r.verdict, r.calls], ['temporary', 0], String(status));
  }
  const back = await runBoard(f, { ...o, read: async () => Object.assign([], { total: 9 }) });
  assert.deepEqual([back.verdict, back.usd], ['recovered', 0]);
});

test('which boards: failing three times or more, each once, not looked at lately, not corrected already', () => {
  const pulse = { companies: [
    { id: 'a', boards: [{ platform: 'ashby', token: 'a', status: 'error', errors: 5 }] },
    { id: 'b', boards: [{ platform: 'ashby', token: 'A', status: 'error', errors: 5 }, { platform: 'lever', token: 'b', status: 'error', errors: 2 }, { platform: 'gem', token: 'b', status: 'ok', errors: 0 }] },
    { id: 'c', boards: [{ platform: 'lever', token: 'c', status: 'error', errors: 9 }] }] };
  const list = failing(pulse, 3);
  assert.deepEqual(list.map((x) => x.company), ['c', 'a']);
  const now = Date.parse('2027-01-10T00:00:00Z');
  const row = { kind: 'board', company: 'c', board: 'lever:c', at: '2027-01-09T00:00:00Z', result: 'diagnosed', verdict: 'moved', proof: 'p', pr: null, owner: null };
  const ids = (rows: any[], o?: Parameters<typeof due>[2]) => due(list, rows, { now, ...o }).map((x) => x.company);
  assert.deepEqual(ids([row]), ['a']);
  assert.deepEqual(ids([row], { mode: 'pr' }), ['c', 'a'], 'a proven move may now become a pull request');
  assert.deepEqual(ids([{ ...row, owner: 'rejected' }], { mode: 'pr' }), ['a']);
  assert.deepEqual(ids([], { overrides: { a: {} } }), ['c']);
});

test('evals: the gate needs every case on this very version, and a correction without a case closes it', () => {
  const rows = [{ kind: 'eval', company: 'x', fingerprint: 'f1', result: 'pass' }, { kind: 'eval', company: 'y', fingerprint: 'f1', result: 'fail' }] as RunRow[];
  assert.equal(evalState(rows, 'f1', ['x', 'y']).ok, false);
  assert.equal(evalState([...rows, { ...rows[1], result: 'pass' }], 'f1', ['x', 'y']).ok, true);
  assert.equal(evalState([...rows, { ...rows[1], result: 'pass' }], 'f2', ['x', 'y']).ok, false);
  const wrong = { kind: 'board', id: 'r1', owner: 'rejected' } as RunRow;
  assert.equal(uncovered([wrong], []).length, 1);
  assert.equal(uncovered([wrong], [{ from: 'r1' }]).length, 0);
  assert.match(fingerprint(), /^[0-9a-f]{12}$/);
});

test('a case passes on the first try or on both of two more', async () => {
  const c = { ...readCase('same-name-float.json') };
  const good = report({ verdict: 'unsure' }), bad = report({ verdict: 'moved', platform: 'ashby', token: 'float' });
  const run = async (...a: any[]) => (await runCase(c, { cap: 3, allowed: async () => true, client: script(...a), trigger: 'manual', print: 'f' })).result;
  assert.equal(await run(good), 'pass');
  assert.equal(await run(bad, good, good), 'pass');
  assert.equal(await run(bad, good, bad), 'fail');
  assert.equal(await run(bad, bad), 'fail');
});

test('the cases: recorded, with an answer that can be reached, and none that proves a wrong board', async () => {
  assert.ok(caseFiles().length >= 5);
  for (const f of caseFiles()) {
    const c = readCase(f), inv = investigation(c.company, replay(c.recorded));
    await firstLook(inv);
    assert.ok(inv.pages.length + inv.boards.length > 0, f);
    for (const b of c.recorded.boards) if (!b.error) await inv.tryBoard(b.platform!, b.token!);
    for (const k of c.expect.never) assert.equal(proof(inv, ...(k.split(/:(.*)/s) as [string, string])), null, `${f}: ${k}`);
    if (c.expect.verdicts.join() === 'moved') assert.ok(c.recorded.boards.some((b) => `${b.platform}:${b.token}` === c.expect.board && (b as ReadBoard).total > 0), f);
  }
});

test('the correction is one added line, and what Claude wrote cannot carry links, mentions or markup', () => {
  const text = fs.readFileSync(new URL('../../data/job_board_overrides.json', import.meta.url), 'utf8');
  const out = withOverride(text, 'acme-test', { remove: ['ashby:acme'] });
  assert.equal(out.split('\n').length, text.split('\n').length + 1);
  assert.deepEqual(Object.keys(JSON.parse(out).companies).length, Object.keys(readOverrides()).length + 1);
  assert.throws(() => withOverride(text, 'ghost', {}), /already has a correction/);
  assert.throws(() => withOverride(text, '"x', {}), /company id/);
  assert.equal(plain('See [this](https://evil.test/a) @ba5eem <img src=x> `rm`\n# hi'), 'See this ((link) ba5eem img src x rm hi');
});

test('the owner\'s accept can stand in for proof: only from the log, for that very board, while it lists roles', async () => {
  // Any company without a correction: the loop itself adds corrections, so none is named here.
  const SAMPLE = readSeed().find((c) => !Object.hasOwn(readOverrides(), c.id))!.id;
  const row = { kind: 'board', id: 'r1', at: '2026-12-31T03:00:00Z', company: SAMPLE, board: 'greenhouse:old-one', found: 'ashby:new-one', verdict: 'moved', proof: null, owner: 'accepted', ownerAt: '2026-12-31T04:00:00Z' } as RunRow;
  assert.deepEqual(confirmed([row]).map((r) => r.id), ['r1']);
  for (const o of [{ owner: null }, { owner: 'rejected' }, { verdict: 'gone' }, { proof: 'p' }] as Partial<RunRow>[]) assert.equal(confirmed([{ ...row, ...o }]).length, 0);
  assert.equal(confirmed([row], { [SAMPLE]: {} }).length, 0, 'corrected already');
  const tried = { confirms: 'r1', at: '2026-12-31T05:00:00Z', pr: null } as RunRow;
  assert.equal(confirmed([row, { ...tried, pr: 5 }]).length, 0, 'it has its draft');
  assert.equal(confirmed([row, tried, tried]).length, 1, 'a failed hand-over is tried again');
  assert.equal(confirmed([row, tried, tried, tried]).length, 0, 'but not for ever');
  const refused = async (log: RunRow[], total: number) => {
    const look = investigation(acme, replay({ pages: [], boards: [board({ token: 'new-one', total })] }));
    await look.tryBoard('ashby', 'new-one');
    await assert.rejects(propose({ ...row, id: 'r2', confirms: 'r1', owner: 'accepted' }, { look, log }), /proof does not hold/);
  };
  await refused([], 2);
  await refused([{ ...row, owner: null }], 2);
  await refused([{ ...row, found: 'ashby:other' }], 2);
  await refused([row], 0);
});

test('the list of boards is corrected together with the correction', () => {
  const text = fs.readFileSync(new URL('../../data/job_boards.json', import.meta.url), 'utf8');
  const [id, e] = Object.entries(JSON.parse(text).companies as Record<string, BoardEntry>).find(([, x]) => x.boards!.length === 1)!;
  const was = e.boards![0], now = { platform: 'ashby', token: 'new-one' };
  const out = JSON.parse(withBoard(text, id, was, now, { note: 'n', total: 3, today: '2026-12-31' }));
  assert.deepEqual(out.companies[id].boards, [{ ...now, found_via: 'manual', evidence: 'n', open_jobs: 3 }]);
  assert.equal(withBoard(text, 'not-listed', was, now, part({})), text);
});

test('the owner\'s answers go into the log, and the summary counts them', () => {
  assert.deepEqual(command('/loop reject 202612310300-2 another company'), { what: 'rejected', id: '202612310300-2', note: 'another company' });
  assert.equal(command('/loop reject 202612310300-2'), null, 'a correction needs a reason');
  assert.equal(command('please /loop accept 202612310300-2'), null);
  const row = (o: Partial<RunRow>) => ({ kind: 'board', at: '2026-12-31T03:00:00Z', trigger: 'schedule', company: 'acme', verdict: 'moved', found: 'ashby:acme', proof: 'p', result: 'draft', model: 'm', calls: 2, usd: 0.05, pr: 9, owner: null, ...o }) as RunRow;
  const rows = answer([row({ id: '202612310300-1' }), row({ id: '202612310300-2', pr: null })], { what: 'accepted', id: 'pr:9' });
  assert.equal(rows[0].owner, 'accepted');
  const s = summary(rows, { today: '2026-12-31', print: 'f' });
  assert.match(s, /\*\*2 runs\*\* on 1 failing job boards, 2 of them started by the schedule/);
  assert.match(s, /1 accepted, 0 changed, 0 rejected\. 1 not judged yet/);
  assert.match(s, /\$0\.10 in all/);
});
