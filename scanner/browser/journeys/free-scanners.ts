// The free scanners, /ats-scanner and /disc: pages of their own, without the app; and the same ATS report in the app.

import assert from 'node:assert/strict';
import { resumeDocx, textDocx } from '../../../web/resume-file.ts';
import { resumePdf } from '../../../web/resume-pdf.ts';
import { RETURNING } from '../harness.ts';
import { app, accessible, aside, clean, claudeSays, cors, GENERAL, JORDAN, JORDAN_TEXT, journey, pick, until } from '../journey.ts';
import type { Page } from '../harness.ts';

const JOB = 'Backend Engineer\n\nRequirements\n- Strong Node.js\n- Experience with Kubernetes\n\nNice to have\n- GraphQL';
const DEMAND = { day: '2026-12-31', roles: 900, kinds: [{ key: 'swe', label: 'Software Engineering', roles: 200, skills: [['node', 90], ['kubernetes', 50]] }, { key: 'csup', label: 'Customer Support', roles: 80, skills: [['zendesk', 40]] }] };
/** Opens one of the pages in a fresh browser, and notes every request it makes from then on. */
async function open(where: string, size: { width?: number; height?: number } = {}) {
  const a = await app({ kv: null, ...size });
  const sent: { url: string; body: string | null }[] = [];
  await a.context.route('**/api/demand', (r) => r.fulfill({ json: DEMAND }));
  await a.page.goto(new URL(where, a.page.url()).href);
  const stored = () => a.page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage })), before = await stored();
  a.page.on('request', (r) => { sent.push({ url: r.url(), body: r.postData() }); });
  await until(() => a.page.locator('#go').isEnabled(), 'the page is ready');
  return { ...a, sent, kept: async () => (await stored()) === before ? [] : [await stored()] };
}
const results = (page: Page) => page.getByRole('region', { name: 'Results' });
/** Presses Scan and waits for the new results: the last ones stay in sight until then. */
const scan = async (page: Page) => { await page.locator('#go').click(); await page.locator('#results:not([aria-busy])').waitFor(); await page.getByRole('heading', { name: 'Your results' }).waitFor(); };
/** Nothing typed here may be in an address or a body on its way to this server. */
const quiet = (sent: { url: string; body: string | null }[]) => { for (const { url, body } of sent) { assert.doesNotMatch(url, /Jordan|Umbrella|samplemail|sk-ant/i); assert.equal(body, null, url); } };

