// Quick apply, and the browser extension that puts an approved application into a form.

import assert from 'node:assert/strict';
import path from 'node:path';
import { openApp, loadPlaywright, browserWithExtension, hiringSystems, RETURNING } from '../harness.ts';
import { contexts, fx, app, signedIn, clean, shots, journey, until, pick, aside, accessible, JORDAN_TEXT, kvOf, GENERAL, lull } from '../journey.ts';
import type { AppOptions, Page } from '../harness.ts';

journey('Quick apply: a saved role is made ready from its form, nothing is guessed, you approve it and say when you sent it (#415)', async () => {
  const doc = { id: 'd1', name: 'General', kind: 'resume', type: 'text/plain', size: 0, text: JORDAN_TEXT, textFrom: 'typed', addedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' };
  const { page, problems } = await app({ kv: { ...RETURNING, documents: { d1: doc } } });
  const reads = fx.formReads.length;
  await pick(page, 'Northwind Remote');
  const first = aside(page).locator('.job').first();
  const title = await first.locator('.jt a').innerText();
  await first.getByRole('button', { name: /Save$/ }).click();
  await page.locator('button.area', { hasText: 'Applications' }).click();
  const apps = page.locator('section.main');
  await apps.getByRole('tab', { name: 'Saved 1' }).waitFor();

  // From any list the role is in (#430): its form is read once, by the server, and the steps open over the page.
  await apps.locator('.arow-app', { hasText: title }).getByRole('button', { name: '⚡ Quick apply' }).click();
  const row = page.getByRole('dialog', { name: 'Quick apply' });
  const next = row.locator('.qa-next');
  await row.getByRole('region', { name: 'What the form asks' }).waitFor();
  assert.equal(fx.formReads.length, reads + 1, 'the form is read once');
  const box = (label: string) => row.locator('.qa-field', { hasText: label });
  const field = (label: string) => box(label).locator('.inp');
  // What the résumé says plainly is there already, with where it was read; nobody types a name again.
  assert.deepEqual([await field('First Name').inputValue(), await field('Last Name').inputValue(), await field('Email').inputValue()], ['Jordan', 'Sample', 'jordan@samplemail.org']);
  await box('First Name').getByText('From General. Check it.').waitFor();
  // The résumé, scored against this posting in the browser, and how it comes across.
  await row.locator('.qa-read').getByText(/^\d+ of 100$/).waitFor();
  await row.locator('.qa-read').getByText(/how it comes across$|^it comes across as/).waitFor();
  await row.getByRole('button', { name: '✦ Build a résumé for this role' }).waitFor();
  // Nothing is answered for you: the question of the form and the one about the right to work are empty.
  assert.equal(await field('Why do you want to work at this company?').inputValue(), '');
  assert.equal(await field('Are you legally authorized to work in the United States?').inputValue(), '');
  await box('Are you legally authorized').getByText('Needs you').waitFor();
  await box('Which time zone').getByText('Empty').waitFor();
  // The voluntary question about who you are is not answered here at all.
  await row.getByText('Left for you on the employer’s page · 1').click();
  await box('Gender').getByText('On their page').waitFor();

  // One button says what is next and takes you there (#429): never a dead one.
  assert.match(await next.innerText(), /^Next: answer “Why do you want to work at this company\?”$/);
  assert.equal(await row.getByRole('link', { name: /employer’s form/ }).count(), 0, 'no way to the form before it is ready');
  await next.click();
  assert.ok(await field('Why do you want to work at this company?').evaluate((e) => e === document.activeElement), 'the box to fill in has the cursor');
  await page.keyboard.type('Its roles are open to the whole world.');
  // Pressed straight from the box: the press counts, though leaving the box saves and draws it all again.
  await next.click();
  await until(() => field('Are you legally authorized to work in the United States?').evaluate((e) => e === document.activeElement), 'on to the next question with one press');
  assert.equal(await field('Why do you want to work at this company?').inputValue(), 'Its roles are open to the whole world.');
  if (shots) await page.screenshot({ path: path.join(shots, 'quick-apply.png') });
  clean(problems);
  await accessible(page, 'Quick apply with an application open');
  problems.errors.length = 0; // axe itself tries an inline style here, which the page refuses
  await field('Are you legally authorized to work in the United States?').selectOption('Yes');

  // Your details: what was read is offered, marked, and yours once you save it.
  await row.getByRole('button', { name: 'See or change your details' }).click();
  const form = row.getByRole('form', { name: 'Your application details' });
  assert.equal(await form.getByLabel('Email').inputValue(), 'jordan@samplemail.org');
  await form.getByText('From General. Check it: it is saved as yours when you save.').first().waitFor();
  await form.getByLabel('First name').fill('Jo');
  await form.getByRole('button', { name: 'Save my details' }).click();
  await until(async () => (await field('First Name').inputValue()) === 'Jo', 'your name in the form of the role');
  await box('Email').getByText('Yours', { exact: true }).waitFor();

  // A letter made for the role goes with its application by itself (#430).
  await row.getByRole('button', { name: '✦ Write a cover letter' }).click();
  const letter = page.getByRole('dialog', { name: 'Cover letter' });
  await letter.getByRole('button', { name: 'Start from a blank letter' }).click();
  await letter.locator('.paper').waitFor();
  await letter.getByRole('button', { name: 'Close', exact: true }).click();
  await row.locator('.qa-checks').getByText(/Cover letter: /).waitFor();

  // Ready: the way to the employer's form. Going there is your approval, and sends nothing.
  const link = row.getByRole('link', { name: 'Looks right: open the employer’s form ↗' });
  assert.equal(await row.getByRole('button', { name: /fill the form for me/i }).count(), 0, 'without the extension nothing offers to fill the form');
  assert.match(await link.getAttribute('href') as string, /^https:\/\/jobs\.example\/northwind\//);
  await page.context().route('https://jobs.example/**', (r) => r.fulfill({ contentType: 'text/html', body: '<title>Form</title>' }));
  await link.click();
  const [tab] = await Promise.all([page.context().waitForEvent('page'), page.getByRole('dialog', { name: 'What happens next' }).getByRole('link', { name: 'Open the form ↗' }).click()]); // the steps first (#506)
  await tab.close();
  await row.getByText('The form is open in another tab.').waitFor();
  await apps.getByRole('tab', { name: 'Submitted 0' }).waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'quick-apply-sent.png') });

  // Only you know it was sent: saying so marks the role applied, with the résumé that went with it.
  await row.getByLabel(/^Confirmation for/).fill('NW-2041');
  await row.getByRole('button', { name: 'I sent it' }).click();
  await row.getByText(/^Sent .* on the employer’s page\./).waitFor();
  await row.getByRole('button', { name: 'Close' }).click();
  await apps.getByRole('tab', { name: /Quick apply/ }).click();
  await apps.getByRole('region', { name: 'Sent' }).locator('.qa-app', { hasText: title }).waitFor();
  await apps.getByRole('tab', { name: 'Submitted 1' }).waitFor();
  const kept = await until(() => page.evaluate(async () => { const s = await import('/store.js'); const q = await s.get('kv', 'quickApply'), t = await s.get('kv', 'tracker'); const p = Object.values(q?.prepared ?? {})[0] as { key: string; submitted?: { confirmation?: string } } | undefined; return p?.submitted && t?.jobs?.[p.key]?.appliedAt ? { q, job: t.jobs[p.key] } : null; }), 'the application kept');
  const prepared = Object.values(kept.q!.prepared!)[0] as { submitted: { confirmation: string; method: string }; answers: Record<string, unknown>; log: { what: string }[] };
  assert.equal(prepared.submitted.confirmation, 'NW-2041');
  assert.equal(prepared.submitted.method, 'on-the-employers-page');
  assert.equal(kept.job.docs!.resume, 'd1');
  assert.ok(!('gender' in prepared.answers), 'nothing about who you are is kept');
  assert.ok(prepared.log.some((l) => /^Approved by you/.test(l.what)) && prepared.log.some((l) => /^You said you sent it/.test(l.what)), 'what happened is written down');
  // The answers you approved are kept for the same question elsewhere.
  await apps.getByRole('button', { name: 'Saved answers · 2' }).waitFor();
  // Nothing about you went to the server: it was asked for the form and the posting by their number only.
  clean(problems);
});

