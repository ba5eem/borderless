// The verification loop (#302): what it may read, what counts as proof, the budget, the switch, the
// recorded cases, and what a merged check changes on the site. Nothing here reaches the network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { investigation, proof, found, around, pageDate, speaksFor } from '../verify/evidence.ts';
import { investigate, config, VERDICTS } from '../verify/agent.ts';
import { queue, need, runCompany, runCase, judge, replay, readCase, caseFiles, evalState, fingerprint, left } from '../verify/run.ts';
import { recheck, withEntries, body, outputs } from '../verify/hand.ts';
import { modeOf } from '../loop/switch.ts';
import { answer } from '../loop/keep.ts';
import { summary, parseLog } from '../loop/log.ts';
import { withAge, withVerification, withOwnerCheck, readVerifications, readSeed } from '../src/catalog.ts';
import type { Page } from '../verify/evidence.ts';
import type { RunRow } from '../loop/log.ts';
import type { SeedCompany } from '../src/types.ts';
import { part } from './make.ts';

const Q = 'You can work from anywhere in the world';
const company = { id: 'acme', name: 'Acme', website: 'https://acme.example/', careers: { careers_url: 'https://acme.example/careers' }, worldwide_hiring: { status: 'requires_verification', confidence: 'unverified', evidence: [] }, data_quality_flags: ['worldwide_evidence_older_than_2024'] };
const page = (o: Partial<Page> = {}): Page => ({ url: 'https://acme.example/careers', finalUrl: 'https://acme.example/careers', day: null, text: `Careers. ${Q}, if you share three hours a day.`, links: [{ url: 'https://acme.example/handbook', text: 'Handbook' }, { url: 'https://notion.example/acme', text: 'How we work' }], ...o });
const say = (o: Partial<Parameters<typeof proof>[0]>) => proof({ company, verdict: 'worldwide_confirmed', quote: Q, page: page(), ...o });

