// The free scanners (/ats-scanner, /disc) and the full ATS report the app shares with them: what a scan says, what jobs
// ask for, what may go to an AI and what of its answer is shown.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { analyze } from '../../web/vendor/ats/analyze.ts';
import { viewOf } from '../../web/ats-report.ts';
import { LEAST_ROLES, demandOf, kindOf, wantedIn } from '../../web/demand.ts';
import { honest, withoutContact } from '../../web/advice.ts';
import { packAsks } from '../../web/asks.ts';
import { adviseText } from '../../web/claude.ts';
import { analyze as readDisc, inputOf } from '../../web/disc.ts';
import { skillsIn } from '../../web/skillwords.ts';
import type { AiClient } from '../../web/claude.ts';
import type { OpenRow } from '../../web/types.ts';

const at = (f: string) => new URL(`../../web/${f}`, import.meta.url);
const read = (f: string) => fs.readFileSync(at(f), 'utf8');
const data = { onet: JSON.parse(read('vendor/ats/data/onet.json')), linguist: JSON.parse(read('vendor/ats/data/linguist.json')) };
const CV = `Maria Santos
Backend Engineer
maria.santos@samplemail.org | +63 917 234 0142 | Cebu, Philippines

WORK EXPERIENCE
Backend Engineer, Acme Remote
Jan 2021 - Present
- Rebuilt the billing API in Node.js and cut errors by 40%.
- Was responsible for the dashboard
- Designed PostgreSQL schemas for 2 million invoices a month.

EDUCATION
BSc Computer Science, University of San Carlos, 2018

SKILLS
JavaScript, TypeScript, Node.js, PostgreSQL`;
const JOB = 'Senior Backend Engineer\n\nRequirements\n- Strong Node.js and TypeScript\n- Experience with Kubernetes\n\nNice to have\n- GraphQL';
const scan = async (input: { text?: string; file?: Uint8Array; fileName?: string }, jobText = '') => viewOf(await analyze({ ...input, jobText }, { data, effectiveDate: '2027-01-02' }), jobText);

test('without a job description there is no overall score and no list of missing skills', async () => {
  const v = await scan({ text: CV });
  assert.equal(v.score, null);
  assert.equal(v.skills, null);
  assert.deepEqual(v.parts.map((p) => p.key), ['parseability', 'content', 'formatting', 'consistency']);
  for (const p of v.parts) assert.ok(p.score !== null && p.score >= 0 && p.score <= 100, p.key);
  assert.ok(v.fixes.some((f) => f.lines.some((l) => /Was responsible for/.test(l))), 'a fix shows the line it is about');
  assert.deepEqual([v.read.name, v.read.emails, v.titles[0]], ['Maria Santos', ['maria.santos@samplemail.org'], 'Backend Engineer']);
});

test('with one: the score, and each skill once, as missing, only listed or shown', async () => {
  const v = await scan({ text: CV }, JOB), s = v.skills!;
  assert.ok(v.score !== null && v.score > 0 && v.score < 100);
  const names = (re: RegExp) => s.missing.filter((g) => re.test(g.name));
  assert.equal(names(/Kubernetes/).length, 1); assert.equal(names(/Kubernetes/)[0]!.must, true);
  assert.equal(names(/GraphQL/).length, 1); assert.equal(names(/GraphQL/)[0]!.must, false);
  assert.ok(s.shown.some((n) => /Node/.test(n)) && !names(/Node/).length);
  const all = [...s.missing.map((g) => g.name), ...s.listed, ...s.shown];
  assert.equal(new Set(all).size, all.length);
  assert.ok(v.searches.some((x) => x.hit !== 'yes' && x.gone.some((g) => /kubernetes/i.test(g))));
  assert.doesNotMatch(JSON.stringify([v.fixes, v.checks]), /\(s\)/);
});

test('a file that cannot be read says why, and brings no scores', async () => {
  for (const [file, fileName] of [[new Uint8Array(0), 'cv.pdf'], [new TextEncoder().encode('PK\u0003\u0004 broken'), 'cv.docx'], [new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), 'cv.doc']] as [Uint8Array, string][]) {
    const v = await scan({ file, fileName });
    assert.ok(v.blocked && v.blocked.length > 10, fileName);
    assert.equal(v.score, null);
  }
});

const keys = ['react', 'aws', 'recruiting', 'python'];
const row = (id: number, board: number, title: string, skills: string[] | null): OpenRow =>
  [id, board, title, null, null, '2027-01-01', 'h', null, packAsks(skills ? { asks: { degree: null, cover: null, test: null, stages: null, extra: [], reader: null } } : null, { skills: (skills ?? []).map((k) => keys.indexOf(k)) }), null] as unknown as OpenRow;