journey('Quick apply: a box you emptied stays empty, a link is no answer to a question, and an edited résumé needs your approval again (#451, #467, #483)', async () => {
  const resume = { name: 'Jordan Sample', headline: 'Engineer', contact: ['jordan@samplemail.org'], summary: 'Node.js engineer.', experience: [{ role: 'Engineer', company: 'Acme', location: '', dates: '2019 - 2024', bullets: ['Built APIs in Node.js'] }], skills: [], education: [], other: [] };
  const doc = { id: 'd1', name: 'Made.docx', kind: 'resume', type: 'text/plain', size: 5, text: 'Jordan Sample\njordan@samplemail.org\nEngineer, Acme 2019 - 2024\nBuilt APIs in Node.js', resume, addedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' };
  const { page, context, problems } = await app({ kv: { ...RETURNING, documents: { d1: doc }, quickApply: { details: { firstName: 'Jordan', lastName: 'Sample', email: 'jordan@samplemail.org', salary: 'USD 90,000 a year', github: 'A friend at your company' }, answers: {}, prepared: {}, out: {} } } });
  const more = [['x1', 'How did you hear about this job? (LinkedIn, a friend)', true], ['x3', 'Salary expectations', false], ['x4', 'GitHub URL', false]] as const;
  await context.route(/\/api\/postings\/\d+\/form$/, async (route) => { const r = await route.fetch(), j = await r.json() as { form: { fields: object[] } }; j.form.fields.push(...more.map(([name, label, required]) => ({ name, label, type: 'text', required, group: 'main' }))); await route.fulfill({ response: r, json: j }); });
  let score = () => {};
  const held = new Promise<void>((ok) => { score = ok; });
  await context.route('**/ats-worker*.js', async (r) => { await held; await r.continue(); });
  await pick(page, 'Northwind Remote');
  await aside(page).locator('.job').first().getByRole('button', { name: '⚡ Quick apply' }).click();
  const row = page.getByRole('dialog', { name: 'Quick apply' });
  const box = (label: string) => row.locator('.qa-field', { hasText: label }), field = (label: string) => box(label).locator('.inp');
  const type = async (label: string, text: string) => { await field(label).fill(text); await field(label).press('Tab'); };
  // The score comes a moment later and draws the page again. What you selected stays selected, or a box emptied just then was not.
  await field('Salary expectations').selectText();
  score();
  await row.getByText(/of 100 for this posting|not enough to go by/).first().waitFor();
  assert.equal(await field('Salary expectations').evaluate((e) => { const x = e as HTMLInputElement; return x === document.activeElement ? x.value.slice(x.selectionStart!, x.selectionEnd!) : null; }), 'USD 90,000 a year');
  // The question has the word LinkedIn in it. It is yours to answer, and the answer is not your LinkedIn.
  await type('How did you hear', 'A friend at your company');
  await box('How did you hear').getByText('Your answer for this application').waitFor();
  assert.equal(await field('LinkedIn Profile').inputValue(), '');
  assert.equal((await kvOf(page, 'quickApply')).details.linkedin, undefined);
  // What an earlier version kept as a link that way is shown, and not used.
  await box('GitHub URL').getByText('Your details say “A friend at your company” here, which is not a GitHub address, so it is not used.').waitFor();
  await row.getByRole('button', { name: 'See or change your details' }).click();
  const form = row.getByRole('form', { name: 'Your application details' });
  await form.getByText('This is not a GitHub address, so it is put into no form. Correct it or empty it.').waitFor();
  await form.getByLabel('GitHub').fill('github.com/jordan');
  await form.getByRole('button', { name: 'Save my details' }).click();
  await until(async () => (await field('GitHub URL').inputValue()) === 'github.com/jordan', 'the corrected link');
  // Emptied here: it stays so, and there is a way back.
  assert.equal(await field('Salary expectations').inputValue(), 'USD 90,000 a year');
  await type('Salary expectations', '');
  await box('Salary expectations').getByText('You left it empty for this application').waitFor();
  assert.equal(await field('Salary expectations').inputValue(), '');
  await box('Salary expectations').getByRole('button', { name: 'Put it back: Salary expectations' }).click();
  await until(async () => (await field('Salary expectations').inputValue()) === 'USD 90,000 a year', 'put back');
  await type('Salary expectations', '');
  await box('Salary expectations').getByText('You left it empty for this application').waitFor();

  await type('Why do you want to work', 'It is open to the whole world.');
  await field('Are you legally authorized').selectOption('Yes');
  await context.route('https://jobs.example/**', (r) => r.fulfill({ contentType: 'text/html', body: '<title>Form</title>' }));
  // The first time, the steps from here come first, and why the form opens empty (#506).
  await row.getByRole('link', { name: 'Looks right: open the employer’s form ↗' }).click();
  const how = page.getByRole('dialog', { name: 'What happens next' });
  await how.getByRole('heading', { name: 'You fill in the form' }).waitFor();
  await how.getByText(/extension can fill this form for you, and it is not in this browser/).waitFor();
  await how.getByRole('checkbox', { name: 'Don’t show this again' }).check();
  if (shots) await page.screenshot({ path: path.join(shots, 'quick-apply-steps.png') });
  const [tab] = await Promise.all([context.waitForEvent('page'), how.getByRole('link', { name: 'Open the form ↗' }).click()]);
  await tab.close();
  await row.getByText('The form is open in another tab.').waitFor();
  assert.equal(await box('Salary expectations').locator('.qa-val').innerText(), '—');
  // The résumé changed by hand since: you are asked again.
  await row.getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('button.area', { hasText: 'Applications' }).click();
  await page.getByRole('button', { name: /Résumés & letters/ }).first().click();
  const docs = page.getByRole('dialog', { name: 'Résumés and cover letters' });
  await docs.getByRole('button', { name: 'Read or edit' }).click();
  await docs.getByRole('button', { name: '✎ Edit by hand' }).click();
  await docs.getByRole('textbox', { name: 'Headline' }).fill('Chief Executive');
  await docs.getByRole('button', { name: 'Save changes' }).click();
  await until(async () => (await kvOf(page, 'documents')).d1.resume.headline === 'Chief Executive', 'the change kept');
  await docs.getByRole('button', { name: 'Close', exact: true }).first().click();
  await page.getByRole('tab', { name: /Quick apply/ }).click();
  await page.locator('.qa-app').getByText('Ready: read it, then open its form.').waitFor();
  clean(problems);
});

journey('Quick apply on a phone: several roles at once, and a role whose form is not read here (#415)', async () => {
  const doc = { id: 'd1', name: 'General', kind: 'resume', type: 'text/plain', size: 0, text: JORDAN_TEXT, textFrom: 'typed', addedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' };
  // A role saved from a page Borderless knows nothing about, and two saved from a board it follows.
  const elsewhere = { key: 'x1', title: 'Support Lead', companyName: 'Elsewhere', url: 'https://elsewhere.example/apply/1', savedAt: '2026-12-15T09:00:00Z', prepMs: 0, events: [] };
  const { page, problems } = await app({ kv: { ...RETURNING, documents: { d1: doc }, tracker: { jobs: { x1: elsewhere } } } });
  await pick(page, 'Northwind Remote');
  for (const i of [0, 1]) await aside(page).locator('.job').nth(i).getByRole('button', { name: /Save$/ }).click();
  await until(() => page.evaluate(async () => Object.keys((await (await import('/store.js')).get('kv', 'tracker'))?.jobs ?? {}).length === 3), 'the saved roles kept');
  // The window gets as narrow as a phone: the app starts again in its phone layout by itself.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.tabbar [data-area=applications]').click();
  await page.getByRole('tab', { name: /Quick apply/ }).click();
  await page.getByText('3 saved roles not prepared yet').waitFor();
  await page.getByRole('button', { name: 'Prepare 3 applications' }).click();
  await page.getByText('3 applications prepared.').waitFor();
  assert.equal(await page.getByRole('region', { name: 'Needs your input' }).locator('.qa-app').count(), 2);
  // A page Borderless knows nothing about is said to be so, with your details and files ready for it.
  const steps = page.getByRole('dialog', { name: 'Quick apply' });
  assert.equal(await page.getByRole('region', { name: 'Cannot be prepared here' }).locator('.qa-app', { hasText: 'Support Lead' }).count(), 1);
  await page.locator('.qa-app', { hasText: 'Support Lead' }).locator('.qa-title').click();
  await steps.getByText('Ready to put in').waitFor();
  await steps.getByText('The employer takes applications on a page Borderless knows nothing about.').first().waitFor();
  await steps.getByRole('link', { name: 'Looks right: open the employer’s form ↗' }).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing wider than the phone');
  if (shots) await page.screenshot({ path: path.join(shots, 'quick-apply-phone.png') });
  // Out of the list, and back (#430). The role itself stays where it was.
  await steps.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Remove Support Lead from Quick apply' }).click();
  await page.locator('.qa-app', { hasText: 'Support Lead' }).waitFor({ state: 'detached' });
  assert.equal(await page.getByText(/saved roles? not prepared yet/).count(), 0, 'not offered again by itself');
  await page.getByRole('tab', { name: 'Saved 3' }).waitFor();
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await page.locator('.qa-app', { hasText: 'Support Lead' }).waitFor();
  // “Did you apply?”, asked when you come back from the form, is the same answer as “I sent it”.
  await page.context().route('https://elsewhere.example/**', (r) => r.fulfill({ contentType: 'text/html', body: '<title>Form</title>' }));
  await page.locator('.qa-app', { hasText: 'Support Lead' }).locator('.qa-title').click();
  await steps.getByRole('link', { name: 'Looks right: open the employer’s form ↗' }).click();
  const how = page.getByRole('dialog', { name: 'What happens next' });
  await how.getByText('This form opens empty').waitFor();
  const [tab] = await Promise.all([page.context().waitForEvent('page'), how.getByRole('link', { name: 'Open the form ↗' }).click()]);
  await tab.close();
  await steps.getByRole('button', { name: 'I sent it' }).waitFor();
  await steps.getByRole('button', { name: 'Close' }).click();
  await until(() => page.evaluate(async () => !!Object.values((await (await import('/store.js')).get('kv', 'quickApply'))?.prepared ?? {}).find((p) => p.approved)), 'the approval kept');
  await page.getByRole('tab', { name: 'Saved 3' }).click();
  await page.locator('.arow-app', { hasText: 'Support Lead' }).getByRole('button', { name: 'More actions' }).click();
  await page.locator('.arow-app', { hasText: 'Support Lead' }).getByRole('button', { name: 'Mark applied' }).click();
  await page.getByRole('tab', { name: /Quick apply/ }).click();
  await page.getByRole('region', { name: 'Sent' }).locator('.qa-app', { hasText: 'Support Lead' }).waitFor();
  clean(problems);
  await accessible(page, 'Quick apply on a phone'); // last: axe itself tries an inline style here, which the page refuses
});

/** A browser with the extension (extension/) in it, on the app, with stand-ins in place of the hiring systems. → also what the forms sent to "their" system */
async function appWithExtension(opts: AppOptions = {}) {
  const own = browserWithExtension(loadPlaywright(), await fx.extension());
  // Kept from the moment it exists: a browser of its own that is not closed keeps the run from ending.
  const a = await openApp({ ...own, newContext: async (o) => { const c = await own.newContext(o); contexts.push(c); return c; } }, fx.base, opts);
  a.context.setDefaultTimeout(15_000);
  return { ...a, sent: await hiringSystems(a.context) };
}
/** Starts Quick apply on the first role of a company and gives the two answers its form needs; who you are is read from the résumé. → its steps, ready to approve */
async function readied(page: Page, company: string) {
  await pick(page, company);
  const first = aside(page).locator('.job').first();
  const title = await first.locator('.jt a').innerText();
  await first.getByRole('button', { name: '⚡ Quick apply' }).click();
  const row = page.getByRole('dialog', { name: 'Quick apply' });
  await row.getByRole('region', { name: 'What the form asks' }).waitFor();
  // Nothing offers to fill a form while something is still yours to answer.
  assert.equal(await row.getByRole('button', { name: /fill the form for me/i }).count(), 0);
  const field = (label: string) => row.locator('.qa-field', { hasText: label }).locator('.inp');
  await field('Why do you want to work at this company?').fill('Its roles are open to the whole world.');
  await field('Why do you want to work at this company?').press('Tab');
  await field('Are you legally authorized to work in the United States?').selectOption('Yes');
  const fill = row.getByRole('button', { name: 'Looks right: fill the form for me' });
  await fill.waitFor();
  return { row, title, fill };
}
/**
 * The tab the extension opened for a form. Its first load reached nothing (browserWithExtension), so
 * it is loaded once more, now from the stand-in. The application is held for this tab all the while.
 */
async function formTab(opening: Promise<Page>, address: RegExp) {
  const form = await opening;
  await until(() => address.test(form.url()), `the extension opens the form's own page, not ${form.url()}`);
  await form.goto(form.url());
  return form;
}

journey('The extension: an approved application is put into a Greenhouse form, each box is read back, and nothing is sent', async () => {
  const { page, context, problems, sent } = await appWithExtension({ kv: { ...RETURNING, documents: { d1: GENERAL } } });
  const { row, fill } = await readied(page, 'Northwind Remote');
  await row.locator('.qa-field', { hasText: 'Which days can you take a call?' }).getByLabel('Wednesday').check();
  if (shots) await page.screenshot({ path: path.join(shots, 'quick-apply-extension.png') });
  clean(problems);
  await accessible(page, 'Quick apply with the extension');
  problems.errors.length = 0; // axe itself tries an inline style here, which the page refuses

  // The press is your approval. It opens the form's own page at the hiring system, and fills it there.
  const opening = context.waitForEvent('page');
  await fill.click();
  await page.getByRole('dialog', { name: 'What happens next' }).getByRole('button', { name: 'Open the form and fill it' }).click(); // the steps, the first time (#506)
  const form = await formTab(opening, /^https:\/\/job-boards\.greenhouse\.io\/embed\/job_app\?for=northwind&token=northwind-\d+$/);
  await form.locator('borderless-fill').getByText('Nothing was sent.').waitFor();
  // Its button in the toolbar says what it does on the page in front (#506): here this form, on any other page nothing.
  const id = new URL(context.serviceWorkers()[0].url()).host, popup = await context.newPage();
  await popup.goto(`chrome-extension://${id}/popup.html`);
  await popup.getByRole('heading', { name: 'Nothing to do on this page' }).waitFor();
  if (shots) { await popup.setViewportSize({ width: 352, height: 420 }); await popup.screenshot({ path: path.join(shots, 'popup.png') }); }
  await form.bringToFront();
  await popup.evaluate(() => location.reload());
  await popup.getByRole('heading', { name: 'This form was filled from Borderless' }).waitFor();
  await popup.close();
  const on = await form.evaluate(() => {
    const value = (id: string) => (document.getElementById(id) as HTMLInputElement).value;
    const chosen = (id: string) => document.getElementById(id)!.closest('.select')!.querySelector('.select__single-value')?.textContent ?? null;
    return {
      first: value('first_name'), last: value('last_name'), email: value('email'), phone: value('phone'), why: value('question_2'), zone: value('question_4'),
      right: chosen('question_3'), gender: chosen('gender'), days: [...document.querySelectorAll<HTMLInputElement>('input[name="question_5[]"]')].map((b) => b.checked),
      resume: (document.getElementById('resume') as HTMLInputElement).files?.[0]?.name ?? null, letter: (document.getElementById('cover_letter') as HTMLInputElement).files?.length,
      menus: document.querySelectorAll('.select__menu').length, sentByButton: document.getElementById('sent')!.textContent,
    };
  });
  // What you approved is in its boxes, in the page's own keeping (a second after it was put there); the page wrote the phone number its own way.
  assert.deepEqual(on, { first: 'Jordan', last: 'Sample', email: 'jordan@samplemail.org', phone: '+1 415-555-2671', why: 'Its roles are open to the whole world.', zone: '',
    right: 'Yes', gender: null, days: [false, true, false], resume: 'General.txt', letter: 0, menus: 0, sentByButton: '' });
  // Attaching the file gave it to the hiring system at once, as picking it by hand does. Nothing else was sent: the form's button is yours.
  assert.deepEqual(sent, ['POST job-boards.greenhouse.io/upload?box=resume&name=General.txt']);
  const panel = form.locator('borderless-fill');
  await panel.getByText('Filled · 8').waitFor();
  await panel.getByText('Left for you · 4').waitFor(); // the letter you do not have, two boxes you left empty, and the voluntary question
  assert.equal(await panel.getByText('Not filled').count(), 0);

  // Borderless writes down what was done, in the application's own trail.
  await until(async () => /The extension filled 8 boxes on the form; 4 left for you; nothing was sent/.test(await row.locator('.qa-log').textContent() ?? ''), 'what the extension did, in the trail');
  assert.match(await row.locator('.qa-log').textContent() ?? '', /Approved by you: \d+ fields\. The extension fills the form\./);
  assert.match(await row.locator('.qa-log').textContent() ?? '', /The extension opened the form to fill in what you approved/);

  // The application was given to that one tab. The same form opened by hand gets nothing.
  const byHand = await context.newPage();
  await byHand.goto(form.url());
  await byHand.locator('#first_name').waitFor();
  await lull(2500, 'the extension begins to fill 1.2 seconds after the form is there (filler.ts)');
  assert.equal(await byHand.locator('#first_name').inputValue(), '');
  assert.equal(await byHand.locator('borderless-fill').count(), 0);
  // An approval taken back takes the offer with it.
  await row.locator('.qa-bar3').getByText(/The extension filled 8 boxes on the form.*nothing was sent\./).waitFor();
  await row.getByRole('button', { name: 'Fill it again' }).waitFor();
  await row.getByRole('button', { name: 'Change something' }).click();
  await row.locator('.qa-field', { hasText: 'Are you legally authorized' }).locator('.inp').selectOption('');
  await until(async () => (await row.getByRole('button', { name: /fill (the form for me|it again)/i }).count()) === 0, 'no offer while an answer is missing');
  clean(problems);
});

journey('The extension on a Lever form: your own values come after what the form reads from the résumé, and the place is left to you', async () => {
  const { page, context, problems, sent } = await appWithExtension({ kv: { ...RETURNING, documents: { d1: GENERAL } } });
  const { row, fill } = await readied(page, 'Globex Anywhere');
  const place = row.locator('.qa-field', { hasText: 'Current location' }).locator('.inp');
  await place.fill('Lisbon, Portugal');
  await place.press('Tab');
  const opening = context.waitForEvent('page');
  await fill.click();
  await page.getByRole('dialog', { name: 'What happens next' }).getByRole('button', { name: 'Open the form and fill it' }).click(); // the steps, the first time (#506)
  const form = await formTab(opening, /^https:\/\/jobs\.lever\.co\/globex\/globex-\d+\/apply$/);
  const panel = form.locator('borderless-fill');
  await panel.getByText('Nothing was sent.').waitFor();
  const on = await form.evaluate(() => {
    const named = (name: string) => [...document.getElementsByName(name)] as HTMLInputElement[];
    return {
      name: named('name')[0].value, email: named('email')[0].value, phone: named('phone')[0].value, place: named('location')[0].value,
      right: named('cards[c1][field0]').map((b) => b.checked), why: named('cards[c1][field1]')[0].value, gender: named('eeo[gender]')[0].value,
      resume: named('resume')[0].files?.[0]?.name ?? null, stored: named('resumeStorageId')[0].value, sentByButton: document.getElementById('sent')!.textContent,
    };
  });
  // The form read the résumé and wrote a name of its own finding; yours was put in after it.
  assert.deepEqual(on, { name: 'Jordan Sample', email: 'jordan@samplemail.org', phone: '+1 415 555 2671', place: '', right: [true, false], why: 'Its roles are open to the whole world.', gender: '',
    resume: 'General.txt', stored: 'stored-1', sentByButton: '' });
  assert.deepEqual(sent, ['POST jobs.lever.co/parseResume?name=General.txt']);
  // Where you live is said to be yours to pick, with the reason.
  await panel.getByText('Not filled · 1').waitFor();
  await panel.getByText('The form takes a place only from its own list: pick it on the page').waitFor();
  await until(async () => /The extension filled 6 boxes on the form; 1 not filled: Current location; 3 left for you; nothing was sent/.test(await row.locator('.qa-log').textContent() ?? ''), 'what the extension did, in the trail');

  // The form is filled, so the extension itself holds the application no more (#580). Only the page does, for “Fill again”.
  const looker = await context.newPage();
  await looker.goto(`chrome-extension://${new URL(context.serviceWorkers()[0].url()).host}/popup.html`);
  const holds = () => looker.evaluate(async () => { const { held } = await chrome.storage.session.get('held') as { held?: object }; return held ? 'packet' in held : null; });
  assert.equal(await holds(), false, 'which form it was, and not what was in it');
  await panel.getByRole('button', { name: 'Fill again' }).click();
  await until(async () => (await row.locator('.qa-log').textContent() ?? '').split('The extension filled 6 boxes').length === 3, 'filled again, and told again');
  // The form answers an error with a new page, long after the browser put the extension's background part to sleep: it is filled anew.
  const cdp = await context.newCDPSession(looker);
  let awake = true;
  cdp.on('ServiceWorker.workerVersionUpdated', ({ versions }) => { for (const v of versions) awake = v.runningStatus === 'running'; });
  await cdp.send('ServiceWorker.enable');
  await cdp.send('ServiceWorker.stopAllWorkers');
  await until(() => !awake, 'the background part sleeps');
  // Your press on the form wakes it, so that it is there when the page goes: starting it takes longer than some pages take to come.
  await until(async () => { await form.locator('input[name="email"]').click(); return awake; }, 'awake again at a press on the form');
  await form.reload();
  await panel.getByText('Nothing was sent.').waitFor();
  assert.equal(await form.locator('input[name="email"]').inputValue(), 'jordan@samplemail.org');
  await until(async () => (await holds()) === false, 'let go of again');
  // The posting, which shows no form, and from there the form: the steps between pages keep it too.
  await form.goto(form.url().replace(/\/apply$/, ''));
  await panel.getByText('Nothing was sent.').waitFor();
  // Sent: the page that says thanks is not the form. It gets nothing, and what the form gave back is gone seconds later.
  await form.goto(form.url() + '/thanks');
  await lull(2500, 'the extension begins to fill 1.2 seconds after the form is there (filler.ts)');
  assert.equal(await form.locator('borderless-fill').count(), 0);
  assert.equal(await holds(), true, 'for a moment, as the form may come back');
  await until(async () => (await holds()) === false, 'gone without anyone asking', 30_000);
  clean(problems);
});

journey('the posting pasted where it is asked for: its page opens beside the box, the words stay for every box, and an issue can be picked over popups on each other (#567)', async () => {
  const doc = { id: 'd1', name: 'General', kind: 'resume', type: 'text/plain', size: 0, text: JORDAN_TEXT, textFrom: 'typed', addedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' };
  // A role saved from a page Borderless knows nothing about, and one whose own page is not known.
  const elsewhere = { key: 'x1', title: 'Support Lead', companyName: 'Elsewhere', url: 'https://elsewhere.example/apply/1', savedAt: '2026-12-15T09:00:00Z', prepMs: 0, events: [] }, bare = { ...elsewhere, key: 'x2', title: 'Office Lead', url: null };
  const { page, problems } = await app({ kv: { ...RETURNING, documents: { d1: doc }, settings: { keyMode: 'device', apiKey: 'sk-ant-test-0000' }, tracker: { jobs: { x1: elsewhere, x2: bare } } }, cookie: await fx.ownerCookie() });
  await signedIn(page);
  const custom = page.getByRole('dialog', { name: 'Customize résumé' }), steps = page.getByRole('dialog', { name: 'Quick apply' });
  await page.locator('button.area', { hasText: 'Applications' }).click();
  const row = (title: string) => page.locator('.arow-app', { hasText: title });
  // Customize résumé was opened before Quick apply was: it comes first in the page, and still lies on top when it is opened from there.
  const act = async (title: string, name: string | RegExp) => { const b = row(title).getByRole('button', { name }); if (!await b.isVisible()) await row(title).getByRole('button', { name: 'More actions' }).click(); await b.click(); };
  await act('Office Lead', 'Customize résumé');
  await custom.getByRole('textbox', { name: 'The job description' }).waitFor();
  assert.equal(await custom.getByRole('link', { name: /^Open / }).count(), 0, 'no address known, so no button');
  await custom.getByRole('button', { name: 'Close' }).click();
  await act('Support Lead', /Quick apply/);
  await steps.getByRole('button', { name: '✦ Build a résumé for this role' }).click();
  const paste = custom.getByRole('textbox', { name: 'The job description' });
  await paste.fill('You plan and organize the support desk.');
  await page.keyboard.press('Alt+Shift+KeyP');
  const bar = page.getByRole('toolbar', { name: 'Pick parts of the page' }), issue = page.getByRole('dialog', { name: 'New issue' });
  await bar.waitFor();
  assert.ok(await bar.evaluate((el) => el.closest('dialog')?.classList.contains('customize')), 'the tools are in the popup on top');
  const at = await paste.boundingBox() as { x: number; y: number; width: number; height: number };
  await page.mouse.click(at.x + 20, at.y + 20);
  await bar.getByText('1 picked').waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'pick-stacked.png') });
  await bar.getByRole('button', { name: 'Done' }).click();
  await issue.getByText(/text area: “The job description/).waitFor();
  if (shots) await issue.locator('.pic img').screenshot({ path: path.join(shots, 'pick-stacked-picture.png') });
  await issue.getByRole('button', { name: 'Close' }).click();
  assert.equal(await paste.inputValue(), 'You plan and organize the support desk.');
  // The posting's page opens in its own tab, and what was typed is still here.
  await page.context().route('https://elsewhere.example/**', (r) => r.fulfill({ contentType: 'text/html', body: '<p>Support Lead</p>' }));
  const [tab] = await Promise.all([page.context().waitForEvent('page'), custom.getByRole('link', { name: 'Open the posting ↗' }).click()]);
  await tab.waitForURL('https://elsewhere.example/apply/1');
  await tab.close();
  assert.equal(await paste.inputValue(), 'You plan and organize the support desk.');
  if (shots) await custom.screenshot({ path: path.join(shots, 'paste-customize.png') });
  // Pasted once, it is known in Quick apply, which scores the résumé against it, and in the letter's window.
  await custom.getByRole('button', { name: 'Close' }).click();
  await steps.getByText('of 100').waitFor();
  await steps.getByRole('button', { name: '✦ Write a cover letter' }).click();
  const letter = page.getByRole('dialog', { name: 'Cover letter' });
  await letter.getByRole('link', { name: 'Open the posting ↗' }).waitFor();
  assert.equal(await letter.getByRole('textbox', { name: 'The job description' }).inputValue(), 'You plan and organize the support desk.');
  await letter.getByRole('button', { name: 'Close' }).click();
  await steps.getByRole('button', { name: 'Close' }).click();
  // Quick apply takes the words itself as well. No link where no address is known.
  await act('Office Lead', /Quick apply/);
  await steps.getByRole('button', { name: 'Paste them' }).click();
  assert.equal(await steps.getByRole('link', { name: /^Open (?:the posting|their)/ }).count(), 0);
  await steps.getByRole('textbox', { name: 'The posting of Office Lead' }).fill('You keep the office running and plan every event.');
  if (shots) await steps.screenshot({ path: path.join(shots, 'paste-quick.png') });
  await steps.getByRole('button', { name: 'Use these words' }).click();
  await steps.getByText('of 100').waitFor();
  clean(problems);
});
