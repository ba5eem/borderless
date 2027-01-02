// Applications: marked, added by hand or from a CSV file, what came back, the timeline, and what the numbers
// say.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RETURNING, REPO } from '../harness.ts';
import { fx, app, signedIn, clean, shots, journey, until, more, pick, aside, watchBtn, accessible, JORDAN, JORDAN_TEXT, trackerOf, kvOf, cors, claudeSays, claudeStreams } from '../journey.ts';
import { resumePdf } from '../../../web/resume-pdf.ts';
import type { Box, Page } from '../harness.ts';

journey('Mark applied and Watch survive a reload straight after the click', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await pick(page, 'Globex Anywhere');
  const row = aside(page).locator('.job').first();
  const title = await row.locator('.jt a').innerText();
  await row.getByRole('button', { name: 'Mark applied' }).click();
  await watchBtn(page).click();
  // No waiting for storage: the reload comes as soon as the buttons have changed.
  await row.getByRole('button', { name: 'Applied ✓' }).waitFor();
  await page.reload();
  await pick(page, 'Globex Anywhere');
  await until(async () => (await watchBtn(page).innerText()) === '★ Watching', 'still watching');
  await page.locator('button.area', { hasText: 'Applications' }).click();
  const apps = page.locator('section.main');
  await apps.getByRole('tab', { name: 'Submitted 1' }).click();
  await apps.getByText(title).first().waitFor();
  clean(problems);
});

