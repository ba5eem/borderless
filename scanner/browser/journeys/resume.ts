// Résumés and letters: beside a posting, customized with an AI, edited by hand, read again; and the Career
// page.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { RETURNING } from '../harness.ts';
import { app, clean, shots, journey, until, pick, aside, accessible, GENERAL, JORDAN, JORDAN_TEXT, trackerOf, kvOf, cors, claudeSays, claudeStreams } from '../journey.ts';
import { resumeDocx, resumeText } from '../../../web/resume-file.ts';
import { textOf } from '../../../web/documents.ts';
import { wordFile } from '../../test/word-file.ts';
import type { Page } from '../harness.ts';

journey('résumé beside the posting: add a file, compare, save a version for the role (#264, #267)', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await page.locator('button.area', { hasText: 'Applications' }).click();
  await page.getByRole('button', { name: '📄 Résumés & letters' }).click();
  const docs = page.getByRole('dialog', { name: 'Résumés and cover letters' });
  await docs.locator('#doc-file').setInputFiles({ name: 'my-cv.txt', mimeType: 'text/plain', buffer: Buffer.from('Jo Doe\njo@example.test\n\nExperience\nReact work, 2024\n') });
  await docs.getByText('Added 1 file.').waitFor();
  await docs.getByRole('button', { name: 'Close' }).click();
  await page.locator('button.area', { hasText: 'Discover' }).click();
  await page.route('**/api/postings/*', async (route) => {
    if (!/postings\/\d+$/.test(route.request().url())) return route.fallback();
    const r = await route.fetch(), d = await r.json();
    await route.fulfill({ response: r, json: { ...d, description: 'You know React and PostgreSQL.\nYou write clearly.' } });
  });
  await pick(page, 'Globex Anywhere');
  await aside(page).locator('.job').first().getByRole('button', { name: 'Read', exact: true }).click();
  await page.getByRole('button', { name: '✎ Work on it with your résumé' }).click();
  const w = page.getByRole('dialog', { name: 'Work on an application' });
  const edit = w.getByRole('textbox', { name: 'Your résumé text' });
  await until(async () => /React work/.test(await edit.inputValue()), 'the résumé text');
  await w.getByText(/1 of 2 in your résumé/).waitFor();
  // Copy a part of the posting over, and the count follows.
  await w.locator('.ws-post').evaluate((el) => { const r = document.createRange(); r.setStart(el.firstChild!, 0); r.setEnd(el.firstChild!, 30); getSelection()!.removeAllRanges(); getSelection()!.addRange(r); });
  await w.getByRole('button', { name: 'Copy selection →' }).click();
  await w.getByText(/2 of 2 in your résumé/).waitFor();
  await w.getByRole('button', { name: 'Save for this role' }).click();
  await w.getByText(/^Saved as “Globex Anywhere · résumé”/).waitFor();
  await w.getByRole('button', { name: 'Close' }).click();
  await page.reload();
  await page.locator('button.area', { hasText: 'Applications' }).click();
  const apps = page.locator('section.main');
  await apps.getByRole('tab', { name: 'Saved 1' }).click();
  await apps.locator('.docp[data-kind=resume]').getByText(/Globex Anywhere · résumé/).waitFor(); // the version linked to the role
  clean(problems);
});