journey('free ATS scanner: paste, scan, fix, change the kind of role; and a file, with no job description', async () => {
  const { page, problems, sent, kept } = await open('/ats-scanner');
  await accessible(page, 'the ATS page');
  assert.equal(await page.getByText('Explore Remote Jobs').isVisible(), false, 'nothing is offered before the results');
  await page.locator('#go').click();
  await page.getByText('Choose a file or paste some text first.').waitFor();
  await page.locator('#text').fill(JORDAN_TEXT);
  await page.locator('#posting').fill(JOB);
  await scan(page);
  const r = results(page);
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Your results', 'the keyboard is at the results');
  await r.getByText('out of 100 for this job').waitFor();
  await r.getByText('An estimate, not any employer’s score.').waitFor();
  assert.ok(await r.locator('.at-chips .no', { hasText: 'Kubernetes' }).count());
  await r.getByText('Named in 200 open remote Software Engineering roles.').waitFor();
  await r.getByRole('combobox', { name: 'Kind of role' }).selectOption('csup');
  await r.getByText('Zendesk', { exact: true }).waitFor();
  for (const f of ['Would a recruiter’s search find you?', 'What a hiring system would read', 'What the hiring systems themselves advise']) await r.locator('summary', { hasText: f }).click();
  await r.locator('summary', { hasText: 'Every check' }).click();
  await accessible(page, 'the whole report');
  assert.equal(await page.getByRole('link', { name: 'Explore Remote Jobs →' }).getAttribute('href'), '/');

  await page.locator('#file').setInputFiles({ name: 'cv.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('MZ') });
  await page.getByText('Choose a PDF, Word (.docx), RTF or text file.').waitFor();
  await page.locator('#file').setInputFiles({ name: 'Jordan Sample.docx', mimeType: '', buffer: Buffer.from(resumeDocx(JORDAN)) });
  await page.locator('#posting').fill('');
  await scan(page);
  await r.getByText('Scan it with a job description to see how well it matches that job.').waitFor();
  assert.equal(await r.locator('.at-score').count(), 0, 'no overall score without a job');
  // A PDF is opened by the scanner itself, in its own worker, so its pages are known.
  await page.locator('#file').setInputFiles({ name: 'Jordan Sample.pdf', mimeType: '', buffer: Buffer.from(resumePdf(JORDAN)) });
  await scan(page);
  await r.locator('summary', { hasText: 'What a hiring system would read' }).click();
  await r.locator('.at-read div', { hasText: 'Pages' }).getByText('1', { exact: true }).waitFor();
  await r.locator('pre', { hasText: 'Umbrella Health' }).waitFor();
  await page.locator('#file').setInputFiles({ name: 'broken.docx', mimeType: '', buffer: Buffer.from('PK\u0003\u0004 not a file') });
  await page.locator('#go').click();
  await r.getByText('This file could not be read.').waitFor();
  assert.equal(await page.locator('#ai').isVisible(), false, 'nothing to send to an AI');
  quiet(sent);
  assert.deepEqual(await kept(), [], 'nothing is stored');
  clean(problems);
});

journey('free ATS scanner: an AI is asked only after you agree, without your contact details, and made-up lines are left out', async () => {
  const { context, page, problems, sent } = await open('/ats-scanner', { width: 390, height: 844 });
  const asked: { body: string; key: string | undefined }[] = [];
  let bad = false;
  await context.route('https://api.anthropic.com/**', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
    asked.push({ body: r.request().postData() ?? '', key: r.request().headers().authorization });
    if (bad) return r.fulfill({ status: 401, headers: cors, json: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key sk-ant-journey-1234' } } });
    return r.fulfill(claudeSays({ overview: 'Your billing work is buried.', steps: [{ title: 'Lead with the API', text: 'It is your strongest line.' }], rewrites: [
      { before: 'I build APIs with Node.js and PostgreSQL.', after: 'Builds APIs with Node.js and PostgreSQL', why: 'Reads like the rest.' },
      { before: 'I build APIs with Node.js and PostgreSQL.', after: 'Builds APIs with Kubernetes for 900 teams', why: 'Made up.' }] }));
  });
  await page.locator('#text').fill(JORDAN_TEXT);
  await scan(page);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'nothing sticks out on a phone');
  await page.locator('#ai > summary').click();
  const go = page.getByRole('button', { name: 'Get AI suggestions' });
  await page.getByText('Anthropic may charge your account for this.').waitFor();
  await accessible(page, 'the AI part');
  await go.click();
  await page.getByText('Add your API key first.').waitFor();
  await page.getByLabel('API key').fill('sk-ant-journey-1234');
  await go.click();
  await page.getByText('Tick the box to agree that the text goes to Anthropic.').waitFor();
  assert.equal(asked.length, 0, 'nothing is sent before that');
  await page.locator('#ai-ok').check();
  await go.click();
  await page.getByText('Your billing work is buried.').waitFor();
  assert.equal(asked.length, 1);
  assert.equal(asked[0]!.key, 'Bearer sk-ant-journey-1234');
  assert.doesNotMatch(asked[0]!.body, /samplemail|555 2671|sk-ant/);
  await page.getByText('Builds APIs with Node.js and PostgreSQL', { exact: true }).waitFor();
  assert.equal(await page.getByText('900 teams').count(), 0);
  await page.getByText('1 suggested line was left out').waitFor();
  bad = true;
  await go.click();
  const err = page.locator('.ai .sc-err');
  await until(async () => /rejected/.test(await err.textContent() ?? ''), 'a wrong key is said to be wrong');
  assert.doesNotMatch(await page.locator('body').textContent() ?? '', /sk-ant-journey/);
  quiet(sent.filter((x) => !x.url.startsWith('https://api.anthropic.com/')));
  assert.ok(sent.every((x) => !x.url.includes('sk-ant')), 'the key is in no address');
  await page.reload();
  assert.equal(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }).includes('sk-ant')), false);
  clean(problems, { errors: [/401/], outside: [/^https:\/\/api\.anthropic\.com\//] });
});

journey('free DISC scanner: a file, a short text, and beside a job description', async () => {
  const { page, problems, sent } = await open('/disc');
  await accessible(page, 'the DISC page');
  await page.locator('#file').setInputFiles({ name: 'me.docx', mimeType: '', buffer: Buffer.from(textDocx(`${JORDAN_TEXT}\nLed a team of five and decided what to build first.\nMentored two junior developers.\nPresented the plan to customers and partners.\nAnalysed errors and wrote tests for every release.\nPlanned and documented the release process.`)) });
  await scan(page);
  const r = results(page);
  for (const d of ['Dominance', 'Influence', 'Steadiness', 'Conscientiousness']) await r.getByText(d, { exact: true }).first().waitFor();
  await r.getByText('What it may suggest').waitFor();
  await r.getByText('not a psychological test').waitFor();
  await r.locator('summary', { hasText: 'Traits, and the lines behind them' }).click();
  await page.locator('summary', { hasText: 'Compare with a job description' }).click();
  await page.locator('#posting').fill('You will analyse data, test carefully and document every process. You check quality. You investigate errors and measure results.');
  await scan(page);
  await r.getByRole('group', { name: 'Beside the posting' }).waitFor();
  await accessible(page, 'the DISC results');
  await page.getByRole('button', { name: 'Remove me.docx' }).click();
  await page.locator('#text').fill('I like cats.');
  await scan(page);
  await r.getByText('Too little', { exact: false }).first().waitFor();
  assert.doesNotMatch(await r.textContent() ?? '', /\d+%/, 'no percentages from so little');
  quiet(sent);
  clean(problems);
});

journey('the full ATS report in the app, from Résumés & letters, on a desktop and a phone-sized popup', async () => {
  const { context, page, problems } = await app({ kv: { ...RETURNING, documents: { d1: GENERAL } } });
  await context.route('**/api/demand', (r) => r.fulfill({ json: DEMAND }));
  await page.locator('button.area', { hasText: 'Applications' }).click();
  await page.getByRole('button', { name: '📄 Résumés & letters' }).click();
  const docs = page.getByRole('dialog', { name: 'Résumés and cover letters' });
  await docs.getByRole('button', { name: 'ATS report', exact: true }).click();
  const report = docs.getByRole('region', { name: 'Full ATS report' });
  await report.getByText('Fix th', { exact: false }).first().waitFor();
  await report.getByText('What jobs ask for right now').waitFor();
  await accessible(page, 'the report in the app');
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await report.evaluate((el) => el.scrollWidth > el.clientWidth + 1), false);
  clean(problems);
});

journey('Quick apply: the question you are at stays in place when the score comes in, and the full report stays open', async () => {
  const { context, page, problems } = await app({ kv: { ...RETURNING, documents: { d1: GENERAL } } });
  await context.route('**/api/demand', (r) => r.fulfill({ json: DEMAND }));
  let release = () => {};
  const held = new Promise<void>((done) => { release = done; });
  await context.route('**/ats-worker.js', async (r) => { await held; await r.continue(); });
  await pick(page, 'Northwind Remote');
  await aside(page).locator('.job').first().getByRole('button', { name: '⚡ Quick apply' }).click();
  const box = page.getByRole('dialog', { name: 'Quick apply' }), why = box.locator('.qa-field', { hasText: 'Why do you want to work at this company?' });
  const top = () => why.evaluate((el) => Math.round(el.getBoundingClientRect().top));
  await box.getByText('scoring it against the posting…').waitFor();
  await why.locator('.inp').click();
  const was = await top();
  release();
  await box.locator('.qa-read', { hasText: 'of 100' }).waitFor();
  assert.equal(await top(), was, 'nothing jumps');
  const report = box.getByRole('region', { name: 'Full ATS report' });
  await report.getByRole('button', { name: 'Full ATS report' }).click();
  await report.getByText('out of 100 for this job').waitFor();
  await accessible(page, 'the report in Quick apply');
  clean(problems);
});