journey('Open posting only opens it, and says so (#446); Mark applied is what records an application', async () => {
  const { page, context, problems } = await app({ kv: RETURNING });
  await pick(page, 'Globex Anywhere');
  const row = aside(page).locator('.job').first();
  const title = await row.locator('.jt a').innerText();
  const apply = row.getByRole('link', { name: 'Open posting ↗' });
  assert.equal(await row.getByRole('link', { name: /^Apply/ }).count(), 0, 'nothing is called Apply that does not apply');
  assert.match(await apply.getAttribute('href') as string, /^https:\/\/jobs\.example\/globex\//);
  const [tab] = await Promise.all([context.waitForEvent('page'), apply.click()]);
  await tab.close();
  await row.getByRole('button', { name: 'Mark applied' }).waitFor();
  assert.equal(await row.getByRole('button', { name: 'Applied ✓' }).count(), 0, 'opening is not applying');

  await row.getByRole('button', { name: 'Mark applied' }).click();
  await row.getByRole('button', { name: 'Applied ✓' }).waitFor();
  await row.getByRole('combobox', { name: 'What came back' }).waitFor();
  // Applications counts it as submitted; opening the posting added nothing to Saved or Preparing.
  await page.locator('button.area', { hasText: 'Applications' }).click();
  const apps = page.locator('section.main');
  for (const [seg, n] of [['Saved', 0], ['Preparing', 0], ['Submitted', 1]]) await apps.getByRole('tab', { name: `${seg} ${n}` }).waitFor();
  // Kept after a reload once written (the tracker batches its writes).
  await until(() => page.evaluate(async (t) => JSON.stringify(await (await import('/store.js')).get('kv', 'tracker')).includes(t), title), 'the application saved');
  await page.reload();
  await page.locator('button.area', { hasText: 'Applications' }).click();
  await apps.getByRole('tab', { name: 'Submitted 1' }).click();
  await apps.getByText(title).first().waitFor();
  clean(problems, { outside: [/^https:\/\/jobs\.example\/globex\//] });
});

journey('a long résumé name stays in its field on an application (#291)', async () => {
  const name = 'Jordan_Sample_Resume_Full_Stack_Engineer_With_A_Long_Name.pdf';
  const doc = { id: 'd1', name, kind: 'resume', type: 'application/pdf', size: 9, text: 'x', addedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' };
  const jobs = { a: { key: 'a', title: 'Founding engineer', companyName: 'Co', appliedAt: '2026-12-01T09:00:00Z', prepMs: 0, docs: { resume: 'd1' }, events: [{ type: 'submitted', at: '2026-12-01T09:00:00Z' }] } };
  const { page, problems } = await app({ kv: { ...RETURNING, documents: { d1: doc }, tracker: { jobs, opens: [], browse: {}, applyFix: { at: '2026-01-01', keys: [], done: true, ordered: true } } } });
  await page.locator('button.area', { hasText: 'Applications' }).click();
  await page.getByRole('tab', { name: 'Submitted 1' }).click();
  const field = page.getByRole('button', { name: `📄 ${name}` });
  assert.equal(await field.getAttribute('title'), `Download ${name}`);
  // The list may be drawn again just as it is measured, and a replaced button has no style or box: measure again.
  await until(async () => (await field.evaluate((e) => getComputedStyle(e).overflowX)) === 'hidden', 'the name cut off inside its field');
  const [a, b] = await until(async () => { const boxes = [await field.boundingBox(), await page.locator('.docp[data-kind=cover]').boundingBox()]; return boxes.every(Boolean) && (boxes as Box[]); }, 'both fields on the page');
  assert.ok(a.x + a.width <= b.x || a.y + a.height <= b.y, 'beside or above the next field, not over it');
  if (shots) await page.locator('.arow-app').screenshot({ path: path.join(shots, 'docpick.png') });
  clean(problems);
});

journey('an application made elsewhere: added by hand, listed as submitted, edited and kept (#284)', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await page.locator('button.area', { hasText: 'Applications' }).click();
  await page.getByRole('button', { name: '+ Add an application' }).click();
  const d = page.getByRole('dialog', { name: 'Add an application' });
  await d.getByLabel('Company', { exact: true }).fill('Umbrella Health');
  await d.getByLabel('Job title').fill('Staff Engineer');
  await d.getByLabel(/^The day you applied/).fill('2026-01-15');
  await d.getByLabel('What came back').selectOption('interview');
  await d.getByRole('button', { name: 'Add', exact: true }).click();
  assert.equal(await d.isVisible(), false);
  // The employer is not on Borderless: it asks, and the application is kept either way (#408).
  const ask = page.getByRole('dialog', { name: 'Add a company' });
  await ask.getByText('Umbrella Health is not on Borderless yet. Add it?').waitFor();
  await ask.getByRole('button', { name: 'Not now' }).click();
  const row = page.locator('.apps-list li', { hasText: 'Staff Engineer' });
  await row.getByText('Added by you').waitFor();
  assert.match(await row.innerText(), /Umbrella Health/);
  await row.getByRole('button', { name: /^Edit / }).click();
  const e = page.getByRole('dialog', { name: 'Edit application' });
  assert.equal(await e.getByLabel(/^The day you applied/).inputValue(), '2026-01-15');
  await e.getByLabel('Job title').fill('Principal Engineer');
  await e.getByRole('button', { name: 'Save' }).click();
  // Kept after a reload once written.
  await until(() => page.evaluate(async () => JSON.stringify(await (await import('/store.js')).get('kv', 'tracker')).includes('Principal Engineer')), 'the change saved');
  await page.reload();
  await page.locator('button.area', { hasText: 'Applications' }).click();
  await page.locator('.apps-tabs button', { hasText: 'Submitted' }).click();
  await page.locator('.apps-list li', { hasText: 'Principal Engineer' }).waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'apps.png') });
  clean(problems);
});

journey('did you apply: say why not, and Analytics counts it by category (#217)', async () => {
  const at = new Date().toISOString();
  const tracker = { jobs: { 'url:https://example.com/j1': { key: 'url:https://example.com/j1', title: 'Support Lead', companyName: 'Acme', url: 'https://example.com/j1', opened: at, askAt: at, prepMs: 0 } }, opens: [], browse: {} };
  const { page, problems } = await app({ kv: { ...RETURNING, tracker } });
  const banner = page.locator('.apps-banner');
  await banner.getByText('Did you apply?').waitFor();
  await banner.getByRole('combobox', { name: /why/ }).selectOption({ label: 'missing required skills' });
  await banner.waitFor({ state: 'hidden' });
  await more(page).click();
  await page.getByRole('button', { name: '▤ Analytics', exact: true }).click();
  const sec = page.getByRole('dialog', { name: 'Analytics' }).locator('section.decisions');
  await sec.getByText('Qualifications').waitFor();
  clean(problems);
});

journey('goals: today, this week and this month, with a goal you set and congratulations when you reach it (#339)', async () => {
  for (const size of [{}, { width: 390, height: 844 }]) {
    const { page, problems } = await app({ ...size, kv: { ...RETURNING, tracker: trackerOf([['2026-12-17', 'One'], ['2026-12-17', 'Two'], ['2026-12-15', 'Three'], ['2026-12-02', 'Four']]) } });
    await page.locator(size.width ? '.tabbar button, nav button' : 'button.area', { hasText: 'Applications' }).first().click();
    const g = page.locator('.goals');
    await g.getByText('2 sent').waitFor();
    await g.getByRole('button', { name: 'Set goals' }).click();
    await g.getByLabel('A day').fill('3'); await g.getByLabel('A week').fill('10');
    await g.getByRole('button', { name: 'Save goals' }).click();
    await g.getByText('You’ve made it this far: two today.').waitFor();
    await g.getByText('One more and today’s goal is done.').waitFor();
    assert.match(await g.locator('.g-card').first().innerText(), /67%\s*· 2 of 3/);
    if (shots) await page.screenshot({ path: path.join(shots, `goals${size.width ? '-phone' : ''}.png`) });
    if (!size.width) {
      await page.getByRole('button', { name: '+ Add an application' }).click();
      const a = page.getByRole('dialog', { name: 'Add an application' });
      await a.getByLabel('Company').fill('Globex'); await a.getByLabel('Job title').fill('Engineer');
      await a.getByRole('button', { name: 'Add', exact: true }).click();
      await page.getByRole('dialog', { name: 'Add a company' }).getByRole('button', { name: 'Not now' }).click(); // "Globex" alone is no employer here
      await g.getByText('Congratulations: today’s goal is done.').waitFor();
      assert.equal(await g.locator('.g-card.done.fresh').count(), 1);
      await page.reload();
      await page.locator('button.area', { hasText: 'Applications' }).click();
      await g.getByText('100%').waitFor();
      await g.getByRole('button', { name: 'Change goals' }).waitFor();
    }
    clean(problems);
    await accessible(page, 'Applications with goals'); // last: axe itself tries an inline style here, which the page refuses
  }
});

journey('what works: lines of the résumés sent, with what came back, and Customize résumé hears of it', async () => {
  const doc = (id: string, text: string) => ({ id, name: id, kind: 'resume', type: 'text/plain', size: 0, text, textFrom: 'typed', addedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' });
  const A = '- Built a Node.js billing API that handles 2 million invoices a month', B = '- Migrated 40 Jenkins pipelines to GitHub Actions for six teams', C = '- Mentored three junior engineers through their first year', D = '- Wrote the internal style guide for commit messages';
  const documents = { a: doc('a', [A, C, D].join('\n')), b: doc('b', [B, C, D].join('\n')), pdf: { ...doc('pdf', ''), name: 'x.pdf' } };
  const job = (k: string, resume: string | null, title: string, end?: string): [string, object] => [k, { key: k, title, companyName: `Co ${k}`, appliedAt: '2026-11-01T09:00:00Z', prepMs: 0, ...(end ? { outcome: end } : {}), events: [{ type: 'submitted', at: '2026-11-01T09:00:00Z' }, ...(end ? [{ type: end, at: '2026-11-20T09:00:00Z' }] : [])], ...(resume ? { docs: { resume } } : {}) }];
  const jobs = Object.fromEntries([job('t', 'a', 'Backend Engineer', 'interview'), job('u', 'b', 'Backend Engineer', 'rejected'), job('v', 'b', 'DevOps Engineer', 'rejected'), job('w', 'b', 'DevOps Engineer', 'no_reply'), job('x', null, 'Backend Engineer'), job('y', 'pdf', 'Backend Engineer')]);
  const kv = { ...RETURNING, documents, tracker: { jobs, opens: [], browse: {}, applyFix: { at: '2026-01-01', keys: [], done: true, ordered: true } }, settings: { keyMode: 'device', apiKey: 'sk-ant-test-0000' } };
  const { page, context, problems } = await app({ kv });
  await page.locator('button.area', { hasText: 'Applications' }).click();
  await page.getByRole('tab', { name: 'What works' }).click();
  const w = page.locator('.wk');
  await w.getByText('4 applications: 1 interview, 2 not a fit, 1 no reply, 0 waiting').waitFor();
  await w.getByText(/Not counted: 1 has no résumé attached, 1 uses a résumé with no text yet/).waitFor();
  assert.equal(await w.locator('li').count(), 4);
  assert.match(await w.locator('li').first().innerText(), /^Built a Node\.js billing API[^]*Better than your average · sent 1 time · 1 interview$/);
  assert.equal(await w.getByText('Weaker so far').count(), 0, 'two rejections say nothing yet');
  if (shots) await page.screenshot({ path: path.join(shots, 'works.png') });
  await w.getByRole('combobox', { name: 'Kind of job' }).selectOption({ label: 'DevOps and platform (2)' });
  await w.getByText('2 applications: 0 interviews, 1 not a fit, 1 no reply, 0 waiting').waitFor();
  // The next résumé: the counts go along, employers' names do not.
  const asked: any[] = [];
  await context.route('https://api.anthropic.com/**', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
    const b = route.request().postDataJSON();
    if (!b.stream) return route.fulfill({ status: 500, body: '{}' });
    asked.push(JSON.parse(b.messages[0].content[0].text));
    return route.fulfill(claudeStreams({ ...JORDAN, conflicts: [], experience: [{ ...JORDAN.experience[0], bullets: [A.slice(2), C.slice(2)] }] }));
  });
  await page.locator('button.area', { hasText: 'Opportunities' }).click();
  await page.getByRole('button', { name: 'Customize résumé' }).first().click();
  const d = page.getByRole('dialog', { name: 'Customize résumé' });
  const paste = d.getByRole('textbox', { name: 'The job description' }), ready = d.getByText('Your résumé is ready.');
  await ready.or(paste).first().waitFor();
  if (await paste.isVisible()) { await paste.fill('Requirements\n- Node.js'); await d.getByRole('button', { name: 'Customize my résumé' }).click(); }
  await ready.waitFor({ timeout: 30_000 });
  assert.deepEqual(asked[0].track_record, [{ bullet: A.slice(2), record: 'better', interviews: 1, answered: 1 }]);
  await d.getByText('1 of its 2 bullets').waitFor();
  clean(problems);
  const phone = await app({ kv, width: 390, height: 844 });
  await phone.page.locator('.tabbar [data-area=applications]').click();
  await phone.page.getByRole('tab', { name: 'What works' }).click();
  await phone.page.locator('.wk li').first().waitFor();
  assert.ok(await phone.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fits a phone');
  if (shots) await phone.page.screenshot({ path: path.join(shots, 'works-phone.png') });
  clean(phone.problems);
});

journey('interview prep: from the résumé you sent, with every quote checked, kept and exported (#301)', async () => {
  const doc = { id: 'd1', name: 'General', kind: 'resume', type: 'text/plain', size: 0, text: JORDAN_TEXT, textFrom: 'typed', addedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' };
  const at = '2026-12-10T09:00:00Z';
  const tracker = { jobs: { m1: { key: 'm1', title: 'Platform Engineer', companyName: 'Globex Anywhere', company: 'globex', source: 'manual', appliedAt: at, events: [{ type: 'submitted', at }, { type: 'interview', at: '2026-12-14T09:00:00Z' }], outcome: 'interview', docs: { resume: 'd1' }, prepMs: 0 } } };
  const { page, context, problems } = await app({ kv: { ...RETURNING, tracker, documents: { d1: doc }, settings: { keyMode: 'device', apiKey: 'sk-ant-test-0000' } } });
  const asked: any[] = [];
  await context.route('https://api.anthropic.com/**', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    asked.push(route.request().postDataJSON());
    return route.fulfill(claudeSays({
      talking_points: [{ requirement: 'APIs at scale', say: 'I built the billing API.', resume_quote: 'Built a Node.js and PostgreSQL billing API' }, { requirement: 'Kubernetes', say: 'I ran clusters.', resume_quote: 'Ran 40 Kubernetes clusters' }],
      gap_probes: [{ question: 'Have you used Kubernetes?', answer: 'Not in production yet.' }], company_questions: [{ question: 'How do you work across time zones?', why: 'The posting says remote.' }], technical_focus: [{ topic: 'PostgreSQL indexes', why: 'The posting names them.' }],
    }));
  });
  await page.locator('button.area', { hasText: 'Applications' }).click();
  await page.getByRole('tab', { name: /Submitted/ }).click();
  await page.getByRole('button', { name: '✦ Interview prep' }).click();
  const d = page.getByRole('dialog', { name: 'Interview prep' });
  const post = d.getByRole('textbox', { name: 'The job description' });
  await post.fill('Requirements\n- PostgreSQL\n- Kubernetes');
  await post.press('Tab');
  await d.getByText(/About \$0\.\d\d\. Sends that résumé/).waitFor();
  await d.getByRole('button', { name: 'Prepare me' }).click();
  await d.getByRole('heading', { name: 'What to say' }).waitFor();
  assert.equal(await d.getByText('Not in your résumé word for word, so check it:').count(), 1, 'the made-up quote is marked');
  const sent = JSON.parse(asked[0].messages[0].content[0].text), facts = JSON.parse(asked[0].messages[0].content[1].text);
  assert.equal(sent.resume, JORDAN_TEXT);
  assert.deepEqual(facts.company_facts.stack, ['javascript']);
  if (shots) await page.screenshot({ path: path.join(shots, 'interview.png') });
  const [file] = await Promise.all([page.waitForEvent('download'), d.getByRole('button', { name: 'Download' }).click()]);
  assert.match(file.suggestedFilename(), /^Interview prep - Globex Anywhere Platform Engineer\.md$/);
  await d.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: '✦ Interview prep' }).click();
  await d.getByRole('heading', { name: 'What to review' }).waitFor();
  assert.equal(asked.length, 1, 'kept, not paid for twice');
  clean(problems);
});

journey('applications timeline: a line for each, with what came back in words (#267)', async () => {
  const job = (k: string, events: { type: string; at: string }[]) => ({ key: k, title: `Role ${k}`, companyName: `Co ${k}`, appliedAt: events[0].at, events, prepMs: 0 });
  const tracker = { jobs: { c: { ...job('c', [{ type: 'submitted', at: '2026-09-01T09:00:00Z' }, { type: 'rejected', at: '2026-09-02T09:00:00Z', why: 'region' } as { type: string; at: string }]), outcome: 'rejected' }, a: { ...job('a', [{ type: 'submitted', at: '2026-10-01T09:00:00Z' }, { type: 'interview', at: '2026-10-12T09:00:00Z' }, { type: 'rejected', at: '2026-10-20T09:00:00Z' }]), outcome: 'rejected' }, b: job('b', [{ type: 'submitted', at: '2026-12-01T09:00:00Z' }]) }, opens: [], browse: {}, applyFix: { at: '2026-01-01', keys: [], done: true, ordered: true } };
  const { page, problems } = await app({ kv: { ...RETURNING, tracker } });
  await page.locator('button.area', { hasText: 'Applications' }).click();
  await page.getByRole('tab', { name: 'Timeline' }).click();
  const tl = page.locator('.tl');
  await tl.getByText(/^3 applications, 1 still open/).waitFor();
  assert.deepEqual(await tl.locator('.tlrows li strong').allInnerTexts(), ['Co b', 'Co a', 'Co c']);
  // What came back is on each line, with its reason; the legend does not name one of the reasons for all (#426).
  assert.deepEqual(await tl.locator('.tlo').allInnerTexts(), ['Not a fit', 'Region not allowed']);
  assert.match(await tl.locator('.tlk').innerText(), /Turned down/);
  assert.doesNotMatch(await tl.locator('.tlk').innerText(), /Not a fit/);
  if (shots) await page.screenshot({ path: path.join(shots, 'timeline.png') });
  assert.match(await tl.locator('.tlrows li').nth(1).getAttribute('title') as string, /Applied Oct 01, Interview Oct 12, Not a fit Oct 20, 19 days in all/);
  clean(problems);
});

// A real PDF, as this app writes them.
const pdfOf = (bullet: string) => Buffer.from(resumePdf({ name: 'Jo Doe', headline: 'Engineer', contact: ['jo@example.test'], summary: '', skills: [{ group: 'Tools', items: ['React', 'Postgres'] }], education: [], other: [],
  experience: [{ role: 'Engineer', company: 'Umbrella Health', location: 'Remote', dates: '2021 - 2024', bullets: [bullet, 'Led the move of the billing system to Postgres with no downtime'] }] }));

journey('a résumé uploaded on an application is that application’s, a PDF is read without a key, and one stored before is read too (#294, #295, #306)', async () => {
  const at = (d: string) => `2026-12-${d}T12:00:00Z`;
  const rec = (key: string, title: string, co: string, d: string) => ({ key, title, companyName: co, appliedAt: at(d), prepMs: 0, events: [{ type: 'submitted', at: at(d) }] });
  const jobs = { a: { ...rec('a', 'Oldest role', 'Zeta', '01'), docs: { resume: 'old' } }, b: rec('b', 'Middle role', 'Beta', '05'), c: rec('c', 'Newest role', 'Alfa', '09') };
  const old = { id: 'old', name: 'before.pdf', kind: 'resume', type: 'application/pdf', size: 900, text: '', textFrom: null, addedAt: at('01'), updatedAt: at('01') };
  const { page, problems } = await app({ kv: { ...RETURNING, documents: { old }, 'docfile:old': { type: 'application/pdf', data: pdfOf('Built the claims dashboard used by forty hospitals').toString('base64') },
    tracker: { jobs, opens: [], browse: {}, applyFix: { at: '2026-01-01', keys: [], done: true, ordered: true } } } });
  await page.locator('button.area', { hasText: 'Applications' }).click();
  await page.getByRole('tab', { name: 'Submitted 3' }).click();
  const order = () => page.locator('.arow-app .at').evaluateAll((l) => l.map((x) => x.textContent!.split(' ')[0]).join());
  assert.equal(await order(), 'Newest,Middle,Oldest');
  await page.getByRole('combobox', { name: 'Sort applications' }).selectOption('old');
  await until(async () => (await order()) === 'Oldest,Middle,Newest', 'oldest first');
  await page.getByRole('combobox', { name: 'Sort applications' }).selectOption('company');
  await until(async () => (await order()) === 'Newest,Middle,Oldest', 'by company');
  const row = page.locator('.arow-app', { hasText: 'Newest role' }), file = { name: 'for-alfa.pdf', mimeType: 'application/pdf', buffer: pdfOf('Built the claims dashboard used by forty hospitals') };
  await row.getByLabel('Upload the résumé for Newest role').setInputFiles(file);
  await row.getByRole('button', { name: '📄 for-alfa.pdf' }).waitFor();
  assert.equal(await page.locator('dialog[open]').count(), 0, 'nothing else to do');
  // The same file on another application is the same document.
  await page.locator('.arow-app', { hasText: 'Middle role' }).getByLabel('Upload the résumé for Middle role').setInputFiles(file);
  await page.locator('.arow-app', { hasText: 'Middle role' }).getByRole('button', { name: '📄 for-alfa.pdf' }).waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'apps-upload.png') });
  await page.getByRole('tab', { name: 'What works' }).click();
  await page.getByText(/Built the claims dashboard/).first().waitFor();
  assert.equal(await page.getByText('Nothing to count yet').count(), 0);
  await page.getByRole('button', { name: '📄 Résumés & letters', exact: true }).first().click();
  const docs = page.getByRole('dialog', { name: 'Résumés and cover letters' });
  assert.equal(await docs.locator('.doc').count(), 2);
  await until(async () => (await docs.getByText('no text yet').count()) === 0, 'both read');
  clean(problems);
});