journey('résumé beside the posting: the version is linked as the résumé, also when you turn to the letter while it is saved (#546)', async () => {
  const doc = { id: 'd1', name: 'General', kind: 'resume', type: 'text/plain', size: 0, text: JORDAN_TEXT, textFrom: 'typed', addedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' };
  const { page, problems } = await app({ kv: { ...RETURNING, documents: { d1: doc } } });
  await pick(page, 'Globex Anywhere');
  await aside(page).locator('.job').first().getByRole('button', { name: 'Read', exact: true }).click();
  await page.getByRole('button', { name: '✎ Work on it with your résumé' }).click();
  const w = page.getByRole('dialog', { name: 'Work on an application' });
  await w.getByRole('textbox', { name: 'Your résumé text' }).waitFor();
  // Both in one go: the letter is open before the résumé is stored.
  await w.evaluate((el) => { const press = (t: string) => [...el.querySelectorAll('button')].find((b) => b.textContent === t)?.click(); press('Save for this role'); press('Cover letter'); });
  const linked = async () => Object.values((await kvOf(page, 'tracker')).jobs as Record<string, { docs?: object }>).flatMap((r) => (r.docs ? [Object.keys(r.docs).join()] : []));
  await until(async () => (await linked()).length > 0, 'the version linked to the role');
  assert.deepEqual(await linked(), ['resume']);
  clean(problems);
});

journey('Customize résumé: says what goes where first, then up to three scored rounds, as Word or PDF; nothing made up gets through (#288)', async () => {
  const doc = { id: 'd1', name: 'General', kind: 'resume', type: 'text/plain', size: 0, text: JORDAN_TEXT, textFrom: 'typed', addedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' };
  const { page, context, problems } = await app({ kv: { ...RETURNING, documents: { d1: doc,
    // One résumé for each job applied to: a text one, the same text again, a PDF not read yet, one turned off.
    d2: { ...doc, id: 'd2', name: 'Telnet Co', text: `${JORDAN_TEXT}\nMentored 3 engineers.`, addedAt: '2026-11-30T00:00:00Z' }, d3: { ...doc, id: 'd3', name: 'Copy', addedAt: '2026-11-29T00:00:00Z' },
    d4: { ...doc, id: 'd4', name: 'Acme.pdf', type: 'application/pdf', size: 9, text: '', textFrom: null, addedAt: '2026-11-28T00:00:00Z' }, d5: { ...doc, id: 'd5', name: 'Old one', text: 'Do not use me', off: true, addedAt: '2026-11-27T00:00:00Z' } },
    'docfile:d4': { type: 'application/pdf', data: 'JVBERi0xLjQ=' }, settings: { keyMode: 'device', apiKey: 'sk-ant-test-0000' } } });
  const asked: any[] = [], read: any[] = [], toServer: string[] = [];
  page.on('request', (r) => { if (r.method() !== 'GET' && !r.url().includes('api.anthropic.com')) toServer.push(r.postData() ?? ''); });
  await context.route('https://api.anthropic.com/**', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
    const b = route.request().postDataJSON();
    if (!b.stream) {
      read.push(b);
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: b.model, stop_reason: 'end_turn', content: [{ type: 'text', text: 'Jordan Sample\nUmbrella Health. Backend Engineer. Mar 2020 - Present' }], usage: { input_tokens: 900, output_tokens: 60 } }) });
    }
    asked.push(b);
    // The first draft claims a skill and an employer that are not in the résumé.
    const made = asked.length === 1 ? { ...JORDAN, skills: [...JORDAN.skills, { group: 'More', items: ['Kubernetes'] }], experience: [...JORDAN.experience, { role: 'Web Developer', company: 'Initech', location: '', dates: 'Jan 2016 - May 2017', bullets: ['Wrote code.'] }] } : JORDAN;
    return route.fulfill(claudeStreams(made));
  });
  await page.locator('button.area', { hasText: 'Opportunities' }).click();
  await page.getByRole('button', { name: 'Customize résumé' }).first().click();
  const d = page.getByRole('dialog', { name: 'Customize résumé' });
  const paste = d.getByRole('textbox', { name: 'The job description' });
  const ready = d.getByText('Your résumé is ready.');
  await paste.waitFor();
  await paste.fill('Requirements\n- 5+ years with Node.js and PostgreSQL\n- React\nNice to have\n- Kubernetes');
  // First which résumés go, to whom and about what it costs; nothing is sent until the button (#377).
  const sends = d.getByRole('group', { name: 'What is sent' });
  await sends.getByText(/^Sent to Anthropic with your own key: General, Telnet Co\. With the posting\./).waitFor();
  await sends.getByText(/to be read first: Acme\.pdf/).waitFor();
  await sends.getByText(/A rough estimate: \$0\.\d\d for one round, \$0\.\d\d if it takes all three/).waitFor();
  await d.getByRole('checkbox', { name: 'Telnet Co' }).click();
  await sends.getByText(/your own key: General, Copy\. |your own key: General\. /).waitFor();
  await d.getByRole('checkbox', { name: 'Telnet Co' }).click();
  await sends.getByText(/your own key: General, Telnet Co\. /).waitFor();
  await accessible(page, 'Customize résumé, before');
  if (shots) await page.screenshot({ path: path.join(shots, 'customize-before.png') });
  assert.deepEqual([asked.length, read.length], [0, 0], 'nothing sent yet');
  await d.getByRole('group', { name: 'Length' }).getByRole('button', { name: '1 page' }).click(); // #505
  await d.getByRole('button', { name: 'Customize my résumé' }).click();
  await ready.waitFor({ timeout: 30_000 });
  assert.match(asked[0].system[1].text, /at most 1 page,/);
  await d.getByText('1 page, within the 1 page you chose.').waitFor();
  assert.ok(asked.length >= 2 && asked.length <= 3, `${asked.length} rounds`);
  assert.equal(asked[0].model, 'claude-sonnet-5-5');
  const [sent, again] = asked[1].messages[0].content.map((x: { text: string }) => JSON.parse(x.text)), second = again;
  assert.deepEqual(sent.resumes.map((x: { name: string }) => x.name), ['General', 'Telnet Co', 'Acme.pdf'], 'all of them, the main one first, none twice, not the one turned off');
  assert.equal(read.length, 1, 'the PDF was read once');
  await d.getByText('Made from 3 different résumés of yours.').waitFor();
  await d.getByText(/Acme\.pdf says Mar 2020/).waitFor();
  await d.getByText('Using 4 of your 5 résumés').waitFor();
  assert.equal(typeof second.earlier.score, 'number', 'the scanner ran in its worker');
  assert.match(second.earlier.not_in_resume.join('|'), /Initech/);
  assert.match(second.earlier.not_in_resume.join('|'), /Kubernetes/);
  assert.match(await d.locator('.cz-n').textContent() as string, /^\d+$/);
  await d.getByText(/The words of your main résumé score \d+ for this posting/).waitFor();
  assert.doesNotMatch(await d.locator('.paper').textContent() as string, /Initech|Kubernetes/);
  assert.equal(await d.getByText('Check these before you send it.').count(), 0);
  if (shots) await page.screenshot({ path: path.join(shots, 'customize.png') });
  const [file] = await Promise.all([page.waitForEvent('download'), d.getByRole('button', { name: 'Download Word' }).click()]);
  assert.match(file.suggestedFilename(), /^Jordan Sample - .+\.docx$/);
  assert.equal(fs.readFileSync(await file.path()).subarray(0, 2).toString(), 'PK');
  const [pdf] = await Promise.all([page.waitForEvent('download'), d.getByRole('button', { name: 'Download PDF' }).click()]);
  assert.match(pdf.suggestedFilename(), /^Jordan Sample - .+\.pdf$/);
  assert.equal(fs.readFileSync(await pdf.path()).subarray(0, 5).toString(), '%PDF-');
  assert.match(fs.readFileSync(await pdf.path()).toString('latin1'), /\/URI \(mailto:jordan@samplemail\.org\)/, 'the address is a link (#505)');
  // Closed and opened again: the one made before, and nothing spent.
  const n = asked.length;
  await d.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Customize résumé' }).first().click();
  await ready.or(d.getByText(/^You made one for this role/)).first().waitFor();
  // Making another one asks again, and can be left.
  await d.getByRole('button', { name: 'Make a new one' }).click();
  await sends.waitFor();
  await d.getByRole('button', { name: 'Back to the one you made' }).click();
  await ready.waitFor();
  assert.equal(asked.length, n);
  assert.ok(!toServer.some((b) => /Jordan|sk-ant/.test(b)), 'the résumé and key stay away from Borderless');
  assert.equal(await page.getByRole('button', { name: /leve/ }).count(), 0);
  // What it cost is in ✦ Settings without a reload (#317).
  await page.keyboard.press('Escape');
  await page.locator('.runbar').getByRole('button', { name: /^✦/ }).click();
  assert.match(await page.locator('dialog[open] .spend').innerText(), /^\d{4}-\d\d\s+\$0\.\d*[1-9]/);
  clean(problems);
});

