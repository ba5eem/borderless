// New issue from the app (#176): validation, labels and the token staying on the server.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createReports, feedbackIssue, contextText, Unavailable } from '../src/reports.js';
import { BadInput } from '../src/admin.js';

test('a new issue needs a title and keeps to its labels', () => {
  assert.throws(() => feedbackIssue({ title: 'x' }), BadInput);
  assert.throws(() => feedbackIssue({ title: 'Long enough', body: 'y'.repeat(5001) }), BadInput);
  const i = feedbackIssue({ title: '  The matrix   is slow ', body: 'Steps', kind: 'bug', page: 'matrix`<x>' });
  assert.equal(i.title, 'The matrix is slow');
  assert.deepEqual(i.labels, ['from-app', 'feedback', 'feedback:bug']);
  assert.match(i.body, /on `matrixx`/);
  assert.deepEqual(feedbackIssue({ title: 'Some idea', kind: 'nope' }).labels.at(-1), 'feedback:idea');
});

test('the issue is filed with the server token, and refused without one', async () => {
  const sent = [];
  const fetchFn = async (url, init) => { sent.push({ url, init }); return new Response(JSON.stringify({ number: 7, html_url: 'https://github.com/o/r/issues/7' }), { status: 201 }); };
  const r = createReports(null, { token: 'secret', repo: 'o/r', fetchFn, log: () => {} });
  assert.deepEqual(await r.feedback({}, { title: 'A real issue' }), { issue: { number: 7, url: 'https://github.com/o/r/issues/7' } });
  assert.equal(sent[0].url, 'https://github.com/repos/o/r/issues'.replace('github.com/repos', 'api.github.com/repos'));
  assert.equal(sent[0].init.headers.authorization, 'Bearer secret');
  const none = createReports(null, { token: '', repo: 'o/r', fetchFn, log: () => {} });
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