test('what jobs ask for: counted over roles that were read, without one employer’s own habits', () => {
  const rows: OpenRow[] = [];
  for (let i = 0; i < 40; i++) rows.push(row(i, i % 8, 'Software Engineer', i < 20 ? ['react'] : []));
  for (let i = 40; i < 60; i++) rows.push(row(i, 99, 'Software Engineer', ['recruiting', 'python'])); // the same words in all of them
  for (let i = 60; i < 90; i++) rows.push(row(i, 50, 'Software Engineer', null)); // no text
  for (let i = 90; i < 90 + LEAST_ROLES - 1; i++) rows.push(row(i, i, 'Virtual Assistant', ['react']));
  const d = demandOf({ rows, skills: keys }, '2027-01-02'), k = kindOf(d, [null, 'Chief of Nothing', 'Senior Software Engineer'])!;
  assert.equal(k.roles, 60);
  assert.deepEqual(k.skills, [['react', 20]], 'a skill only one employer names is left out');
  assert.equal(d.kinds.some((x) => /Virtual/.test(x.label)), false, 'too few roles to say anything');
  assert.deepEqual(wantedIn(k, 'I build with React'), [{ label: 'React', n: 20, pct: 33, have: true }]);
  assert.equal(wantedIn(k, 'I bake bread')[0]!.have, false);
  assert.equal(kindOf(d, ['Baker', null]), null);
});

test('contact details are taken out before a text goes to an AI; dates and numbers of the work stay', () => {
  const t = withoutContact(`${CV}\nhttps://maria.example.org/work?x=1 linkedin.com/in/maria\n2018 - 2021, 10 000 users, (0917) 234-0142\n2019-2023`);
  assert.doesNotMatch(t, /samplemail|917|linkedin|example\.org/);
  for (const keep of ['40%', '2 million', 'Jan 2021', '2018 - 2021', '10 000 users', '2019-2023', 'Maria Santos']) assert.ok(t.includes(keep), keep);
});

test('a rewrite is shown only when the line is there and nothing was added to it', () => {
  const ok = { before: 'Was responsible for the dashboard', after: 'Owned the dashboard' };
  assert.deepEqual(honest(CV, [
    ok,
    { before: '- Rebuilt the billing API in Node.js and cut errors by 40%.', after: 'Cut billing errors by 40% by rebuilding the API in Node.js.' },
    { before: 'Was responsible for the dashboard', after: 'Owned the dashboard used by 300 people' },
    { before: 'Was responsible for the dashboard', after: 'Owned the Kubernetes dashboard' },
    { before: 'Managed a team of ten', after: 'Led a team' },
    { before: '', after: 'Led a team' },
  ]).map((r) => r.after), ['Owned the dashboard', 'Cut billing errors by 40% by rebuilding the API in Node.js.']);
});

test('the AI is asked with the text and the findings as data, and its answer is kept short', async () => {
  const asked: { system?: unknown; messages: { content: unknown }[] }[] = [], one = { before: 'a', after: 'b', why: 'c' };
  const client = { messages: { create: async (p: (typeof asked)[number]) => { asked.push(p); return { model: 'claude-sonnet-5-5', stop_reason: 'end_turn', usage: { input_tokens: 1000, output_tokens: 100 }, content: [{ type: 'text', text: JSON.stringify({ overview: 'o', steps: Array(9).fill({ title: 't', text: 'x' }), rewrites: Array(9).fill(one) }) }] }; } } } as unknown as AiClient;
  const r = await adviseText(client, { kind: 'ats', text: CV, findings: { score: 50 }, posting: JOB });
  assert.deepEqual([r.steps.length, r.rewrites.length], [5, 5]);
  assert.ok(r.usd > 0);
  const sent = JSON.parse(String(asked[0]!.messages[0]!.content));
  assert.deepEqual([sent.text, sent.findings, sent.job_description], [CV, { score: 50 }, JOB]);
  await adviseText(client, { kind: 'disc', text: CV, findings: {} });
  assert.ok(!('job_description' in JSON.parse(String(asked[1]!.messages[0]!.content))));
  assert.match(JSON.stringify(asked[1]!.system), /never describe their personality as a fact/);
});

test('a short text gets no DISC percentages', () => {
  const r = readDisc(inputOf('resume', 'I like cats.'));
  assert.equal(r.shares, null);
  assert.ok(r.limits.length);
});

test('the pages can be found and shared, and send nothing by themselves', () => {
  for (const [page, title] of [['ats-scanner', /<title>Free ATS Scanner: Free Resume ATS Checker/], ['disc', /<title>Free DISC Scanner/]] as [string, RegExp][]) {
    const html = read(`${page}.html`), desc = /name="description" content="([^"]+)"/.exec(html)![1]!;
    assert.match(html, title);
    assert.ok(desc.length > 70 && desc.length <= 170, `${page}: ${desc.length}`);
    assert.ok(html.includes(`<link rel="canonical" href="https://borderless.cyclebyte.dev/${page}">`));
    assert.ok(fs.existsSync(at(`og-${page}.png`)) && html.includes(`https://borderless.cyclebyte.dev/og-${page}.png`));
    assert.ok(read('sitemap.xml').includes(`/${page}<`));
    assert.equal([...html.matchAll(/<h1[ >]/g)].length, 1);
    assert.doesNotMatch(html, /<form|noindex|<(?:input|textarea|select)[^>]* name=/, 'a box with a name could end up in an address');
    assert.match(html, /Looking for your next remote job\?[\s\S]*<a href="\/">Explore Remote Jobs →<\/a>/);
  }
  for (const f of ['ats-page.ts', 'disc-page.ts', 'scan-form.ts', 'scan-ai.ts', 'ats-view.ts', 'ats-scan.ts']) assert.doesNotMatch(read(f), /localStorage|sessionStorage|indexedDB|from '\.\/(?:store|documents|services|data)\.ts'/, f);
  assert.ok(skillsIn('', 'React').length, 'the word lists are there');
});