journey('a résumé as its page: what you confirm goes in, a missing year is added, and your own edits are scored and kept (#331 to #334)', async () => {
  const doc = { id: 'd1', name: 'General', kind: 'resume', type: 'text/plain', size: 0, text: `${JORDAN_TEXT}\nWeb bootcamp, Dev League, Honolulu, Jan 2016`, textFrom: 'typed', addedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' };
  const { page, context, problems } = await app({ kv: { ...RETURNING, documents: { d1: doc }, settings: { keyMode: 'device', apiKey: 'sk-ant-test-0000' } } });
  const asked: any[] = [];
  await context.route('https://api.anthropic.com/**', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    asked.push(route.request().postDataJSON());
    return route.fulfill(claudeStreams({ ...JORDAN, conflicts: [], summary: `${JORDAN.summary} Does not have hands-on experience with Kubernetes or Terraform.`, education: [...JORDAN.education, 'Web bootcamp, Dev League, University of Hawaiʻi'], missing: ['Kubernetes', 'Terraform'] }));
  });
  await page.locator('button.area', { hasText: 'Opportunities' }).click();
  await page.getByRole('button', { name: 'Customize résumé' }).first().click();
  const d = page.getByRole('dialog', { name: 'Customize résumé' }), paste = d.getByRole('textbox', { name: 'The job description' }), ready = d.getByText('Your résumé is ready.');
  await ready.or(paste).first().waitFor();
  if (await paste.isVisible()) { await paste.fill('Requirements\n- Node.js and PostgreSQL\n- Kubernetes\n- Terraform'); await d.getByRole('button', { name: 'Customize my résumé' }).click(); }
  await ready.waitFor({ timeout: 30_000 });
  const page1 = d.locator('.paper');
  assert.doesNotMatch(await page1.innerText(), /does not have|Kubernetes/i, 'no word about what is missing (#334)');
  // The year is in the general résumé: offered, added by one press.
  assert.equal(await d.getByRole('textbox', { name: /^Year of Web bootcamp/ }).inputValue(), '2016');
  await d.getByRole('button', { name: 'Add the year' }).click();
  await until(async () => /Hawaiʻi, 2016/.test(await page1.innerText()), 'the year on the page');
  assert.equal(await d.getByText('No year given').count(), 0);
  // One yes with where, one no.
  await d.getByRole('group', { name: 'Terraform' }).getByRole('button', { name: 'No' }).click();
  await d.getByRole('group', { name: 'Kubernetes' }).getByRole('button', { name: 'Yes' }).click();
  await d.getByRole('textbox', { name: /^Where you did it, and what: Kubernetes/ }).fill('At Umbrella Health I ran the billing API on Kubernetes.');
  const n = asked.length;
  if (shots) await page.screenshot({ path: path.join(shots, 'customize-ask.png') });
  await d.getByRole('button', { name: 'Make it again with these' }).click();
  await d.getByRole('group', { name: 'What is sent' }).getByText(/what you confirmed in your career profile/).waitFor();
  assert.equal(asked.length, n, 'nothing sent before the button');
  await d.getByRole('button', { name: 'Customize my résumé' }).click();
  await until(() => asked.length > n, 'another round');
  await ready.waitFor({ timeout: 30_000 });
  const sent = JSON.parse(asked[n].messages[0].content[0].text).resumes.at(-1);
  assert.match(sent.name, /^Confirmed by them/); assert.match(sent.text, /Kubernetes: At Umbrella Health I ran/); assert.match(sent.text, /Hawaiʻi, 2016/); assert.doesNotMatch(sent.text, /Terraform/);
  await d.getByText('Made from General and what you confirmed here.').waitFor();
  assert.equal(await d.getByRole('group', { name: 'Terraform' }).getByRole('button', { name: 'No' }).getAttribute('aria-pressed'), 'true', 'not asked twice');
  // By hand: change a line, add one with Enter, save. Nothing is sent, the score is made again.
  await d.getByRole('button', { name: 'Edit by hand' }).click();
  await d.getByRole('textbox', { name: 'Headline' }).fill('Senior Backend Engineer');
  const bullet = d.getByRole('textbox', { name: 'What you did' }).first();
  await bullet.focus(); await page.keyboard.press('End'); await page.keyboard.press('Enter'); await page.keyboard.type('Ran it on Kubernetes.');
  const spent = asked.length;
  await d.getByRole('button', { name: 'Save changes' }).click();
  await until(async () => /Senior Backend Engineer/.test(await page1.innerText()) && /Ran it on Kubernetes\./.test(await page1.innerText()), 'the changes on the page');
  await until(async () => /^\d+$/.test(await d.locator('.cz-n').innerText()), 'a new score');
  assert.equal(asked.length, spent);
  const [pdf] = await Promise.all([page.waitForEvent('download'), d.getByRole('button', { name: 'Download PDF' }).click()]);
  assert.match(fs.readFileSync(await pdf.path()).toString('latin1'), /Senior Backend Engineer[\s\S]*Hawai\\221i, 2016/, 'the ʻ of Hawaiʻi is no reason to refuse a PDF (#331)');
  await accessible(page, 'Customize résumé, made');
  // One that came out longer than you chose is counted again when you change it by hand (#527).
  await page.evaluate(async () => {
    const store = await import('/store.js' as string), docs = await store.get('kv', 'documents');
    for (const x of Object.values(docs) as { forJob?: unknown; pages?: number; took?: number; tight?: number }[]) if (x.forJob) Object.assign(x, { pages: 1, took: 3, tight: 2 });
    await store.put('kv', 'documents', docs);
  });
  await page.reload();
  await page.getByRole('button', { name: 'Customize résumé' }).first().click();
  await d.getByText('It takes 3 pages, not the 1 you chose.').waitFor();
  await d.getByRole('button', { name: 'Edit by hand' }).click();
  await d.getByRole('textbox', { name: 'Headline' }).fill('Backend Engineer');
  await d.getByRole('button', { name: 'Save changes' }).click();
  await d.getByText('1 page, within the 1 page you chose.').waitFor();
  const kept = Object.values(await kvOf(page, 'documents') as Record<string, { forJob?: unknown; took?: number; tight?: number }>).find((x) => x.forJob)!;
  assert.deepEqual([kept.took, kept.tight], [1, 0], 'and the files are set as it needs now');
  clean(problems);
});

