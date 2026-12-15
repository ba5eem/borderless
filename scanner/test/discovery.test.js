import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findBoards } from '../src/ats/index.js';
import { htmlToText, decodeEntities, jobsLinks } from '../src/text.js';
import { sameName, textNamesCompany, applyOverride } from '../src/discover.js';

const keys = (boards) => boards.map((b) => `${b.platform}:${b.token}`).sort();

test('findBoards reads board links in every supported shape', () => {
  const html = `
    <a href="https://boards.greenhouse.io/acme/jobs/1">x</a>
    <script src="https://boards.greenhouse.io/embed/job_board/js?for=widgets"></script>
    <a href="https://jobs.lever.co/leverco?team=eng">x</a>
    <a href="https://jobs.ashbyhq.com/ashco/123">x</a>
    <a href="https://apply.workable.com/workco/">x</a>
    <a href="https://apply.workable.com/j/A566F41FE2">job link, not an account</a>
    <a href="https://salesforce.wd12.myworkdayjobs.com/en-US/Slack/job/Dublin/X_1">x</a>
    <a href="https://ats.rippling.com/argyle/jobs">x</a>
    <div data-domain="prezi.bamboohr.com"></div>
    <a href="https://ynab.pinpointhq.com/">x</a>
    <a href="https://jobs.gem.com/retool/4003">x</a>
    <a href="https://feed.homerun.co/ghost">x</a>
    <a href="https://tether.recruitee.com/o/x">x</a>
    <a href="https://www.bamboohr.com/">vendor site, not a board</a>`;
  assert.deepEqual(keys(findBoards(html)), [
    'ashby:ashco', 'bamboohr:prezi', 'gem:retool', 'greenhouse:acme', 'greenhouse:widgets',
    'homerun:ghost', 'lever:leverco', 'pinpoint:ynab', 'recruitee:tether', 'rippling:argyle',
    'workable:workco', 'workday:salesforce.wd12/Slack',
  ]);
});

test('findBoards unescapes links embedded in JSON', () => {
  assert.deepEqual(keys(findBoards('"url":"https:\\/\\/jobs.lever.co\\/acme"')), ['lever:acme']);
  assert.deepEqual(keys(findBoards('"url":"https:\\u002F\\u002Fjobs.ashbyhq.com\\u002Fbeta"')), ['ashby:beta']);
});

test('findBoards treats differently-cased links to one board as one board', () => {
  assert.equal(findBoards('jobs.ashbyhq.com/Deel jobs.ashbyhq.com/deel').length, 1);
});

test('htmlToText strips markup and decodes entities', () => {
  assert.equal(htmlToText('<p>Remote&nbsp;&amp; worldwide</p><script>x()</script><li>A</li>'), 'Remote & worldwide\n\nA');
  assert.equal(decodeEntities('&lt;b&gt; &#39;x&#39; &#x2014;'), "<b> 'x' —");
});

test('jobsLinks finds job-looking links and resolves them', () => {
  const links = jobsLinks('<a href="/careers/open-roles">Open roles</a><a href="/blog">Blog</a><a href="mailto:jobs@x.com">mail</a>', 'https://x.com/about');
  assert.deepEqual(links, ['https://x.com/careers/open-roles']);
});

test('sameName requires a real name match, not a substring', () => {
  assert.equal(sameName({ name: 'Ghost' }, 'Ghost'), true);
  assert.equal(sameName({ name: 'Ghost' }, 'Ghost Inspector'), false);
  assert.equal(sameName({ name: 'Epic Games' }, 'Epic Games'), true);
  assert.equal(sameName({ name: 'Rocket.Chat' }, 'Rocket Chat'), true);
});

test('textNamesCompany matches whole words only', () => {
  assert.equal(textNamesCompany({ name: 'Ghost' }, ['Join Ghost today']), 'Ghost');
  assert.equal(textNamesCompany({ name: 'Ghost' }, ['ghostwriting tools']), null);
  assert.equal(textNamesCompany({ name: 'n8n' }, ['Work at n8n.']), 'n8n');
});

test('applyOverride removes boards by platform:token, case-insensitively', async () => {
  const r = { boards: [{ platform: 'ashby', token: 'NinjaTrader' }, { platform: 'ashby', token: 'Payward' }], errors: [] };
  const out = await applyOverride(r, { remove: ['ashby:ninjatrader'] });
  assert.deepEqual(out.boards.map((b) => b.token), ['Payward']);
});