journey('an application at an employer Borderless does not have: a visitor keeps its links here, the owner adds it for everyone; and a no that says why (#407, #408)', async () => {
  const fill = async (page: Page, company: string, title: string) => {
    await page.getByRole('button', { name: '+ Add an application' }).click();
    const d = page.getByRole('dialog', { name: 'Add an application' });
    await d.getByLabel('Company', { exact: true }).fill(company);
    await d.getByLabel('Job title').fill(title);
    await d.getByLabel('What came back').selectOption({ label: 'Region not allowed' });
    await d.getByRole('button', { name: 'Add', exact: true }).click();
  };
  for (const size of [{}, { width: 390, height: 844 }]) {
    const { page, problems } = await app({ ...size, kv: RETURNING });
    const posts: string[] = [];
    page.on('request', (r) => { if (r.method() !== 'GET') posts.push(r.url()); });
    await page.locator(size.width ? '.tabbar button' : 'button.area', { hasText: 'Applications' }).click();
    await fill(page, 'Umbrella Health', 'Staff Engineer');
    const d = page.getByRole('dialog', { name: 'Add a company' });
    await d.getByRole('button', { name: 'Add it' }).click();
    await d.getByLabel('Website').fill('not a site');
    await d.getByRole('button', { name: 'Save' }).click();
    await d.getByRole('alert').getByText(/should look like https/).waitFor();
    await d.getByLabel('Website').fill('umbrella.example');
    await d.getByLabel(/^Careers page/).fill('https://umbrella.example/jobs');
    if (shots) await page.screenshot({ path: path.join(shots, `add-company${size.width ? '-phone' : ''}.png`) });
    await d.getByRole('button', { name: 'Save' }).click();
    const link = new URL((await d.getByRole('link', { name: /Ask for it on GitHub/ }).getAttribute('href'))!);
    assert.equal(link.pathname, `/${REPO}/issues/new`);
    assert.match(link.searchParams.get('body')!, /Umbrella Health[\s\S]*umbrella\.example\/[\s\S]*umbrella\.example\/jobs/);
    assert.doesNotMatch(link.search, /Staff|Engineer|Region/, 'nothing about the application');
    await d.getByRole('button', { name: 'Done' }).click();
    const row = page.locator('.apps-list li', { hasText: 'Staff Engineer' });
    assert.equal(await row.getByRole('link', { name: 'Careers page ↗' }).getAttribute('href'), 'https://umbrella.example/jobs');
    assert.match(await row.innerText(), /Region not allowed/);
    // A second one there is not asked about again.
    await fill(page, 'umbrella health', 'Editor');
    await page.locator('.apps-list li', { hasText: 'Editor' }).getByRole('link', { name: 'Careers page ↗' }).waitFor();
    assert.equal(await d.isVisible(), false);
    assert.deepEqual(posts, [], 'a visitor sends nothing');
    clean(problems);
  }
  const { page, context } = await app({ kv: RETURNING, cookie: await fx.ownerCookie() });
  await signedIn(page);
  const sent: unknown[] = [];
  await context.route('**/api/admin/companies', (r) => { sent.push(r.request().postDataJSON()); return r.fulfill({ status: 201, json: { id: 'northwind', checking: true } }); });
  await page.locator('button.area', { hasText: 'Applications' }).click();
  await fill(page, 'Umbrella Health', 'Staff Engineer');
  const d = page.getByRole('dialog', { name: 'Add a company' });
  await d.getByRole('button', { name: 'Add it' }).click();
  await d.getByLabel('Website').fill('umbrella.example');
  await d.getByRole('button', { name: 'Add to Borderless' }).click();
  await d.getByText('Umbrella Health is on Borderless.').waitFor();
  assert.deepEqual(sent, [{ name: 'Umbrella Health', website: 'https://umbrella.example/', careers_url: '' }]);
  await d.getByRole('button', { name: 'Done' }).click();
  await page.locator('.apps-list li', { hasText: 'Staff Engineer' }).getByRole('button', { name: 'Umbrella Health' }).waitFor();
});