journey('a cover letter: in your way of writing, changed by hand, saved with the role; or a blank one without a key (#335)', async () => {
  const doc = { id: 'd1', name: 'General', kind: 'resume', type: 'text/plain', size: 0, text: JORDAN_TEXT, textFrom: 'typed', addedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' };
  const docs = { d1: doc, c1: { ...doc, id: 'c1', name: 'Letter to Initech', kind: 'cover', text: 'Dear Initech team,\n\nI keep billing systems boring.\n\nBest,\nJordan' } };
  const { page, context, problems } = await app({ kv: { ...RETURNING, documents: docs, settings: { keyMode: 'device', apiKey: 'sk-ant-test-0000' }, tracker: { jobs: { 'mine:1': { key: 'mine:1', source: 'you', title: 'Platform Engineer', companyName: 'Globex', appliedAt: '2026-12-15T12:00:00Z', prepMs: 0 } }, opens: [], browse: {} } } });
  const asked: any[] = [];
  await context.route('https://api.anthropic.com/**', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    asked.push(route.request().postDataJSON());
    return route.fulfill(claudeSays({ name: 'Jordan Sample', contact: ['jordan@samplemail.org'], to: ['Globex'], greeting: 'Dear Globex team,', body: ['I keep a billing API running that handles 2 million invoices a month.', 'I cut costs by 70%. I do not have experience with Kubernetes.'], closing: 'Best,' }));
  });
  await page.locator('button.area', { hasText: 'Applications' }).click();
  await page.getByRole('tab', { name: /^Submitted/ }).click();
  await page.getByRole('button', { name: 'Cover letter', exact: false }).first().click();
  const d = page.getByRole('dialog', { name: 'Cover letter' });
  await d.getByRole('textbox', { name: 'The job description' }).fill('We run Kubernetes. Requirements: Node.js.');
  await d.getByLabel(/Anything it should say/).focus();
  await d.getByText('Learns how you write from your earlier letter').waitFor();
  await d.getByRole('button', { name: 'Write my letter' }).click();
  await d.getByText('Your letter is ready.').waitFor();
  const sent = JSON.parse(asked[0].messages[0].content);
  assert.deepEqual([sent.resumes[0].name, sent.letters[0].name, sent.company], ['General', 'Letter to Initech', 'Globex']);
  const p = d.locator('.paper');
  assert.match(await p.innerText(), /Dear Globex team,/); assert.doesNotMatch(await p.innerText(), /do not have experience/);
  await d.getByText(/Your files and answers do not say: the number 70/).waitFor();
  await d.getByText(/Left out of it: “I do not have experience with Kubernetes\.”/).waitFor();
  await d.getByRole('button', { name: 'Edit by hand' }).click();
  await d.getByRole('textbox', { name: 'Paragraph' }).nth(1).fill('I would like to talk.');
  if (shots) await page.screenshot({ path: path.join(shots, 'cover.png') });
  await d.getByRole('button', { name: 'Save changes' }).click();
  await until(async () => /I would like to talk\./.test(await p.innerText()), 'the change on the page');
  assert.equal(asked.length, 1, 'no AI in an edit');
  const [pdf] = await Promise.all([page.waitForEvent('download'), d.getByRole('button', { name: 'Download PDF' }).click()]);
  assert.match(pdf.suggestedFilename(), /^Jordan Sample - Platform Engineer - Globex - Cover letter\.pdf$/);
  assert.match(fs.readFileSync(await pdf.path()).toString('latin1'), /I would like to talk\./);
  await accessible(page, 'Cover letter, made');
  await d.getByRole('button', { name: 'Close' }).click();
  await page.locator('.docp[data-kind=cover]').getByText(/Jordan Sample - Platform Engineer/).waitFor();
  clean(problems);
  // No key: a page to fill in, with your name on it.
  const b = await app({ kv: { ...RETURNING, documents: docs, tracker: { jobs: { 'mine:1': { key: 'mine:1', source: 'you', title: 'Platform Engineer', companyName: 'Globex', appliedAt: '2026-12-15T12:00:00Z', prepMs: 0 } }, opens: [], browse: {} } } });
  await b.page.locator('button.area', { hasText: 'Applications' }).click();
  await b.page.getByRole('tab', { name: /^Submitted/ }).click();
  await b.page.getByRole('button', { name: 'Cover letter', exact: false }).first().click();
  await b.page.getByRole('button', { name: 'Start from a blank letter' }).click();
  assert.equal(await b.page.locator('.paper').getByRole('textbox', { name: 'Your name' }).innerText(), 'Jordan Sample');
  clean(b.problems);
});

journey('career profile: skills by kind, findings marked as fact, pattern or guess, and the AI only when asked (#336)', async () => {
  const doc = { id: 'd1', name: 'General', kind: 'resume', type: 'text/plain', size: 0, text: JORDAN_TEXT, textFrom: 'typed', addedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' };
  const many = [...Array.from({ length: 10 }, (_, i): [string, string, string] => ['2026-12-05', `Backend Engineer ${i}`, i < 5 ? 'interview' : 'rejected']), ...Array.from({ length: 20 }, (_, i): [string, string, string] => ['2026-11-25', `Data Scientist ${i}`, 'rejected'])];
  const T = trackerOf(many), workspace = Object.fromEntries(Object.keys(T.jobs).slice(0, 6).map((k) => [k, { posting: 'We use React, Node.js and Kubernetes.' }]));
  const { page, context, problems } = await app({ kv: { ...RETURNING, tracker: T, workspace, documents: { d1: doc }, settings: { keyMode: 'device', apiKey: 'sk-ant-test-0000' } } });
  const asked: any[] = [];
  await context.route('https://api.anthropic.com/**', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    asked.push(route.request().postDataJSON());
    return route.fulfill(claudeSays({ ideas: [{ kind: 'opportunity', text: 'Backend titles may fit your résumé better.', based_on: [1, 99], test: 'Send the next five to backend roles.' }, { kind: 'gap', text: 'Made up.', based_on: [999], test: '' }] }));
  });
  await page.locator('button.area', { hasText: 'Career' }).click();
  const v = page.locator('.cp');
  await v.getByText(/You are invited more often for/).waitFor();
  await v.locator('.cp-part.gaps').getByText(/not in your résumés: Kubernetes \(6\)/).waitFor();
  await v.getByRole('button', { name: 'I have experience with Kubernetes' }).click();
  await v.locator('[data-skill=kubernetes]').click();
  await v.getByLabel('What you did with it').fill('Ran the billing API on it at Umbrella Health');
  await v.locator('.cp-edit').getByRole('button', { name: 'Save' }).click();
  await until(async () => (await v.locator('.cp-edit').count()) === 0, 'saved');
  await v.getByRole('textbox', { name: 'A skill or tool to add' }).fill('Yocto Project');
  await page.keyboard.press('Enter');
  await v.locator('dl > div', { hasText: 'Hardware and embedded' }).getByRole('button', { name: /Yocto/ }).waitFor();
  assert.equal(asked.length, 0, 'nothing is sent before you ask');
  await accessible(page, 'Career profile');
  if (shots) await page.screenshot({ path: path.join(shots, 'profile.png') });
  await v.getByRole('button', { name: /Ask the AI what it makes/ }).click();
  await v.locator('.cp-part.opportunities').getByText('Backend titles may fit your résumé better.').waitFor();
  assert.equal(await v.getByText('Made up.').count(), 0, 'a guess that rests on nothing is left out');
  assert.doesNotMatch(JSON.stringify(asked[0]), /samplemail|Jordan/, 'statements only, not your files');
  await page.reload();
  await page.locator('button.area', { hasText: 'Career' }).click();
  await v.getByText('Backend titles may fit your résumé better.').waitFor();
  clean(problems);
});