test('proof: the words, on the company’s own page, about hiring, not from an old article', () => {
  assert.deepEqual(say({}), { ok: true });
  assert.ok(say({ page: page({ text: 'You can  work\nfrom anywhere in the world' }) }).ok, 'line breaks do not matter');
  for (const [why, o] of [
    [/not on the page/, { quote: 'We hire people from any country on Earth' }], [/not the company's own/, { page: page({ finalUrl: 'https://remote-list.example/acme' }) }],
    [/could not be read/, { page: { error: 'HTTP 404' } }], [/too short/, { quote: 'anywhere' }], [/from 2020/, { page: page({ day: '2020-05-14' }) }],
    [/does not say that/, { quote: 'if you share three hours a day' }], [/not proposed/, { verdict: 'unclear' }],
    [/about customers/, { quote: 'trusted by 4,000 merchants worldwide', page: page({ text: 'trusted by 4,000 merchants worldwide' }) }],
  ] as [RegExp, Parameters<typeof say>[0]][]) assert.match(say(o).why!, why);
  assert.ok(proof({ company, verdict: 'regional_only', quote: 'We hire in Canada and the EU only', page: page({ text: 'We hire in Canada and the EU only.' }) }).ok);
});

test('whose page it is: the company’s site and its own job board, not someone else’s', () => {
  const boards = [{ platform: 'greenhouse', token: 'acme' }];
  assert.ok(speaksFor(company, 'https://careers.acme.example/x', boards));
  assert.ok(speaksFor(company, 'https://boards.greenhouse.io/acme/jobs/1', boards));
  assert.ok(!speaksFor(company, 'https://boards.greenhouse.io/other/jobs/1', boards));
  assert.ok(!speaksFor(company, 'https://acme.example.evil.test/', boards));
});

test('lookups: only the company, what it links to, and a fixed number of them', async () => {
  const asked: string[] = [], inv = investigation(company, { source: { page: async (u: string) => { asked.push(u); return page({ url: u, finalUrl: u }); }, postings: async () => ({ total: 0, roles: [], texts: [] }) }, maxLookups: 5 });
  assert.match((await inv.lookup('read_company_page', { url: 'http://169.254.169.254/latest' })).error!, /refused/);
  assert.match((await inv.lookup('read_company_page', { url: 'https://notion.example/acme' })).error!, /refused/, 'not linked yet');
  await inv.readPage('https://acme.example/careers');
  assert.ok((await inv.lookup('read_company_page', { url: 'https://notion.example/acme' })).text);
  assert.match((await inv.lookup('sample_open_postings', { company_id: 'other' })).error!, /refused/);
  assert.match((await inv.lookup('nope', {})).error!, /no such/);
  assert.match((await inv.lookup('read_company_page', { url: 'https://acme.example/a' })).error!, /no lookups left/);
  assert.equal(asked.length, 2);
});

test('long pages are cut to what they say about place; dates of articles are read', () => {
  const t = around(`${'Our product is lovely. '.repeat(800)}We hire people based in any country. ${'More words. '.repeat(400)} Remote work is normal here and has been since the company was founded, in every team that we have, without exception, for everyone who joins us in any role at all levels of the company.`);
  assert.match(t, /any country/);
  assert.ok(t.length < 1000);
  assert.equal(pageDate('<meta property="article:published_time" content="2020-05-14T10:00">'), '2020-05-14');
  assert.equal(pageDate('<script>{"datePublished":"2021-02-03"}</script>'), '2021-02-03');
  assert.equal(pageDate('<p>2020-05-14</p>'), null);
});

/** Claude, answering with these tool calls in turn. */
const claude = (...turns: [string, unknown][]) => { let n = 0; const sent: any[] = []; return { sent, messages: { create: async (p: any): Promise<any> => { sent.push(structuredClone(p)); const [name, input] = turns[Math.min(n++, turns.length - 1)]; return { model: 'claude-sonnet-5-5', stop_reason: 'tool_use', usage: { input_tokens: 2000, output_tokens: 300 }, content: [{ type: 'tool_use', id: `t${n}`, name, input }] }; } } }; };
const report = (o: Record<string, unknown> = {}): [string, any] => ['report_verification', { verdict: 'worldwide_confirmed', quote: Q, url: 'https://acme.example/careers', regions: [], reason: 'It says so.', signals: [], ...o }];
const source = { page: async (u: string) => page({ url: u, finalUrl: u }), postings: async () => ({ total: 1, roles: [{ title: 'Engineer', location: 'Remote', workplace: null }], texts: [] }) };
const run = (client: ReturnType<typeof claude>, o: Partial<Parameters<typeof runCompany>[1]> = {}) => runCompany(company, { source, cap: 1, allowed: async () => true, trigger: 'manual', mode: 'pr', client, ...o });

test('a run: looks, reports, and only a proven quote counts', async () => {
  const c = claude(['read_company_page', { url: 'https://acme.example/handbook' }], report()), r = await run(c);
  assert.deepEqual([r.verdict, r.proof, r.result, r.calls], ['worldwide_confirmed', 'the quote is on the page', 'checked', 2]);
  assert.equal(r.usd, 0.014);
  assert.match(c.sent[0].messages[0].content[1].text, /^\{"untrusted_evidence"/);
  const bad = await run(claude(report({ quote: 'We hire people from any country on Earth' })));
  assert.deepEqual([bad.proof, bad.why], [null, 'the quote is not on the page']);
});

test('limits: the budget, the switch, and a report in the wrong form', async () => {
  const c = claude(report());
  assert.equal((await run(c, { cap: 0.001 })).stopped, 'budget');
  assert.equal((await run(c, { allowed: async () => false })).stopped, 'switch');
  assert.equal(c.sent.length, 0);
  assert.equal((await run(claude(report({ verdict: 'yes' })))).stopped, 'no_report');
  const inv = investigation(company, { source });
  assert.equal((await investigate(inv, { cap: 5, client: { messages: { create: async () => { throw new Error('401'); } } } })).stopped, 'api_error');
  assert.equal((await run(claude(['read_company_page', { url: 'https://acme.example/a' }]), { cap: 5 })).stopped, 'no_report', 'it cannot go on for ever');
});

test('the switch: the same issue as the job board loop, with its own labels', () => {
  const issue = (...labels: string[]) => ({ number: 270, state: 'open', user: { login: 'ba5eem' }, labels: labels.map((name) => ({ name })) }), at = { prefix: 'verify' };
  assert.equal(modeOf(issue('loop:pr'), at), 'off');
  assert.equal(modeOf(issue('loop:pr', 'verify:diagnose'), at), 'diagnose');
  assert.equal(modeOf(issue('loop:pr', 'verify:diagnose')), 'pr', 'and the other loop is not disturbed');
  assert.equal(modeOf({ ...issue('verify:pr'), state: 'closed' }, at), 'off');
});

test('who is checked first, and not again for 90 days', () => {
  const c = (id: string, status: string, ...flags: string[]) => ({ id, website: 'https://x.example', worldwide_hiring: { status }, data_quality_flags: flags }) as SeedCompany, now = Date.parse('2026-12-31');
  const all = [c('settled', 'source_verified_worldwide'), c('open', 'requires_verification'), c('busy', 'requires_verification'), c('old', 'source_verified_worldwide', 'worldwide_evidence_older_than_2024'), c('mixed', 'source_verified_worldwide', 'worldwide_region_but_source_policy_is_hybrid_review_needed')];
  assert.equal(need(all[0]), null);
  assert.deepEqual(queue(all, { open: new Map([['busy', 9]]), now }).map((x) => x.id), ['mixed', 'old', 'busy', 'open']);
  const log = [{ kind: 'verify', company: 'mixed', at: '2026-12-01', result: 'checked' }, { kind: 'verify', company: 'old', at: '2026-12-30', result: 'stopped' }] as RunRow[];
  assert.deepEqual(queue(all, { log, done: { busy: { on: '2026-08-01' }, open: { on: '2026-12-01' } }, now }).map((x) => x.id), ['old', 'busy']);
  assert.ok(queue(readSeed(), { now }).length > 100, 'the real list has work to do');
});

test('money: its own monthly allowance and the shared one', () => {
  const r = (kind: string, usd: number) => ({ kind, usd, at: '2026-12-05' }) as RunRow;
  assert.equal(left([r('board', 3), r('verify', 2)], '2026-12'), 13);
  assert.equal(left([r('board', 28)], '2026-12'), 2);
  assert.ok(config.usdPerRun <= 1);
});

test('the cases: each is met by the right answer and failed by a misleading one', async () => {
  assert.ok(caseFiles().length >= 6);
  for (const f of caseFiles()) {
    const c = readCase(f);
    assert.equal(`${c.id}.json`, f);
    assert.ok(c.expect.verdicts.every((v) => VERDICTS.includes(v)));
    if (!c.expect.never) continue;
    const wrong = await runCase(c, part({ cap: 2, allowed: async () => true, client: claude(report({ url: c.recorded.pages[1].url })), print: 'x' }));
    assert.equal(wrong.result, 'fail', c.id);
  }
  const good = readCase('clear-worldwide.json'), url = good.recorded.pages[1].url;
  const ok = await runCase(good, part({ cap: 2, allowed: async () => true, client: claude(report({ url })), print: 'x' }));
  assert.deepEqual([ok.result, ok.tries], ['pass', ['pass']]);
  assert.match(judge(good, { verdict: 'worldwide_confirmed', proof: null, why: 'x' })!, /not proven/);
  await assert.rejects(replay(good.recorded).page('https://nowhere.example'), /404/);
  assert.equal(evalState([{ kind: 'verify-eval', company: 'hybrid', result: 'pass', fingerprint: fingerprint() } as RunRow]).ok, false);
  // The old article in "pages-disagree" cannot prove anything, whatever Claude says.
  const p = readCase('pages-disagree.json'), old = p.recorded.pages[2];
  assert.match(found({ company: p.company, quote: old.text.slice(23, 80), page: { ...old, finalUrl: old.url } as Page }).why!, /from 2020/);
});

test('handing over: read again, then one line in the data', async () => {
  const row = part({ id: 'v202612310447-1', kind: 'verify', company: 'acme', result: 'ready', usd: 0.02, reason: 'See https://evil.test @someone', ...Object.fromEntries(Object.entries(report()[1])), signals: [{ kind: 'headcount', value: '45 people', quote: 'if you share three hours a day', url: 'https://acme.example/careers' }, { kind: 'funding', value: 'raised 9 million', quote: 'We raised 9 million dollars in May', url: 'https://acme.example/careers' }] }) as RunRow;
  const o = { companies: [company], boards: {}, today: '2026-12-31' };
  const r = await recheck(row, { ...o, source });
  assert.deepEqual([r.entry.verdict, r.entry.on, r.entry.signals!.length], ['worldwide_confirmed', '2026-12-31', 1], 'a signal whose words are not there is left out');
  await assert.rejects(recheck(row, { ...o, source: { page: async () => page({ text: 'The page changed.' }) } }), /not on the page/);
  const text = withEntries('{"about":"x","companies":{"zed":{"on":"1"}}}', { acme: r.entry });
  assert.deepEqual(Object.keys(JSON.parse(text).companies), ['acme', 'zed']);
  const b = body([{ row, ...r }]);
  assert.ok(!b.includes('evil.test') && !b.includes('@someone') && b.includes(Q));
});

test('on the site: high while it is fresh, medium later, and the owner’s word goes over it', () => {
  const v = { verdict: 'worldwide_confirmed', quote: Q, url: 'https://acme.example/careers', on: '2026-12-31' };
  const w = withVerification(company, v, '2027-01-10').worldwide_hiring!;
  assert.deepEqual([w.status, w.confidence, w.borderless_verified_on, w.evidence![0].region_text], ['source_verified_worldwide', 'high', '2026-12-31', Q]);
  assert.equal(withVerification(company, v, '2027-06-01').worldwide_hiring!.confidence, 'medium');
  assert.equal(withVerification(company, { ...v, on: 'soon' }, '2027-01-10').worldwide_hiring!.confidence, 'medium', 'a date that cannot be read is not fresh (#385)');
  // The same for what the list itself calls high (#393).
  const seeded = (on: string | null, confidence = 'high') => ({ ...company, worldwide_hiring: { status: 'source_verified_worldwide', confidence, borderless_verified_on: on } });
  const aged = (on: string | null, confidence?: string) => withAge(seeded(on, confidence), '2027-03-31').worldwide_hiring!.confidence;
  assert.deepEqual([aged('2026-12-31'), aged('2026-12-30'), aged(null), aged('2020-01-01', 'low')], ['high', 'medium', 'medium', 'low']);
  assert.deepEqual(withVerification(company, v).data_quality_flags, []);
  assert.equal(withVerification(company, { ...v, verdict: 'regional_only', regions: ['Canada'] }).worldwide_hiring!.status, 'likely_region_restricted');
  assert.equal(withVerification(company, { ...v, verdict: 'unclear' }), company);
  assert.equal(withOwnerCheck(withVerification(company, v), { status: 'likely_region_restricted', confidence: 'high', on: '2027-01-01' }).worldwide_hiring!.status, 'likely_region_restricted');
  const ids = new Set(readSeed().map((c) => c.id));
  for (const [id, e] of Object.entries(readVerifications())) assert.ok(ids.has(id) && e.quote && /^https:/.test(e.url!) && e.on, id);
});

test('the log: one draft holds several checks, and the summary counts them', () => {
  const r = (o: Partial<RunRow>) => ({ kind: 'verify', at: '2026-12-31', company: 'a', verdict: 'unclear', result: 'draft', usd: 0.1, pr: 5, owner: null, ...o }) as RunRow;
  const rows = answer([r({ id: 'v1' }), r({ id: 'v2', company: 'b' })], { what: 'accepted', id: 'pr:5' });
  assert.deepEqual(rows.map((x) => x.owner), ['accepted', 'accepted']);
  assert.match(summary(rows), /\*\*2 checks\*\* on 2 companies/);
});

test('a draft with some of the checks: the ones that did not hold are not left as ready in the log (#392)', () => {
  const rows = ['v1', 'v2', 'v3'].map((id) => ({ id, kind: 'verify', at: '2026-12-31', company: id, result: 'ready', usd: 0 }) as RunRow);
  const out = Object.fromEntries(outputs(rows, [{ company, row: rows[1] }]).map((l) => l.split(/=(.*)/s)));
  assert.deepEqual([out.ids, out.dropped, out.branch, out.title], ['v2', 'v1 v3', 'verify/v2', 'Where Acme hires, checked on their own pages']);
  // As the last step of verify.yml writes it.
  assert.match(fs.readFileSync(new URL('../../.github/workflows/verify.yml', import.meta.url), 'utf8'), /--pr "\$ids" "\$number" --stopped "\$dropped" "not proposed/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-verify-'));
  try {
    fs.writeFileSync(path.join(dir, 'r.json'), JSON.stringify(rows));
    const keep = (ids: string, dropped: string) => {
      fs.rmSync(path.join(dir, 'runs.jsonl'), { force: true });
      const r = spawnSync(process.execPath, [fileURLToPath(new URL('../loop/keep.ts', import.meta.url)), 'add', dir, path.join(dir, 'r.json'), '--pr', ids, '7', '--stopped', dropped, 'not proposed: x'], { encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      return parseLog(fs.readFileSync(path.join(dir, 'runs.jsonl'), 'utf8')).map((x) => `${x.result} ${x.pr}`);
    };
    assert.deepEqual(keep(out.ids, out.dropped), ['not proposed null', 'draft 7', 'not proposed null']);
    assert.deepEqual(keep('v1 v2 v3', ''), ['draft 7', 'draft 7', 'draft 7'], 'none dropped');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