journey('application insights: rejections alone say something, each line says what it is, a file brings in the old ones, and an experiment waits for enough answers (#416)', async () => {
  const text = 'Requirements\n5+ years with Node.js and PostgreSQL.\nProduction experience with Kubernetes.\nYou must be authorized to work in the United States.';
  const day = (n: number) => new Date(Date.UTC(2026, 10, 1 + n, 12)).toISOString();
  const jobs = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`mine:${i}`, { key: `mine:${i}`, source: 'you', title: 'Backend Engineer', companyName: `Co ${i}`, appliedAt: day(i), outcome: 'rejected', outcomeAt: day(i + 1), prepMs: 0,
    events: [{ type: 'submitted', at: day(i) }, { type: 'rejected', at: day(i + 1), ...(i > 5 ? { why: 'region' } : {}) }] }]));
  const snapshots = Object.fromEntries(Object.keys(jobs).slice(0, 6).map((k) => [k, { at: day(0), text, from: 'you' }]));
  const { page, context, problems } = await app({ kv: { ...RETURNING, tracker: { jobs, opens: [], browse: {}, applyFix: { at: '2026-01-01', keys: [], done: true, ordered: true } }, snapshots, settings: { keyMode: 'device', apiKey: 'sk-ant-test-0000' } } });
  const sent: string[] = [], asked: any[] = [];
  page.on('request', (r) => { if (r.method() !== 'GET' && !/anthropic\.com/.test(r.url())) sent.push(r.url()); });
  await context.route('https://api.anthropic.com/**', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    asked.push(route.request().postDataJSON());
    return route.fulfill(claudeSays({ ideas: [{ kind: 'gap', text: 'The quick rejections may follow a location rule.', based_on: [2, 99], test: 'Send the next five only to roles open to your region.' }, { kind: 'gap', text: 'Made up.', based_on: [999], test: '' }] }));
  });
  await page.locator('button.area', { hasText: 'Applications' }).click();
  await page.getByRole('tab', { name: 'Insights' }).click();
  const ins = page.locator('.ins');
  await ins.getByRole('heading', { name: 'Application insights' }).waitFor();
  // The funnel: eight sent, eight turned down, two of them for the region and left out of the rate.
  assert.match(await ins.locator('.ins-funnel').first().innerText(), /Sent\s+8[\s\S]*Turned down\s+8\s+2 for your region[\s\S]*Interviews\s+0\s+0% of the 6 with an answer/);
  assert.match(await ins.locator('.ins-stop').innerText(), /Right at the start: most rejections come within 2 days/);
  // What an employer said comes first and is marked so; a skill gap is only possible, with what it rests on.
  const recs = ins.locator('.ins-rec');
  assert.match(await recs.first().innerText(), /^Employer said\s+2 employers told you: region not allowed\./);
  const k8s = ins.locator('.ins-rec', { hasText: 'often ask for Kubernetes' });
  assert.match(await k8s.innerText(), /^Possible[\s\S]*6 of the 6 postings read behind applications that went nowhere ask for Kubernetes[\s\S]*Low · 6 applications behind it[\s\S]*does not show that it was the reason/);
  assert.match(await ins.locator('.ins-sec.gaps').innerText(), /Read in 6 of your 8 postings/);
  assert.match(await ins.locator('.ins-sec.missing').innerText(), /2 of 8 applications have no posting text/);
  if (shots) await page.screenshot({ path: path.join(shots, 'insights.png'), fullPage: true });
  // With your AI key, and only when you ask: the page's statements go out, never an employer's name or a posting, and what comes back is a guess.
  assert.equal(asked.length, 0, 'nothing is sent before you ask');
  const aiPart = ins.locator('.ins-sec.ai');
  assert.match(await aiPart.innerText(), /statements of this page to Anthropic: counts and patterns, no employer’s name, no posting, none of your files/);
  await aiPart.getByRole('button', { name: '✦ Ask the AI what it makes of this' }).click();
  const idea = aiPart.locator('.ins-rec.idea');
  await idea.getByText('The quick rejections may follow a location rule.').waitFor();
  assert.match(await idea.innerText(), /^AI guess[\s\S]*May be holding you back[\s\S]*Send the next five only to roles open to your region\.[\s\S]*Right at the start: most rejections come within 2 days/);
  assert.equal(await idea.count(), 1, 'a guess that rests on nothing of the page is dropped');
  assert.equal(asked.length, 1);
  assert.doesNotMatch(JSON.stringify(asked[0]), /Co \d|Backend Engineer|authorized to work in the United States/);
  // Saying that you have it changes the advice: it is yours, and your résumé does not say so.
  await k8s.getByRole('button', { name: 'I have used Kubernetes' }).click();
  await ins.locator('.ins-rec', { hasText: 'You have Kubernetes, and your main résumés do not say so.' }).waitFor();

  // An experiment says nothing until both sides have enough answers.
  await ins.getByRole('button', { name: '+ Start an experiment' }).click();
  await ins.getByLabel('What you are trying').fill('A résumé made for each role');
  await ins.getByLabel('From which day').fill('2026-11-06');
  await ins.getByRole('button', { name: 'Start', exact: true }).click();
  const exp = ins.locator('.ins-exp', { hasText: 'A résumé made for each role' });
  assert.match(await exp.innerText(), /Before\s+5\s+5\s+0\s+5\s+0\s+Since\s+3\s+1\s+0\s+3\s+0[\s\S]*Too early to compare: it needs 7 more answered since the change and 3 more answered from before it/);

  // A file of earlier applications: shown first, with what could not be read, then saved as the same records.
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bl-csv-')), 'applications.csv');
  fs.writeFileSync(file, ['Company,Position,Date Applied,Status,Job Description,Salary', 'Umbrella Health,Staff Engineer,2026-10-02,Phone screen,"Requirements\nTerraform",100k', 'Co 0,Backend Engineer,2026-11-01,Rejected,,', 'Initech,Developer,whenever,Hmm,,'].join('\n'));
  await page.getByRole('button', { name: 'Import a file' }).click();
  const d = page.getByRole('dialog', { name: 'Import applications' });
  await d.getByLabel('The CSV file').setInputFiles(file);
  await d.getByText('2 applications to add.').waitFor();
  assert.match(await d.innerText(), /1 already here: left as they are\.[\s\S]*Not used: Salary\.[\s\S]*Line 4, Initech: The day applied “whenever” could not be read: kept as not known\. The status “Hmm” was not understood: kept as waiting\./);
  // Each status is shown with how it is read, and yours to correct (#464).
  const hmm = () => d.getByLabel(/“Hmm” 1 row/);
  assert.equal(await d.getByLabel(/“Phone screen”/).inputValue(), 'interview');
  await hmm().selectOption('offer');
  await d.locator('tr', { hasText: 'Initech' }).getByText('Offer').waitFor();
  assert.doesNotMatch(await d.innerText(), /was not understood/);
  await hmm().selectOption('');
  await d.getByRole('button', { name: 'Add 2 applications' }).click();
  await page.locator('.apps-list li', { hasText: 'Staff Engineer' }).getByText('Interview').first().waitFor();
  assert.match(await page.locator('.apps-list li', { hasText: 'Initech' }).innerText(), /Applied, date unknown · Waiting/);
  await page.getByRole('tab', { name: 'Insights' }).click();
  await until(async () => /Sent\s+10[\s\S]*Interviews\s+1/.test(await ins.locator('.ins-funnel').first().innerText()), 'the imported ones counted');
  await until(async () => /Read in 7 of your 10 postings/.test(await ins.locator('.ins-sec.gaps').innerText()), 'the posting text of the file kept');
  assert.deepEqual(sent, [], 'nothing about your applications is sent anywhere');
  clean(problems);
});

