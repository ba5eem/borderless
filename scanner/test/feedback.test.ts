// New issue from the app (#176): validation, labels and the token staying on the server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createReports, feedbackIssue, FEEDBACK_KINDS, FEEDBACK_TAGS, MAX_TAGS, contextText, plainly, Unanswered, Unavailable, readPictures, MAX_PICTURE } from '../src/reports.ts';
import { cropFor } from '../../web/capture.ts';
import { BadInput } from '../src/admin.ts';
import { KINDS, TAGS, MAX_TAGS as WEB_MAX_TAGS, cleanTag } from '../../web/issue.ts';
import { companyIssue, HIDE_REASONS } from '../../web/avoid.ts';
import { HAIKU, refineIssue, TooLong } from '../../web/claude.ts';
import type { AiClient, AiParams, PaidError } from '../../web/claude.ts';

test('a new issue needs a title and keeps to its labels', () => {
  assert.throws(() => feedbackIssue({ title: 'x' }), BadInput);
  assert.throws(() => feedbackIssue({ title: 'Long enough', body: 'y'.repeat(5001) }), BadInput);
  const i = feedbackIssue({ title: '  The matrix   is slow ', body: 'Steps', kind: 'bug', page: 'matrix`<x>' });
  assert.equal(i.title, 'The matrix is slow');
  assert.deepEqual(i.labels, ['from-app', 'feedback', 'feedback:bug']);
  assert.match(i.body, /on `matrixx`/);
  assert.deepEqual(feedbackIssue({ title: 'Some idea', kind: 'nope' }).labels.at(-1), 'feedback:idea');
});

test('tags become labels, and a tag of your own can never be one that starts something (#424)', () => {
  const labels = (tags: unknown, kind = 'feature') => feedbackIssue({ title: 'Long enough', kind, tags }).labels;
  assert.deepEqual(labels(['small issue', 'mockup']), ['from-app', 'feedback', 'feedback:feature', 'small issue', 'mockup']);
  assert.deepEqual(labels(undefined, 'enhancement'), ['from-app', 'feedback', 'feedback:enhancement']);
  // run-evals and run-boards start a workflow when the owner's token sets them (loop.yml).
  assert.deepEqual(labels(['run-evals', 'loop:pr', ' Phone  Layout ', 'phone layout', '', '::']).slice(3), ['tag:run-evals', 'tag:looppr', 'tag:phone layout']);
  assert.deepEqual(labels(['__proto__', 'constructor']).slice(3), ['tag:__proto__', 'tag:constructor']);
  assert.equal(labels(['x'.repeat(200)])[3], `tag:${'x'.repeat(30)}`);
  for (const bad of ['mockup', [1], Array(MAX_TAGS + 1).fill('a')]) assert.throws(() => labels(bad), BadInput);
});

test('the form offers the kinds and tags the server knows (#424)', () => {
  assert.deepEqual(Object.fromEntries(KINDS), FEEDBACK_KINDS);
  assert.deepEqual(TAGS.map(([k]) => k), FEEDBACK_TAGS);
  assert.equal(WEB_MAX_TAGS, MAX_TAGS);
  for (const t of [' Phone  Layout ', 'loop:pr', 'Ünï ✓', 'y'.repeat(40)]) assert.equal(feedbackIssue({ title: 'Long enough', tags: [t] }).labels[3], `tag:${cleanTag(t)}`);
});

test('the issue is filed with the server token, and refused without one', async () => {
  const sent: any[] = [];
  const fetchFn = async (url: any, init: any) => { sent.push({ url, init }); return new Response(JSON.stringify({ number: 7, html_url: 'https://github.com/o/r/issues/7' }), { status: 201 }); };
  const r = createReports(null!, { token: 'secret', repo: 'o/r', fetchFn, log: () => {} });
  assert.deepEqual(await r.feedback({}, { title: 'A real issue' }), { issue: { number: 7, url: 'https://github.com/o/r/issues/7' } });
  assert.equal(sent[0].url, 'https://github.com/repos/o/r/issues'.replace('github.com/repos', 'api.github.com/repos'));
  assert.equal(sent[0].init.headers.authorization, 'Bearer secret');
  const none = createReports(null!, { token: '', repo: 'o/r', fetchFn, log: () => {} });
  await assert.rejects(none.feedback({}, { title: 'A real issue' }), Unavailable);
});

