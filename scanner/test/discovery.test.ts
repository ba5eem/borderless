import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findBoards, PLATFORMS } from '../src/ats/index.ts';
import { htmlToText, decodeEntities, jobsLinks } from '../src/text.ts';
import { sameName, textNamesCompany, applyOverride, type Discovery } from '../src/discover.ts';
import { isPrivateIp, assertPublicUrl } from '../src/http.ts';
import type { BoardRef, SeedCompany } from '../src/types.ts';

const keys = (boards: BoardRef[]) => boards.map((b) => `${b.platform}:${b.token}`).sort();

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

test('a link cannot point a read at another address on the platform (#310)', async (t) => {
  for (const bad of ['acme%2F..%2Fother', '..%2Fother', 'acme%3Fx=1', 'acme%23x', 'acme%5Cx', 'a%00b']) assert.deepEqual(keys(findBoards(`https://jobs.ashbyhq.com/${bad}`)), [], bad);
  assert.deepEqual(keys(findBoards('https://jobs.ashbyhq.com/The%20Agency%20Fund https://jobs.ashbyhq.com/far.ai')), ['ashby:The Agency Fund', 'ashby:far.ai']);
  assert.deepEqual(keys(findBoards('https://acme.wd5.myworkdayjobs.com/en-US/Careers')), ['workday:acme.wd5/Careers']);
});

test('findBoards unescapes links embedded in JSON', () => {
  assert.deepEqual(keys(findBoards('"url":"https:\\/\\/jobs.lever.co\\/acme"')), ['lever:acme']);
  assert.deepEqual(keys(findBoards('"url":"https:\\u002F\\u002Fjobs.ashbyhq.com\\u002Fbeta"')), ['ashby:beta']);
});

test('findBoards treats differently-cased links to one board as one board', () => {
  assert.equal(findBoards('jobs.ashbyhq.com/Deel jobs.ashbyhq.com/deel').length, 1);
});

test('htmlToText strips markup, NUL bytes and decodes entities', () => {
  assert.equal(htmlToText('<p>Remote&nbsp;&amp; worldwide\u0000</p><script>x()</script><li>A</li>'), 'Remote & worldwide\n\nA');
  assert.equal(decodeEntities('&lt;b&gt; &#39;x&#39; &#x2014;\u0000'), "<b> 'x' —");
});

test('jobsLinks finds same-site job-looking links and ignores third-party sites', () => {
  const html = `
    <a href="/careers/open-roles">Open roles</a>
    <a href="https://careers.x.com/jobs">Careers</a>
    <a href="https://fortune.com/careers">Join Fortune</a>
    <a href="/conf/opening-keynote">Opening Keynote</a>
    <a href="/blog">Blog</a>
    <a href="mailto:jobs@x.com">mail</a>`;
  const links = jobsLinks(html, 'https://www.x.com/about');
  assert.deepEqual(links, ['https://www.x.com/careers/open-roles', 'https://careers.x.com/jobs']);
});

test('sameName requires a real name match, not a substring', () => {
  assert.equal(sameName({ name: 'Ghost' } as SeedCompany, 'Ghost'), true);
  assert.equal(sameName({ name: 'Ghost' } as SeedCompany, 'Ghost Inspector'), false);
  assert.equal(sameName({ name: 'Epic Games' } as SeedCompany, 'Epic Games'), true);
  assert.equal(sameName({ name: 'Rocket.Chat' } as SeedCompany, 'Rocket Chat'), true);
});

test('textNamesCompany matches whole words only', () => {
  assert.equal(textNamesCompany({ name: 'Ghost' } as SeedCompany, ['Join Ghost today']), 'Ghost');
  assert.equal(textNamesCompany({ name: 'Ghost' } as SeedCompany, ['ghostwriting tools']), null);
  assert.equal(textNamesCompany({ name: 'n8n' } as SeedCompany, ['Work at n8n.']), 'n8n');
});

test('applyOverride removes remove and reject boards case-insensitively', async () => {
  const r = { boards: [{ platform: 'ashby', token: 'NinjaTrader' }, { platform: 'lever', token: 'WrongCo' }, { platform: 'ashby', token: 'Payward' }], errors: [] };
  const out = await applyOverride(r as unknown as Discovery, { remove: ['ashby:ninjatrader'], reject: ['lever:wrongco'] });
  assert.deepEqual(out.boards.map((b) => b.token), ['Payward']);
});

test('SSRF guard blocks private, loopback, metadata IPs and non-http protocols', async () => {
  assert.equal(isPrivateIp('127.0.0.1'), true);
  assert.equal(isPrivateIp('169.254.169.254'), true);
  assert.equal(isPrivateIp('10.0.0.1'), true);
  assert.equal(isPrivateIp('172.16.5.1'), true);
  assert.equal(isPrivateIp('192.168.1.1'), true);
  assert.equal(isPrivateIp('::1'), true);
  assert.equal(isPrivateIp('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateIp('1.1.1.1'), false);
  await assert.rejects(() => assertPublicUrl('http://169.254.169.254/metadata/v1/'));
  await assert.rejects(() => assertPublicUrl('http://localhost:3000/health'));
  await assert.rejects(() => assertPublicUrl('file:///etc/passwd'));
});

test('Workday: a list that reaches 2,000 is cut short, and an unusable row is not a missing one (#238)', async () => {
  const workday = (all: number, total = Math.min(all, 2000), skip = -1) => PLATFORMS.workday.fetchJobs('acme.wd5/Careers', { pause: 0,
    post: async (url, { offset, limit }: any) => ({ total: offset ? 0 : total,
      jobPostings: Array.from({ length: Math.max(0, Math.min(limit, all - offset)) }, (_, i) => ({ title: 'T', externalPath: offset + i === skip ? null : `/job/${offset + i}` })) }) });
  const huge = await workday(2671);
  assert.deepEqual([huge.length, huge.truncated], [2000, true]);
  const whole = await workday(76, 76, 5);
  assert.deepEqual([whole.length, whole.truncated], [75, false]);
  assert.equal((await workday(40, 60)).truncated, true, 'fewer than it said');
});