journey('application insights with nothing or little to go on says so, on a phone too (#416)', async () => {
  const { page, problems } = await app({ kv: RETURNING, width: 390, height: 800 });
  await page.getByRole('button', { name: 'Applications' }).first().click();
  await page.getByRole('tab', { name: 'Insights' }).click();
  const ins = page.locator('.ins');
  await ins.getByText('No applications yet.').waitFor();
  await ins.getByRole('button', { name: '+ Add an application' }).click();
  const d = page.getByRole('dialog', { name: 'Add an application' });
  await d.getByLabel('Company', { exact: true }).fill('Umbrella Health');
  await d.getByLabel('Job title').fill('Staff Engineer');
  await d.getByLabel('What came back').selectOption('rejected');
  await d.getByText('More about it (optional)').click();
  await d.getByLabel('What the employer said').fill('They hired internally.');
  await d.getByLabel('The posting’s text').fill('Requirements\nKubernetes in production.');
  await d.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('dialog', { name: 'Add a company' }).getByRole('button', { name: 'Not now' }).click();
  await page.getByRole('tab', { name: 'Insights' }).click();
  await ins.getByText('Too little to go on yet.').first().waitFor();
  assert.match(await ins.locator('.ins-sec.recs').innerText(), /1 application so far\. Recommendations start at 5/);
  assert.match(await ins.locator('.ins-stop').innerText(), /Too few applications to say where they stop/);
  await until(async () => /Employer said\s+Umbrella Health: They hired internally\./.test(await ins.locator('.ins-sec.no').innerText()), 'what the employer said, marked as theirs');
  await until(async () => /Kubernetes\s+1 of 1\s+1 of 1/.test(await ins.locator('.ins-sec.gaps').innerText()), 'the pasted posting read');
  assert.equal(await ins.locator('.ins-rec').count(), 0);
  assert.match(await ins.locator('.ins-sec.ai').innerText(), /The AI is only asked once there are 5 applications/);
  if (shots) await page.screenshot({ path: path.join(shots, 'insights-phone.png'), fullPage: true });
  clean(problems);
});