test('what was picked on the page goes into the issue, capped, with no way to break out of the code spans (#213)', () => {
  const ctx = {
    items: [
      { kind: 'element', type: 'button', label: 'Apply `now`', selector: 'aside > button.ab', section: 'Company detail', rect: { x: 10.4, y: 20, w: 80, h: 24 }, note: 'This <b>moves</b>' },
      { kind: 'area', rect: { x: 0, y: 0, w: 300, h: 200 }, contains: ['Matrix', 'Ranking'] },
      ...Array.from({ length: 12 }, () => ({ kind: 'element', type: 'div', label: 'x', rect: {} })),
    ],
    url: '/#matrix', viewport: { w: 1400, h: 900, dpr: 2 }, browser: 'Chrome 140 · macOS',
  };
  const md = contextText(ctx);
  assert.match(md, /### Selected on the page/);
  assert.match(md, /\*\*1\. button\*\* `Apply now`/);
  assert.match(md, /- Note: This bmoves\/b/);
  assert.match(md, /\*\*2\. Area\*\* 300×200 at 0,0/);
  assert.match(md, /contains `Matrix`, `Ranking`/);
  assert.doesNotMatch(md, /\*\*11\./);
  assert.match(md, /<sub>page `\/#matrix` · viewport 1400×900 @2x · browser `Chrome 140 · macOS`<\/sub>/);
  assert.equal(contextText(null), '');
  assert.equal(contextText({ items: [] }), '');
  const issue = feedbackIssue({ title: 'Button moves', body: 'It moves.', kind: 'bug', context: ctx });
  assert.match(issue.body, /It moves\.[\s\S]*### Selected on the page/);
});

test('the text of an issue calls nobody, fetches nothing and hides no link, and keeps the rest (#343)', () => {
  const body = 'Hi @owner and _@org/team_ &#64;someone\n![x](https://track.example/p.png) ![y][z]\n\n[z]: https://track.example/q.png\n[your bank](https://evil.example)\n<img src="https://track.example/r.png"><!-- hidden -->';
  const md = feedbackIssue({ title: 'Long enough', body, context: { items: [{ kind: 'area', rect: {}, note: 'ask @owner ![x](https://track.example/n.png)' }] } }).body;
  for (const bad of [/@owner/, /@org/, /&#64;/, /!\[/, /\]\(/, /\]\[/, /\]:/, /<img/, /<!--/]) assert.doesNotMatch(md, bad);
  assert.equal(md.replaceAll('\u200b', '').split('\n\n### Selected')[0], body, 'it reads as it was written');
  const fine = '- a list, mail me@example.test\n- [ ] `a < 3 && b[0]`\n\n**see** https://medium.com/@me/post and #12';
  assert.equal(plainly(fine), fine);
});

test('pictures in an issue are at the address in the settings, never at one the request names (#343)', async () => {
  const sent: string[] = [], kept: string[] = [];
  const db = { query: async (sql: string) => { kept.push(sql); return { rows: [] }; } };
  const fetchFn = async (_: any, init: any) => { sent.push(JSON.parse(init.body).body); return new Response(JSON.stringify({ number: 9, html_url: 'https://github.com/o/r/issues/9' }), { status: 201 }); };
  const input = { title: 'Boxes overlap', pictures: [asUrl(webp())] };
  const unset = createReports(db as any, { token: 't', repo: 'o/r', site: '', fetchFn, log: () => {} });
  await assert.rejects(unset.feedback({}, input, { origin: 'https://evil.example' }), /SITE_URL is not set/);
  assert.deepEqual([sent, kept], [[], []]);
  await unset.feedback({}, { title: 'No pictures' }, { origin: 'https://evil.example' });
  await unset.feedback({}, input, { origin: 'http://127.0.0.1:3000' });
  assert.match(sent[1], /http:\/\/127\.0\.0\.1:3000\/api\/issue-pictures\//, 'trying it at home needs no setting');
  await createReports(db as any, { token: 't', repo: 'o/r', site: 'https://site.example', fetchFn, log: () => {} }).feedback({}, input, { origin: 'https://evil.example' });
  assert.match(sent[2], /https:\/\/site\.example\/api\/issue-pictures\//);
  assert.ok(!sent.join().includes('evil.example'));
});

test('a picture is read from the database once, and only the last ones are kept (#346)', async () => {
  let asked = 0;
  const db = { query: async (_: string, [id]: string[]) => { asked++; return { rows: id.startsWith('f') ? [] : [{ type: 'image/webp', data: webp() }] }; } };
  const r = createReports(db as any, { token: 't', repo: 'o/r', log: () => {} }), id = (n: number) => n.toString(16).padStart(32, '0');
  for (let i = 0; i < 5; i++) assert.equal((await r.picture(id(1)))!.type, 'image/webp');
  assert.equal(asked, 1);
  for (let i = 2; i < 40; i++) await r.picture(id(i));
  await r.picture(id(1));
  assert.equal(asked, 40, 'the oldest made room');
  for (let i = 0; i < 2; i++) assert.equal(await r.picture('f'.repeat(32)), null);
  assert.equal(asked, 42, 'one that is not there is looked for again');
});

// ---------- pictures (#287) ----------
const webp = (n = 40) => { const b = Buffer.alloc(n); b.write('RIFF', 0, 'latin1'); b.write('WEBP', 8, 'latin1'); return b; };
const asUrl = (b: Buffer, type = 'image/webp') => `data:${type};base64,${b.toString('base64')}`;

test('pictures: only a few, only real WebP, JPEG or PNG data, and none too large (#287)', () => {
  assert.deepEqual(readPictures(undefined), []);
  assert.equal(readPictures([asUrl(webp())])[0].type, 'image/webp');
  assert.equal(readPictures([asUrl(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]), 'image/png')])[0].type, 'image/png');
  for (const bad of [['x'], [asUrl(Buffer.from('<svg onload=alert(1)>'), 'image/svg+xml')], [asUrl(Buffer.from('<script>'), 'image/png')], [asUrl(webp(MAX_PICTURE + 1))], Array(5).fill(asUrl(webp())), 'no']) assert.throws(() => readPictures(bad), BadInput);
});

test('pictures: kept, shown in the issue beside their pick, and gone again if GitHub refuses it (#287)', async () => {
  const rows = new Map();
  const db = { query: async (sql: string, args: any) => {
    if (/^INSERT/.test(sql)) rows.set(args[0], { type: args[1], data: args[2], issue: null });
    else if (/^UPDATE/.test(sql)) for (const id of args[0]) rows.get(id).issue = args[1];
    else if (/^DELETE.*ANY/.test(sql)) for (const id of args[0]) rows.delete(id);
    else if (/^SELECT/.test(sql)) return { rows: rows.has(args[0]) ? [rows.get(args[0])] : [] };
    return { rows: [] };
  } };
  let status = 201, body;
  const fetchFn = async (url: any, init: any) => { body = JSON.parse(init.body).body; return new Response(JSON.stringify({ number: 9, html_url: 'https://github.com/o/r/issues/9' }), { status }); };
  const r = createReports(db as any, { token: 't', repo: 'o/r', site: 'https://site.example/', fetchFn, log: () => {} });
  const input = { title: 'Boxes overlap', pictures: [asUrl(webp()), asUrl(webp(60))], context: { items: [{ kind: 'area', rect: {}, picture: 1 }] } };
  await r.feedback({}, input);
  const [first, second] = [...rows.keys()];
  assert.match(body!, new RegExp(`\\*\\*1\\. Area\\*\\*[\\s\\S]*!\\[Picture of pick 1\\]\\(https://site\\.example/api/issue-pictures/${second}\\)`));
  assert.match(body!, new RegExp(`### Pictures\\s+!\\[Picture 1\\]\\(https://site\\.example/api/issue-pictures/${first}\\)`));
  assert.equal(rows.get(first).issue, 9);
  assert.equal((await r.picture(second))!.data.length, 60);
  assert.equal(await r.picture('../etc/passwd'), null);
  status = 422;
  await assert.rejects(r.feedback({}, input), Unavailable);
  assert.equal(rows.size, 2, 'the refused issue left no pictures behind');
  // The second picture cannot be saved: the first goes too, and nothing is filed (#385).
  let saved = 0; body = undefined;
  const half = { query: async (sql: string, args: any) => { if (/^INSERT/.test(sql) && ++saved === 2) throw new Error('disk full'); return db.query(sql, args); } };
  await assert.rejects(createReports(half as any, { token: 't', repo: 'o/r', site: 'https://site.example', fetchFn, log: () => {} }).feedback({}, input), /disk full/);
  assert.deepEqual([rows.size, body], [2, undefined]);
});

test('an answer of GitHub that is lost files no second issue and keeps the pictures of the first (#492)', async () => {
  const pictures = new Map<string, { type: string; data: Buffer; issue: number | null }>();
  let down = false;
  const db = { query: async (sql: string, args: any) => {
    if (/^INSERT/.test(sql)) pictures.set(args[0], { type: args[1], data: args[2], issue: null });
    else if (/^UPDATE/.test(sql)) { if (down) throw new Error('database away'); for (const id of args[0]) pictures.get(id)!.issue = args[1]; }
    else if (/^DELETE.*ANY/.test(sql)) for (const id of args[0]) pictures.delete(id);
    else if (/^SELECT/.test(sql)) return { rows: pictures.has(args[0]) ? [pictures.get(args[0])] : [] };
    return { rows: [] };
  } };
  const issues: { number: number; html_url: string; body: string }[] = [], asked: string[] = [];
  let mode: 'lost' | 'late' | 'ok' | 'away' = 'lost';
  const fetchFn = (async (url: string, init: RequestInit = {}) => {
    asked.push(`${init.method ?? 'GET'} ${url}`);
    if (mode === 'away') throw new Error('no connection');
    if (!init.method) return new Response(JSON.stringify(issues));
    const number = issues.length + 1;
    issues.push({ number, html_url: `https://github.com/o/r/issues/${number}`, body: JSON.parse(String(init.body)).body });
    if (mode === 'lost') throw new Error('timeout');
    return mode === 'late' ? new Response('', { status: 502 }) : new Response(JSON.stringify(issues.at(-1)), { status: 201 });
  }) as typeof fetch;
  const make = () => createReports(db as any, { token: 't', repo: 'o/r', site: 'https://site.example', fetchFn, log: () => {} });
  const r = make(), me = { userId: 1 };
  for (const how of ['lost', 'late'] as const) {
    mode = how;
    issues.length = 0; pictures.clear();
    const input = { title: 'Boxes overlap', pictures: [asUrl(webp())], ref: crypto.randomUUID() };
    await assert.rejects(r.feedback(me, input), Unanswered);
    const shown = /issue-pictures\/([0-9a-f]{32})/.exec(issues[0].body)![1];
    assert.ok(await make().picture(shown), 'the picture the issue shows is there');
    // GitHub cannot be asked: nothing is filed blindly.
    mode = 'away'; asked.length = 0;
    await assert.rejects(r.feedback(me, { ...input, again: true }), Unanswered);
    assert.ok(asked.every((x) => x.startsWith('GET')), asked.join());
    mode = 'ok';
    assert.deepEqual(await r.feedback(me, { ...input, again: true }), { issue: { number: 1, url: 'https://github.com/o/r/issues/1' }, already: true });
    assert.deepEqual([issues.length, pictures.size], [1, 1]);
    // Another draft is another issue, and so is someone else's with the same id.
    await r.feedback({ userId: 2 }, { ...input, again: true });
    await r.feedback(me, { ...input, ref: crypto.randomUUID() });
    assert.equal(issues.length, 3);
  }
  // The database fails after GitHub said yes: the issue is there, and that is the answer.
  down = true;
  assert.equal((await r.feedback(me, { title: 'Boxes overlap', pictures: [asUrl(webp())] })).issue.number, 4);
});

test('a picture keeps what is around the pick, inside the window, whatever its size (#287)', () => {
  const v = { w: 1920, h: 929 };
  for (const r of [{ x: 0, y: 0, w: 20, h: 10 }, { x: 1900, y: 910, w: 20, h: 19 }, { x: 800, y: 400, w: 300, h: 60 }, { x: 0, y: 0, w: 1920, h: 929 }]) {
    const c = cropFor(r, v);
    assert.ok(c.x >= 0 && c.y >= 0 && c.x + c.w <= v.w && c.y + c.h <= v.h, JSON.stringify(c));
    assert.ok(c.x <= r.x && c.y <= r.y && c.x + c.w >= r.x + r.w && c.y + c.h >= r.y + r.h, 'the pick is in it');
  }
  assert.deepEqual(cropFor({ x: 10, y: 10, w: 50, h: 50 }, { w: 390, h: 300 }), { x: 0, y: 0, w: 390, h: 300 });
});

test('a company hidden because something is wrong with it becomes an issue that says which and why (#504)', () => {
  for (const [k] of HIDE_REASONS.slice(1)) {
    const i = feedbackIssue({ ...companyIssue({ id: 'overture-rede', name: 'Overture `Rede`' }, k, 'Posted in 2021\n@someone see it'), page: 'overture-rede' });
    assert.match(i.title, /^Bad company \(.+\): Overture 'Rede'$/);
    assert.match(i.body, /- Company: `Overture 'Rede'`\n- Id: `overture-rede`/);
    assert.match(i.body, /Posted in 2021/);
    assert.ok(!/@someone/.test(i.body), 'nobody is called');
    assert.ok(i.labels.includes('tag:bad company'));
  }
  assert.ok(companyIssue({ id: 'x', name: 'n'.repeat(300) }, 'other', 'y').title.length <= 120);
});

test('Refine with AI asks Haiku, sends only what you typed, and never returns more than an issue may hold (#514)', async () => {
  const asked: AiParams[] = [];
  const client = (out: object) => ({ messages: { create: async (p: AiParams) => { asked.push(p); return { model: HAIKU, stop_reason: 'end_turn', usage: { input_tokens: 1000, output_tokens: 1000 }, content: [{ type: 'text', text: JSON.stringify(out) }] }; } } }) as unknown as AiClient;
  const issue = { kind: 'Bug', title: 'matrix slow', body: 'um so the matrix is like slow' };
  const r = await refineIssue(client({ title: ' The matrix\nis slow ', body: 'The matrix is slow.\n' }), issue);
  assert.deepEqual([r.title, r.body], ['The matrix is slow', 'The matrix is slow.']);
  assert.ok(r.usd > 0);
  assert.equal(asked[0].model, HAIKU);
  assert.deepEqual(asked[0].messages, [{ role: 'user', content: JSON.stringify(issue) }]);
  await assert.rejects(refineIssue(client({ title: 'x', body: 'y'.repeat(5001) }), issue), (err: PaidError) => err instanceof TooLong && err.usd! > 0);
});