journey('how your words come across: a résumé and LinkedIn read here, side by side, with the lines behind it, and an AI only when asked (#398)', async () => {
  const text = 'Jordan Sample\njordan@samplemail.org\nResults-driven engineering manager.\n\nExperience\nEngineering Manager at Umbrella Health (Mar 2021 - Present)\n- Led a team of 8 engineers and hired 3 of them.\n- Cut page load time by 45% and grew weekly signups by 20%.\n- Negotiated the hosting contract, saving $40,000 a year.\n- Analyzed support tickets to find the root cause of failed payments.\n- Mentored two junior developers.';
  const doc = { id: 'd1', name: 'General', kind: 'resume', type: 'text/plain', size: 0, text, textFrom: 'typed', addedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' };
  for (const size of [{}, { width: 390, height: 844 }]) {
    const where = size.width ? 'phone' : 'desktop';
    const { page, context, problems } = await app({ ...size, kv: { ...RETURNING, documents: { d1: doc }, settings: { keyMode: 'device', apiKey: 'sk-ant-test-0000' } } });
    const asked: any[] = [], posts: string[] = [];
    page.on('request', (r) => { if (r.method() !== 'GET' && !r.url().includes('api.anthropic.com')) posts.push(r.url()); });
    await context.route('https://api.anthropic.com/**', async (route) => {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const b = route.request().postDataJSON(); asked.push(b);
      const { lines } = JSON.parse(b.messages[0].content) as { lines: { n: number; text: string }[] }, n = (re: RegExp) => lines.find((l) => re.test(l.text))!.n;
      return route.fulfill(claudeSays({ evidence: [{ n: n(/^Led/), trait: 'leadership', kind: 'shown', quote: 'Led a team of 8 engineers' }, { n: n(/^Cut/), trait: 'results', kind: 'shown', quote: 'Cut page load time by 45%' }, { n: n(/^Mentored/), trait: 'support', kind: 'shown', quote: 'Mentored two junior developers' }, { n: n(/^Analyzed/), trait: 'analysis', kind: 'shown', quote: 'find the root cause' }, { n: n(/^Led/), trait: 'influence', kind: 'shown', quote: 'inspired the whole company' }] }));
    });
    const open = () => page.locator(size.width ? '.tabbar button' : 'button.area', { hasText: 'Career' }).click();
    await open();
    const v = page.locator('.cp');
    await v.getByRole('button', { name: 'Read them' }).click();
    await v.getByRole('heading', { name: 'All of it together' }).waitFor();
    // A trait opens to the lines of the résumé behind it, and one without any says so.
    await v.locator('.dx-traits summary', { hasText: 'Leadership' }).first().click();
    await v.getByText('“Led a team of 8 engineers and hired 3 of them.”').first().waitFor();
    await v.locator('.dx-none', { hasText: 'Persuasion' }).getByText('not enough evidence').waitFor();
    // LinkedIn, by hand: nothing is fetched from it.
    await v.getByRole('button', { name: 'Add your LinkedIn profile' }).click();
    await v.getByLabel('The text that is kept and read').fill('About\nI like to help people grow, and I am a team player.\n\nExperience\n- Mentored new colleagues for three years.\n- Collaborated with designers and support on every release we made.\n- Presented at four conferences about how our small team works.\n- Supported 40 shops.');
    await v.getByRole('button', { name: 'Save and read it' }).click();
    const both = v.locator('.dx-cmp');
    await both.getByText(/Steadiness is \d+ points higher in the second/).waitFor();
    // The same text again is the same reading, not a second one.
    await v.getByRole('button', { name: 'Read again' }).click();
    await v.getByText(/Nothing changed since the last time/).waitFor();
    assert.equal(await v.locator('.dx-hist > ul > li').count(), 2);
    assert.equal(asked.length, 0, 'nothing is sent before you ask');
    if (shots) await page.screenshot({ path: path.join(shots, `disc-${where}.png`) });
    // An AI looks for the evidence: first what goes where, then a quote that is not in the text is left out.
    await v.getByRole('button', { name: 'Read General with AI' }).click();
    await v.getByRole('group', { name: 'What is sent' }).getByText(/^Sends the \d+ lines of General to .*About \$/).waitFor();
    assert.equal(asked.length, 0, 'nor before Send');
    await v.getByRole('button', { name: 'Send', exact: true }).click();
    await v.getByText(/1 of its 5 quotes was not in the text or said twice, and left out/).waitFor();
    assert.equal(asked.length, 1);
    assert.doesNotMatch(JSON.stringify(asked[0].messages), /Jordan|samplemail/, 'without the name and the contact details');
    await v.getByRole('button', { name: 'Read General with AI' }).click();
    await v.getByRole('button', { name: 'Send', exact: true }).click();
    await v.getByText('This text was read by this AI before, so nothing was sent.').waitFor();
    assert.equal(asked.length, 1, 'not paid for twice');
    await v.getByRole('button', { name: 'Fixed rules' }).click();
    clean(problems);
    await accessible(page, `Career, ${where}`);
    problems.errors.length = 0; // axe itself tries an inline style here, which the page refuses
    // Kept on this device, and gone when you delete it.
    await page.reload();
    await open();
    await v.locator('.dx-hist > ul > li').nth(2).waitFor();
    await v.getByRole('button', { name: /^Delete the reading of General/ }).first().click();
    await until(async () => (await v.locator('.dx-hist > ul > li').count()) === 2, 'one reading less');
    await v.getByRole('button', { name: 'Delete all readings' }).click();
    await page.getByRole('alertdialog', { name: 'Delete all 2 readings from this browser?' }).getByRole('button', { name: 'Delete them' }).click();
    await until(async () => (await v.locator('.dx-hist').count()) === 0, 'none left');
    assert.deepEqual(posts, [], 'nothing goes to the Borderless server');
    clean(problems);
  }
});

journey('a résumé is read again when its text changes, and shows how it may come across beside it (#398)', async () => {
  const doc = { id: 'd1', name: 'General', kind: 'resume', type: 'text/plain', size: 0, text: JORDAN_TEXT, textFrom: 'typed', addedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' };
  const { page, problems } = await app({ kv: { ...RETURNING, documents: { d1: doc } } });
  await page.locator('button.area', { hasText: 'Career' }).click();
  await page.locator('.navtools').getByRole('button', { name: /Résumés & letters/ }).click();
  const d = page.getByRole('dialog', { name: 'Résumés and cover letters' });
  await d.getByRole('button', { name: 'Text', exact: true }).click();
  await d.locator('.dx-card').getByText(/It has nothing to do with the ATS score/).waitFor();
  await d.locator('textarea').fill(`${JORDAN_TEXT}\nLed a team of 4.`);
  await d.getByRole('button', { name: 'Save text' }).click();
  await page.keyboard.press('Escape');
  await until(async () => (await page.locator('.cp .dx-hist > ul > li').count()) === 1, 'read by itself');
  clean(problems);
});

journey('Customize résumé with a model on your own computer: it says nothing is sent away, and costs nothing (#377)', async () => {
  const documents = { a: { id: 'a', kind: 'resume', name: 'General', text: 'Jordan Example\nBackend Engineer\nBuilt the claims dashboard with Node.js and PostgreSQL.', usedFor: [], updatedAt: '2026-12-10T09:00:00.000Z', addedAt: '2026-12-10T09:00:00.000Z' } };
  const { page, problems } = await app({ kv: { ...RETURNING, documents, llm: { provider: 'ollama', services: { ollama: { fast: 'llama3', strong: 'llama3' } } } } });
  await page.locator('tr[data-co="globex"] .rn').click();
  await aside(page).getByRole('button', { name: 'Customize résumé' }).first().click();
  const d = page.getByRole('dialog', { name: 'Customize résumé' }), sends = d.getByRole('group', { name: 'What is sent' });
  await sends.getByText(/reads these on your own computer: General\./).waitFor();
  await sends.getByText(/It costs nothing: the model runs on your computer\./).waitFor();
  assert.doesNotMatch(await d.innerText(), /Anthropic|Claude|Sonnet|with your own key/);
  clean(problems);
});

// The page is as tall as the window: only its parts scroll. What is hidden inside them (a file field, a
// label for screen readers) must not make the page itself longer.
const pageFits = (page: Page) => page.evaluate(() => { scrollTo(0, 1e6); return [Math.round(scrollY), document.documentElement.scrollHeight - innerHeight]; });

journey('nothing but background is ever below the footer, also after picking a LinkedIn file (#400, #406)', async () => {
  const doc = { id: 'd1', name: 'General', kind: 'resume', type: 'text/plain', size: 0, text: JORDAN_TEXT, textFrom: 'typed', addedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' };
  const { page, problems } = await app({ width: 1280, height: 620, kv: { ...RETURNING, documents: { d1: doc } } });
  for (const area of ['Opportunities', 'Applications', 'Watchlist', 'Career']) {
    await page.locator('button.area', { hasText: area }).click();
    if (area === 'Career') { await page.locator('.cp').getByRole('button', { name: 'Read them' }).click(); await page.locator('.dx-hist').waitFor(); }
    assert.deepEqual(await pageFits(page), [0, 0], area);
  }
  const v = page.locator('.cp');
  await v.getByRole('button', { name: 'Add your LinkedIn profile' }).click();
  await v.locator('#dx-file').focus();
  await v.locator('#dx-file').setInputFiles({ name: 'Profile.txt', mimeType: 'text/plain', buffer: Buffer.from('About\nI mentor people.\n\nExperience\n- Led a team of 4.\n') });
  await until(async () => (await v.getByLabel('The text that is kept and read').inputValue()).includes('I mentor people'), 'the text of the file');
  assert.deepEqual(await pageFits(page), [0, 0], 'after the file');
  const seen = await v.getByLabel('The text that is kept and read').boundingBox();
  assert.ok(seen && seen.y >= 0 && seen.y < 560, `the text is in view: ${seen?.y}`);
  clean(problems);
});

journey('the DISC bar tells what each part is, its score and what is behind it, by mouse and by keyboard (#401)', async () => {
  const doc = { id: 'd1', name: 'General', kind: 'resume', type: 'text/plain', size: 0, text: `${JORDAN_TEXT}\nLed a team of 4.\nMentored two junior developers.\nAnalyzed support tickets to find the root cause of failed payments.\nNegotiated the hosting contract, saving $40,000 a year.`, textFrom: 'typed', addedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' };
  const { page, problems } = await app({ kv: { ...RETURNING, documents: { d1: doc } } });
  await page.locator('button.area', { hasText: 'Career' }).click();
  await page.locator('.cp').getByRole('button', { name: 'Read them' }).click();
  await page.locator('.dx-src .dx-stack i.D').hover();
  const tip = page.locator('#tip');
  await tip.getByText(/D · Dominance: \d+% of the four/).waitFor();
  const said = await tip.innerText();
  assert.match(said, /taking the lead/);
  assert.match(said, /From \d+ lines?, /);
  assert.match(said, /Leadership: \d+, \d+ line/);
  await page.keyboard.press('Escape');
  await page.mouse.move(2, 2);
  await page.locator('.dx-src .dx-stack').focus();
  await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab');
  await tip.getByText(/Conscientiousness/).waitFor();
  clean(problems);
});

journey('career: the side panel says what to do next, not the company picked in Discover (#403)', async () => {
  const doc = { id: 'd1', name: 'General', kind: 'resume', type: 'text/plain', size: 0, text: JORDAN_TEXT, textFrom: 'typed', addedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' };
  const T = trackerOf([['2026-10-01', 'Quiet Engineer'], ['2026-10-02', 'Due Engineer', undefined, { followUp: { due: '2026-12-01' } }]]);
  const workspace = Object.fromEntries(Object.keys(T.jobs).map((k) => [k, { posting: 'We use Kubernetes and Terraform.' }]));
  const { page, problems } = await app({ kv: { ...RETURNING, tracker: T, workspace, documents: { d1: doc } } });
  await pick(page, 'Northwind Remote');
  await aside(page).getByRole('heading', { name: 'Northwind Remote' }).waitFor();
  await page.locator('button.area', { hasText: 'Career' }).click();
  const next = page.locator('aside[aria-label="What to do next"]');
  await next.getByText('Follow-ups due (1)').waitFor();
  assert.doesNotMatch(await next.innerText(), /Northwind/);
  const quiet = next.locator('section', { hasText: 'No answer for 14 days or more (1)' });
  await quiet.getByText('Quiet Engineer').waitFor();
  const ask = next.getByRole('button', { name: /^I have used / });
  await ask.first().waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'career-aside.png') });
  const n = await ask.count();
  await next.getByRole('button', { name: /^I have not used / }).first().click();
  await until(async () => (await ask.count()) === n - 1, 'the answer is kept');
  await quiet.getByRole('button', { name: /^Remind me tomorrow/ }).click();
  await quiet.waitFor({ state: 'detached' });
  await accessible(page, 'the Career panel');
  problems.errors.length = 0; // axe itself tries an inline style here, which the page refuses
  await next.getByRole('button', { name: 'Open in Applications' }).first().click();
  await page.locator('.apps-list li', { hasText: 'Due Engineer' }).waitFor();
  // Applications has the same panel; the areas that are not about one employer have none (#434) …
  await next.getByText('Latest applications').waitFor();
  assert.equal(await aside(page).count(), 0);
  for (const area of ['Watchlist', 'Opportunities', 'Intelligence']) {
    await page.locator('button.area', { hasText: area }).click();
    await until(async () => !(await page.locator('aside').isVisible()) && !(await page.locator('.split').isVisible()), `no side panel in ${area}`);
  }
  // … until you open an employer there, which you can put away again.
  await page.locator('button.area', { hasText: 'Opportunities' }).click();
  await page.locator('section.main button.co').first().click();
  await aside(page).getByRole('button', { name: '✕ Close this company' }).click();
  await until(async () => !(await page.locator('aside').isVisible()), 'put away');
  await page.locator('button.area', { hasText: 'Discover' }).click();
  await aside(page).getByRole('heading', { level: 2 }).first().waitFor();
  clean(problems);
});

journey('a Word résumé with the name and email in its page header: both are read, also in one added before, and one without them says so (#469)', async () => {
  const body = ['Experience', 'Support Lead, Acme, 2019 - 2024'], file = Buffer.from(wordFile({ body, header: { default: ['Maria Cruz', 'maria.cruz@example.org'] } })), bare = Buffer.from(wordFile({ body }));
  const type = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const before = { id: 'd1', name: 'before.docx', kind: 'resume', type, size: file.length, text: body.join('\n'), textFrom: 'file', addedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' };
  const { page, problems } = await app({ kv: { ...RETURNING, documents: { d1: before }, 'docfile:d1': { type, data: file.toString('base64') } } });
  await page.locator('button.area', { hasText: 'Applications' }).click();
  await page.getByRole('button', { name: /Résumés & letters/ }).first().click();
  const docs = page.getByRole('dialog', { name: 'Résumés and cover letters' }), row = (name: string) => docs.locator('li.doc', { hasText: name });
  await until(async () => (await kvOf(page, 'documents')).d1.text === 'Maria Cruz\nmaria.cruz@example.org\nExperience\nSupport Lead, Acme, 2019 - 2024', 'the one added before is read again');
  await docs.locator('#doc-file').setInputFiles([{ name: 'new.docx', mimeType: type, buffer: Buffer.concat([file, Buffer.from(' ')]) }, { name: 'bare.docx', mimeType: type, buffer: bare }]);
  await row('bare.docx').getByText(/^No email address or phone number was found in its text\./).waitFor();
  for (const name of ['before.docx', 'new.docx']) assert.equal(await row(name).getByText(/No email address/).count(), 0, name);
  clean(problems);
});

journey('beside the posting: what its own words ask more of than the résumé shows, in Quick apply and after one is made, and the wish you can send with the next (#568)', async () => {
  const bullets = ['Led a team of 8 engineers and hired 3 of them.', 'Cut page load time by 45% and grew weekly signups by 20%.', 'Launched the billing product from scratch in five months.', 'Negotiated the hosting contract, saving $40,000 a year.', 'Worked closely with designers on the checkout.'];
  const resume = { ...JORDAN, experience: [{ role: 'Engineering Manager', company: 'Umbrella Health', location: '', dates: 'Mar 2021 - Present', bullets }] };
  const doc = { ...GENERAL, text: `Jordan Sample\njordan@samplemail.org\n\nExperience\nEngineering Manager, Umbrella Health, Mar 2021 - Present\n${bullets.map((b) => `- ${b}`).join('\n')}` };
  const posting = 'Requirements\nPlan and organize the work of the support desk\nDocument the procedures and improve our processes\nAnalyze tickets to find root causes\nStrong attention to detail in everything you hand over to the next shift\nAbility to meet deadlines with several projects running at the same time';
  const role = { key: 'x1', title: 'Support Lead', companyName: 'Elsewhere', url: 'https://elsewhere.example/apply/1', savedAt: '2026-12-15T09:00:00Z', prepMs: 0, events: [] };
  const { page, context, problems } = await app({ kv: { ...RETURNING, documents: { d1: doc }, settings: { keyMode: 'device', apiKey: 'sk-ant-test-0000' }, tracker: { jobs: { x1: role } },
    workspace: { x1: { resume: { base: null, text: '' }, cover: { base: null, text: '' }, posting, at: '2026-12-15T09:00:00Z' } } } });
  const asked: any[] = [];
  await context.route('https://api.anthropic.com/**', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    asked.push(JSON.parse(route.request().postDataJSON().messages[0].content[0].text));
    return route.fulfill(claudeStreams({ ...resume, missing: [], conflicts: [] }));
  });
  await page.locator('button.area', { hasText: 'Applications' }).click();
  await page.locator('.arow-app', { hasText: 'Support Lead' }).getByRole('button', { name: /Quick apply/ }).click();
  const steps = page.getByRole('dialog', { name: 'Quick apply' }), d = page.getByRole('dialog', { name: 'Customize résumé' });
  await steps.getByText(/^The posting’s words ask more of Conscientiousness \(planning and structure/).waitFor();
  if (shots) await steps.screenshot({ path: path.join(shots, 'beside-quick.png') });
  await steps.getByRole('button', { name: '✦ Build a résumé for this role' }).click();
  assert.equal(await d.getByRole('textbox', { name: 'The job description' }).inputValue(), posting, 'pasted before, so not asked for again');
  await d.getByRole('button', { name: 'Customize my résumé' }).click();
  const beside = d.getByRole('group', { name: 'Beside the posting' });
  await beside.getByText(/ask more of Conscientiousness/).waitFor({ timeout: 30_000 });
  await beside.getByText('“Plan and organize the work of the support desk”').waitFor();
  await beside.getByText(/only where it is true of you/).waitFor();
  await accessible(page, 'Customize résumé, beside the posting');
  if (shots) { await beside.scrollIntoViewIfNeeded(); await d.screenshot({ path: path.join(shots, 'beside.png') }); }
  const before = asked.length;
  assert.equal(asked[0].wish, undefined);
  await beside.getByRole('button', { name: 'Ask for a new one with this' }).click();
  const wish = d.getByRole('textbox', { name: 'Anything it should bring out?' });
  assert.match(await wish.inputValue(), /^Show more of my planning and structure.*, where my résumés say it\.$/);
  assert.equal(asked.length, before, 'nothing is sent until you press the button');
  await d.getByRole('button', { name: 'Customize my résumé' }).click();
  await beside.waitFor({ timeout: 30_000 });
  assert.match(asked[before].wish, /planning and structure/);
  clean(problems);
});

journey('each selected project links to the real thing: from behind words in your Word file, never one the AI made up, one not sure is asked for, and a wrong one can go for good (#566)', async () => {
  const other = [{ title: 'Projects', items: ['Conspectus: a study app for nurses', 'Rate Watch: alerts for freight rates', 'Harbor: schedules for ferries', 'Harbor Mobile: the same with data from openstreetmap.org'] }];
  const drafted = [{ title: 'Projects', items: [...other[0].items.slice(0, 3), 'Harbor Mobile: the same on a phone'] }];
  // Added before Borderless looked for links: its text does not show them, and the file still has them.
  const mine = { ...JORDAN, other, links: [{ text: 'Conspectus', url: 'https://conspectus.example.dev/app' }] }, file = Buffer.from(resumeDocx(mine));
  const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', doc = { ...GENERAL, name: 'General.docx', type: DOCX, size: file.length, text: resumeText(mine), textFrom: 'file', headers: true };
  const { page, context, problems } = await app({ kv: { ...RETURNING, documents: { d1: doc }, 'docfile:d1': { type: DOCX, data: file.toString('base64') }, settings: { keyMode: 'device', apiKey: 'sk-ant-test-0000' } } });
  const asked: any[] = [];
  await context.route('https://api.anthropic.com/**', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    asked.push(JSON.parse(route.request().postDataJSON().messages[0].content[0].text));
    return route.fulfill(claudeStreams({ ...JORDAN, other: drafted, links: [{ text: 'Conspectus', url: 'https://conspectus.example.dev/app' }, { text: 'Rate Watch', url: 'https://ratewatch.com' }], missing: [], conflicts: [] }));
  });
  await page.locator('button.area', { hasText: 'Opportunities' }).click();
  await page.getByRole('button', { name: 'Customize résumé' }).first().click();
  const d = page.getByRole('dialog', { name: 'Customize résumé' }), make = d.getByRole('button', { name: 'Customize my résumé' });
  await d.getByRole('textbox', { name: 'The job description' }).fill('Requirements\n- 5+ years with Node.js and PostgreSQL');
  await make.click();
  await d.getByText('Your résumé is ready.').waitFor({ timeout: 30_000 });
  assert.deepEqual(asked[0].resumes[0].links.map((l: { url: string }) => l.url), ['https://conspectus.example.dev/app']);
  const sheet = d.locator('.paper'), links = d.getByRole('region', { name: 'Links to your projects' });
  assert.equal(await sheet.getByRole('link', { name: 'Conspectus', exact: true }).getAttribute('href'), 'https://conspectus.example.dev/app');
  assert.equal(await sheet.getByRole('link', { name: 'Rate Watch' }).count(), 0, 'an address the AI made up is not used');
  await links.getByText('The addresses of 3 projects are not sure').waitFor();
  // The address on its line is of something it uses: only offered, and not a link until you say so.
  assert.equal(await links.getByRole('textbox', { name: 'Web address of Harbor Mobile' }).inputValue(), 'https://openstreetmap.org/');
  assert.equal(await sheet.getByRole('link', { name: 'Harbor Mobile' }).count(), 0);
  assert.equal(await links.getByRole('textbox', { name: 'Web address of Rate Watch' }).inputValue(), '');
  await accessible(page, 'Customize résumé, links to projects');
  // Not a web address: said so, and nothing changes. Then the real one.
  const box = links.getByRole('textbox', { name: 'Web address of Harbor', exact: true });
  await box.fill('javascript:alert(1)');
  await box.press('Enter');
  await links.getByText(/^Type a web address/).waitFor();
  if (shots) { await links.scrollIntoViewIfNeeded(); await d.screenshot({ path: path.join(shots, 'project-links.png') }); }
  await box.fill('harbor.example.org/app');
  await box.press('Enter');
  await sheet.getByRole('link', { name: 'Harbor' }).waitFor();
  assert.equal(await sheet.getByRole('link', { name: 'Harbor' }).getAttribute('href'), 'https://harbor.example.org/app');
  assert.equal(await sheet.getByRole('link', { name: 'Harbor' }).count(), 1, 'not on Harbor Mobile');
  await links.getByRole('button', { name: 'Harbor Mobile has no address' }).click();
  await links.getByText('The address of one project is not sure').waitFor();
  if (shots) { await sheet.scrollIntoViewIfNeeded(); await sheet.screenshot({ path: path.join(shots, 'project-links-page.png') }); }
  const [word] = await Promise.all([page.waitForEvent('download'), d.getByRole('button', { name: 'Download Word' }).click()]), bytes = fs.readFileSync(await word.path());
  assert.match(bytes.toString('utf8'), /Target="https:\/\/conspectus\.example\.dev\/app"[^]*Target="https:\/\/harbor\.example\.org\/app"/);
  assert.match(await textOf('r.docx', new Uint8Array(bytes).buffer), /Harbor: schedules for ferries$/m, 'the words are as they were');
  const [pdf] = await Promise.all([page.waitForEvent('download'), d.getByRole('button', { name: 'Download PDF' }).click()]);
  assert.match(fs.readFileSync(await pdf.path()).toString('latin1'), /\/URI \(https:\/\/conspectus\.example\.dev\/app\)[^]*\/URI \(https:\/\/harbor\.example\.org\/app\)/);
  // A wrong one is removed, and does not come back from the file or the AI.
  await links.getByRole('button', { name: 'Remove the link of Conspectus' }).click();
  await links.getByText('Conspectus: no link, as you said').waitFor();
  assert.equal(await sheet.getByRole('link', { name: 'Conspectus' }).count(), 0);
  // The next one has it without being asked, and the AI is told too.
  const n = asked.length;
  await d.getByRole('button', { name: 'Make a new one' }).click();
  await make.click();
  await sheet.getByRole('link', { name: 'Harbor' }).waitFor({ timeout: 30_000 });
  assert.equal(await sheet.getByRole('link', { name: 'Conspectus' }).count(), 0);
  await links.getByText('Harbor Mobile: no link, as you said').waitFor();
  assert.doesNotMatch(asked[n].resumes.at(-1).text, /Address of|Conspectus/);
  await links.getByRole('button', { name: 'Add the address of Conspectus' }).click();
  await links.getByRole('textbox', { name: 'Web address of Conspectus' }).fill('conspectus.example.dev/app');
  await links.getByRole('button', { name: 'Add the address' }).first().click();
  await sheet.getByRole('link', { name: 'Conspectus' }).waitFor();
  assert.match(asked[n].resumes.at(-1).text, /Harbor: https:\/\/harbor\.example\.org\/app/);
  clean(problems);
});