journey('a saved role whose board nobody reads any more says so, in Applications, its posting, Quick apply and where you stand (#487)', async () => {
  // The employer moved to another board (sync.ts): the old one is not read, and its roles can close no more.
  const move = async (active: boolean) => { await fx.db.query(`UPDATE boards SET active = $1 WHERE token = 'dogwoodworks'`, [active]); await fx.db.query(`UPDATE companies SET updated_at = clock_timestamp() WHERE id = 'dogwoodworks'`); };
  const ids = async (token: string) => Number((await fx.db.query<{ id: string }>('SELECT p.id FROM postings p JOIN boards b ON b.id = p.board_id WHERE b.token = $1 AND p.closed_on IS NULL ORDER BY p.id LIMIT 1', [token])).rows[0].id);
  const old = await ids('dogwoodworks'), open = await ids('northwind');
  await move(false);
  try {
    await until(async () => ((await (await fetch(`${fx.base}/api/postings/untracked`)).json()) as { roles: [number, string][] }).roles.some(([id]) => id === old), 'the server has seen the change');
    const role = (id: number, title: string, co: string) => ({ key: String(id), id, title, company: co, companyName: co, savedAt: '2026-12-15T10:00:00Z', prepMs: 0 });
    const { page, problems } = await app({ kv: { ...RETURNING, tracker: { jobs: { [old]: role(old, 'Moved Engineer', 'dogwoodworks'), [open]: role(open, 'Open Engineer', 'northwind') }, opens: ['17', '15', '12'].map((d) => ({ key: String(old), at: `2026-12-${d}T09:00:00Z`, kind: 'read' })), browse: {} } } });
    const asked: string[] = [];
    let last = Date.now();
    page.on('request', () => { last = Date.now(); });
    const quiet = () => until(async () => Date.now() - last > 1000, 'no request for a second');
    const bar = page.locator('.focus-banner.hint'), d = page.locator('dialog.choose');
    await bar.getByRole('button', { name: 'See where you stand' }).click();
    await d.getByText('No longer tracked: last seen on its job board Dec 16').waitFor();
    await d.getByRole('button', { name: 'Close' }).click();
    await quiet();
    page.on('request', (r) => asked.push(`${decodeURIComponent(r.url())} ${r.postData() ?? ''}`));
    await page.locator('button.area', { hasText: 'Applications' }).click();
    const row = (title: string) => page.locator('section.main .arow-app', { hasText: title });
    await row('Moved Engineer').getByText('No longer tracked: last seen on its job board Dec 16').waitFor();
    assert.doesNotMatch(await row('Open Engineer').innerText(), /No longer tracked|Closed/);
    await page.locator('section.main').getByRole('tab', { name: /^Preparing/ }).click();
    await page.locator('section.main').getByRole('tab', { name: /^Saved/ }).click();
    await quiet();
    assert.equal(asked.filter((u) => u.includes('/api/postings/untracked')).length, 1, 'the whole list, once');
    assert.deepEqual(asked.filter((u) => new RegExp(`\\b(${old}|${open})\\b`).test(u.replace(fx.base, ''))), [], 'the server is not told which roles were saved');
    await row('Moved Engineer').getByRole('button', { name: 'Read', exact: true }).click();
    await page.locator('dialog.posting .warn', { hasText: 'No longer tracked' }).waitFor();
    await page.locator('dialog.posting').getByRole('button', { name: 'Close' }).click();
    await row('Moved Engineer').getByRole('button', { name: '⚡ Quick apply' }).click();
    await page.getByRole('dialog', { name: 'Quick apply' }).getByText('No longer tracked: last seen on its job board Dec 16').first().waitFor();
    clean(problems);
  } finally { await move(true); }
});

journey('a CSV file from a German Excel: a day that reads two ways is asked about, a second time adds nothing, and a wrong file says why (#548)', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  const sent: string[] = [];
  page.on('request', (r) => { if (r.method() !== 'GET') sent.push(r.url()); });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-csv-')), put = (name: string, text: string) => { const f = path.join(dir, name); fs.writeFileSync(f, Buffer.from(text, 'latin1')); return f; };
  const d = page.getByRole('dialog', { name: 'Import applications' }), choose = (f: string) => d.getByLabel('The CSV file').setInputFiles(f);
  await page.locator('button.area', { hasText: 'Applications' }).click();
  await page.getByRole('button', { name: 'Import a file' }).click();
  // Semicolons, letters of old Windows, a comma inside a name, and a row without a job title.
  const file = put('bewerbungen.csv', ['Company;Job title;Date applied;Status;Location', 'Nestl\u00e9;"Designer, UX";3/4/2026;Interviewed;Z\u00fcrich', 'Initech;;5/4/2026;;', 'M\u00fcller & Co;Writer;13/4/2026;Rejected;'].join('\r\n'));
  await choose(file);
  await d.getByText('2 applications to add.').waitFor();
  assert.match(await d.innerText(), /1 row left out\.[\s\S]*Line 3: No job title: left out\./);
  const row = d.locator('.ins-table tbody tr', { hasText: 'Nestlé' });
  assert.match(await row.innerText(), /Designer, UX\s+2026-03-04/);
  await d.getByLabel('3 April (day first)').check();
  await row.getByText('2026-04-03').waitFor();
  // How a status is read is changed by keyboard too, which stays where it was.
  const said = d.getByLabel(/“Interviewed”/);
  await said.selectOption('offer');
  await row.getByText('Offer').waitFor();
  assert.ok(await said.evaluate((e) => e === document.activeElement));
  assert.equal(Object.keys((await kvOf(page, 'tracker')).jobs ?? {}).length, 0, 'nothing is saved before you say so');
  await d.getByRole('button', { name: 'Add 2 applications' }).click();
  await d.waitFor({ state: 'hidden' });
  await page.locator('.apps-list li', { hasText: 'Designer, UX' }).getByText('Offer').first().waitFor();

  // They are there after a reload, and the same file adds nothing.
  await page.reload();
  await page.locator('button.area', { hasText: 'Applications' }).click();
  await page.getByRole('tab', { name: 'Submitted 2' }).click();
  await page.locator('.apps-list li', { hasText: 'Müller & Co' }).waitFor();
  await page.getByRole('button', { name: 'Import a file' }).click();
  await choose(file);
  await d.getByLabel('3 April (day first)').check();
  await d.getByText('0 applications to add.').waitFor();
  assert.match(await d.innerText(), /2 already here: left as they are\./);
  assert.ok(await d.getByRole('button', { name: 'Nothing new to add' }).isDisabled());
  await d.getByRole('button', { name: 'Choose another file' }).click();
  await choose(put('people.csv', 'Name,Age\nAnn,40'));
  await d.getByRole('alert').getByText('The file needs a column for the company and one for the job title. Found: Name, Age.').waitFor();
  await d.getByRole('button', { name: 'Choose another file' }).click();
  await choose(file);
  await d.getByLabel('3 April (day first)').waitFor();
  assert.deepEqual(sent, [], 'the file goes nowhere');
  clean(problems);
});
