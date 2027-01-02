// Browser journeys (#145): the app in Chromium against this server and the synthetic fixture
// (fixture.ts), each journey in a fresh browser profile. Run with `npm run test:browser`; needs
// DATABASE_URL (a throwaway database is made and dropped) and Playwright (harness.ts).
//
// Nothing leaves the machine: requests to anywhere but this server are refused and fail the
// journey unless it expects them (Apply opening a posting, the GitHub draft link).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { startFixture, openApp, loadPlaywright, browserWithExtension, hiringSystems, RETURNING, REPO } from './harness.ts';
import type { AppOptions, Box, Browser, Context, Fixture, Fulfill, Locator, Page, Problems } from './harness.ts';
import { BACKLOG, NOW } from './fixture.ts';
import { ACTIVITIES } from '../../web/breaks.ts';
import { jobFacts } from '../../web/facts.ts';
import { wordFile } from '../test/word-file.ts';
import { resumePdf } from '../../web/resume-pdf.ts';

const url = process.env.DATABASE_URL;
// In CI (REQUIRE_DB=1) a missing database fails the run instead of skipping the journeys.
if (!url && process.env.REQUIRE_DB === '1') throw new Error('REQUIRE_DB=1 but DATABASE_URL is not set');
const skip = url ? false : 'DATABASE_URL not set';
let fx: Fixture, browser: Browser;
const open: Context[] = [];

before(async () => {
  if (skip) return;
  fx = await startFixture(url);
  browser = await loadPlaywright().chromium.launch();
});
after(async () => {
  if (skip) return;
  await browser?.close();
  await fx?.close();
});

/** A fresh profile; closed after the journey. */
async function app(opts: AppOptions = {}) {
  const a = await openApp(browser, fx.base, opts);
  a.context.setDefaultTimeout(10_000);
  open.push(a.context);
  return a;
}
/** The page knows the owner is signed in: the issue shortcuts do nothing before that. */
const signedIn = (page: Page) => until(async () => (await page.locator('.owner-btn').textContent()) === 'Admin', 'signed in');
/** No page errors, no console errors and no request outside this server, except those listed. */
function clean(problems: Problems, { errors = [], outside = [] }: { errors?: RegExp[]; outside?: RegExp[] } = {}) {
  const errs = problems.errors.filter((e) => !errors.some((re) => re.test(e)));
  const out = problems.outside.filter((u) => !outside.some((re) => re.test(u)));
  assert.deepEqual(errs, [], 'page or console errors');
  assert.deepEqual(out, [], 'requests outside this server');
}
// Chrome writes this when a page that has switched the camera off asks to share its tab. Sharing works all the same.
const NO_CAMERA = { errors: [/camera is not allowed in this document/] };
// A failed journey leaves a screenshot of each of its pages in JOURNEY_ARTIFACTS, if set (CI uploads them).
const shots = process.env.JOURNEY_ARTIFACTS;
const journey = (name: string, fn: () => Promise<void>) => test(name, { skip }, async () => {
  try {
    await fn();
  } catch (err) {
    if (shots) {
      fs.mkdirSync(shots, { recursive: true });
      const pages = open.flatMap((c) => c.pages());
      for (const [i, p] of pages.entries()) await p.screenshot({ path: path.join(shots, `${name.replace(/[^\w]+/g, '-').slice(0, 60)}-${i}.png`) }).catch(() => {});
    }
    throw err;
  } finally { while (open.length) await open.pop()!.close(); }
});
/** Waits until fn() is truthy (an assertion that settles), failing with `what`. */
async function until<T>(fn: () => T | Promise<T>, what: string, ms = 10_000): Promise<Exclude<T, false | null | undefined>> {
  const end = Date.now() + ms;
  let last: unknown;
  while (Date.now() < end) {
    try { last = await fn(); if (last) return last as Exclude<T, false | null | undefined>; } catch (e) { last = e; }
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`timed out waiting for ${what} (last: ${last})`);
}
const more = (page: Page) => page.locator('summary', { hasText: 'More' });
const pick = (page: Page, name: string) => page.locator('button.rn', { hasText: name }).click();
const aside = (page: Page) => page.locator('aside[aria-label="Company detail"]');
const watchBtn = (page: Page) => aside(page).getByRole('button', { name: /^★ (Watch|Watching)$/ });
async function settings(page: Page) {
  await more(page).click();
  await page.getByRole('button', { name: '✦ AI (optional)' }).click();
  const d = page.getByRole('dialog', { name: 'AI settings' });
  await d.getByRole('button', { name: 'Clear AI results' }).waitFor();
  return d;
}
async function yourData(page: Page) {
  await more(page).click();
  await page.getByRole('button', { name: '⇅ Your data', exact: true }).click();
  const d = page.getByRole('dialog', { name: 'Your data' });
  await d.getByRole('button', { name: 'Export everything' }).waitFor();
  return d;
}
async function preferences(page: Page) {
  // Preferences live only in the More menu (#201).
  await more(page).click();
  await page.getByRole('button', { name: '⚙ Preferences', exact: true }).click();
  return page.getByRole('dialog', { name: 'Your preferences' });
}
/** Waits until the watchlist in this browser's storage has `id` (saves are batched). */
// @ts-expect-error the page's own module, by its address there
const stored = (page: Page, id: string) => until(() => page.evaluate(async (k) => !!(await (await import('/store.js')).get('kv', 'mine'))?.watch?.[k], id), `${id} saved`);
const limitedNote = (page: Page) => aside(page).locator('.wnote');
const whereCtl = (page: Page) => aside(page).locator('.where-ctl');

journey('first launch: four optional steps, saved in this browser only', async () => {
  const { page, problems } = await app();
  await page.getByRole('dialog', { name: 'How do you want to look for jobs?' }).getByRole('button', { name: /^Advanced/ }).click();
  const d = page.getByRole('dialog', { name: /Get started/ });
  await d.getByText('Where can you be hired?').waitFor();
  assert.equal(await page.locator('#su-where').evaluate((e) => e === document.activeElement), true, 'the citizenship field has focus');
  await page.keyboard.type('Germany');
  await page.locator('#su-lang').fill('English, German');
  await page.locator('#su-lang').focus();
  await page.keyboard.press('Enter');
  await d.getByText('What kind of role?').waitFor();
  await d.locator('[data-k]', { hasText: 'Software Engineering' }).click();
  await d.locator('[data-k][aria-pressed="true"]').waitFor();
  await page.locator('#su-stack').fill('javascript');
  await d.getByRole('button', { name: 'Next' }).click();
  await d.getByText('Your level, and how far you would go').waitFor();
  await d.getByRole('radio', { name: /^Senior/ }).check();
  await d.getByRole('radio', { name: /I need a job now/ }).check();
  await d.getByRole('button', { name: 'Next' }).click();
  await d.getByText('Watch an employer').waitFor();
  // The field is never made anew while you type in it: a letter put in the middle stays there, with the caret (#558).
  const find = page.locator('#su-find');
  await find.fill('north');
  await find.evaluate((el) => { (el as HTMLInputElement).setSelectionRange(2, 2); (el as HTMLElement).dataset.was = 'here'; });
  await page.keyboard.type('X');
  assert.deepEqual(await find.evaluate((el) => [(el as HTMLInputElement).value, (el as HTMLInputElement).selectionStart, (el as HTMLElement).dataset.was]), ['noXrth', 3, 'here']);
  await find.fill('northwind');
  await d.getByRole('button', { name: '☆ Watch' }).first().press('Enter');
  await d.getByText('1 on your watchlist.').waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), '★ Watching', 'the focus stays on the button');
  await d.getByRole('button', { name: 'Show results' }).click();
  await d.waitFor({ state: 'hidden' });

  // The choices hold after a reload, and the setup is not offered again.
  // @ts-expect-error the page's own module, by its address there
  const pf = await page.evaluate(async () => (await import('/store.js')).get('kv', 'profile'));
  assert.deepEqual([pf.citizenship, pf.languages, pf.level, pf.urgency, pf.stack], ['Germany', ['english', 'german'], 'senior', 'any', ['javascript']]);
  await page.reload();
  await pick(page, 'Northwind Remote');
  await until(async () => (await watchBtn(page).innerText()) === '★ Watching', 'Northwind watched');
  await limitedNote(page).waitFor();
  assert.equal(await page.getByRole('dialog', { name: /Get started/ }).isVisible(), false);
  clean(problems);
});

journey('skipping the setup goes straight to the results and saves nothing', async () => {
  const { page, problems } = await app();
  const d = page.getByRole('dialog', { name: 'How do you want to look for jobs?' });
  await d.getByRole('button', { name: 'Skip' }).click();
  await d.waitFor({ state: 'hidden' });
  await page.reload();
  await page.locator('button.rn').first().waitFor();
  assert.equal(await d.isVisible(), false);
  await pick(page, 'Northwind Remote');
  assert.equal(await watchBtn(page).innerText(), '★ Watch');
  // Worldwide only from the start: 108 of Northwind's 162 roles are limited somewhere or do not say.
  await until(async () => /^Worldwide only: 108 hidden/.test(await limitedNote(page).innerText()), '108 hidden by default');
  clean(problems);
});

journey('Where: worldwide only by default; US-only, your country and not stated are switches', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await pick(page, 'Northwind Remote');
  const setPlace = async (place: string) => {
    const d = await preferences(page);
    await page.locator('#pr-lives').fill(place);
    await d.getByRole('button', { name: 'Save preferences' }).click();
    await d.getByText(/^Saved in this browser/).waitFor();
    await d.getByRole('button', { name: 'Close' }).click();
  };
  // Northwind's 162 roles: 27 each worldwide, "Anywhere", not stated, US-only, Germany-only and EMEA-only.
  await aside(page).getByText(/^54 (?:of \d+ )?open roles$/).waitFor();
  await until(async () => /^Worldwide only: 108 hidden/.test(await limitedNote(page).innerText()), '108 hidden');
  await whereCtl(page).getByRole('button', { name: '+ US-only · 27' }).click();
  await aside(page).getByText(/^81 (?:of \d+ )?open roles$/).waitFor();
  // Germany covers EMEA too.
  await setPlace('Germany');
  await whereCtl(page).getByRole('button', { name: '+ Germany-only · 54' }).click();
  await aside(page).getByText(/^135 (?:of \d+ )?open roles$/).waitFor();
  await whereCtl(page).getByRole('button', { name: '+ Not stated · 27' }).click();
  await aside(page).getByText(/^162 (?:of \d+ )?open roles$/).waitFor();
  assert.equal(await limitedNote(page).count(), 0, 'nothing hidden');

  // For this panel only, until you say otherwise (#510). Then saved in this browser: a reload keeps it. Anywhere shows every role; Worldwide only goes back.
  await aside(page).getByRole('button', { name: 'Use it in every list' }).click();
  await aside(page).getByText('For this panel only.').waitFor({ state: 'detached' });
  await page.reload();
  await pick(page, 'Northwind Remote');
  await aside(page).getByText(/^162 (?:of \d+ )?open roles$/).waitFor();
  await whereCtl(page).getByRole('button', { name: '+ US-only', exact: true }).click();
  await aside(page).getByText(/^135 (?:of \d+ )?open roles$/).waitFor();
  await whereCtl(page).getByRole('button', { name: 'Anywhere', exact: true }).click();
  await aside(page).getByText(/^162 (?:of \d+ )?open roles$/).waitFor();
  await whereCtl(page).getByRole('button', { name: 'Worldwide only', exact: true }).click();
  await aside(page).getByText(/^135 (?:of \d+ )?open roles$/).waitFor();
  clean(problems);
});

journey(`New jobs: a ${BACKLOG}-role backlog loads 100 at a time and stays unread until seen`, async () => {
  // Anywhere: this is about paging the backlog, not the Where filter.
  const { page, problems } = await app({ kv: { ...RETURNING, newJobsMark: fx.markBefore, profile: { where: { mode: 'anywhere' } } } });
  const d = page.getByRole('dialog', { name: 'New jobs' });
  const rows = d.locator('.nlist').first().locator('.nrow');
  await d.getByRole('heading', { name: `${BACKLOG} new jobs since you last looked` }).waitFor();
  assert.equal(await rows.count(), 100);
  await d.getByText(`${BACKLOG - 100} more after these`).waitFor();

  // Closing marks only the roles shown seen; the rest stay unread.
  await page.keyboard.press('Escape');
  const button = page.locator('.newjobs-btn');
  await until(async () => (await button.innerText()) === `● ${BACKLOG - 100} new`, 'the rest still unread');
  await page.reload();
  await until(async () => (await button.innerText()) === `● ${BACKLOG - 100} new`, 'unread after a reload');
  if (!(await d.isVisible())) await button.click();
  await d.getByRole('heading', { name: `${BACKLOG - 100} new jobs since you last looked` }).waitFor();
  assert.equal(await rows.count(), 100);
  await d.getByRole('button', { name: 'Show 92 more' }).click();
  await until(async () => (await rows.count()) === BACKLOG - 100, 'the last batch');
  assert.equal(await d.getByText(/more after these/).count(), 0);
  await d.getByRole('heading', { name: 'Earlier this week' }).waitFor();
  await d.getByRole('button', { name: 'Done' }).click();
  await until(async () => (await button.innerText()) === 'New jobs', 'everything seen');

  await page.reload();
  await page.locator('button.rn').first().waitFor();
  await page.waitForTimeout(500);
  assert.equal(await d.isVisible(), false, 'nothing new: no popup');
  clean(problems);
});

journey('New jobs never opens over what you type, and never starts on Done (#475)', async () => {
  const { page, context, problems } = await app({ kv: { ...RETURNING, newJobsMark: fx.markBefore } });
  const d = page.getByRole('dialog', { name: 'New jobs' });
  // The answer comes while you are searching.
  let answer = () => {};
  const asked = new Promise<void>((r) => { answer = r; });
  await page.route('**/api/postings/new*', async (r) => { await asked; await r.continue(); });
  await page.reload();
  await page.locator('button.rn').first().waitFor();
  const search = page.locator('header .search');
  await search.focus();
  await page.keyboard.type('glo');
  answer();
  await until(async () => /new$/.test(await page.locator('.newjobs-btn').innerText()), 'the new roles counted');
  await page.keyboard.type('bex ');
  await page.waitForTimeout(500);
  assert.equal(await d.isVisible(), false, 'nothing opens while you type');
  assert.equal(await search.inputValue(), 'globex ');
  // Once you have stopped it opens, and a key pressed a moment too late does nothing.
  await context.clock.setFixedTime(new Date(Date.now() + 60_000));
  await d.waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'nj-title');
  await page.keyboard.press('Space');
  await page.keyboard.press('Enter');
  assert.equal(await d.isVisible(), true);
  // Space scrolls the list. Measured from its top: a button half under the one in the bar that stays counts as too small.
  await d.evaluate((e) => e.scrollTo({ top: 0, behavior: 'instant' }));
  await accessible(page, 'New jobs');
  clean(problems);
});

journey('New jobs: a check without an answer says so, with Retry, and never “nothing new” (#476)', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await page.route('**/api/postings/new*', (r) => r.fulfill({ status: 503, body: '{}' }));
  await page.reload();
  const button = page.locator('.newjobs-btn');
  await until(async () => (await button.innerText()) === 'New jobs ?', 'not known, and shown so');
  await button.click();
  const d = page.getByRole('dialog', { name: 'New jobs' });
  await d.getByRole('heading', { name: 'Could not check for new jobs' }).waitFor();
  await d.getByRole('alert').getByText(/Borderless did not answer/).waitFor();
  assert.equal(await d.getByText(/No new jobs|Nothing new/i).count(), 0);
  await d.getByRole('button', { name: 'Retry' }).click();
  await d.getByRole('heading', { name: 'Could not check for new jobs' }).waitFor();
  await page.unroute('**/api/postings/new*');
  await d.getByRole('button', { name: 'Retry' }).click();
  await d.getByRole('heading', { name: 'No new jobs since you last looked' }).waitFor();
  assert.equal(await d.getByRole('alert').count(), 0);
  assert.equal(await button.innerText(), 'New jobs');
  clean(problems, { errors: [/503/] });
});

journey('Watch: an employer with no openings stays on the watchlist', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  // Nothing open, so not in the list (#261); searching for it finds it.
  await page.locator('button.rn').first().waitFor();
  assert.equal(await page.locator('button.rn', { hasText: 'Quiet Company' }).count(), 0);
  await page.locator('header .search').fill('quiet');
  await pick(page, 'Quiet Company');
  await watchBtn(page).click();
  await until(async () => (await watchBtn(page).innerText()) === '★ Watching', 'watching');
  await page.locator('button.area', { hasText: 'Watchlist' }).click();
  await page.locator('section.main').getByText('Quiet Company').first().waitFor();
  await page.reload();
  await page.locator('section.main').getByText('Quiet Company').first().waitFor();
  clean(problems);
});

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
  // @ts-expect-error the page's own module, by its address there
  await until(() => page.evaluate(async (t) => JSON.stringify(await (await import('/store.js')).get('kv', 'tracker')).includes(t), title), 'the application saved');
  await page.reload();
  await page.locator('button.area', { hasText: 'Applications' }).click();
  await apps.getByRole('tab', { name: 'Submitted 1' }).click();
  await apps.getByText(title).first().waitFor();
  clean(problems, { outside: [/^https:\/\/jobs\.example\/globex\//] });
});

journey('reporting: a visitor sees no Report button (#199)', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await pick(page, 'Globex Anywhere');
  const row = aside(page).locator('.job').first();
  await row.getByRole('button', { name: 'Mark applied' }).waitFor();
  assert.equal(await row.getByRole('button', { name: '⚑ Report' }).count(), 0);
  clean(problems, { errors: [/status of 401/] });
});

journey('reporting: the signed-in owner files an issue through the server (GitHub stubbed)', async () => {
  const { page, problems } = await app({ kv: RETURNING, cookie: await fx.ownerCookie() });
  await pick(page, 'Globex Anywhere');
  const row = aside(page).locator('.job').first();
  const title = await row.locator('.jt a').innerText();
  await row.getByRole('button', { name: '⚑ Report' }).click();
  const d = page.getByRole('dialog', { name: 'Report a listing' });
  await d.getByText('Closed or dead link').click();
  await d.locator('textarea').fill('The link 404s');
  await d.getByRole('button', { name: 'Send report' }).click();
  await d.getByRole('link', { name: /^Issue #1000/ }).waitFor();
  assert.equal(fx.filed.length, 1);
  assert.match(fx.filed[0].title, new RegExp(title));
  assert.ok(fx.filed[0].labels.includes('listing:closed'));
  assert.match(fx.filed[0].body, /The link 404s/);
  clean(problems);
});

journey('new issue: the shortcut opens it, a pick on the page goes with it, Ctrl+Enter files it (#213, #214, #215)', async () => {
  const { page, problems } = await app({ kv: RETURNING, cookie: await fx.ownerCookie() });
  await page.locator('tbody th button.rn').first().waitFor();
  assert.equal(await page.locator('.nav .issue-btn').count(), 0, 'no New issue button in the bar');
  await signedIn(page);
  await page.keyboard.press('Alt+Shift+KeyI');
  const d = page.getByRole('dialog', { name: 'New issue' });
  await d.locator('#is-title').fill('Charts button does nothing');
  await d.locator('#is-body').fill('Steps in the picked part');
  await d.getByLabel('Kind').selectOption('enhancement');
  await d.getByRole('button', { name: 'Small issue' }).click();
  await d.getByRole('button', { name: 'Mockup' }).click();
  await d.getByRole('button', { name: 'Mockup' }).click(); // and off again
  await d.getByRole('textbox', { name: 'A tag of your own' }).fill('Phone layout');
  await d.getByRole('textbox', { name: 'A tag of your own' }).press('Enter');
  assert.equal(await d.getByRole('button', { name: 'phone layout' }).getAttribute('aria-pressed'), 'true');
  await d.getByRole('textbox', { name: 'A tag of your own' }).fill('not added yet');
  if (shots) await page.screenshot({ path: path.join(shots, 'issue-tags.png') });
  await d.getByRole('button', { name: '◎ Pick on the page' }).click();
  await page.getByRole('toolbar', { name: 'Pick parts of the page' }).waitFor();
  const target = page.locator('tbody th button.rn', { hasText: 'Northwind Remote' });
  const box = await target.boundingBox() as Box;
  const before = await page.locator('aside h2').first().innerText();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  assert.equal(await page.locator('aside h2').first().innerText(), before, 'picking did not click the row');
  await page.getByRole('toolbar', { name: 'Pick parts of the page' }).getByRole('button', { name: 'Done' }).click();
  await d.getByText('1 picked').waitFor();
  await d.getByRole('textbox', { name: 'Note for pick 1' }).fill('this one');
  const n = fx.filed.length;
  await d.locator('#is-body').press('Control+Enter');
  await page.locator('.toast', { hasText: /Filed as #/ }).waitFor();
  assert.equal(await d.isVisible(), false, 'the popup closed');
  const issue = fx.filed[n];
  assert.match(issue.body, /Selected on the page/);
  assert.match(issue.body, /Northwind Remote/);
  assert.match(issue.body, /Note: this one/);
  assert.deepEqual(issue.labels, ['from-app', 'feedback', 'feedback:enhancement', 'small issue', 'tag:phone layout', 'tag:not added yet']);
  clean(problems, NO_CAMERA);
});

journey('new issue: a pick brings a picture of what was picked, and the issue shows it without asking anything (#287, #292)', async () => {
  {
    const { page, problems } = await app({ kv: RETURNING, cookie: await fx.ownerCookie() });
    await page.evaluate(() => { navigator.mediaDevices.getDisplayMedia = () => { throw new Error('asked to share the tab'); }; });
    await page.locator('tbody th button.rn').first().waitFor();
    await signedIn(page);
    await page.keyboard.press('Alt+Shift+KeyI');
    const d = page.getByRole('dialog', { name: 'New issue' });
    await d.locator('#is-title').fill('This row looks wrong');
    await page.keyboard.press('Alt+Shift+KeyP');
    const bar = page.getByRole('toolbar', { name: 'Pick parts of the page' });
    await bar.waitFor();
    const box = await until(() => page.locator('tbody th button.rn', { hasText: 'Northwind Remote' }).boundingBox(), 'the row on screen'); // the list may be redrawing
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await bar.getByRole('button', { name: 'Done' }).click();
    // The picture of the pick (#287): the row and what is around it, not the picking tools.
    const shot = d.getByRole('img', { name: 'Picture of pick 1' });
    await shot.waitFor();
    const seen = await shot.evaluate(async (img: HTMLImageElement) => {
      await img.decode();
      const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
      const g = c.getContext('2d')!; g.drawImage(img, 0, 0);
      const colours = new Set(), d = g.getImageData(0, 0, c.width, c.height).data;
      for (let i = 0; i < d.length; i += 4 * 97) colours.add(`${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`);
      return { w: c.width, h: c.height, colours: colours.size };
    });
    assert.ok(seen.w >= 700 && seen.h >= 400 && seen.colours > 20, `a picture of the page, not a blank one: ${JSON.stringify(seen)}`);
    if (shots) { fs.mkdirSync(shots, { recursive: true }); fs.writeFileSync(path.join(shots, 'pick.webp'), Buffer.from((await shot.getAttribute('src'))!.split(',')[1], 'base64')); }
    const n = fx.filed.length;
    await d.locator('#is-title').press('Control+Enter');
    await page.locator('.toast', { hasText: /Filed as #/ }).waitFor();
    const issue = fx.filed[n];
    const [, address] = /!\[Picture of pick 1\]\((http[^)]+\/api\/issue-pictures\/[0-9a-f]{32})\)/.exec(issue.body) ?? [];
    assert.ok(address?.startsWith(fx.base), 'the issue shows the picture from this server');
    const got = await fetch(address);
    assert.equal(got.status, 200);
    assert.equal(got.headers.get('content-type'), 'image/webp');
    clean(problems);
  }
});

journey('new issue: an exact screenshot, taken by the browser once the tab is shared (#287)', async () => {
  // Sharing a tab needs the whole browser, not the headless shell; the flag presses "Share" for us.
  const full = await loadPlaywright().chromium.launch({ channel: 'chromium', args: ['--auto-accept-this-tab-capture'] });
  try {
    const { page, problems } = await openApp(full, fx.base, { kv: RETURNING, cookie: await fx.ownerCookie() });
    page.setDefaultTimeout(10_000);
    await page.locator('tbody th button.rn').first().waitFor();
    await signedIn(page);
    await page.keyboard.press('Alt+Shift+KeyI');
    const d = page.getByRole('dialog', { name: 'New issue' });
    await d.locator('#is-title').fill('This row looks wrong');
    await d.getByRole('button', { name: 'Exact screenshot' }).click();
    const bar = page.getByRole('toolbar', { name: 'Pick parts of the page' });
    await bar.waitFor();
    const box = await until(() => page.locator('tbody th button.rn', { hasText: 'Northwind Remote' }).boundingBox(), 'the row on screen'); // the list may be redrawing
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await bar.getByRole('button', { name: 'Done' }).click();
    // The picture of the pick (#287): the row and what is around it, not the picking tools.
    const shot = d.getByRole('img', { name: 'Picture of pick 1' });
    await shot.waitFor();
    const seen = await shot.evaluate(async (img: HTMLImageElement) => {
      await img.decode();
      const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
      const g = c.getContext('2d')!; g.drawImage(img, 0, 0);
      const colours = new Set(), d = g.getImageData(0, 0, c.width, c.height).data;
      for (let i = 0; i < d.length; i += 4 * 97) colours.add(`${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`);
      return { w: c.width, h: c.height, colours: colours.size };
    });
    assert.ok(seen.w >= 700 && seen.h >= 400 && seen.colours > 20, `a picture of the page, not a blank one: ${JSON.stringify(seen)}`);
    if (shots) { fs.mkdirSync(shots, { recursive: true }); fs.writeFileSync(path.join(shots, 'pick-exact.webp'), Buffer.from((await shot.getAttribute('src'))!.split(',')[1], 'base64')); }
    const n = fx.filed.length;
    await d.locator('#is-title').press('Control+Enter');
    await page.locator('.toast', { hasText: /Filed as #/ }).waitFor();
    const issue = fx.filed[n];
    const [, address] = /!\[Picture of pick 1\]\((http[^)]+\/api\/issue-pictures\/[0-9a-f]{32})\)/.exec(issue.body) ?? [];
    assert.ok(address?.startsWith(fx.base), 'the issue shows the picture from this server');
    const got = await fetch(address);
    assert.equal(got.status, 200);
    assert.equal(got.headers.get('content-type'), 'image/webp');
    clean(problems, NO_CAMERA);
  } finally { await full.close(); }
});

journey('pictures of picks: over a popup, a dragged area, and in the phone layout (#292)', async () => {
  const cookie = await fx.ownerCookie();
  const { page, problems } = await app({ kv: RETURNING, cookie });
  await page.locator('tbody th button.rn').first().waitFor();
  await signedIn(page);
  /** A picture's size and how many colours it has: a blank one has one. */
  const look = (img: Locator) => img.evaluate(async (el: HTMLImageElement) => {
    await el.decode();
    const c = document.createElement('canvas'); c.width = el.naturalWidth; c.height = el.naturalHeight;
    const g = c.getContext('2d')!; g.drawImage(el, 0, 0);
    const n = new Map(), d = g.getImageData(0, 0, c.width, c.height).data;
    for (let i = 0; i < d.length; i += 4 * 31) { const k = `${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`; n.set(k, (n.get(k) ?? 0) + 1); }
    return { w: c.width, h: c.height, colours: n.size };
  });
  const keep = async (img: Locator, name: string) => { if (shots) { fs.mkdirSync(shots, { recursive: true }); fs.writeFileSync(path.join(shots, name), Buffer.from((await img.getAttribute('src'))!.split(',')[1], 'base64')); } };
  await page.locator('button.area', { hasText: 'Applications' }).click();
  await page.getByRole('button', { name: /Résumés & letters/ }).click();
  await page.getByRole('heading', { name: 'Résumés and cover letters' }).waitFor();
  await page.keyboard.press('Alt+Shift+KeyP');
  const bar = page.getByRole('toolbar', { name: 'Pick parts of the page' });
  await bar.waitFor();
  await page.mouse.move(500, 200); await page.mouse.down(); await page.mouse.move(900, 420, { steps: 4 }); await page.mouse.up();
  await bar.getByText('1 picked').waitFor();
  await page.keyboard.press('Enter');
  const d = page.getByRole('dialog', { name: 'New issue' }), shot = d.getByRole('img', { name: 'Picture of pick 1' });
  await shot.waitFor();
  assert.ok((await look(shot)).colours > 8, 'the popup is in the picture');
  await keep(shot, 'pick-popup.webp');
  clean(problems);
  const phone = await app({ kv: RETURNING, cookie, width: 390, height: 844 });
  await phone.page.locator('button.mxr').first().waitFor();
  await until(async () => { await phone.page.keyboard.press('Alt+Shift+KeyP'); return phone.page.getByRole('toolbar', { name: 'Pick parts of the page' }).isVisible(); }, 'picking on the phone');
  await phone.page.mouse.click(120, 400);
  await phone.page.keyboard.press('Enter');
  const small = phone.page.getByRole('dialog', { name: 'New issue' }).getByRole('img', { name: 'Picture of pick 1' });
  await small.waitFor();
  assert.ok((await look(small)).colours > 8, 'the phone layout is in the picture');
  await keep(small, 'pick-phone.webp');
  clean(phone.problems);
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

journey('a company whose open roles are all in an office has no role to show, and counts none (#223, #511)', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await page.route('**/api/companies/cedarworks', async (route) => {
    const r = await route.fetch(), d = await r.json();
    d.open = d.open.map((j: object) => ({ ...j, workplace: 'onsite', location: 'Cebu City (on-site)' }));
    await route.fulfill({ response: r, json: d });
  });
  await pick(page, 'Cedar Works');
  const roles = aside(page).locator('section[data-sec="roles"]');
  await roles.getByText('No remote roles open right now.').waitFor();
  assert.equal(await roles.getByText(/office|hybrid/).count(), 0, 'nothing about the ones in an office');
  assert.equal(await roles.locator('.wnote, select').count(), 0, 'no Where or role-type control that cannot change anything');
  clean(problems);
});

journey('new issue over a popup: picking works inside Analytics, and Esc keeps the popup (#229)', async () => {
  const { page, problems } = await app({ kv: RETURNING, cookie: await fx.ownerCookie() });
  await page.locator('tbody th button.rn').first().waitFor();
  await more(page).click();
  await page.getByRole('button', { name: '▤ Analytics', exact: true }).click();
  const a = page.getByRole('dialog', { name: 'Analytics' });
  await a.getByRole('heading', { name: 'Your pipeline' }).waitFor();
  await signedIn(page);
  await page.keyboard.press('Alt+Shift+KeyI');
  const d = page.getByRole('dialog', { name: 'New issue' });
  await d.locator('#is-title').fill('Analytics is a lot');
  await d.getByRole('button', { name: '◎ Pick on the page' }).click();
  const bar = page.getByRole('toolbar', { name: 'Pick parts of the page' });
  await bar.waitFor();
  assert.ok(await a.isVisible(), 'Analytics stays open while picking');
  const box = await a.getByRole('heading', { name: 'Your pipeline' }).boundingBox() as Box;
  await page.mouse.click(box.x + 10, box.y + box.height / 2);
  await bar.getByText('1 picked').waitFor();
  const tab = await a.getByRole('tab', { name: 'History' }).boundingBox() as Box;
  await page.mouse.click(tab.x + tab.width / 2, tab.y + tab.height / 2);
  await bar.getByText('2 picked').waitFor();
  assert.equal(await a.getByRole('tab', { name: 'Overview' }).getAttribute('aria-selected'), 'true', 'picking did not switch the tab');
  await page.keyboard.press('Escape');
  await bar.waitFor({ state: 'hidden' });
  assert.ok(await a.isVisible(), 'Esc left picking, not Analytics');
  await d.getByRole('button', { name: '◎ Pick on the page' }).click();
  await bar.waitFor();
  await page.mouse.click(box.x + 10, box.y + box.height / 2);
  await bar.getByRole('button', { name: 'Done' }).click();
  await d.getByText('1 picked').waitFor();
  const n = fx.filed.length;
  await d.locator('#is-title').press('Control+Enter');
  await page.locator('.toast', { hasText: /Filed as #/ }).waitFor();
  assert.match(fx.filed[n].body, /Your pipeline/);
  clean(problems, NO_CAMERA);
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
  // @ts-expect-error the page's own module, by its address there
  await until(() => page.evaluate(async () => JSON.stringify(await (await import('/store.js')).get('kv', 'tracker')).includes('Principal Engineer')), 'the change saved');
  await page.reload();
  await page.locator('button.area', { hasText: 'Applications' }).click();
  await page.locator('.apps-tabs button', { hasText: 'Submitted' }).click();
  await page.locator('.apps-list li', { hasText: 'Principal Engineer' }).waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'apps.png') });
  clean(problems);
});

journey('analytics and a break: the top 40 in More, and a game that plays (#210, #212)', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await page.locator('tbody th button.rn').first().waitFor();
  await page.locator('tbody th button.rn', { hasText: 'Globex Anywhere' }).click();
  await more(page).click();
  await page.getByRole('button', { name: '▤ Analytics', exact: true }).click();
  const a = page.getByRole('dialog', { name: 'Analytics' });
  await a.getByRole('heading', { name: 'Your pipeline' }).waitFor();
  assert.equal(await a.locator('.a40g').count(), 0, 'the 40 numbers wait behind their tab');
  await a.getByRole('tab', { name: 'All 40 numbers' }).click();
  await a.getByRole('heading', { name: 'Top 40 job search analytics' }).waitFor();
  assert.equal(await a.locator('.a40g li').count(), 40);
  assert.equal(await a.locator('.a40g li', { hasText: 'Companies explored' }).locator('.av').innerText(), '1');
  await a.getByRole('button', { name: 'Close' }).click();
  await more(page).click();
  await page.getByRole('button', { name: '☕ Take a break', exact: true }).click();
  const g = page.getByRole('dialog', { name: 'Take a break' });
  await g.locator('.arc-card').first().waitFor(); // the games load when first opened (#279)
  assert.equal(await g.locator('.arc-card').count(), 9, 'articles, seven games and Surprise me');
  await g.getByRole('button', { name: /Bubble Pop/ }).click();
  const canvas = g.locator('canvas.arc-canvas');
  await canvas.waitFor();
  await canvas.click({ position: { x: 20, y: 20 } });
  await g.getByRole('button', { name: '❚❚ Pause' }).click();
  await g.getByRole('button', { name: '▶ Resume' }).waitFor();
  await g.getByRole('button', { name: '← Games' }).click();
  await g.getByRole('button', { name: /Surprise me/ }).waitFor();
  await g.getByRole('button', { name: 'Close' }).click();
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

journey('your data: export everything, erase it, then import brings the watchlist back (#158, #409)', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await pick(page, 'Northwind Remote');
  await watchBtn(page).click();
  await until(async () => (await watchBtn(page).innerText()) === '★ Watching', 'watching');

  let d = await yourData(page);
  // Erasing asks first: nothing goes on a single press, and there is a way back at each step.
  await d.getByRole('button', { name: 'Erase everything…' }).click();
  await d.getByText('This is supposed to delete everything. Do you want to export it first?').waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'erase.png') });
  await d.getByRole('button', { name: 'Cancel' }).click();
  await d.getByRole('button', { name: 'Erase everything…' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), d.getByRole('button', { name: 'Export it first' }).click()]);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bl-backup-')), download.suggestedFilename());
  await download.saveAs(file);
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(data.format, 'borderless-backup');
  assert.equal(data.kv.mine.watch.northwind, true);
  assert.equal(data.kv.apiKey, undefined);

  await d.getByText(/^Exported as borderless-backup-.*Check that it is in your downloads/).waitFor();
  const last = d.getByRole('button', { name: 'Erase everything now' });
  assert.equal(await last.isDisabled(), true, 'not before the word is typed');
  await accessible(page, 'the last question before erasing');
  problems.errors.length = 0; // axe itself tries an inline style here, which the page refuses
  await d.getByLabel('Type ERASE to confirm').fill('erase');
  await Promise.all([page.waitForEvent('load'), last.click()]);
  await page.getByRole('dialog', { name: 'How do you want to look for jobs?' }).getByRole('button', { name: 'Skip' }).click();
  await pick(page, 'Northwind Remote');
  assert.equal(await watchBtn(page).innerText(), '★ Watch', 'reset cleared the watchlist');

  d = await yourData(page);
  await page.locator('#d-file').setInputFiles(file);
  const preview = d.getByRole('region', { name: 'Backup preview' });
  await preview.getByText(/^Backup: borderless-backup-/).waitFor();
  await Promise.all([page.waitForEvent('load'), preview.getByRole('button', { name: 'Restore' }).click()]);
  await pick(page, 'Northwind Remote');
  await until(async () => (await watchBtn(page).innerText()) === '★ Watching', 'watching again after the restore');
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
  clean(problems);
});

journey('a tab still starting when another one resets drops its writes without an error', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await page.locator('tbody th button.rn').first().waitFor();
  const said = await page.evaluate(async () => {
    // Its own copy of the module: the app's would reload the page at the first dropped write.
    // @ts-expect-error the page's own module, by its address there
    const store = await import('/store.js?alone');
    await store.get('kv', 'profile');
    const db = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open('borderless'); r.onsuccess = () => ok(r.result); });
    await new Promise((ok) => { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put('another', 'dbGeneration'); tx.oncomplete = ok; });
    const tries = [];
    for (let i = 0; i < 2; i++) tries.push(await store.put('kv', 'x', 1).then(() => 'written', (e: Error) => [e.name, store.isReset(e)].join()));
    return tries;
  });
  assert.deepEqual(said, ['ResetError,true', 'ResetError,true']);
  clean(problems);
});

journey('Erase everything in one tab empties the other open tab too', async () => {
  const { page: a, context, problems } = await app({ kv: RETURNING });
  await pick(a, 'Northwind Remote');
  await watchBtn(a).click();
  await stored(a, 'northwind');
  const b = await context.newPage();
  await b.goto(fx.base + '/#northwind');
  await until(async () => (await watchBtn(b).innerText()) === '★ Watching', 'the second tab sees the watch');

  const d = await yourData(a);
  await d.getByRole('button', { name: 'Erase everything…' }).click();
  await d.getByRole('button', { name: 'Erase without a copy' }).click();
  await d.getByText('No copy is made.').waitFor();
  await d.getByLabel('Type ERASE to confirm').fill('ERASE');
  const bReloaded = b.waitForEvent('load');
  await Promise.all([a.waitForEvent('load'), d.getByRole('button', { name: 'Erase everything now' }).click()]);
  await bReloaded;
  // Both tabs start over: the setup is offered again and nothing is watched. Wait for it in both
  // before skipping it in either: a skip is saved for every tab, so a tab still loading would
  // read it and rightly not offer the setup any more.
  const setup = (p: Page) => p.getByRole('dialog', { name: 'How do you want to look for jobs?' });
  await Promise.all([a, b].map((p) => setup(p).waitFor()));
  for (const p of [a, b]) {
    await setup(p).getByRole('button', { name: 'Skip' }).click();
    await pick(p, 'Northwind Remote');
    await until(async () => (await watchBtn(p).innerText()) === '★ Watch', 'nothing watched');
  }
  clean(problems);
});

journey('error recovery: a failing API shows what failed and Try again / Retry work', async () => {
  const { page, context, problems } = await app({ kv: RETURNING });
  await page.locator('button.rn').first().waitFor();

  // The whole page's data.
  await context.route('**/api/pulse', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"boom"}' }));
  await page.evaluate(() => caches.delete('borderless-pulse')); // no copy from before (#405)
  await page.reload();
  await page.getByText('Could not load hiring data.').waitFor();
  // In the middle of the window, on a phone as well, with a button a thumb can hit (#539).
  for (const [width, height] of [[390, 844], [844, 390], [1400, 900]]) {
    await page.setViewportSize({ width, height });
    const box = (await page.locator('.boot').boundingBox())!, again = (await page.getByRole('button', { name: 'Try again' }).boundingBox())!;
    assert.ok(Math.abs(box.x + box.width / 2 - width / 2) < 2 && Math.abs(box.y + box.height / 2 - height / 2) < 2, `${width}x${height}: in the middle, not at ${box.x}, ${box.y}`);
    if (width < 1100) assert.ok(again.height >= 44, `${width}x${height}: Try again is ${again.height}px high`);
  }
  await context.unroute('**/api/pulse');
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.locator('button.rn', { hasText: 'Globex Anywhere' }).waitFor();

  // One company's details.
  await context.route('**/api/companies/globex', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"busy"}' }));
  await pick(page, 'Globex Anywhere');
  const alert = aside(page).getByRole('alert').filter({ hasText: 'could not be loaded' });
  await alert.waitFor();
  await context.unroute('**/api/companies/globex');
  await alert.getByRole('button', { name: 'Retry' }).click();
  await aside(page).getByText(/^35 (?:of \d+ )?open roles$/).waitFor();

  // New jobs failing to check does not break the page or lose the mark.
  await context.route('**/api/postings/new*', (r) => r.abort('failed'));
  await page.reload();
  await page.locator('button.rn').first().waitFor();

  // One posting: what failed, and another try in the same popup; the focus is never lost (#558).
  await pick(page, 'Northwind');
  await context.route(/\/api\/postings\/\d+$/, (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"The posting is not there now"}' }));
  await aside(page).locator('.job').first().getByRole('button', { name: 'Read', exact: true }).click();
  const posting = page.getByRole('dialog', { name: 'Posting' }), inside = () => posting.evaluate((el) => el.contains(document.activeElement));
  await posting.getByRole('alert').waitFor();
  assert.ok(await inside());
  await context.unroute(/\/api\/postings\/\d+$/);
  await posting.getByRole('button', { name: 'Try again' }).press('Enter');
  await posting.locator('.desc').waitFor();
  assert.ok(await inside(), 'the focus is still in the popup');
  await page.keyboard.press('Escape');
  clean(problems, { errors: [/status of 50[03]/, /ERR_FAILED/] });
});

for (const [width, height, phone] of [[390, 844, true], [820, 1180, true], [1100, 800, false]] as const) {
  journey(`layout at ${width}px: nothing overflows and the main tasks are reachable`, async () => {
    const { page, problems } = await app({ kv: RETURNING, width, height });
    const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (phone) {
      await page.locator('button.mxr', { hasText: 'Globex Anywhere' }).waitFor();
      assert.equal(await overflow(), 0, 'no sideways scroll');
      await page.locator('button.mxr', { hasText: 'Globex Anywhere' }).click();
      await page.getByRole('heading', { name: 'Globex Anywhere' }).first().waitFor();
      assert.equal(await overflow(), 0, 'no sideways scroll on a company');
      await page.goBack();
      for (const tab of ['Watchlist', 'Opportunities', 'Applications', 'Career', 'Intelligence', 'Discover']) {
        await page.getByRole('button', { name: tab, exact: true }).last().click();
        await page.waitForTimeout(150);
        assert.equal(await overflow(), 0, `no sideways scroll in ${tab}`);
      }
    } else {
      await page.locator('button.rn', { hasText: 'Globex Anywhere' }).click();
      await aside(page).getByText(/^35 (?:of \d+ )?open roles$/).waitFor();
      assert.equal(await overflow(), 0, 'no sideways scroll');
      for (const tab of ['Watchlist', 'Opportunities', 'Applications', 'Career', 'Intelligence', 'Discover']) {
        await page.locator('button.area', { hasText: tab }).click();
        assert.equal(await overflow(), 0, `no sideways scroll in ${tab}`);
      }
    }
    await page.locator('.newjobs-btn').click();
    await page.getByRole('dialog', { name: 'New jobs' }).waitFor();
    assert.equal(await overflow(), 0, 'no sideways scroll with New jobs open');
    clean(problems);
  });
}

journey('searching draws the list once you pause, and only what it changes; no letter is lost (#529)', async () => {
  for (const phone of [false, true]) {
    const { page, problems } = await app({ kv: RETURNING, ...(phone ? { width: 390, height: 844 } : {}) });
    const row = page.locator(phone ? 'button.mxr' : 'button.rn'), box = page.getByRole('searchbox', { name: 'Search companies' }), all = await until(() => row.count(), 'the list');
    await page.waitForTimeout(1500); // what starts late is drawn
    // Counts how often each part is drawn: its content is taken out and put in again.
    await page.evaluate((m) => {
      const root = m ? document.querySelector('.mb-host')!.shadowRoot! : document, w = window as unknown as { drawn: Record<string, number> };
      w.drawn = {};
      const parts: Record<string, Element | null> = m ? { tabs: root.querySelector('.tabbar'), bar: root.querySelector('.bar'), list: root.querySelector('.view') } : { aside: root.querySelector('aside[aria-label]'), nav: root.querySelector('nav'), list: root.querySelector('.body > :first-child') };
      for (const [k, el] of Object.entries(parts)) { if (!el) throw new Error(`no ${k}`); w.drawn[k] = 0; new MutationObserver((l) => { if (l.some((x) => x.target === el && x.addedNodes.length)) w.drawn[k]++; }).observe(el, { childList: true }); }
    }, phone);
    const drawn = () => page.evaluate(() => (window as unknown as { drawn: Record<string, number> }).drawn);
    await box.evaluate((el) => { (el as HTMLElement).dataset.was = 'here'; });
    await box.focus();
    for (const k of 'globx') { await page.keyboard.type(k); await page.waitForTimeout(15); }
    await until(async () => (await row.count()) === 0, 'no company by that name');
    const n = await drawn();
    assert.ok(n.list <= 2, `the list drawn ${n.list} times for five letters`);
    if (phone) assert.deepEqual([n.tabs, n.bar], [0, 0]); else assert.equal(n.nav, 0);
    // A letter put in the middle, and Enter at once: found with that letter, the caret where it was.
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.type('e');
    await page.keyboard.press('Enter');
    assert.equal(await row.count(), 1, 'Enter does not wait');
    assert.deepEqual(await box.evaluate((el) => [(el as HTMLInputElement).value, (el as HTMLInputElement).selectionStart, (el as HTMLElement).dataset.was]), ['globex', 5, 'here']);
    // The last letter right before a reload is kept.
    await box.fill('');
    await until(async () => (await row.count()) === all, 'all of them again');
    await page.evaluate((m) => {
      const el = (m ? document.querySelector('.mb-host')!.shadowRoot! : document).querySelector<HTMLInputElement>('input[type=search]')!;
      el.value = 'northwind'; el.dispatchEvent(new InputEvent('input', { bubbles: true })); location.reload();
    }, phone);
    await until(async () => (await box.inputValue().catch(() => '')) === 'northwind' && (await row.count()) === 1, 'the search is still there');
    clean(problems);
  }
});

journey('keyboard: search, pick a company and use dialogs without a mouse', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await page.locator('button.rn').first().waitFor();
  const focused = () => page.evaluate(() => { const e = document.activeElement!; return `${e.tagName.toLowerCase()}${e.className ? '.' + e.className.split(' ')[0] : ''}:${(e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 40)}`; });
  await page.locator('header .search').focus();
  await page.keyboard.type('globex');
  await until(async () => (await page.locator('button.rn').count()) === 1, 'one company left');
  // Tab moves on through the page to the company's row; Enter opens it.
  for (let i = 0; i < 40 && !(await focused()).startsWith('button.rn:Globex'); i++) await page.keyboard.press('Tab');
  assert.match(await focused(), /^button\.rn:Globex/);
  await page.keyboard.press('Enter');
  await aside(page).getByText(/^35 (?:of \d+ )?open roles$/).waitFor();

  // A dialog opened from the keyboard takes focus and gives it back on Escape.
  await page.locator('.newjobs-btn').focus();
  await page.keyboard.press('Enter');
  const d = page.getByRole('dialog', { name: 'New jobs' });
  await d.waitFor();
  assert.equal(await d.evaluate((el) => el.contains(document.activeElement)), true, 'focus is in the dialog');
  await page.keyboard.press('Escape');
  await d.waitFor({ state: 'hidden' });
  // Checked by the element, not its text: the button's label changes as New jobs re-counts, and
  // on a slow runner focus was once read mid-close (CI run 49967581735) before it landed back.
  await until(() => page.evaluate(() => document.activeElement?.classList.contains('newjobs-btn')), 'focus back on New jobs', 3000);
  clean(problems);
});

journey('keyboard: what you press keeps the focus when the page is drawn again (#473)', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await page.locator('button.rn').first().waitFor();
  const on = () => page.evaluate(() => { const e = document.activeElement!; return e === document.body ? 'the page' : (e.getAttribute('aria-label') || e.textContent || '').trim(); });
  const press = async (l: Locator, want: RegExp) => { await l.focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(150); assert.match(await on(), want); };
  // The header and the list's own controls.
  await press(page.locator('header .segs button', { hasText: 'Sourced' }), /^Sourced/);
  await page.locator('header .segs button').first().click();
  await pick(page, 'Globex Anywhere');
  // The company panel: a button whose words change, and one that is gone after the last press.
  await press(watchBtn(page), /Watching/);
  const row = aside(page).locator('.job').nth(1);
  await press(row.getByRole('button', { name: '☆ Save' }), /^★ Saved/);
  assert.equal(await row.evaluate((el) => el.contains(document.activeElement)), true, 'in the same row');
  await press(row.getByRole('button', { name: 'Mark applied' }), /^Applied/);

  // A note being written is not taken from under you by a refresh.
  const note = aside(page).locator('#note');
  if (!(await note.isVisible())) await aside(page).locator('[data-sec=note] summary').click();
  await note.focus();
  await page.keyboard.type('Ask about the tema');
  await note.evaluate((el) => { (el as HTMLTextAreaElement & { mark?: number }).mark = 1; });
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft');
  await page.locator('header .segs button').first().evaluate((b) => { (b as HTMLButtonElement).click(); });
  await page.keyboard.type('X');
  assert.equal(await note.inputValue(), 'Ask about the tXema');
  assert.equal(await note.evaluate((el) => (el as HTMLTextAreaElement & { mark?: number }).mark), 1, 'the same field, so undo still works');

  // A dialog opened from More gives the focus back to More, which is what is left of the menu.
  await more(page).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: '⚙ Preferences', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('dialog', { name: 'Your preferences' }).waitFor();
  await page.keyboard.press('Escape');
  await until(async () => /^More/.test(await on()), 'focus back on More');
  clean(problems);
});

for (const [where, size] of [['desktop', { width: 1280, height: 800 }], ['phone', { width: 390, height: 844 }]] as const) {
  journey(`Opportunities on ${where}: you can type a whole word, and what you save shows at once (#462, #477)`, async () => {
    const { page, problems } = await app({ ...size, kv: RETURNING });
    await page.locator('[data-co]').first().waitFor();
    await page.locator('[data-area=opportunities]').first().click();
    const q = page.getByRole('searchbox', { name: 'Search role titles or employers' });
    await q.click();
    for (const key of 'globex') { await page.keyboard.press(key); await page.waitForTimeout(80); }
    assert.equal(await q.inputValue(), 'globex');
    const g = page.locator('.opp-g');
    await until(async () => (await g.count()) === 1, 'one employer left');
    const rows = g.locator('.match');
    await rows.first().getByRole('button', { name: '☆ Save' }).focus();
    await page.keyboard.press('Enter');
    await rows.first().getByRole('button', { name: '★ Saved' }).waitFor();
    assert.equal(await page.evaluate(() => { let a = document.activeElement; while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement; return a?.textContent?.startsWith('★ Saved'); }), true, 'still on the button');
    if (where === 'phone') await rows.first().getByRole('button', { name: 'More actions' }).click();
    await rows.first().getByRole('button', { name: 'Mark applied' }).click();
    await page.locator('.match.ap').waitFor();
    await rows.first().getByRole('combobox', { name: 'What came back' }).waitFor();
    clean(problems);
  });
}

journey('phone: sheets and profiles hold the keyboard, and give it back (#474, #494)', async () => {
  const { page, problems } = await app({ width: 390, height: 844, kv: RETURNING });
  const row = page.locator('.mxr[data-co]').first();
  await row.waitFor();
  const on = () => page.evaluate(() => { let a = document.activeElement; while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
    return { text: (a?.getAttribute('aria-label') || a?.textContent || '').trim(), sheet: !!a?.closest('.sheet'), prof: !!a?.closest('.prof'), panel: !!a?.closest('.fpanel'), co: a?.getAttribute('data-co') ?? null, body: a === document.body }; });
  // The folded filters are not there for the keyboard.
  for (let i = 0; i < 30; i++) { await page.keyboard.press('Tab'); assert.equal((await on()).panel, false, 'never in the folded filters'); }

  const gear = page.getByRole('button', { name: /^(Settings and profile|Profile and title filters)$/ }).first();
  await gear.focus();
  await page.keyboard.press('Enter');
  await page.locator('.sheet.open').waitFor();
  assert.equal((await on()).sheet, true, 'the sheet has the focus');
  for (let i = 0; i < 60; i++) { await page.keyboard.press('Tab'); const at = await on(); assert.ok(at.sheet || at.body, `stays in the sheet, not on ${at.text}`); }
  await page.keyboard.press('Escape');
  await page.locator('.sheet.open').waitFor({ state: 'detached' });
  await until(async () => /^(Settings|Profile) and/.test((await on()).text), 'focus back on the gear');

  const id = await row.getAttribute('data-co');
  await row.focus();
  await page.keyboard.press('Enter');
  const prof = page.getByRole('dialog', { name: 'Company profile' });
  await prof.waitFor();
  assert.equal((await on()).prof, true, 'the profile has the focus');
  for (let i = 0; i < 40; i++) { await page.keyboard.press('Tab'); assert.equal((await on()).co, null, 'not in the list behind it'); }
  const watch = prof.getByRole('button', { name: /^Watch(ing)?$/ });
  await watch.focus();
  await page.keyboard.press('Enter');
  await prof.getByRole('button', { name: 'Watching', exact: true }).waitFor();
  assert.match((await on()).text, /Watching/);
  // The list behind it has the star already (#494).
  assert.equal(await page.locator(`.mxr[data-co="${id}"] .st`).count(), 1);
  await page.keyboard.press('Escape');
  await until(async () => (await on()).co === id, 'focus back on its row');
  clean(problems);
  // Last, as the check itself sets styles the page's rules refuse.
  await gear.click();
  await accessible(page, 'the phone settings');
});

journey('a popup: the name of a section stays right under the header, however tall that is (#557)', async () => {
  for (const width of [1400, 390]) {
    const { page, problems } = await app({ width, height: 844, kv: RETURNING });
    await page.locator('[data-co]').first().waitFor();
    if (width === 1400) await preferences(page);
    else { await page.getByRole('button', { name: /^(Settings and profile|Profile and title filters)$/ }).first().click(); await page.getByRole('button', { name: /^All preferences/ }).click(); }
    await page.getByRole('dialog', { name: 'Your preferences' }).waitFor();
    for (const long of [false, true]) {
      const gap = await page.evaluate(async (long) => {
        const el = document.querySelector('dialog.prefs')!, head = el.querySelector<HTMLElement>('.shead')!, h3 = el.querySelectorAll<HTMLElement>('section > h3.h')[1];
        if (long) head.querySelector('h2')!.textContent = 'Your preferences '.repeat(12);
        el.scrollTop = 0; el.scrollTop = h3.parentElement!.offsetTop + 60;
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        return Math.abs(Math.round(h3.getBoundingClientRect().top - head.getBoundingClientRect().bottom));
      }, long);
      assert.equal(gap, 0, `${width} px wide${long ? ', a title of several lines' : ''}`);
    }
    clean(problems);
  }
});

journey('theme: picking one recolours the page and survives a reload; Night Shift goes back', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const night = await bg();
  await more(page).click();
  await page.getByRole('button', { name: /Theme/ }).click();
  const d = page.getByRole('dialog', { name: 'Theme' });
  await d.locator('[data-theme="paper"]').click();
  await until(async () => (await page.locator('html').getAttribute('data-theme')) === 'paper', 'paper on <html>');
  assert.notEqual(await bg(), night);
  await page.reload();
  await page.locator('button.rn').first().waitFor();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'paper');
  await more(page).click();
  await page.getByRole('button', { name: /Theme/ }).click();
  await d.locator('[data-theme="night"]').click();
  await until(async () => (await page.locator('html').getAttribute('data-theme')) === null, 'night is the default');
  assert.equal(await bg(), night);
  clean(problems);
});

// The rules a machine can check of WCAG 2.2 AA (#250): contrast, names, roles, target sizes.
const axe = fs.readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
async function accessible(page: Page, where: string) {
  const cdp = await page.context().newCDPSession(page); // not addScriptTag: the page's CSP refuses it
  const { result, exceptionDetails } = await cdp.send('Runtime.evaluate', { awaitPromise: true, returnByValue: true,
    expression: `${axe};axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] }).then((r) => r.violations.flatMap((v) => v.nodes.map((n) => v.id + ': ' + n.html.slice(0, 160))))` });
  await cdp.detach();
  assert.equal(exceptionDetails, undefined, where);
  assert.deepEqual(result.value, [], `accessibility of ${where}`);
}

journey('accessibility: the main views and the plain pages pass the automatic checks', async () => {
  const { page } = await app({ kv: RETURNING });
  await page.locator('button.rn').first().waitFor();
  await accessible(page, 'the matrix');
  await page.locator('button.rn').first().click();
  await aside(page).getByRole('heading', { name: / open roles?$/ }).waitFor();
  await accessible(page, 'a company');
  const splitter = page.getByRole('separator', { name: 'Resize the company panel' });
  const width = Number(await splitter.getAttribute('aria-valuenow'));
  await splitter.focus();
  await page.keyboard.press('ArrowLeft');
  assert.ok(Number(await splitter.getAttribute('aria-valuenow')) > width, 'the splitter says how far it is');
  for (const p of ['about', 'features', 'quality', 'privacy', 'terms', 'visualize', 'typescript', 'wiring', 'backend']) {
    await page.goto(`${fx.base}/${p}`);
    await accessible(page, p);
  }
  const phone = (await app({ width: 390, height: 844, kv: RETURNING })).page;
  await phone.locator('[data-co]').first().waitFor();
  await accessible(phone, 'the phone matrix');
});

journey('the dot by a name: filled is sourced, hollow is unproven, orange is regional, in every theme (#472)', async () => {
  const { page } = await app({ kv: RETURNING });
  await page.locator('button.rn').first().waitFor();
  const { page: phone } = await app({ width: 390, height: 844, kv: RETURNING });
  await phone.locator('.mxr').first().waitFor();
  for (const theme of ['', 'departures', 'blueprint', 'dusk', 'terminal', 'paper', 'glacier']) for (const [where, p] of [['desktop', page], ['phone', phone]] as const) {
    const fills = await p.evaluate(([theme, where]) => {
      if (theme) document.documentElement.dataset.theme = theme; else delete document.documentElement.dataset.theme;
      const list = where === 'desktop' ? document.querySelector('table.mx tbody')! : [...document.querySelectorAll('*')].map((e) => e.shadowRoot?.querySelector('.mxr')).find(Boolean)!.parentElement!;
      const out: Record<string, string> = {};
      for (const s of ['s-ok', 's-req', 's-reg']) for (const k of ['k-high', 'k-medium', 'k-low', 'k-unverified']) {
        const row = document.createElement('div'); row.className = `${s} ${k}`;
        const dot = document.createElement('span'); dot.className = 'cg'; row.append(dot); list.append(row);
        out[`${s} ${k}`] = getComputedStyle(dot).backgroundColor; row.remove();
      }
      const hue = document.createElement('i'); hue.style.color = 'var(--orange)'; list.append(hue); out.orange = getComputedStyle(hue).color; hue.remove();
      return out;
    }, [theme, where]);
    const clear = 'rgba(0, 0, 0, 0)', at = `${where} ${theme || 'night'}`;
    for (const k of ['k-high', 'k-medium', 'k-low', 'k-unverified']) {
      assert.ok(![clear, fills.orange].includes(fills[`s-ok ${k}`]), `sourced is filled: ${k}, ${at}`);
      assert.equal(fills[`s-req ${k}`], clear, `unproven is hollow: ${k}, ${at}`);
      assert.equal(fills[`s-reg ${k}`], fills.orange, `regional is orange: ${k}, ${at}`);
    }
  }
});

journey('phone: a chosen theme colours the whole page, the company and the settings too, and stays readable (#528)', async () => {
  const { page, problems } = await app({ width: 390, height: 844, kv: RETURNING });
  for (const theme of ['paper', 'glacier', 'departures']) {
    await page.evaluate((t) => localStorage.setItem('borderless.theme', t), theme);
    await page.goto(fx.base + '/');
    await page.reload();
    await page.locator('.mxr').first().waitFor();
    const look = await page.evaluate(() => {
      const host = document.querySelector('.mb-host')!, one = (s: string) => getComputedStyle(host.shadowRoot!.querySelector(s)!);
      const probe = document.createElement('i'); document.body.append(probe);
      const token = (k: string) => { probe.style.color = `var(--${k})`; return getComputedStyle(probe).color; };
      const out = { host: getComputedStyle(host).backgroundColor, body: getComputedStyle(document.body).backgroundColor, sheet: one('.sheet').backgroundColor, panel: token('panel'), scheme: one('.sheet').colorScheme, page: getComputedStyle(document.documentElement).colorScheme };
      probe.remove();
      return out;
    });
    assert.equal(look.host, look.body, `${theme}: the phone layout has the page's background`);
    assert.equal(look.sheet, look.panel, `${theme}: the sheet too`);
    assert.equal(look.scheme, look.page, `${theme}: and its fields are light or dark with it`);
    // The text of the list on what is really behind it, through the shadow root: 1.09 to 1 in Paper once.
    const ratio = await page.evaluate(() => {
      const row = document.querySelector('.mb-host')!.shadowRoot!.querySelector('.mxr')!, nums = (c: string) => c.match(/[\d.]+/g)!.map(Number);
      let el: Element | null = row, back = 'rgba(0, 0, 0, 0)';
      while (el && nums(back)[3] === 0) { back = getComputedStyle(el).backgroundColor; el = el.parentElement ?? (el.getRootNode() as ShadowRoot).host ?? null; }
      const light = (c: string) => { const [r, g, b] = nums(c).map((v) => { const x = v / 255; return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
      const [a, b] = [light(getComputedStyle(row).color), light(back)].sort((x, y) => y - x);
      return (a + .05) / (b + .05);
    });
    assert.ok(ratio > 7, `${theme}: the list has a contrast of ${ratio.toFixed(2)} to 1`);
    clean(problems);
    await accessible(page, `the phone list in ${theme}`);
    for (const area of ['opportunities', 'career', 'intelligence']) { await page.locator(`.tabbar [data-area="${area}"]`).click(); await accessible(page, `${area} on a phone in ${theme}`); }
    await page.goto(fx.base + '/#northwind');
    await page.locator('.prof.open h1').waitFor();
    await accessible(page, `a company on a phone in ${theme}`);
    problems.errors.length = 0; // axe itself tries an inline style here, which the page refuses
  }
});

journey('nothing jumps while the page loads, and a reminder takes no room from what you read (#539)', async () => {
  const due = Object.fromEntries([1, 2, 3].map((i) => [`x${i}`, { id: null, title: `Role ${i}`, companyName: 'Acme', url: `https://x.test/${i}`, appliedAt: NOW, status: 'applied', savedAt: NOW }]));
  for (const [width, height] of [[1400, 900], [820, 900], [390, 844], [844, 390]]) {
    const { page, problems } = await app({ width, height, kv: { ...RETURNING, tracker: { jobs: due, opens: [], browse: {}, away: {} }, focus: { goalOn: true, goal: 2 } } });
    await page.addInitScript(() => {
      const w = window as unknown as { shifts: number[] }; w.shifts = [];
      new PerformanceObserver((l) => { for (const e of l.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) if (!e.hadRecentInput) w.shifts.push(e.value); }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.reload();
    await page.locator('.focus-banner', { hasText: 'Goal reached' }).waitFor();
    await page.waitForTimeout(900); // New jobs is counted a moment after the page is drawn
    const moved = await page.evaluate(() => (window as unknown as { shifts: number[] }).shifts.reduce((a, v) => a + v, 0));
    assert.ok(moved < .005, `${width}x${height}: the page moved by ${moved.toFixed(4)}`);
    clean(problems);
  }
});

journey('notices: two at once are both in sight with their Undo, and those at the bottom cover neither each other nor Chat (#540)', async () => {
  const boxes = (page: Page, sel: string) => page.locator(sel).evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; }).filter((r) => r.bottom > r.top));
  const apart = (all: { top: number; bottom: number; left: number; right: number }[], what: string) => { for (const [i, a] of all.entries()) for (const b of all.slice(i + 1)) assert.ok(a.bottom <= b.top + .5 || b.bottom <= a.top + .5 || a.right <= b.left + .5 || b.right <= a.left + .5, `${what}: ${JSON.stringify([a, b])}`); };
  for (const size of [{ width: 1400, height: 900 }, { width: 390, height: 844 }]) {
    const phone = size.width < 820;
    const { page, context, problems } = await app({ ...size, kv: { ...RETURNING, settings: { keyMode: 'device', apiKey: 'sk-ant-test-0000' } } });
    const open = async (name: string) => { if (phone) { await page.locator('button.mxr', { hasText: name }).click(); await page.locator('.prof.open').getByRole('heading', { name }).first().waitFor(); } else await pick(page, name); };
    const hide = () => (phone ? page.locator('.prof.open') : aside(page)).getByRole('button', { name: 'Hide', exact: true }).click();
    for (const name of ['Northwind Remote', 'Globex Anywhere']) { await open(name); await hide(); if (phone) await page.locator('.prof.open .back').click(); }
    const toasts = page.locator('.toast', { hasText: 'is hidden in this browser' });
    await until(async () => (await toasts.count()) === 2, 'both notices');
    await page.waitForTimeout(300); // they slide in
    apart(await boxes(page, '.toast'), 'the notices');
    // Each Undo does its own, the one that came first as well.
    for (const name of ['Northwind Remote', 'Globex Anywhere']) { await toasts.filter({ hasText: name }).getByRole('button', { name: 'Undo' }).click(); await page.locator(phone ? 'button.mxr' : 'button.rn', { hasText: name }).waitFor(); }
    // A new version is there: the bar, ✦ Ask and the tab bar each have their own place, and in Chat it lies under what you write.
    await page.locator('.build-bar').waitFor({ state: 'attached' });
    let builds = 0;
    await context.route('**/api/build', (x) => x.fulfill({ json: { build: `the-next-one-${++builds}` } }));
    await context.route('**/js/gone-*.js', (x) => x.fulfill({ status: 404, body: '' }));
    await until(async () => { await page.evaluate(() => { const s = document.createElement('link'); s.rel = 'modulepreload'; s.href = `/js/gone-${Math.floor(Math.random() * 1e9)}.js`; document.head.append(s); }); await page.waitForTimeout(200); return page.locator('.build-bar').isVisible(); }, 'the bar for a new version');
    apart(await boxes(page, '.build-bar, .ask-float, .tabbar, .appfoot'), 'at the bottom');
    await page.locator('.chat-btn, .chatb').first().click();
    await rowsIn(page).first().waitFor();
    await until(async () => page.evaluate(() => document.querySelector('.ct')!.getBoundingClientRect().bottom <= document.querySelector('.build-bar')!.getBoundingClientRect().top), 'Chat ends above the bar');
    assert.ok(await page.locator('.build-bar button').isVisible(), 'and the bar can still be pressed');
    problems.errors.length = 0; // the missing file, which is how a new version is noticed here
  }
});

journey('phone: a company you hide is gone from the list when you go back, and comes back from there (#522)', async () => {
  const { page, problems } = await app({ width: 390, height: 844, kv: RETURNING });
  const row = page.locator('button.mxr', { hasText: 'Northwind Remote' }), prof = page.locator('.prof.open');
  await row.click();
  await prof.getByRole('button', { name: 'Hide', exact: true }).click();
  await prof.getByText(/^You hid Northwind Remote/).waitFor();
  await page.goBack();
  await prof.waitFor({ state: 'detached' });
  assert.equal(await row.count(), 0, 'out of the list');
  await page.locator('.chip', { hasText: /^All ?8$/ }).waitFor(); // and out of the counts
  const away = page.locator('.away-list');
  await away.locator('summary', { hasText: '1 employer' }).click();
  const back = away.getByRole('button', { name: 'Show Northwind Remote again' });
  assert.ok((await back.boundingBox())!.height >= 40, 'big enough for a thumb');
  await usable(page, problems, 'the employers you hid, on a phone');
  if (shots) await page.screenshot({ path: path.join(shots, 'phone-hidden.png'), fullPage: true });
  await back.click();
  await row.waitFor();
  assert.equal(await away.count(), 0);
  clean(problems);
});

journey('accessibility: AI settings and the Paper theme (#495)', async () => {
  const { page } = await app({ kv: RETURNING });
  await page.locator('button.rn').first().waitFor();
  const d = await settings(page);
  await d.getByRole('combobox', { name: 'How your key is kept' }).waitFor();
  await accessible(page, 'AI settings');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'paper'; });
  await accessible(page, 'AI settings on Paper');
  await page.keyboard.press('Escape');
  await accessible(page, 'the matrix on Paper');
});

journey('a dead link: the 404 page hides an island to find, by hand or shown', async () => {
  const { page } = await app({ kv: RETURNING }); // not clean(): the browser logs the 404 itself
  assert.equal((await page.goto(`${fx.base}/jobs/long-gone`))!.status(), 404);
  await page.getByText('/jobs/long-gone').waitFor();
  const word = page.getByRole('status');
  await word.getByText('Drag the globe').waitFor();
  await page.getByRole('application').press('ArrowRight');
  await word.getByText(/pulse/).waitFor();
  await accessible(page, 'the 404 page');
  await page.getByRole('button', { name: 'Show me where it is' }).click();
  await word.getByText(/404 Island/).waitFor();
  await page.getByRole('button', { name: 'Lose it again' }).click();
  await word.getByText('Drag the globe').waitFor();
  await page.getByRole('link', { name: 'See who is hiring' }).click();
  await page.locator('button.rn').first().waitFor();
});

journey('employers with nothing open are left out, said, and one click away (#261); sort by smallest (#258)', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  const names = () => page.locator('button.rn').allInnerTexts();
  await page.locator('button.rn').first().waitFor();
  assert.ok(!(await names()).some((n) => /Quiet Company|Pagehouse/.test(n)));
  await page.getByText(/2 more have none, or none that could be read/).waitFor();
  await page.getByRole('button', { name: 'Show them too' }).click();
  await page.locator('button.rn', { hasText: 'Quiet Company' }).waitFor();
  await page.getByRole('combobox', { name: /sort/i }).first().selectOption({ value: 'sizeUp' });
  await until(async () => /^(Alder|Dogwood)/.test((await names())[0]), 'the 11-50 employers first');
  clean(problems);
});

journey('Trends: the same month at another company opens on the first click', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await page.locator('button.rn').first().waitFor();
  await page.getByRole('button', { name: 'Intelligence' }).click();
  await page.getByRole('button', { name: 'Trends', exact: true }).click();
  await page.locator('.trends').getByRole('button', { name: 'Shown' }).click();
  const rows = page.locator('.trends tbody tr:not(.drill):has(button.m)');
  await rows.nth(1).waitFor();
  await rows.nth(0).locator('button.m').last().click();
  const drill = page.locator('.trends tr.drill .lbl');
  const first = await drill.textContent();
  await rows.nth(1).locator('button.m').last().click();
  await until(async () => (await drill.count()) === 1 && (await drill.textContent()) !== first, 'the second company’s month is open');
  clean(problems);
});

journey('a window that gets narrow while the data loads still starts, in the phone layout', async () => {
  const { context, page, problems } = await app({ kv: RETURNING });
  await page.locator('button.rn').first().waitFor();
  await page.evaluate(() => caches.delete('borderless-pulse')); // as on a first visit: with a copy there is no wait (#405)
  const late = await context.newPage();
  let go = () => {};
  const held = new Promise<void>((ok) => { go = ok; });
  let asked = false;
  await late.route('**/api/pulse', async (route) => { asked = true; await held; await route.continue(); });
  await late.addInitScript(() => {
    const real = window.matchMedia;
    window.matchMedia = (q) => { if (q === '(max-width: 820px)') (window as any).widthRead = true; return real.call(window, q); };
  });
  await late.goto(`${fx.base}/`, { waitUntil: 'commit' });
  await until(() => asked, 'the data was asked for');
  await until(() => late.evaluate(() => (window as any).widthRead), 'the page looked at the width');
  await late.setViewportSize({ width: 390, height: 844 });
  go();
  await late.locator('[data-co]').first().waitFor();
  await page.close();
  clean(problems);
});

journey('a deploy while a tab is open or a page arrives: what is gone from the server says so or is asked for again (#346)', async () => {
  const { page, context, problems } = await app({ kv: RETURNING });
  await page.locator('.build-bar').waitFor({ state: 'attached' }); // from here the tab looks out for what is gone
  // The new version has another arcade, so the one this tab knows is a 404.
  await context.route('**/js/arcade-*.js', (x) => x.fulfill({ status: 404, contentType: 'text/plain', body: 'Not found\n' }));
  // Another build each time: on a busy machine the tab may still be asking which one it came with.
  let builds = 0;
  await context.route('**/api/build', (x) => x.fulfill({ json: { build: `the-next-one-${++builds}` } }));
  await page.evaluate(() => { const s = document.createElement('link'); s.rel = 'modulepreload'; s.href = '/js/arcade-OLD.js'; document.head.append(s); });
  await page.locator('.build-bar button').waitFor();
  // A page whose script went while it was on its way tries once more by itself.
  const late = await context.newPage();
  let asked = 0;
  await late.route('**/js/boot-*.js', (x) => (++asked === 1 ? x.fulfill({ status: 404, contentType: 'text/plain', body: 'Not found\n' }) : x.continue()));
  await late.goto(`${fx.base}/`, { waitUntil: 'commit' });
  await late.locator('[data-co]').first().waitFor();
  await late.route('**/js/boot-*.js', (x) => { asked++; return x.fulfill({ status: 404, contentType: 'text/plain', body: 'Not found\n' }); });
  asked = 0;
  await late.goto(`${fx.base}/?again`);
  await late.waitForTimeout(1500);
  assert.equal(asked, 2, 'once more, not again and again');
  clean(problems, { errors: [/status of 404/] });
});

journey('citizenship: a US citizen has one switch for US-only roles, and it holds (#255)', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await pick(page, 'Northwind Remote');
  await aside(page).getByText(/^54 (?:of \d+ )?open roles$/).waitFor();
  const d = await preferences(page);
  await d.getByLabel('Citizenship', { exact: false }).first().fill('United States');
  await d.getByRole('button', { name: 'Save preferences' }).click();
  await d.getByText(/^Saved in this browser/).waitFor();
  await d.getByRole('button', { name: 'Close' }).click();
  assert.equal(await whereCtl(page).getByRole('button', { name: /US-only/ }).count(), 1);
  await whereCtl(page).getByRole('button', { name: '+ US-only · 27' }).click();
  await aside(page).getByText(/^81 (?:of \d+ )?open roles$/).waitFor();
  await aside(page).getByRole('button', { name: 'Use it in every list' }).click(); // until then it is for this panel (#510)
  await aside(page).getByText('For this panel only.').waitFor({ state: 'detached' });
  await page.reload();
  await pick(page, 'Northwind Remote');
  await aside(page).getByText(/^81 (?:of \d+ )?open roles$/).waitFor();
  clean(problems);
});

journey('look ahead: pick a month, open an employer, see what to prepare (#262, #263)', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await page.locator('button.rn').first().waitFor();
  await page.locator('.nav').getByRole('button', { name: 'Look ahead' }).click();
  await page.getByText('Look ahead · January 2027').waitFor();
  const months = page.getByRole('group', { name: 'Month to look ahead to' });
  assert.equal(await months.getByRole('button').count(), 12);
  await months.getByRole('button', { name: 'Dec 27' }).click();
  await page.getByText('Look ahead · December 2027').waitFor();
  await page.locator('.ahead').getByRole('button', { name: 'Northwind Remote' }).click();
  const prep = aside(page).locator('section[data-sec="prepare"]');
  assert.equal(await prep.getByText('Learn how they work').isVisible(), false, 'one line until it is opened (#438)');
  await prep.locator('summary').first().click();
  await prep.getByText('Ideas to prepare').waitFor();
  await prep.getByText('Learn how they work').waitFor();
  assert.equal(await prep.getByRole('button', { name: '✦ Ideas from Claude' }).count(), 0, 'no Claude button without a key');
  clean(problems);
});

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

const JORDAN = {
  name: 'Jordan Sample', headline: 'Backend Engineer', contact: ['jordan@samplemail.org', '+1 415 555 2671', 'Lisbon, Portugal'],
  summary: 'Backend engineer who builds APIs with Node.js and PostgreSQL.',
  experience: [
    { role: 'Backend Engineer', company: 'Umbrella Health', location: 'Remote', dates: 'Mar 2021 - Present', bullets: ['Built a Node.js and PostgreSQL billing API that handles 2 million invoices a month.', 'Reduced page load time by 45% in the React dashboard.'] },
    { role: 'Web Developer', company: 'Acme Tools', location: 'Lisbon', dates: 'Jun 2017 - Feb 2021', bullets: ['Developed REST APIs in JavaScript for 1,200 shops.'] },
  ],
  skills: [{ group: 'Languages', items: ['JavaScript', 'SQL'] }, { group: 'Tools', items: ['Node.js', 'React', 'PostgreSQL'] }],
  education: ['BSc Computer Science, University of Lisbon, 2017'], other: [], missing: ['Kubernetes'], conflicts: ['General says Mar 2021 for Umbrella Health, Acme.pdf says Mar 2020.'],
};
const JORDAN_TEXT = 'Jordan Sample\nBackend Engineer\njordan@samplemail.org, +1 415 555 2671, Lisbon, Portugal\nI build APIs with Node.js and PostgreSQL.\nUmbrella Health, Remote. Backend Engineer. Mar 2021 - Present\nBuilt a Node.js and PostgreSQL billing API, 2 million invoices a month. Cut React dashboard load time by 45%.\nAcme Tools, Lisbon. Web Developer. Jun 2017 - Feb 2021\nREST APIs in JavaScript for 1,200 shops.\nSkills: JavaScript, SQL, Node.js, React, PostgreSQL\nBSc Computer Science, University of Lisbon, 2017';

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
  await d.getByText(/Nothing you gave it says: the number 70/).waitFor();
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

journey('the name at the top left goes back to the first view, on desktop and phone (#338)', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await page.locator('button.area', { hasText: 'Applications' }).click();
  await page.locator('header a.brand').click();
  await until(async () => (await page.locator('button.area[aria-current=page]').textContent()) === 'Discover', 'Discover again');
  await page.goBack();
  await until(async () => /^Applications/.test(await page.locator('button.area[aria-current=page]').textContent() as string), 'and Back works');
  clean(problems);
});

const metBefore = { jobs: { m1: { key: 'm1', title: 'Platform Engineer', companyName: 'Acme Remote', source: 'you', url: 'https://boards.greenhouse.io/acme/jobs/1', appliedAt: '2026-12-10T09:00:00Z', events: [{ type: 'submitted', at: '2026-12-10T09:00:00Z' }], prepMs: 0 } }, opens: [], browse: {}, applyFix: { at: '2026-01-01', keys: [], done: true, ordered: true } };

journey('a hiring system you met before is named on the company and the posting, and leads to what is known (#330)', async () => {
  const { page, problems } = await app({ kv: { ...RETURNING, tracker: metBefore } });
  await pick(page, 'Northwind');
  await aside(page).getByText('You previously applied to Acme Remote, which also uses Greenhouse.').waitFor();
  await aside(page).locator('.job').first().getByRole('button', { name: 'Read', exact: true }).click();
  const d = page.locator('dialog.posting');
  await d.getByText('Shared hiring platform detected').click();
  await d.getByText(/shared rejection data has not been established/).waitFor();
  await d.getByRole('button', { name: /What is known/ }).click();
  await page.getByRole('heading', { name: 'Hiring systems' }).waitFor();
  assert.equal(await page.locator('dialog[open]').count(), 0);
  await page.locator('.hs-s', { hasText: 'Greenhouse' }).locator('summary').click();
  await page.locator('.hs-e').getByRole('button', { name: /Northwind/ }).waitFor();
  await accessible(page, 'Hiring systems');
  clean(problems);
});

journey('phone: from a posting opened in Chat, the hiring system note leaves Chat for the Hiring systems view (#559)', async () => {
  const { page, problems } = await app({ width: 390, height: 844, kv: { ...RETURNING, tracker: metBefore } });
  await page.getByRole('button', { name: 'Chat', exact: true }).click();
  await rowsIn(page).filter({ hasText: 'Northwind' }).first().click();
  await page.locator('.ct-chips').getByRole('button', { name: 'Whole posting' }).click();
  const d = page.getByRole('dialog', { name: 'Posting' });
  await d.getByText('Shared hiring platform detected').click();
  await d.getByRole('button', { name: /What is known/ }).click();
  await page.getByRole('heading', { name: 'Hiring systems' }).waitFor();
  assert.equal(await page.locator('.ct').isVisible(), false, 'Chat does not cover it');
  clean(problems);
});

journey('phone: the hiring system note opens the Hiring systems view (#330)', async () => {
  const { page, problems } = await app({ width: 390, height: 844, hash: '#northwind', kv: { ...RETURNING, tracker: metBefore } });
  await page.getByText('Shared hiring platform detected').click();
  await page.getByRole('button', { name: /What is known/ }).click();
  await page.getByRole('heading', { name: 'Hiring systems' }).waitFor();
  clean(problems);
});

journey('the version number opens the changelog (#326)', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await page.locator('a.ver').click();
  await page.getByRole('heading', { name: 'What’s new.' }).waitFor();
  await page.getByRole('heading', { name: 'Much faster to open' }).waitFor();
  clean(problems);
});

/** Applications in a tracker: [day, title, what came back]. */
const trackerOf = (list: [day: string, title: string, back?: string, o?: object][]) => ({ jobs: Object.fromEntries(list.map(([day, title, back, o], i) => [`mine:${i}`, { key: `mine:${i}`, source: 'you', title, companyName: `Employer ${i}`, appliedAt: `${day}T12:00:00Z`, prepMs: 0, events: [{ type: 'submitted', at: `${day}T12:00:00Z` }, ...(back ? [{ type: back, at: '2026-12-12T12:00:00Z' }] : [])], ...o }])), opens: [], browse: {} });

const kvOf = (page: Page, key: string) => page.evaluate((k) => new Promise<any>((ok) => { const r = indexedDB.open('borderless'); r.onsuccess = () => { const g = r.result.transaction('kv').objectStore('kv').get(k); g.onsuccess = () => { r.result.close(); ok(g.result ?? {}); }; }; }), key);
/** Lets so many seconds of a break go by at once: it counts on performance.now(), and the time of day stands still here. */
const pass = (page: Page, seconds: number) => page.evaluate((s) => { const was = performance.now.bind(performance); performance.now = () => was() + s * 1000; }, seconds);
journey('a break: starts by itself, something else each minute, no way out before its time, a reload included, and never over a dialog (#413, #516)', async () => {
  const day = '2026-12-17', browse = { [day]: 1600 }, card = (page: Page) => page.locator('dialog.brk');
  for (const size of [{}, { width: 390, height: 844 }]) {
    const { page, problems } = await app({ ...size, kv: { ...RETURNING, tracker: { ...trackerOf([]), browse }, habits: { done: { '2026-12-16': Object.fromEntries(ACTIVITIES.map((a) => [a.id, 1])) } } } });
    const b = card(page);
    await b.waitFor();
    assert.match(await b.innerText(), /looking for a job for 26 minutes[\s\S]*Minute 1 of 5[\s\S]*Breathe slowly[\s\S]*[45]:\d\d[\s\S]*Next: /);
    const box = (await b.boundingBox())!, view = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    assert.deepEqual([box.width, box.height], [view.width, view.height], 'the whole screen');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'nothing runs off the side');
    if (shots) await page.screenshot({ path: path.join(shots, `break-${size.width ?? 'wide'}.png`) });
    await accessible(page, 'a break');
    problems.errors.length = 0;
    // Nothing to press, and Escape does not close it, however often.
    assert.equal(await b.locator('button, a').count(), 0);
    for (let i = 0; i < 4; i++) await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    assert.ok(await b.isVisible(), 'still there after Escape');
    await pass(page, 62);
    await b.getByText('Minute 2 of 5').waitFor();
    assert.ok(ACTIVITIES.filter((a) => a.stretch).map((a) => a.title).includes(await b.locator('h2').innerText()), 'then a stretch');
    const second = await b.locator('h2').innerText();
    // A reload does not end it. (The time of day stands still here, so it is all to do again, with the same plan.)
    await page.reload();
    await b.getByText('Your break goes on.').waitFor();
    await pass(page, 62);
    await b.getByText('Minute 2 of 5').waitFor();
    assert.equal(await b.locator('h2').innerText(), second, 'the same plan');
    await pass(page, 240);
    await b.getByText(/Your break is over\. Breaks on 2 days of searching in a row\./).waitFor();
    await b.getByRole('button', { name: 'Back to it' }).click();
    await until(async () => !(await b.isVisible()), 'the break is over');
    await until(async () => (await kvOf(page, 'focus')).mark.s >= 1600, 'the timer starts again');
    const kept = await kvOf(page, 'habits');
    assert.ok(kept.done[day].breathe >= 1);
    assert.equal((await kvOf(page, 'focus')).breakUntil, 0);
    clean(problems);
    await page.close();
  }
  // By applications, with only a thing of your own to do.
  const { page, problems } = await app({ kv: { ...RETURNING, focus: { work: 90, rest: 1, apps: 3, level: 'line', snoozeTo: 9999 }, tracker: { ...trackerOf([[day, 'One'], [day, 'Two'], [day, 'Three']]), browse: { [day]: 700 } }, habits: { offCats: ['body', 'people', 'mind', 'space'], mine: [{ id: 'my:a', title: 'Water the plants', every: 0 }] } } });
  const b = card(page);
  await b.waitFor();
  assert.match(await b.innerText(), /3 applications since your last break[\s\S]*Minute 1 of 1[\s\S]*Water the plants/);
  await pass(page, 61);
  await b.getByRole('button', { name: 'Back to it' }).click();
  // Your own reminder, added in Focus; the kinds you turn off are kept.
  await page.locator('button.area', { hasText: 'Applications' }).click();
  await page.locator('.focus-btn').click();
  const f = page.getByRole('dialog', { name: 'Focus' });
  await f.getByLabel('A reminder of your own').fill('Call my mother');
  await f.getByLabel('When').selectOption('45');
  await f.getByRole('button', { name: 'Save' }).click();
  assert.equal(await f.getByLabel('A reminder of your own').inputValue(), 'Call my mother', 'saving the rest keeps what is half typed');
  await f.getByRole('button', { name: 'Add', exact: true }).click();
  await f.getByText('every 45 minutes of searching').waitFor();
  await f.getByLabel('A clear head').check();
  await until(async () => { const H = await kvOf(page, 'habits'); return H.mine.length === 2 && !H.offCats.includes('mind'); }, 'both are saved');
  if (shots) { await f.getByText('Your own reminders').scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(shots, 'break-focus.png') }); }
  await accessible(page, 'Focus with habits');
  problems.errors.length = 0;
  // Asked for: the same break.
  await f.getByRole('button', { name: 'Take a break now' }).click();
  await b.getByText('A break, because you said so.').waitFor();
  assert.equal(await b.locator('button').count(), 0);
  await pass(page, 61);
  await b.getByRole('button', { name: 'Back to it' }).click();
  clean(problems);
  // Never over a dialog: due while Focus is open, it is a line at the top, and starts once Focus is closed.
  const busy = await app({ kv: { ...RETURNING, focus: { breaks: false }, tracker: { ...trackerOf([]), browse: { [day]: 1600 } } } });
  await busy.page.locator('button.area', { hasText: 'Applications' }).click();
  await busy.page.locator('.focus-btn').click();
  const d = busy.page.getByRole('dialog', { name: 'Focus' });
  await d.getByLabel('Start breaks by themselves').check();
  await d.getByRole('button', { name: 'Save' }).click();
  await busy.page.locator('.focus-banner.work').getByText(/Your 5-minute break starts as soon as you are done here/).waitFor();
  assert.equal(await busy.page.locator('.focus-banner.work button').count(), 0);
  assert.equal(await card(busy.page).count(), 0);
  await d.getByRole('button', { name: 'Close' }).click();
  await card(busy.page).waitFor({ timeout: 25_000 });
  clean(busy.problems);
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

journey('an article’s summary: no stray word, and a key deleted meanwhile stays out of the message (#315, #316)', async () => {
  const { page, context, problems } = await app();
  const KEY = 'sk-other-shape-0123456789';
  let fail = false;
  await context.route('https://api.anthropic.com/**', async (route) => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (fail) return route.fulfill({ status: 400, headers, contentType: 'application/json', body: JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: `No luck with ${KEY} today` } }) });
    return route.fulfill({ status: 200, headers, contentType: 'application/json', body: JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: 'text', text: JSON.stringify({ summary: 'Acme opened an office.', points: [], fetched: true }) }] }) });
  });
  // The key is there when the button is pressed and gone right after.
  const ask = (n: number) => page.evaluate(async ([key, n]) => {
    // @ts-expect-error the page's own module, by its address there
    const { summaryControl } = await import('/summary.js');
    let has = true;
    const el = summaryControl({ url: `https://news.example.test/${n}`, title: 'News', company: 'Acme' }, { getKey: () => (has ? key : '') });
    document.body.append(el);
    const btn = el.querySelector('button');
    btn.click(); has = false;
    while (btn.disabled) await new Promise((r) => setTimeout(r, 20));
    const text = el.querySelector('.asum').textContent;
    btn.click(); btn.click(); // closed and opened again, without a key
    return [text, el.querySelector('.asum').textContent];
  }, [KEY, n]);
  const [text, again] = await ask(1);
  assert.match(text, /^Acme opened an office\.Summary by Claude · \$/);
  assert.equal(again, text, 'one made before needs no key');
  fail = true;
  const [message, later] = await ask(2);
  assert.match(message, /No luck with \[redacted\] today/);
  assert.match(later, /^Add your Claude key first/);
  clean(problems, { errors: [/status of 400/] });
});

journey('article summaries and Ideas count in the month’s spend, on desktop and phone, also when an answer is no use', async () => {
  for (const size of [{}, { width: 390, height: 844 }]) {
    const { page, context, problems } = await app({ ...size, kv: { ...RETURNING, settings: { keyMode: 'device', apiKey: 'sk-ant-test-0000' } } });
    await context.route(/\/api\/companies\/[a-z-]+$/, async (route) => {
      const r = await route.fetch(), body = await r.json();
      return route.fulfill({ response: r, json: { ...body, news: [{ title: 'We opened an office', url: 'https://news.example.test/office', day: '2026-12-10', approx: false }] } });
    });
    let refuse = false;
    await context.route('https://api.anthropic.com/**', async (route) => {
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      const { model } = route.request().postDataJSON();
      const said = { summary: 'An office opened.', points: [], fetched: true, ideas: [{ title: 'Read their handbook', text: 'It is public.' }] };
      return route.fulfill({ status: 200, headers, contentType: 'application/json', body: JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model, stop_reason: refuse ? 'refusal' : 'end_turn', usage: { input_tokens: 50_000, output_tokens: 0 }, content: [{ type: 'text', text: JSON.stringify(said) }] }) });
    });
    await page.reload(); // the first employer is read at the start, before these routes were there
    // @ts-expect-error the page's own module, by its address there
    const spent = () => page.evaluate(async () => Object.values<number>((await (await import('/store.js')).get('kv', 'spend')) ?? {}).reduce((a, b) => a + b, 0));
    const reaches = (n: number, what: string) => until(async () => Math.abs((await spent()) - n) < 1e-9, `${what}: $${n}`);
    let at: Page | Locator = page;
    if (size.width) { await page.locator('[data-co]:visible', { hasText: 'Northwind Remote' }).first().click(); at = page.getByRole('dialog', { name: 'Company profile' }); } else { await pick(page, 'Northwind Remote'); at = aside(page); }
    // Haiku for the summary (50,000 tokens at $0.10 a million), Sonnet for the ideas (at $2).
    for (const sec of ['news', 'prepare']) await at.locator(`[data-sec="${sec}"] > .fold > summary`).click();
    const sum = at.getByRole('button', { name: '✦ Summary' }).first();
    await sum.click();
    await at.getByText('Summary by Claude · $0.0050').waitFor();
    await reaches(0.005, 'the summary');
    await sum.click(); await sum.click();
    await at.getByText('Summary by Claude · $0.0050').waitFor();
    refuse = true;
    const ideas = at.getByRole('button', { name: '✦ Ideas from Claude' });
    await ideas.click();
    await reaches(0.105, 'a refused answer is paid for too, and a summary opened again is not');
    refuse = false;
    await until(async () => ideas.isEnabled(), 'ready for another try');
    await ideas.click();
    await at.getByText('Read their handbook').waitFor();
    await reaches(0.205, 'the ideas');
    clean(problems);
  }
});

journey('the employers you hid stay listed when the page is drawn again right after the click', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  const states = await page.evaluate(async () => {
    // @ts-expect-error the page's own module, by its address there
    const { hiddenList } = await import('/avoid.js');
    const draw = () => hiddenList({ data: { away: { globex: {} } } }, () => 'Globex', () => {});
    let el = draw();
    document.body.append(el);
    const seen = [];
    for (let i = 0; i < 2; i++) { // the browser tells about a toggle later than the click: draw before that
      el.querySelector('summary').click();
      const next = draw();
      el.replaceWith(next); el = next;
      await new Promise((r) => setTimeout(r, 50));
      seen.push(el.open);
    }
    return seen;
  });
  assert.deepEqual(states, [true, false]);
  clean(problems);
});

journey('Opportunities: roles you hid can be shown, and hidden again (#316)', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await page.locator('button.area', { hasText: 'Opportunities' }).click();
  const count = async () => Number((await page.locator('.opp-count strong').textContent())!.replace(/\D/g, ''));
  await page.getByRole('button', { name: 'Hide', exact: true }).first().waitFor();
  const all = await count();
  await page.getByRole('button', { name: 'Hide', exact: true }).first().click();
  await until(async () => (await count()) === all - 1, 'one fewer');
  const note = page.locator('span', { hasText: 'you hid or reported' }).last();
  await note.getByRole('button', { name: 'Show them', exact: true }).click();
  await until(async () => (await count()) === all, 'shown again');
  await note.getByRole('button', { name: 'Hide them' }).click();
  await until(async () => (await count()) === all - 1, 'hidden again');
  clean(problems);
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

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
journey('another AI service, and asking questions about the page (#303, #304)', async () => {
  const { page, context, problems } = await app({ kv: { ...RETURNING, mine: { watch: { globex: true } } } });
  const asked: any[] = [], other: string[] = [];
  page.on('request', (r) => { if (/openai\.com/.test(r.url())) return; if (r.method() !== 'GET') other.push(r.postData() ?? ''); });
  await context.route('https://api.openai.com/**', async (route) => {
    const r = route.request();
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    assert.equal(r.headers().authorization, 'Bearer sk-openai-test-9876');
    const json = (body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
    if (r.url().endsWith('/models')) return json({ data: [{ id: 'gpt-6-luna' }, { id: 'gpt-6.2-sol' }] });
    const b = r.postDataJSON();
    asked.push(b);
    const usage = { prompt_tokens: 4000, completion_tokens: 200 };
    if (b.messages.at(-1).role !== 'tool') return json({ usage, choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'get_user_context', arguments: '{"include":["watchlist"]}' } }, { id: 'c2', type: 'function', function: { name: 'query_companies', arguments: '{"query":"northwind"}' } }] } }] });
    return json({ usage, choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: 'You watch one:\n- [[company:globex|Globex Anywhere]]\nSee also [[company:northwind|Northwind]], not [[company:madeup|Made Up Ltd]].' } }] });
  });
  const askBtn = page.getByRole('button', { name: '✦ Ask', exact: true });
  await page.locator('tbody tr[data-co="globex"]').waitFor();
  assert.equal(await askBtn.count(), 0, 'no Ask button without a key');
  const s = await settings(page);
  await s.getByRole('combobox', { name: 'Service' }).selectOption('openai');
  await s.getByText('sent only to api.openai.com, never to Borderless').waitFor();
  await s.getByLabel('OpenAI API key').fill('sk-openai-test-9876');
  if (shots) await page.screenshot({ path: path.join(shots, 'services.png') });
  await s.getByRole('button', { name: 'Save and test' }).click();
  await s.getByText('OpenAI answers. It is used from now on.').waitFor();
  // @ts-expect-error the page's own module, by its address there
  const kept = await page.evaluate(async () => JSON.stringify(await (await import('/store.js')).get('kv', 'llm')));
  assert.ok(!kept.includes('sk-openai-test-9876'), 'the key is sealed');
  // @ts-expect-error the page's own module, by its address there
  const saved = await page.evaluate(async () => JSON.stringify(await (await import('/backup-io.js')).exportAll())), sealed = JSON.parse(kept).services.openai.sealed;
  assert.ok(saved.includes('gpt-6.2-sol'), 'the service and its models are in a backup (#395)');
  assert.ok(sealed && !saved.includes(JSON.stringify(sealed)) && !saved.includes('sk-openai-test-9876') && !saved.includes('"sealed"'), 'its key is not, sealed or readable');
  await s.getByRole('button', { name: 'Close' }).click();

  await askBtn.click();
  const d = page.getByRole('dialog', { name: 'Ask Borderless' });
  await d.getByText('go to OpenAI.').waitFor();
  assert.ok(await d.locator('.cp-chips .chip').count() >= 2);
  await d.getByRole('textbox', { name: 'Your question' }).fill('Which companies do I watch?');
  await page.keyboard.press('Enter');
  await d.getByText('2 lookups · read your watchlist').waitFor();
  assert.equal(asked.length, 2);
  assert.ok(asked[1].messages.some((m: { role: string; content: string }) => m.role === 'tool' && /<data>.*globex/.test(m.content)));
  assert.equal(await d.getByRole('button', { name: 'Made Up Ltd' }).count(), 0, 'no link to something it did not look up');
  if (shots) await page.screenshot({ path: path.join(shots, 'ask.png') });
  await d.getByRole('button', { name: 'Northwind Remote' }).click();
  await aside(page).getByRole('heading', { name: /Northwind Remote/ }).waitFor();
  assert.ok(await d.isVisible(), 'the panel stays beside the page');
  assert.ok(!other.join('').includes('sk-openai'), 'the key never goes to Borderless');
  // Escape closes what is in front, and then the panel, also from out on the page (#541).
  await aside(page).locator('.job').first().getByRole('button', { name: 'Read', exact: true }).press('Enter');
  await page.getByRole('dialog', { name: 'Posting' }).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('dialog', { name: 'Posting' }).waitFor({ state: 'hidden' });
  assert.ok(await d.isVisible(), 'the panel under the popup stays');
  await page.locator('header .search').press('Escape');
  await d.waitFor({ state: 'hidden' });
  // Remembered after a reload, and on a phone width.
  // Crossing 820 px makes the app reload itself: a second reload from here would race with it.
  // It asks before, because the conversation is kept nowhere else (#544).
  await page.setViewportSize({ width: 390, height: 844 });
  await Promise.all([page.waitForEvent('load'), page.getByRole('button', { name: 'Switch layout' }).click()]);
  await askBtn.click();
  await d.getByText('go to OpenAI.').waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fits a phone');
  if (shots) await page.screenshot({ path: path.join(shots, 'ask-phone.png') });
  clean(problems);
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

journey('closest to you first: off until asked, ranked here, with why; similar titles in Opportunities (#299)', async () => {
  const doc = { id: 'd1', name: 'General', kind: 'resume', type: 'text/plain', size: 0, text: JORDAN_TEXT, textFrom: 'typed', addedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' };
  const { page, problems } = await app({ kv: { ...RETURNING, documents: { d1: doc } } });
  const got: string[] = [], posts: string[] = [];
  page.on('request', (r) => { if (/semantic\/model/.test(r.url())) got.push(r.url()); if (r.method() !== 'GET') posts.push(r.url()); });
  await page.locator('button.area', { hasText: 'Opportunities' }).click();
  await page.getByRole('button', { name: '✦ Matches' }).click();
  const sw = page.getByRole('button', { name: '≈ Closest to you first' });
  await sw.waitFor();
  const first = () => page.locator('.match .mt a').first().innerText();
  assert.deepEqual(got, [], 'nothing downloaded before it is asked for');
  await sw.click();
  await page.getByText('By your profile and main résumé.').waitFor();
  assert.equal(got.length, 2);
  assert.match(await first(), /Engineer|Developer/);
  await page.locator('.match .whyb').first().click();
  await page.getByText(/^Number 1 of the roles/).waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'closest.png') });
  await page.getByRole('button', { name: 'Search roles' }).click();
  await page.getByRole('searchbox', { name: 'Search role titles or employers' }).fill('client success');
  await page.locator('.opp-near').waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'similar.png') });
  await page.reload();
  await page.locator('button.area', { hasText: 'Opportunities' }).click();
  await page.getByRole('button', { name: '✦ Matches' }).click();
  await page.getByText('By your profile and main résumé.').waitFor();
  assert.deepEqual(posts, [], 'nothing is sent');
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

journey('issue from the keyboard: ⌥⇧P picks, Enter is done, Enter files (#259)', async () => {
  const { page, problems } = await app({ kv: RETURNING, cookie: await fx.ownerCookie() });
  const row = page.locator('tbody th button.rn', { hasText: 'Globex Anywhere' });
  await row.waitFor();
  await signedIn(page);
  await page.keyboard.press('Alt+Shift+KeyI');
  const d = page.getByRole('dialog', { name: 'New issue' });
  await d.locator('#is-title').fill('Row is off');
  await page.keyboard.press('Alt+Shift+KeyP');
  const bar = page.getByRole('toolbar', { name: 'Pick parts of the page' });
  await bar.waitFor();
  const box = await until(() => row.boundingBox(), 'the row on screen'); // the list may be redrawing
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await bar.getByText('1 picked').waitFor();
  await page.keyboard.press('Enter');
  await d.getByText('1 picked').waitFor();
  const n = fx.filed.length;
  await until(() => page.evaluate(() => (document.activeElement as HTMLButtonElement | null)?.type === 'submit'), 'File issue has the focus');
  await page.keyboard.press('Enter');
  await page.locator('.toast', { hasText: /Filed as #/ }).waitFor();
  assert.match(fx.filed[n].body, /Globex Anywhere/);
  // From the page, with no form open.
  await page.keyboard.press('Alt+Shift+KeyP');
  await bar.waitFor();
  await page.keyboard.press('Escape');
  await d.waitFor();
  clean(problems, NO_CAMERA);
});

journey('a new issue whose answer is lost is looked for, not filed twice (#492)', async () => {
  const { page, context, problems } = await app({ kv: RETURNING, cookie: await fx.ownerCookie() });
  await signedIn(page);
  const sent: any[] = [];
  await context.route('**/api/issues', (route) => {
    sent.push(route.request().postDataJSON());
    return sent.length === 1 ? route.abort('connectionreset')
      : sent.length === 2 ? route.fulfill({ status: 504, json: { error: 'GitHub did not answer' } })
        : route.fulfill({ status: 201, json: { issue: { number: 41, url: 'https://github.com/o/r/issues/41' }, already: true } });
  });
  await page.keyboard.press('Alt+Shift+KeyI');
  const d = page.getByRole('dialog', { name: 'New issue' });
  await d.locator('#is-title').fill('The list is empty');
  const send = d.getByRole('button', { name: 'File issue' });
  await send.click();
  await d.getByText(/^No answer: /).waitFor();
  await send.click();
  await d.getByText('No answer: GitHub did not answer').waitFor();
  await send.click();
  await page.locator('.toast', { hasText: 'Your first try had arrived, as #41' }).waitFor();
  assert.deepEqual(sent.map((x) => x.again), [false, true, true]);
  assert.equal(new Set(sent.map((x) => x.ref)).size, 1);
  clean(problems, { errors: [/ERR_CONNECTION_RESET/, /status of 504/] });
});

journey('the owner’s pages do not show a company as the browser kept it, perhaps from before a correction (#485)', async () => {
  // How the page asks for a company, by whether the browser's own copy may answer.
  const asks = async (cookie: Awaited<ReturnType<typeof fx.ownerCookie>> | null) => {
    const { page } = await app({ kv: RETURNING, cookie });
    await page.addInitScript(() => {
      const w = window as unknown as { asked: string[] }, real = window.fetch;
      w.asked = [];
      window.fetch = (url, init) => { if (/^\/api\/companies\//.test(String(url))) w.asked.push(`${url} ${init?.cache ?? 'default'}`); return real(url, init); };
    });
    await page.reload();
    if (cookie) await signedIn(page);
    await pick(page, 'Globex Anywhere');
    await aside(page).locator('.job').first().waitFor();
    await page.locator('button.area', { hasText: 'Intelligence' }).click();
    await page.getByRole('button', { name: 'Trends' }).click();
    return until(async () => { const a = await page.evaluate(() => (window as unknown as { asked: string[] }).asked); return a.some((x) => x.includes('/history')) && a; }, 'the history of a company');
  };
  const visitor = await asks(null), owner = await asks(await fx.ownerCookie());
  assert.ok(visitor.every((x) => x.endsWith(' default')), visitor.join());
  // The company the page opens on is asked for before the page knows who is signed in.
  assert.ok(owner.some((x) => x === '/api/companies/globex no-cache'), owner.join());
  assert.ok(owner.some((x) => /globex\/history\S* no-cache$/.test(x)), owner.join());
});

journey('Admin keeps what is being typed while a scan runs (#493)', async () => {
  const { page, context, problems } = await app({ kv: RETURNING, cookie: await fx.ownerCookie() });
  await signedIn(page);
  let polls = 0, running = true;
  await context.route('**/api/admin/overview', async (route) => {
    const r = await route.fetch(), d = await r.json();
    polls++;
    if (running) d.job = { kind: 'rescan', company: null, startedAt: '2026-12-20T10:00:00Z' };
    d.runs = [{ id: 999, day: '2026-12-20', status: running ? 'running' : 'done', started_by: 'owner', only_companies: null, stats: { seen: polls } }, ...d.runs];
    d.log = [{ at: '2026-12-20T10:00:00Z', action: `poll_${polls}`, target: null }, ...d.log];
    return route.fulfill({ response: r, json: d });
  });
  await more(page).click();
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  const d = page.getByRole('dialog', { name: 'Owner' });
  const later = async () => { const n = polls; await until(() => polls >= n + 2, 'two more polls'); await d.getByText(`poll ${polls - 1}`).or(d.getByText(`poll ${polls}`)).first().waitFor(); };

  await d.locator('#a-name').focus();
  await page.keyboard.type('Ne');
  await later();
  await page.keyboard.type('w co');
  assert.equal(await d.locator('#a-name').inputValue(), 'New co');

  await d.locator('summary', { hasText: 'Worldwide evidence' }).first().click();
  await d.locator('summary', { hasText: /^Correct$/ }).first().click();
  await d.getByLabel('Quote').first().fill('work from anywhere');
  await d.getByText('Scanning everything').waitFor();
  await d.getByLabel('Note').first().focus();
  await later();
  assert.equal(await d.getByLabel('Quote').first().inputValue(), 'work from anywhere');
  assert.ok(await d.getByLabel('Quote').first().isVisible(), 'the form is still open');
  // A refusal leaves it too.
  await d.getByLabel('Confidence').first().selectOption('high');
  await d.getByRole('button', { name: 'Save correction' }).first().click();
  await d.getByText(/High confidence needs/).waitFor();
  assert.equal(await d.getByLabel('Quote').first().inputValue(), 'work from anywhere');
  // The end of the work shows, with the form still there.
  running = false;
  await d.getByText('Scanning everything').waitFor({ state: 'detached' });
  assert.equal(await d.getByLabel('Quote').first().inputValue(), 'work from anywhere');
  assert.equal(await d.locator('#a-name').inputValue(), 'New co');
  clean(problems, { errors: [/status of 400/] });
});

journey('Research is in plain sight for the owner, with HiringCafe, and says so when it cannot load (#254)', async () => {
  const { page, context, problems } = await app({ kv: RETURNING, cookie: await fx.ownerCookie() });
  await page.locator('button.area', { hasText: 'Opportunities' }).click();
  await page.locator('.research-open').click();
  const r = page.getByRole('dialog', { name: 'More job boards' });
  await r.getByText('HiringCafe').first().waitFor();
  await r.getByRole('button', { name: 'Close' }).click();
  await more(page).click();
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  await page.getByRole('dialog', { name: 'Owner' }).getByRole('button', { name: /Open More job boards/ }).click();
  await r.waitFor();
  // A module that fails to load is said, not hidden.
  await context.route('**/js/research-*.js', (x) => x.abort('failed'));
  await page.reload();
  await page.locator('button.area', { hasText: 'Opportunities' }).click();
  await page.locator('.research-open').click();
  await page.locator('.toast', { hasText: /job board search could not load/ }).waitFor();
  clean(problems, { errors: [/ERR_FAILED/] });
});

// A made-up answer in the shape Claude gives: jobs one at a time, as data.
const claudeSays = (out: unknown, usage = { input_tokens: 40_000, output_tokens: 2_000 }): Fulfill => ({
  status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
  body: JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content: [{ type: 'text', text: JSON.stringify(out) }], stop_reason: 'end_turn', stop_sequence: null, usage }),
});
// The same as a stream, the way long answers come.
const claudeStreams = (out: unknown, usage = { input_tokens: 5000, output_tokens: 3000 }): Fulfill => ({
  status: 200, contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' },
  body: [
    ['message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { ...usage, output_tokens: 1 } } }],
    ['content_block_start', { index: 0, content_block: { type: 'text', text: '' } }],
    ['content_block_delta', { index: 0, delta: { type: 'text_delta', text: JSON.stringify(out) } }],
    ['content_block_stop', { index: 0 }],
    ['message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage }],
    ['message_stop', {}],
  ].map(([type, d]) => `event: ${type}\ndata: ${JSON.stringify({ type, ...(d as object) })}\n\n`).join(''),
});
const found = (title: string, n: number, extra: object = {}) => ({ title, company: 'Umbrella', company_website: '', url: `https://jobs.example/r/${n}`, requisition_id: '', location: 'Remote', posted: '2026-12-15', workplace: 'remote', worldwide: true, countries: [], employment: 'full_time', paid: true, expired: false, description: 'Work from anywhere.', ...extra });

journey('a visitor looks around Research without a key, then runs it with one: jobs per provider, nothing sent to Borderless (#281, #282)', async () => {
  const { page, context, problems } = await app({ kv: RETURNING });
  await page.locator('button.area', { hasText: 'Opportunities' }).click();
  await page.locator('.research-open').click();
  const r = page.getByRole('dialog', { name: 'More job boards' });
  await r.getByText('Himalayas', { exact: true }).first().waitFor();
  await r.getByText('Claude searches the job board.').waitFor();
  assert.ok(await r.getByRole('button', { name: 'Run all now' }).isDisabled(), 'no key, no run');
  await r.getByText(/also searches HiringCafe/).waitFor();
  assert.equal(await r.getByText('Add an MCP server').count(), 0);
  if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, 'research-look.png') }); }
  await r.getByRole('button', { name: 'Add your Claude key' }).click();
  await page.getByRole('dialog', { name: 'AI settings' }).first().waitFor();

  const v = await app({ kv: { ...RETURNING, settings: { keyMode: 'device', apiKey: 'sk-ant-test-0000' } } });
  const posts: string[] = [], asked: any[] = [];
  v.page.on('request', (q) => { if (q.url().startsWith(fx.base) && (q.method() === 'POST' || /research/.test(q.url()))) posts.push(`${q.method()} ${new URL(q.url()).pathname}`); });
  let letGo!: () => void; const held = new Promise<void>((ok) => { letGo = ok; });
  await v.context.route('https://api.anthropic.com/**', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
    const b = route.request().postDataJSON();
    asked.push(b);
    if (/himalayas/.test(b.mcp_servers[0].url)) return route.fulfill(claudeSays({ jobs: [found('Support Lead', 1), found('Designer', 2), found('Office Manager', 3, { workplace: 'onsite', worldwide: false })] }));
    await held;
    return route.fulfill(claudeSays({ jobs: [found('Writer', 4)] }));
  });
  await v.page.locator('button.area', { hasText: 'Opportunities' }).click();
  await v.page.locator('.research-open').click();
  const d = v.page.getByRole('dialog', { name: 'More job boards' });
  await d.getByRole('button', { name: 'Run all now' }).click();
  const row = (id: string) => d.locator(`.rprog [data-provider="${id}"]`);
  await row('himalayas').getByText('3 jobs found').waitFor();
  await row('jobicy').getByText('searching…').waitFor();
  await d.getByText('3 jobs so far · 1 of 2 providers done').waitFor();
  if (shots) await v.page.screenshot({ path: path.join(shots, 'research-run.png') });
  letGo();
  await row('jobicy').getByText('1 job found · 1 kept').waitFor();
  await row('himalayas').getByText('3 jobs found · 2 kept').waitFor();
  await d.getByText('Last run · 4 jobs found').waitFor();
  // And where they are afterwards (#305).
  await d.getByRole('button', { name: 'See the 3 found so far' }).click();
  await v.page.locator('dialog.newjobs[open]').getByRole('button', { name: 'Done' }).click();
  await v.page.locator('.opp-out').getByText('Support Lead').waitFor();
  assert.equal(await v.page.locator('.opp-out .nrow').count(), 3);
  if (shots) await v.page.screenshot({ path: path.join(shots, 'other-boards.png') });
  await v.page.locator('.research-open').click();
  assert.equal(asked.length, 2);
  assert.equal(asked[0].tools[0].default_config.enabled, false);
  assert.deepEqual([...new Set(posts.map((x) => x.replace(/-\w+\.js$/, '.js')))], ['GET /js/research.js', 'GET /api/research/public'], 'the server was asked for code and the provider list only');
  // Counted against the day's limit after a reload too.
  await v.page.reload();
  await v.page.locator('button.area', { hasText: 'Opportunities' }).click();
  await v.page.locator('.research-open').click();
  await d.locator('tr', { hasText: 'Himalayas' }).first().getByText('1/6').waitFor();
  clean(problems); clean(v.problems);
});

/** The app's own store, from any page of this server: another tab, as far as the app can tell. */
const readKv = (page: Page, key: string): Promise<any> => page.evaluate(async (k) => {
  // @ts-expect-error the page's own module, by its address there
  return (await import('/store.js')).get('kv', k);
}, key);
const mergeKv = (page: Page, key: string, patch: object) => page.evaluate(async ([k, x]) => {
  // @ts-expect-error the page's own module, by its address there
  await (await import('/store.js')).update('kv', k, (was: object) => ({ ...was, ...(x as object) }));
}, [key, patch] as const);
/** Answers every Claude request with no jobs, and keeps what was asked. */
async function claudeFindsNothing(context: Context) {
  const asked: any[] = [];
  await context.route('https://api.anthropic.com/**', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
    asked.push(route.request().postDataJSON());
    return route.fulfill(claudeSays({ jobs: [] }));
  });
  return asked;
}
const AUTO_STARTS = 10_000; // automatic research waits 8 seconds after the page has opened

journey('two tabs share the schedule, the spending and the off switch of automatic research (#452)', async () => {
  const research = { on: true, every: '24h', dailyCap: 0.5, last: null, spent: {} };
  const { page, context, problems } = await app({ kv: { ...RETURNING, settings: { keyMode: 'device', apiKey: 'sk-ant-test-0000' }, research }, hash: '#a' });
  const asked = await claudeFindsNothing(context);
  const today = await page.evaluate(() => new Date().toISOString().slice(0, 10));
  const other = await context.newPage(); // writes what another tab would, and tells nobody
  await other.goto(fx.base + '/about.html');
  const settle = () => new Promise((r) => setTimeout(r, AUTO_STARTS));

  let loads = 0;
  page.on('request', (q) => { if (q.url().endsWith('/api/research/public')) loads++; });
  /** Opens the app again, until it has read its settings. */
  const readAgain = async () => { loads = 0; await page.reload(); await until(() => loads, 'research loaded'); await page.waitForTimeout(500); };

  // The day's money is spent elsewhere after this tab has read its copy.
  await readAgain();
  await mergeKv(other, 'research', { spent: { [today]: 0.6 } });
  await settle();
  assert.equal(asked.length, 0, 'the limit holds for both tabs');
  // A run you start yourself asks first, for the same reason.
  await page.locator('button.area', { hasText: 'Opportunities' }).click();
  await page.locator('.research-open').click();
  const d = page.getByRole('dialog', { name: 'More job boards' });
  await mergeKv(other, 'research', { on: false, spent: { [today]: 0.7 } });
  await d.getByRole('button', { name: 'Run all now' }).click();
  await d.getByRole('button', { name: 'Run anyway' }).waitFor();
  assert.equal(asked.length, 0);

  // Switched off elsewhere.
  await mergeKv(other, 'research', { on: true, spent: {} });
  await readAgain();
  await mergeKv(other, 'research', { on: false });
  await settle();
  assert.equal(asked.length, 0, 'off is off in both tabs');
  assert.equal((await readKv(other, 'research')).on, false, 'and it does not switch itself on again');

  // Two tabs, one run a day.
  await mergeKv(other, 'research', { on: true });
  const tabs = [page, await context.newPage()];
  for (const t of tabs) await t.goto(fx.base + '/?again=1#a');
  await until(async () => (await readKv(other, 'research')).last, 'a run', 20_000);
  await settle();
  assert.equal(asked.length, 2, 'each of the two providers was paid for once');
  const spent = (await readKv(other, 'research')).spent[today];
  assert.ok(spent > 0);
  assert.ok(Math.abs(Object.values(await readKv(other, 'spend') as Record<string, number>).reduce((a, x) => a + x, 0) - spent) < 1e-9, 'what the limit counts is what was spent');

  // The switch in one tab is seen in the other.
  for (const t of tabs) { await t.locator('button.area', { hasText: 'Opportunities' }).click(); await t.locator('.research-open').click(); }
  const auto = (t: Page) => t.getByRole('dialog', { name: 'More job boards' }).getByLabel('Run automatically');
  await auto(tabs[0]).click();
  await until(async () => await auto(tabs[1]).evaluate((x) => !(x as HTMLInputElement).checked), 'the other tab shows it');
  await tabs[1].getByLabel('US Remote').check();
  await until(async () => (await readKv(other, 'research')).modes?.us, 'saved');
  assert.equal((await readKv(other, 'research')).on, false, 'another setting does not bring it back');
  clean(problems);
});

journey('automatic research of the owner stops at what the server says was spent today, and a saved token works (#452)', async () => {
  const research = { on: true, every: '24h', dailyCap: 0.5, last: null, spent: {} };
  const { page, context, problems } = await app({ kv: { ...RETURNING, settings: { keyMode: 'device', apiKey: 'sk-ant-test-0000' } }, cookie: await fx.ownerCookie() });
  const asked = await claudeFindsNothing(context);
  await signedIn(page);
  let usd = 0, asks = 0;
  await context.route('**/api/research/providers', async (route) => {
    const r = await route.fetch(), d = await r.json();
    for (const p of d.providers) if (p.id === 'himalayas') p.stats = { ...p.stats, usd_today: usd };
    asks++;
    return route.fulfill({ response: r, json: d });
  });
  // Two boards of the owner's are on, and as they were at the end.
  const turn = (enabled: boolean) => page.evaluate(async (on) => { for (const id of ['himalayas', 'jobradar']) await fetch(`/api/research/providers/${id}/update`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ enabled: on }) }); }, enabled);
  await turn(true);
  await mergeKv(page, 'research', research);
  asks = 0;
  await page.reload();
  await until(() => asks, 'the providers');
  await page.waitForTimeout(500);
  usd = 1; // another device of the owner's
  await page.waitForTimeout(AUTO_STARTS);
  assert.equal(asked.length, 0);

  usd = 0;
  await mergeKv(page, 'research', { on: false });
  await page.reload();
  await page.locator('button.area', { hasText: 'Opportunities' }).click();
  await page.locator('.research-open').click();
  const d = page.getByRole('dialog', { name: 'More job boards' });
  await d.getByRole('button', { name: 'JobRadar' }).first().click();
  await d.locator('input[type=password]').fill('token-1234');
  await d.getByRole('button', { name: 'Save', exact: true }).click();
  await d.getByText(/Token saved in this browser/).waitFor();
  await d.getByRole('button', { name: 'Run now' }).click();
  await until(() => asked.length, 'a run');
  assert.match(asked[0].mcp_servers[0].url, /[?&]key=token-1234/);
  await d.getByText(/^Found 0, kept 0/).waitFor();
  await turn(false);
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

journey('hide an employer and bring it back; an application limit shows before you apply again (#296)', async () => {
  const day = (n: number) => new Date(Date.UTC(2026, 11, 14 - n, 12)).toISOString(), ap = (key: string, n: number) => ({ key, title: `Role ${key}`, company: 'globex', companyName: 'Globex Anywhere', appliedAt: day(n), prepMs: 0, events: [{ type: 'submitted', at: day(n) }] });
  const { page, problems } = await app({ kv: { ...RETURNING, tracker: { jobs: { x: ap('x', 3), y: ap('y', 20) }, opens: [], browse: {}, applyFix: { at: '2026-01-01', keys: [], done: true, ordered: true } } } });
  const row = page.locator('tr[data-co="globex"]'), aside = page.locator('aside[aria-label="Company detail"]');
  await row.locator('.rn').click();
  await aside.getByText('Limits how often you can apply?').click();
  await aside.getByLabel('Applications allowed').fill('2');
  await aside.getByRole('button', { name: 'Save', exact: true }).click();
  await aside.getByText(/Limit reached: 2 of 2 applications in 60 days\. You can apply again from/).waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'limit.png') });
  await aside.getByRole('button', { name: 'Hide', exact: true }).click();
  await row.waitFor({ state: 'detached' });
  await aside.getByText('You hid Globex Anywhere.').waitFor();
  await page.locator('button.area', { hasText: 'Opportunities' }).click();
  await page.locator('.opp-gh').first().waitFor();
  assert.equal(await page.locator('.opp-gh', { hasText: 'Globex' }).count(), 0, 'its roles are out too');
  // In ✦ Matches as well (#362), with a way to bring it back.
  await page.getByRole('button', { name: '✦ Matches' }).click();
  await page.locator('.match').first().waitFor();
  const inMatches = page.locator('.match', { hasText: 'Globex Anywhere' });
  assert.equal(await inMatches.count(), 0);
  await page.getByRole('button', { name: 'Show hidden' }).click();
  await inMatches.first().getByRole('button', { name: 'Unhide employer' }).waitFor();
  await page.locator('button.area', { hasText: 'Discover' }).click();
  await page.reload();
  await page.locator('tr[data-co]').first().waitFor();
  assert.equal(await row.count(), 0, 'after a reload too');
  await page.locator('.away-list summary').click();
  await page.getByRole('button', { name: 'Show Globex Anywhere again' }).click();
  await row.waitFor();
  clean(problems);
});

journey('roles read from the careers page of an employer you hid are not in Matches either (#362)', async () => {
  const { page, problems } = await app({ kv: { ...RETURNING, profile: { where: { mode: 'anywhere' } } } });
  await page.route('**/api/pulse', async (route) => {
    const r = await route.fetch(), d = await r.json();
    const c = d.companies.find((x: { id: string }) => x.id === 'pagehouse');
    c.page = { ...c.page, hash: 'h1' };
    return route.fulfill({ response: r, json: d });
  });
  await page.goto(`${fx.base}/about.html`);
  await page.evaluate(async () => {
    // @ts-expect-error the page's own module, by its address there
    const store = await import('/store.js'), at = '2026-12-14T09:00:00.000Z';
    const role = (title: string) => ({ title, location: 'Anywhere', team: '', scope: 'worldwide', regions: [], evidence: 'work from anywhere' });
    await store.put('pages', 'pagehouse:h1', { roles: [role('Editor of Pages')], url: 'https://pagehouse.example/careers', day: '2026-12-14', at });
  });
  await page.goto(fx.base);
  const role = page.locator('.match.page', { hasText: 'Editor of Pages' });
  const matches = async () => { await page.locator('button.area', { hasText: 'Opportunities' }).click(); await page.getByRole('button', { name: '✦ Matches' }).click(); };
  await matches();
  await role.waitFor();
  await page.evaluate(async () => {
    // @ts-expect-error the page's own module, by its address there
    const store = await import('/store.js');
    await store.update('kv', 'tracker', (t: object | undefined) => ({ jobs: {}, opens: [], browse: {}, ...t, away: { pagehouse: { at: '2026-12-14' } } }));
  });
  await page.reload();
  await matches();
  await page.locator('.match').first().waitFor();
  assert.equal(await role.count(), 0);
  await page.getByText(/1 role you hid or reported, hidden\./).waitFor();
  await page.getByRole('button', { name: 'Show them', exact: true }).click();
  await role.waitFor();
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

journey('phone: the roles of an employer you hid are not in Matches (#362)', async () => {
  const { page, problems } = await app({ kv: { ...RETURNING, profile: { where: { mode: 'anywhere' } }, tracker: { jobs: {}, opens: [], browse: {}, away: { globex: { at: '2026-12-10' } } } }, width: 390, height: 844 });
  // Initrode's board is also Globex's here: a role of both goes when you hide either one.
  await page.route('**/api/open', async (route) => {
    const r = await route.fetch(), d = await r.json();
    for (const ids of Object.values(d.boards) as string[][]) if (ids.includes('initrode')) ids.push('globex');
    return route.fulfill({ response: r, json: d });
  });
  await page.reload();
  await page.locator('.tabbar [data-area=opportunities]').click();
  await page.getByRole('button', { name: '✦ Matches' }).click();
  const cards = page.locator('article.job'), counted = async () => Number((await page.locator('.big strong').first().innerText()).replace(/\D/g, ''));
  await cards.first().waitFor();
  const without = await counted();
  await page.locator('.view select').first().selectOption('company'); // by employer: Globex, then Initrode, then Northwind
  await until(async () => (await cards.count()) > 0 && !/Globex|Initrode/.test((await cards.allInnerTexts()).join(' ')), 'neither is listed');
  await page.getByRole('button', { name: 'Show hidden' }).click();
  await cards.filter({ hasText: /Globex Anywhere|Initrode Labs/ }).first().getByRole('button', { name: 'Unhide employer' }).waitFor();
  assert.ok(await counted() > without);
  clean(problems);
});

journey('the first company is chosen from your own stack; a store that never answers does not keep the page blank (#394)', async () => {
  const { page, problems } = await app({ kv: { ...RETURNING, profile: { stack: ['cobol'] } } });
  // Sorted by how well the stack fits, kept from last time: one small employer fits, the largest does not.
  await page.route('**/api/pulse', async (route) => {
    const r = await route.fetch(), d = await r.json();
    d.companies.find((c: { id: string }) => c.id === 'firworks').tech = ['cobol'];
    return route.fulfill({ response: r, json: d });
  });
  const first = page.locator('button.rn').first();
  await first.waitFor(); // while it starts, the page writes its own filters over what is put there
  await page.evaluate(() => { localStorage.setItem('borderless.search', JSON.stringify({ filters: { sort: 'fit' }, active: null })); });
  await page.goto(`${fx.base}/?a`);
  await until(async () => /Fir Works/.test(await first.innerText()), 'the list from the server, after the copy this browser kept (#405)');
  await aside(page).getByRole('heading', { name: 'Fir Works' }).waitFor();
  assert.match(page.url(), /#firworks$/);
  clean(problems);

  const slow = await app({ kv: RETURNING });
  await slow.page.addInitScript(() => { indexedDB.open = () => ({}) as IDBOpenDBRequest; });
  await slow.page.reload();
  await slow.page.locator('button.rn').first().waitFor();
  assert.ok(await slow.page.locator('button.rn').count() > 5);
});

journey('a store that fails is told and tried again, and never written over unread (#459, #460)', async () => {
  const { page, problems } = await app({ kv: { ...RETURNING, profile: { about: 'Support lead', where: { mode: 'anywhere' } }, mine: { watch: { firworks: true }, notes: { firworks: 'Ask about the team' } } } });
  // While `broken` names a kind of transaction, the browser refuses it.
  await page.addInitScript(() => {
    const real = IDBDatabase.prototype.transaction, w = window as unknown as { broken: string };
    w.broken = sessionStorage.getItem('broken') ?? '';
    IDBDatabase.prototype.transaction = function (this: IDBDatabase, names: string | string[], mode: IDBTransactionMode = 'readonly') {
      if (w.broken === mode) throw new DOMException('disk trouble', 'UnknownError');
      return real.call(this, names, mode);
    } as typeof real;
  });
  const broken = (mode: string) => page.evaluate((m) => { (window as unknown as { broken: string }).broken = m; sessionStorage.setItem('broken', m); }, mode);
  await page.reload();
  await pick(page, 'Northwind Remote');
  await broken('readwrite');
  await watchBtn(page).click();
  const notice = page.getByRole('alert');
  await notice.getByText('not saved yet').waitFor();
  await broken('');
  await notice.getByRole('button', { name: 'Try again' }).click();
  await notice.waitFor({ state: 'detached' });
  assert.deepEqual(Object.keys((await kvOf(page, 'mine')).watch).sort(), ['firworks', 'northwind']);

  // Nothing can be read when the page opens: what you do then is added to what is there.
  await broken('readonly');
  await page.reload();
  await notice.getByText('could not read').waitFor();
  await pick(page, 'Globex Anywhere');
  await watchBtn(page).click();
  await broken('');
  await notice.getByRole('button', { name: 'Try again' }).click();
  await notice.waitFor({ state: 'detached' });
  const mine = await until(async () => { const m = await kvOf(page, 'mine'); return m.watch?.globex && m; }, 'the late change is stored');
  assert.deepEqual(Object.keys(mine.watch).sort(), ['firworks', 'globex', 'northwind']);
  assert.equal(mine.notes.firworks, 'Ask about the team');
  assert.equal((await kvOf(page, 'profile')).about, 'Support lead');
  await pick(page, 'Northwind Remote');
  assert.equal(await watchBtn(page).innerText(), '★ Watching', 'drawn again with what was read late');
  clean(problems, { errors: [/disk trouble/] });
});

journey('searches saved in two open tabs are all kept, and shown in both (#461)', async () => {
  const { page, context, problems } = await app({ kv: RETURNING });
  const two = await context.newPage();
  await two.goto(page.url());
  const save = async (p: Page, name: string) => {
    await p.getByRole('button', { name: /Searches/ }).first().click();
    const d = p.getByRole('dialog', { name: 'Saved searches' });
    await d.locator('#ss-name').fill(name);
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await d.getByText(`Saved “${name}”.`).waitFor();
    return d;
  };
  for (const p of [page, two]) await p.locator('button.rn').first().waitFor();
  const a = await save(page, 'From tab A'), b = await save(two, 'From tab B');
  for (const d of [a, b]) for (const name of ['From tab A', 'From tab B']) await d.getByRole('button', { name, exact: true }).waitFor();
  const names = async () => Object.values(await kvOf(page, 'savedSearches') as Record<string, { name: string }>).map((s) => s.name).sort();
  assert.deepEqual(await names(), ['From tab A', 'From tab B']);
  await a.getByRole('button', { name: 'Delete search From tab B' }).click();
  await page.getByRole('alertdialog', { name: 'Delete the saved search “From tab B”?' }).getByRole('button', { name: 'Delete', exact: true }).click();
  await b.getByRole('button', { name: 'From tab B', exact: true }).waitFor({ state: 'detached' });
  assert.deepEqual(await names(), ['From tab A']);
  clean(problems);
});

journey('a question before something goes: over the popup it is about, Escape is a no, and Baby mode can answer it (#541)', async () => {
  const search = (id: string, name: string) => ({ id, name, filters: { fCat: 'swe' }, layout: null, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' });
  const { page, problems } = await app({ height: 1000, kv: { ...RETURNING, savedSearches: { s1: search('s1', 'Engineers'), s2: search('s2', 'Support') } } });
  await page.locator('button.rn').first().waitFor();
  await page.getByRole('button', { name: /Searches/ }).first().click();
  const d = page.getByRole('dialog', { name: 'Saved searches' }), del = d.getByRole('button', { name: 'Delete search Engineers' });
  const q = page.getByRole('alertdialog', { name: 'Delete the saved search “Engineers”?' }), focused = (l: Locator) => l.evaluate((el) => el === document.activeElement);
  await del.click();
  await q.getByText('The filters in use stay as they are.').waitFor();
  assert.ok(await focused(q.getByRole('button', { name: 'Cancel' })), 'the focus is on what changes nothing');
  await accessible(page, 'A question');
  if (shots) await page.screenshot({ path: path.join(shots, 'question.png') });
  await page.keyboard.press('Escape');
  await q.waitFor({ state: 'detached' });
  assert.ok(await d.isVisible(), 'the popup under it stays');
  await until(() => focused(del), 'the focus back on Delete');
  // A name, asked for the same way.
  await d.locator('li', { hasText: 'Support' }).getByRole('button', { name: 'Rename' }).click();
  const name = page.getByRole('dialog', { name: 'Name of this search' }).getByRole('textbox', { name: 'Name of this search' });
  assert.equal(await name.inputValue(), 'Support');
  await name.fill('Support roles');
  await name.press('Enter');
  await d.getByRole('button', { name: 'Support roles', exact: true }).waitFor();
  // By voice: the question is said, and yes or no answers it.
  await page.keyboard.press('Alt+Shift+V');
  const told = page.locator('.hf-say'), speak = speaker(page), ask = async () => { await speak('delete search engineers'); await told.getByText(/^Press “Delete search Engineers”/).waitFor(); await speak('yes'); await told.getByText('Delete the saved search “Engineers”? Say yes or no.').waitFor(); };
  await page.getByRole('textbox', { name: 'Say or type a command' }).waitFor();
  await ask();
  await speak('no');
  await q.waitFor({ state: 'detached' });
  assert.ok(await del.isVisible());
  await ask();
  await speak('yes');
  await del.waitFor({ state: 'detached' });
  await until(async () => Object.keys(await kvOf(page, 'savedSearches')).join() === 's2', 'only the other one is kept');
  clean(problems);
});

journey('the offer of a start page: a part of the page, put away with Escape from anywhere (#541)', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await page.locator('button.rn').first().waitFor();
  await page.evaluate(() => localStorage.setItem('borderless.start', JSON.stringify({ desktop: { start: null, firsts: ['opportunities', 'opportunities'], snoozed: {} } })));
  await page.reload();
  await page.locator('button.area', { hasText: 'Opportunities' }).click();
  const offer = page.getByRole('region', { name: 'Start page' });
  await offer.getByRole('button', { name: 'Not now' }).focus();
  await page.keyboard.press('Escape');
  await offer.waitFor({ state: 'detached' });
  await until(() => page.evaluate(() => document.activeElement?.textContent?.startsWith('Opportunities')), 'the focus back on what was pressed');
  clean(problems);
});

journey('facts that come in after you left Matches do not draw the page again (#552)', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  let asked = 0, told = 0, answer = () => {};
  const held = new Promise<void>((done) => { answer = done; });
  await page.route('**/api/postings/brief**', async (route) => { asked++; const r = await route.fetch(); await held; await route.fulfill({ response: r }); told++; });
  await page.locator('button.area', { hasText: 'Opportunities' }).click();
  await page.locator('[data-view="matches"]').click();
  await page.locator('section.main .match').first().waitFor();
  await until(async () => asked > 0, 'the facts of the roles shown are asked for');
  await page.locator('button.area', { hasText: 'Discover' }).click();
  await page.locator('button.rn').first().click();
  await page.evaluate(() => {
    const w = window as unknown as { drawn: number };
    w.drawn = 0;
    new MutationObserver((x) => { w.drawn += x.length; }).observe(document.querySelector('section.main')!, { childList: true, subtree: true });
  });
  answer();
  await until(async () => told === asked, 'the facts are here');
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => (window as unknown as { drawn: number }).drawn), 0);
  clean(problems);
});

journey('two open tabs: a company watched in each, the second not reloaded, and both stay watched (#535)', async () => {
  const { page: a, context, problems } = await app({ kv: RETURNING });
  const b = await context.newPage();
  await b.goto(a.url());
  for (const p of [a, b]) await watchBtn(p).waitFor();
  await pick(a, 'Northwind Remote');
  await watchBtn(a).click();
  await stored(a, 'northwind');
  await pick(b, 'Globex Anywhere');
  await watchBtn(b).click();
  await stored(b, 'globex');
  const { watch } = await kvOf(a, 'mine');
  assert.ok(watch.northwind && watch.globex, Object.keys(watch).join(', '));
  clean(problems);
});

journey('two open tabs: stars, notes and layout of both are kept, what is removed stays removed, and a restore wins (#535)', async () => {
  const { page: a, context, problems } = await app({ kv: { ...RETURNING, mine: { watch: { firworks: true }, notes: { firworks: 'Ask about the team' } } } });
  const b = await context.newPage();
  await b.goto(a.url());
  const note = (p: Page) => aside(p).locator('#note');
  const openNote = async (p: Page) => { const s = aside(p).locator('[data-sec="note"] > .fold:not([open]) > summary'); if (await s.count()) await s.click(); };
  const watching = (p: Page, on: boolean, why: string) => until(async () => (await watchBtn(p).innerText()) === (on ? '★ Watching' : '★ Watch'), why);
  for (const p of [a, b]) { await pick(p, 'Northwind Remote'); await openNote(p); }
  // Both at the same moment: neither has heard of the other yet.
  await Promise.all([watchBtn(a).click(), note(b).fill('Ann knows them')]);
  await watching(b, true, 'the star of the first tab shows in the second');
  await until(async () => (await note(a).inputValue()) === 'Ann knows them', 'the note of the second tab shows in the first');
  // Taken off in one tab, and then something else saved in the other: it does not come back.
  await watchBtn(b).click();
  await watching(a, false, 'un-starred in both');
  await pick(a, 'Globex Anywhere');
  await watchBtn(a).click();
  const mine = await until(async () => { const m = await kvOf(b, 'mine'); return m.watch?.globex && m; }, 'saved');
  assert.deepEqual([mine.watch, mine.notes], [{ firworks: true, globex: true }, { firworks: 'Ask about the team', northwind: 'Ann knows them' }]);
  // The layout.
  await more(a).click(); await a.getByRole('button', { name: '▦ Layout' }).click();
  await a.locator('[data-sec="signals"]').getByRole('button', { name: 'Close Signals' }).click();
  await until(async () => await b.locator('[data-sec="signals"]').count() === 0, 'closed in the other tab too');
  await a.getByRole('button', { name: 'Done', exact: true }).click();

  // A backup of now. What the other tab still holds does not go over it once it is restored.
  const d = await yourData(a);
  const [download] = await Promise.all([a.waitForEvent('download'), d.getByRole('button', { name: 'Export everything' }).click()]);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bl-backup-')), download.suggestedFilename());
  await download.saveAs(file);
  await pick(b, 'Northwind Remote');
  await watchBtn(b).click();
  await stored(b, 'northwind');
  await a.locator('#d-file').setInputFiles(file);
  const preview = d.getByRole('region', { name: 'Backup preview' });
  await preview.getByRole('radio', { name: /^Replace/ }).click();
  await note(b).fill('typed as the restore runs');
  await preview.getByRole('button', { name: 'Restore' }).click();
  await Promise.all([a.waitForEvent('load'), b.waitForEvent('load'), a.getByRole('alertdialog').getByRole('button', { name: 'Replace it' }).click()]);
  for (const p of [a, b]) { await pick(p, 'Northwind Remote'); await watching(p, false, 'as in the backup'); }
  assert.deepEqual((await kvOf(a, 'mine')).watch, { firworks: true, globex: true });
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
  clean(problems);
});

journey('applied marks and skills an older version kept beside your stars are moved once, and do not come back once removed (#553)', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await pick(page, 'Globex Anywhere');
  const row = aside(page).locator('.job').first(), id = (await row.getAttribute('data-job'))!;
  await row.waitFor();
  await page.evaluate(async (k) => {
    // @ts-expect-error the page's own module, by its address there
    const s = await import('/store.js');
    await s.del('kv', 'tracker'); await s.del('kv', 'profile');
    await s.put('kv', 'mine', { watch: { globex: true }, notes: {}, hidden: {}, applied: { [k]: true }, stack: ['cobol'] });
  }, id);
  await page.reload();
  await pick(page, 'Globex Anywhere');
  await row.getByRole('button', { name: 'Applied ✓' }).waitFor();
  const mine = await until(async () => { const m = await kvOf(page, 'mine'); return !('applied' in m) && !('stack' in m) && m; }, 'moved');
  assert.deepEqual(mine, { watch: { globex: true }, notes: {}, hidden: {} });
  assert.equal((await kvOf(page, 'tracker')).jobs[id].appliedAt, 'unknown');
  assert.deepEqual((await kvOf(page, 'profile')).stack, ['cobol']);
  await page.evaluate(async (k) => {
    // @ts-expect-error the page's own module, by its address there
    const s = await import('/store.js');
    await s.update('kv', 'tracker', (t: { jobs: Record<string, unknown> }) => { delete t.jobs[k]; return t; });
    await s.update('kv', 'profile', (x: object) => ({ ...x, stack: [] }));
  }, id);
  await page.reload();
  await pick(page, 'Globex Anywhere');
  await row.getByRole('button', { name: 'Mark applied' }).waitFor();
  assert.deepEqual((await kvOf(page, 'profile')).stack, []);
  clean(problems);
});

journey('two open tabs: the theme, the charts and your skills are one choice; the filters in use are each tab’s own (#553)', async () => {
  const { page: a, context, problems } = await app({ kv: RETURNING });
  const b = await context.newPage();
  await b.goto(a.url());
  for (const p of [a, b]) await p.locator('button.rn').first().waitFor();
  const theme = (p: Page) => p.evaluate(() => document.documentElement.getAttribute('data-theme'));
  await more(a).click(); await a.getByRole('button', { name: '◐ Theme' }).click();
  await a.getByRole('button', { name: /^Paper|Paper/ }).first().click();
  await until(async () => (await theme(b)) === 'paper', 'the theme');
  await a.getByRole('dialog', { name: 'Theme' }).getByRole('button', { name: 'Close' }).click();
  const charts = (p: Page) => p.locator('.charts-btn').getAttribute('aria-expanded');
  const was = await charts(b);
  await a.locator('.charts-btn').click();
  await until(async () => (await charts(b)) !== was, 'the charts');
  await a.locator('header .search').fill('globex');
  await a.getByText('Showing 1 of 11 companies').waitFor();
  assert.equal(await b.locator('header .search').inputValue(), '');
  // Preferences of both tabs, each changing something else.
  const d = await preferences(a), other = await preferences(b); // both open before either is saved
  await d.locator('#pr-stack').fill('sql');
  await d.getByRole('button', { name: 'Save preferences' }).click();
  await d.getByText('Saved in this browser.').waitFor();
  await other.locator('#pr-lang').fill('spanish');
  await other.getByRole('button', { name: 'Save preferences' }).click();
  await until(async () => (await other.locator('#pr-stack').inputValue()) === 'sql', 'the other tab has it');
  const p = await kvOf(a, 'profile');
  assert.deepEqual([p.stack, p.languages], [['sql'], ['spanish']]);
  clean(problems);
});

journey('newer hiring data arrives while a company is still loading: its older answer is not shown (#536)', async () => {
  const { page, context, problems } = await app({ kv: RETURNING });
  await pick(page, 'Northwind Remote');
  await aside(page).locator('.job').first().waitFor();
  // The page opens from its copy; the server has something newer, and the first answer about the company is slow and old.
  let asked = 0, release = () => {}, sent = () => {};
  const late = new Promise<void>((ok) => { sent = ok; });
  const held = new Promise<void>((ok) => { release = ok; }), first = { asked: () => {} }, wasAsked = new Promise<void>((ok) => { first.asked = ok; });
  await context.route('**/api/companies/northwind', async (r) => {
    const n = ++asked, answer = await r.fetch(), d = await answer.json();
    d.open[0].title = n === 1 ? 'Old answer' : 'New answer';
    if (n === 1) { first.asked(); await held; }
    await r.fulfill({ response: answer, json: d });
    if (n === 1) sent();
  });
  await context.route('**/api/pulse', async (r) => { const answer = await r.fetch(); await wasAsked; await r.fulfill({ response: answer, body: JSON.stringify(await answer.json(), null, 1) }); });
  await page.reload();
  await aside(page).getByText('New answer').first().waitFor();
  release(); await late;
  await page.waitForTimeout(200);
  assert.equal(await aside(page).getByText('Old answer').count(), 0);
  assert.ok(await aside(page).getByText('New answer').count() > 0);
  clean(problems);
});

journey('phone: look ahead, résumés and preferences work and fit (#255, #262, #267)', async () => {
  const { page, problems } = await app({ kv: RETURNING, width: 390, height: 844 });
  const fits = async (what: string) => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, `no sideways scroll: ${what}`);
  await page.locator('button.mxr').first().waitFor();
  await page.getByRole('button', { name: 'Look ahead' }).click();
  await page.getByText('Look ahead · January 2027').waitFor();
  await page.getByRole('button', { name: 'Dec 27' }).click();
  await page.locator('.ahead').getByRole('button', { name: 'Northwind Remote' }).waitFor();
  await fits('look ahead');
  await page.locator('.ahead').getByRole('button', { name: 'Northwind Remote' }).click();
  await page.getByRole('dialog', { name: 'Company profile' }).locator('[data-sec="prepare"] > .fold > summary').click();
  await page.getByText('Ideas to prepare').waitFor();
  await fits('company');
  await page.getByRole('button', { name: 'Customize résumé' }).first().click();
  const cz = page.getByRole('dialog', { name: 'Customize résumé' });
  await cz.getByText('It needs your own AI key.').waitFor();
  assert.equal(await cz.getByRole('button', { name: 'Customize my résumé' }).isDisabled(), true, 'nothing to start with yet');
  await fits('customize');
  if (shots) await page.screenshot({ path: path.join(shots, 'customize-phone.png') });
  await cz.getByRole('button', { name: 'Close' }).click();
  if (shots) { await page.getByRole('button', { name: 'Customize résumé' }).first().scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(shots, 'role-phone.png') }); }
  await page.goBack();
  await page.getByRole('button', { name: 'Applications', exact: true }).last().click();
  await page.getByRole('button', { name: 'Résumés', exact: true }).click();
  await page.getByRole('dialog', { name: 'Résumés and cover letters' }).waitFor();
  await fits('résumés');
  clean(problems);
});

journey('startups: a sprout by the name, a filter, and a line with its source, on desktop and phone', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  const row = page.locator('tbody tr[data-co="globex"]');
  await row.getByRole('img', { name: 'Startup' }).waitFor();
  assert.equal(await page.locator('tbody tr[data-co="northwind"]').getByRole('img', { name: 'Startup' }).count(), 0);
  await page.locator('header').getByRole('button', { name: 'Startups', exact: true }).click();
  await until(async () => (await page.locator('button.rn').count()) === 1, 'only the startup');
  await pick(page, 'Globex Anywhere');
  const line = aside(page).locator('.startup-line');
  await line.getByText('Startup · founded 2021 · Series B · team of about 120 · $33M Series B, April 2026 · Source').waitFor();
  assert.equal(await line.getByRole('link', { name: 'Source' }).getAttribute('href'), 'https://globex.example/about');
  await page.reload();
  await until(async () => (await page.locator('button.rn').count()) === 1, 'the filter holds after a reload');
  clean(problems);
  const m = await app({ kv: RETURNING, width: 390, height: 844 });
  await m.page.locator('button.mxr', { hasText: 'Globex Anywhere' }).getByRole('img', { name: 'Startup', includeHidden: true }).waitFor();
  await m.page.locator('button.mxr', { hasText: 'Globex Anywhere' }).click();
  await m.page.locator('.startup-line').waitFor();
  assert.equal(await m.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, 'no sideways scroll');
  clean(m.problems);
});

journey('the map: point at a part, keep it open, follow a path, and use it with the keyboard or on a phone (#297)', async () => {
  const { page, problems } = await app();
  await page.goto(`${fx.base}/wiring`);
  const panel = page.locator('#about-part'), part = (n: string) => page.locator('.w-part', { hasText: n }), lit = () => page.locator('.w-wire.on').count();
  await panel.getByText('Point at any part').waitFor();
  assert.equal(await page.locator('.w-wire').count() > 25, true);
  await part('Hourly scanner').hover();
  await panel.getByRole('heading', { name: 'Hourly scanner' }).waitFor();
  assert.equal(await lit(), 4);
  await part('Hourly scanner').click();
  await part('Wikidata').hover();
  assert.equal(await panel.getByRole('heading', { level: 2 }).textContent(), 'Hourly scanner', 'a pressed part stays');
  await panel.getByRole('button', { name: 'PostgreSQL' }).click();
  await panel.getByText('There is no table for visitors').waitFor();
  await page.keyboard.press('Escape');
  await panel.getByText('Point at any part').waitFor();
  await page.getByRole('button', { name: 'When a board moves' }).click();
  assert.equal(await page.locator('.w-num').count(), 5);
  await panel.locator('li').nth(1).hover();
  assert.equal(await lit(), 1);
  await clean(problems);
  const phone = await app({ width: 390, height: 844 });
  await phone.page.goto(`${fx.base}/wiring`);
  await phone.page.locator('.w-part', { hasText: 'Your key' }).click();
  await phone.page.locator('#about-part').getByText('Every AI request starts here').waitFor();
  assert.equal(await phone.page.evaluate(() => document.documentElement.scrollWidth), 390);
  await clean(phone.problems);
});

journey('the backend map: follow a HiringCafe search from the key to the tables, and see what a table holds', async () => {
  const { page, problems } = await app();
  await page.goto(`${fx.base}/wiring`);
  await page.getByRole('navigation', { name: 'Which map' }).getByRole('link', { name: 'Backend' }).click();
  await page.waitForURL('**/backend');
  const panel = page.locator('#about-part');
  await page.getByRole('button', { name: 'The owner searches HiringCafe' }).click();
  await panel.getByText('What reaches PostgreSQL is a count').waitFor();
  await panel.getByText('INSERT INTO employer_candidates').waitFor();
  assert.equal(await page.locator('.w-num').count(), await panel.locator('ol li').count());
  await page.keyboard.press('Escape');
  await page.locator('[data-id=t-jobs]').click();
  await panel.getByText('posting_events', { exact: true }).waitFor();
  await clean(problems);
  const phone = await app({ width: 390, height: 844 });
  await phone.page.goto(`${fx.base}/backend`);
  await phone.page.locator('[data-id=idb]').click();
  await phone.page.locator('#about-part').getByText('a file on your computer').waitFor();
  assert.equal(await phone.page.evaluate(() => document.documentElement.scrollWidth), 390);
  await clean(phone.problems);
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

journey('a picture for an issue leaves out what is folded away', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await page.locator('button.rn').first().waitFor();
  const [folded, empty] = await page.evaluate(async () => {
    // @ts-expect-error the page's own module, by its address there
    const { redraw } = await import('/redraw.js');
    const d = document.createElement('details');
    d.style.cssText = 'position:fixed;left:20px;top:200px;width:300px;z-index:9999;background:#fff;color:#000';
    d.innerHTML = '<summary>Fold</summary><div>HIDDEN WORDS</div>';
    document.body.append(d);
    const rect = { x: 20, y: 200, w: 300, h: 60 }, a = await redraw(rect);
    d.lastElementChild!.remove();
    return [a, await redraw(rect)];
  });
  assert.equal(folded, empty);
  clean(problems);
});

journey('back from another page of the site: the list is there at once, and what is new comes after (#405)', async () => {
  for (const size of [{}, { width: 390, height: 844 }]) {
    const { page, context, problems } = await app({ ...size, kv: RETURNING });
    const row = (name: string) => page.locator('[data-co]', { hasText: name }).first();
    await row('Globex Anywhere').waitFor();
    await until(() => page.evaluate(async () => (await (await caches.open('borderless-pulse')).keys()).length === 1), 'the copy is kept');
    await page.goto(`${fx.base}/wiring`);
    // The server takes its time, and then has another name for one of them.
    let go = () => {};
    const held = new Promise<void>((ok) => { go = ok; });
    await context.route('**/api/pulse', async (route) => {
      const r = await route.fetch(), d = await r.json();
      d.companies.find((c: { id: string }) => c.id === 'globex').name = 'Globex Everywhere';
      await held;
      return route.fulfill({ response: r, json: d });
    });
    await page.locator('a.brand').click();
    await row('Globex Anywhere').waitFor();
    assert.equal(await page.locator('#boot').count(), 0, 'no outline');
    await page.getByRole('progressbar', { name: 'Checking for newer hiring data' }).waitFor(); // it says that more is coming (#432)
    go();
    await row('Globex Everywhere').waitFor();
    await page.locator('.getting').waitFor({ state: 'detached' });
    // With no answer at all the copy stays, and says how old it is.
    await context.unroute('**/api/pulse');
    await context.route('**/api/pulse', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"boom"}' }));
    await page.reload();
    await row('Globex Everywhere').waitFor();
    await page.locator('.toast', { hasText: /Could not check for newer hiring data\. This is from Dec 16/ }).waitFor();
    // Without a copy, a bar moves from the first paint until the data is here (#432).
    await context.unroute('**/api/pulse');
    let free = () => {};
    const slow = new Promise<void>((ok) => { free = ok; });
    await context.route('**/api/pulse', async (route) => { await slow; return route.continue(); });
    await page.evaluate(() => caches.delete('borderless-pulse'));
    await page.evaluate(() => { location.reload(); }).catch(() => {}); // not page.reload, which waits for the data
    await page.locator('#boot .sk-prog').waitFor();
    await page.getByText('Still on its way.').waitFor();
    if (shots) await page.screenshot({ path: path.join(shots, `loading${size.width ? '-phone' : ''}.png`) });
    free();
    await row('Globex Anywhere').waitFor();
    assert.equal(await page.locator('#boot').count(), 0);
    // Reset deletes the copy too (from a page that does not fetch it again).
    await page.goto(`${fx.base}/about`);
    // @ts-expect-error the page's own module, by its address there
    await page.evaluate(async () => (await import('/store.js')).clearAll());
    assert.equal(await page.evaluate(() => caches.has('borderless-pulse')), false);
    clean(problems, { errors: [/status of 500/] });
  }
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

journey('phone: your data is in the settings, with the same question before it goes (#409)', async () => {
  const { page, problems } = await app({ width: 390, height: 844, kv: RETURNING });
  await page.locator('[data-co]').first().waitFor();
  await page.getByRole('button', { name: /^(Settings and profile|Profile and title filters)$/ }).first().click();
  await page.getByRole('button', { name: 'Export, import or erase everything' }).click();
  const d = page.getByRole('dialog', { name: 'Your data' });
  await d.getByRole('button', { name: 'Erase everything…' }).click();
  await d.getByRole('button', { name: 'Erase without a copy' }).click();
  await d.getByLabel('Type ERASE to confirm').fill('ERASE');
  if (shots) await page.screenshot({ path: path.join(shots, 'erase-phone.png') });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  await Promise.all([page.waitForEvent('load'), d.getByRole('button', { name: 'Erase everything now' }).click()]);
  await page.getByRole('dialog', { name: 'How do you want to look for jobs?' }).waitFor();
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

journey('the list: a company with no role to list for you is grey, follows your Where choice, and says why (#410)', async () => {
  for (const size of [{}, { width: 390, height: 844 }]) {
    const { page, context, problems } = await app({ ...size, kv: RETURNING });
    await context.route('**/api/pulse', async (route) => {
      const r = await route.fetch(), P = await r.json();
      for (const c of P.companies) if (c.id === 'globex') c.reach = { worldwide: 0, unstated: 0, us: c.open, elsewhere: 0, office: 0 };
      await route.fulfill({ response: r, json: P });
    });
    await page.evaluate(() => caches.delete('borderless-pulse'));
    await page.reload();
    const row = page.locator('[data-co="globex"]');
    await row.waitFor();
    await until(async () => /\bnone\b/.test((await row.getAttribute('class')) ?? ''), 'the row is grey');
    assert.match((await row.getAttribute(size.width ? 'aria-label' : 'title'))!, /None of its \d+ open roles is listed as open worldwide: \d+ US-only/);
    assert.doesNotMatch((await page.locator('[data-co="northwind"]').getAttribute('class'))!, /\bnone\b/);
    if (shots) await page.screenshot({ path: path.join(shots, `grey${size.width ? '-phone' : ''}.png`) });
    clean(problems);
    await accessible(page, 'the list with a grey row');
    problems.errors.length = 0; // axe itself tries an inline style here, which the page refuses
    // And out of the list, if you like (#421).
    await page.getByRole('button', { name: /^Hide (them|1 with no role for you)$/ }).click();
    await row.waitFor({ state: 'detached' });
    await page.locator('[data-co="northwind"]').waitFor();
    if (shots) await page.screenshot({ path: path.join(shots, `grey-hidden${size.width ? '-phone' : ''}.png`) });
    await page.reload();
    await page.locator('[data-co="northwind"]').waitFor();
    assert.equal(await row.count(), 0, 'kept after a reload');
    await page.getByRole('searchbox', { name: 'Search companies' }).fill('globex');
    await row.waitFor();
    clean(problems);
  }
});

journey('the company panel: where it hires is one line with the rest behind it (#422), and it can take most of the window (#423)', async () => {
  const { page, problems } = await app({ width: 1920, height: 929, kv: RETURNING });
  await page.locator('[data-co="northwind"] button.rn').click();
  const ev = aside(page).locator('.evb');
  await ev.locator('summary').waitFor();
  assert.equal(await ev.getByText('Each role below says for itself').isVisible(), false);
  const box = await until(() => ev.boundingBox(), 'the line on screen'); // the panel is redrawn as its roles arrive
  assert.ok(box.height < 32, 'one line');
  if (shots) await page.screenshot({ path: path.join(shots, 'panel.png') });
  await ev.locator('summary').click();
  await ev.getByText('Each role below says for itself').waitFor();
  await page.locator('[data-co="globex"] button.rn').click();
  await aside(page).getByRole('heading', { name: 'Globex Anywhere' }).waitFor();
  await ev.getByText('Each role below says for itself').waitFor(); // stays as you left it
  const split = page.getByRole('separator', { name: 'Resize the company panel' });
  const drag = async (to: number) => { const b = await split.boundingBox() as Box; await page.mouse.move(b.x + 3, 500); await page.mouse.down(); await page.mouse.move(to, 500, { steps: 5 }); await page.mouse.up(); };
  const wide = async () => (await aside(page).boundingBox())!.width;
  await drag(600);
  await until(async () => Math.abs(await wide() - 1320) < 8, 'as wide as it was dragged');
  if (shots) await page.screenshot({ path: path.join(shots, 'panel-wide.png') });
  await drag(5);
  assert.ok((await page.locator('.main').boundingBox())!.width >= 318, 'some of the list stays');
  const now = Number(await split.getAttribute('aria-valuenow'));
  assert.ok(Math.abs(now - await wide()) < 2, 'the handle says the width it has');
  // A smaller window: it still fits, and the handle moves at once.
  await page.setViewportSize({ width: 1300, height: 900 });
  await until(async () => Number(await split.getAttribute('aria-valuenow')) === Math.round(await wide()), 'the handle follows the window');
  assert.ok((await page.locator('.main').boundingBox())!.width >= 318);
  await drag(700);
  await until(async () => Math.abs(await wide() - 600) < 8, 'narrower again');
  clean(problems);
});

journey('a break: articles by the employers, and from one to the company it is from (#411)', async () => {
  const { page, context, problems } = await app({ kv: RETURNING });
  let fail = true;
  await context.route('**/api/news', (r) => (fail ? r.fulfill({ status: 503, json: {} }) : r.fulfill({ json: { articles: [
    { company: 'globex', title: 'How we work across nine time zones', url: 'https://globex.example/blog/zones', day: '2026-12-15', approx: false },
    { company: 'gone', title: 'Of a company not here', url: 'https://gone.example/', day: '2026-12-14', approx: false },
    { company: 'northwind', title: 'Not a link', url: 'javascript:alert(1)', day: '2026-12-14', approx: false }] } })));
  await more(page).click();
  await page.getByRole('button', { name: '☕ Take a break', exact: true }).click();
  const d = page.getByRole('dialog', { name: 'Take a break' });
  await d.getByRole('button', { name: /Read articles/ }).click();
  await d.getByText('The articles could not be loaded.').waitFor();
  fail = false;
  await d.getByRole('button', { name: 'Try again' }).click();
  const a = d.getByRole('link', { name: 'How we work across nine time zones' });
  await a.waitFor();
  assert.equal(await a.getAttribute('target'), '_blank');
  assert.equal(await d.locator('.art-list li').count(), 1);
  if (shots) await page.screenshot({ path: path.join(shots, 'articles.png') });
  await d.getByRole('button', { name: /^Globex Anywhere · [\d,]+ open role/ }).click();
  assert.equal(await d.isVisible(), false);
  await aside(page).getByRole('heading', { name: 'Globex Anywhere' }).waitFor();
  clean(problems, { errors: [/503/] });
});

// Suggestions when a search is stuck, Help me choose and How you work (#414).
const ROLE = (id: number, title: string, x: object = {}) => ({ key: String(id), id, title, company: 'northwind', companyName: 'Northwind Remote', opened: '2026-12-10T10:00:00Z', prepMs: 0, ...x });
const READ_NINE = { jobs: Object.fromEntries(Array.from({ length: 9 }, (_, i) => [String(i + 1), ROLE(i + 1, `Role ${i + 1}`)])), opens: Array.from({ length: 9 }, (_, i) => ({ key: String(i + 1), at: '2026-12-17T09:30:00Z', kind: 'read' })), browse: {} };

journey('a break waits while you are in a conversation in Chat, and comes in the first pause (#545)', async () => {
  const { page, problems } = await app({ kv: { ...RETURNING, focus: { breaks: false }, tracker: { ...trackerOf([]), browse: { '2026-12-17': 1600 } } } });
  await page.locator('button.area', { hasText: 'Applications' }).click();
  await page.locator('.chat-btn').click();
  await page.locator('html.chat-on .ct').waitFor();
  // Breaks are turned on behind Chat, so one is due now.
  await page.locator('.focus-btn').evaluate((b) => (b as HTMLButtonElement).click());
  const f = page.getByRole('dialog', { name: 'Focus' });
  await f.getByLabel(/Start breaks by themselves/).check();
  await f.getByRole('button', { name: 'Save' }).click();
  await f.getByRole('button', { name: 'Close' }).click();
  const look = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await look();
  await page.waitForTimeout(500);
  assert.equal(await page.locator('dialog.brk').count(), 0, 'not in the middle of it');
  await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 61_000; });
  await look();
  await page.locator('dialog.brk').getByText('Minute 1 of 5').waitFor();
  clean(problems);
});

journey('many roles read, none applied to: one suggestion, then one role with its reasons and steps, on desktop and phone (#414)', async () => {
  for (const size of [{}, { width: 390, height: 844 }]) {
    const { page, problems } = await app({ ...size, kv: { ...RETURNING, tracker: READ_NINE } });
    const bar = page.locator('.focus-banner.hint'), d = page.locator('dialog.choose');
    await bar.getByText('You’ve read 9 roles today.').waitFor();
    await bar.getByText(/nothing leaves this browser/).waitFor();
    await bar.getByRole('button', { name: 'Why this?' }).click();
    await bar.getByText(/It only says what was counted/).waitFor();
    await accessible(page, 'the suggestion');
    await bar.getByRole('button', { name: 'Help me choose' }).click();
    await d.locator('.ch-who h3').waitFor();
    await bar.waitFor({ state: 'hidden' });
    await accessible(page, 'Help me choose');
    problems.errors.length = 0; // axe itself tries an inline style here, which the page refuses
    assert.equal(await d.evaluate((e) => e.scrollWidth <= e.clientWidth), true, 'nothing runs off the side');
    await d.getByText('Open worldwide.').waitFor();
    await d.getByText('Not found in the posting.').waitFor();
    const first = await d.locator('.ch-who').innerText();
    await d.getByRole('button', { name: 'Show me another' }).click();
    await until(async () => (await d.locator('.ch-who').innerText()) !== first, 'another role');
    await d.getByRole('button', { name: 'Not for me' }).click();
    await d.getByText(/will not be offered again/).waitFor();
    await d.getByRole('button', { name: 'Undo' }).click();
    await d.getByText(/will not be offered again/).waitFor({ state: 'detached' });
    await d.getByRole('button', { name: 'Mark applied' }).click();
    await d.getByText('Applied.', { exact: true }).waitFor();
    const h = await kvOf(page, 'insights');
    assert.deepEqual(h.shown.map((s: any) => [s.kind, s.end]), [['browse', 'acted']]);
    clean(problems);
  }
});

journey('a role opened on several days: where you stand; “Not now” holds after a reload, and off means off (#414)', async () => {
  const doc = { id: 'd1', name: 'General', kind: 'resume', type: 'text/plain', size: 0, text: JORDAN_TEXT, textFrom: 'typed', addedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' };
  const T = { jobs: { 1: ROLE(1, 'Backend Engineer'), 2: ROLE(2, 'Frontend Engineer', { prepStartedAt: '2026-12-12T10:00:00Z' }) }, opens: ['17', '15', '12'].map((d) => ({ key: '1', at: `2026-12-${d}T09:00:00Z`, kind: 'read' })), browse: {} };
  const { page, context, problems } = await app({ kv: { ...RETURNING, tracker: T, documents: { d1: doc } } });
  const bar = page.locator('.focus-banner.hint'), d = page.locator('dialog.choose');
  await bar.getByText('You’ve come back to Backend Engineer at Northwind Remote on 3 days.').waitFor();
  await bar.getByRole('button', { name: 'See where you stand' }).click();
  await d.getByText('Use “General”').click();
  await d.getByText('Get the résumé ready').waitFor();
  await until(async () => (await kvOf(page, 'tracker')).jobs[1].docs?.resume === 'd1', 'the résumé is linked to the role');
  await d.getByRole('button', { name: 'Close' }).click();
  await bar.waitFor({ state: 'hidden' });
  // An hour later, the next one; put off, it stays away.
  await context.clock.setFixedTime(new Date('2026-12-17T11:05:00Z'));
  await page.reload();
  await bar.getByText(/You last worked on Frontend Engineer at Northwind Remote 5 days ago/).waitFor();
  await bar.getByRole('button', { name: 'Not now' }).click();
  await bar.waitFor({ state: 'hidden' });
  await context.clock.setFixedTime(new Date('2026-12-18T11:05:00Z'));
  await page.reload();
  await page.locator('button.area', { hasText: 'Career' }).click();
  const hw = page.locator('#cp-insights');
  await hw.getByText('How far roles get').waitFor();
  assert.equal(await bar.isVisible(), false);
  const n = hw.getByRole('spinbutton', { name: /^I have read/ });
  await n.fill('999'); await n.press('Tab');
  await until(async () => (await kvOf(page, 'insights')).set.browse.n === 50, 'a number out of range is moved into it');
  await accessible(page, 'How you work');
  problems.errors.length = 0;
  await hw.getByRole('button', { name: 'Delete what was noticed' }).click();
  await hw.getByRole('button', { name: 'Yes, delete it' }).click();
  await hw.getByRole('button', { name: 'Turn all of this off' }).click();
  await hw.getByText(/Turned off. Nothing is noticed/).waitFor();
  const h = await kvOf(page, 'insights');
  assert.deepEqual([h.on, h.shown.length, h.set.browse.n], [false, 0, 50]);
  clean(problems);
});

journey('from a suggestion to what is noticed: Career opens on it, though it has still to load, on desktop and phone (#559)', async () => {
  const T = { jobs: { 1: ROLE(1, 'Backend Engineer') }, opens: ['17', '15', '12'].map((d) => ({ key: '1', at: `2026-12-${d}T09:00:00Z`, kind: 'read' })) };
  for (const size of [{}, { width: 390, height: 844 }]) {
    const { page, problems } = await app({ ...size, kv: { ...RETURNING, tracker: T } });
    const bar = page.locator('.focus-banner.hint');
    await bar.getByRole('button', { name: 'Why this?' }).click();
    await bar.getByRole('button', { name: 'Change what is noticed' }).click();
    await until(() => page.evaluate(() => (document.querySelector('.mb-host')?.shadowRoot ?? document).activeElement?.id === 'hw-ctl'), 'on what is noticed');
    clean(problems);
  }
});

journey('a résumé edited by hand counts as one session, and quiet mode says nothing (#414)', async () => {
  const doc = { id: 'd1', name: 'General', kind: 'resume', type: 'text/plain', size: 0, text: JORDAN_TEXT, textFrom: 'typed', addedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' };
  const work = [1, 2, 3].map((d) => ({ at: `2026-12-${17 - d}T10:00:00Z`, key: '1', kind: 'edit' }));
  const { page, problems } = await app({ kv: { ...RETURNING, tracker: { jobs: { 1: ROLE(1, 'Backend Engineer', { savedAt: '2026-12-10T10:00:00Z' }) }, opens: [], browse: {} }, documents: { d1: doc }, insights: { work } } });
  await page.locator('button.area', { hasText: 'Opportunities' }).click();
  await page.getByRole('button', { name: 'Help me choose' }).click();
  const d = page.locator('dialog.choose'), ws = page.locator('dialog.workspace');
  await d.getByText('You saved it 7 days ago.').waitFor();
  await d.getByRole('button', { name: 'Work on it' }).click();
  await ws.locator('textarea').first().fill(`${JORDAN_TEXT} More.`);
  await ws.getByRole('button', { name: 'Close' }).click();
  await until(async () => (await kvOf(page, 'insights')).work.length === 4, 'the session is noted');
  await d.getByRole('button', { name: 'Close' }).click();
  const bar = page.locator('.focus-banner.hint');
  await bar.getByText('You’ve worked on your résumé for Backend Engineer 4 times.').waitFor();
  clean(problems);
  const quiet = await app({ kv: { ...RETURNING, tracker: READ_NINE, focus: { quiet: true } } });
  await quiet.page.locator('button.rn').first().waitFor();
  await new Promise((r) => setTimeout(r, 2500));
  assert.equal(await quiet.page.locator('.focus-banner.hint').count(), 0);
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
    await new Promise((r) => setTimeout(r, 2100)); // how long the server may miss a change (WATCH_MS)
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
  // @ts-expect-error the page's own module, by its address there
  const kept = await until(() => page.evaluate(async () => { const s = await import('/store.js'); const q = await s.get('kv', 'quickApply'), t = await s.get('kv', 'tracker'); const p = Object.values(q?.prepared ?? {})[0] as { key: string; submitted?: { confirmation?: string } } | undefined; return p?.submitted && t?.jobs?.[p.key]?.appliedAt ? { q, job: t.jobs[p.key] } : null; }), 'the application kept');
  const prepared = Object.values(kept.q.prepared)[0] as { submitted: { confirmation: string; method: string }; answers: Record<string, unknown>; log: { what: string }[] };
  assert.equal(prepared.submitted.confirmation, 'NW-2041');
  assert.equal(prepared.submitted.method, 'on-the-employers-page');
  assert.equal(kept.job.docs.resume, 'd1');
  assert.ok(!('gender' in prepared.answers), 'nothing about who you are is kept');
  assert.ok(prepared.log.some((l) => /^Approved by you/.test(l.what)) && prepared.log.some((l) => /^You said you sent it/.test(l.what)), 'what happened is written down');
  // The answers you approved are kept for the same question elsewhere.
  await apps.getByRole('button', { name: 'Saved answers · 2' }).waitFor();
  // Nothing about you went to the server: it was asked for the form and the posting by their number only.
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

journey('Quick apply: a box you emptied stays empty, a link is no answer to a question, and an edited résumé needs your approval again (#451, #467, #483)', async () => {
  const resume = { name: 'Jordan Sample', headline: 'Engineer', contact: ['jordan@samplemail.org'], summary: 'Node.js engineer.', experience: [{ role: 'Engineer', company: 'Acme', location: '', dates: '2019 - 2024', bullets: ['Built APIs in Node.js'] }], skills: [], education: [], other: [] };
  const doc = { id: 'd1', name: 'Made.docx', kind: 'resume', type: 'text/plain', size: 5, text: 'Jordan Sample\njordan@samplemail.org\nEngineer, Acme 2019 - 2024\nBuilt APIs in Node.js', resume, addedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' };
  const { page, context, problems } = await app({ kv: { ...RETURNING, documents: { d1: doc }, quickApply: { details: { firstName: 'Jordan', lastName: 'Sample', email: 'jordan@samplemail.org', salary: 'USD 90,000 a year', github: 'A friend at your company' }, answers: {}, prepared: {}, out: {} } } });
  const more = [['x1', 'How did you hear about this job? (LinkedIn, a friend)', true], ['x3', 'Salary expectations', false], ['x4', 'GitHub URL', false]] as const;
  await context.route(/\/api\/postings\/\d+\/form$/, async (route) => { const r = await route.fetch(), j = await r.json() as { form: { fields: object[] } }; j.form.fields.push(...more.map(([name, label, required]) => ({ name, label, type: 'text', required, group: 'main' }))); await route.fulfill({ response: r, json: j }); });
  await pick(page, 'Northwind Remote');
  await aside(page).locator('.job').first().getByRole('button', { name: '⚡ Quick apply' }).click();
  const row = page.getByRole('dialog', { name: 'Quick apply' });
  const box = (label: string) => row.locator('.qa-field', { hasText: label }), field = (label: string) => box(label).locator('.inp');
  const type = async (label: string, text: string) => { await field(label).fill(text); await field(label).press('Tab'); };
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
  // @ts-expect-error the page's own module, by its address there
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
  // @ts-expect-error the page's own module, by its address there
  await until(() => page.evaluate(async () => !!Object.values((await (await import('/store.js')).get('kv', 'quickApply'))?.prepared ?? {}).find((p: any) => p.approved)), 'the approval kept');
  await page.getByRole('tab', { name: 'Saved 3' }).click();
  await page.locator('.arow-app', { hasText: 'Support Lead' }).getByRole('button', { name: 'More actions' }).click();
  await page.locator('.arow-app', { hasText: 'Support Lead' }).getByRole('button', { name: 'Mark applied' }).click();
  await page.getByRole('tab', { name: /Quick apply/ }).click();
  await page.getByRole('region', { name: 'Sent' }).locator('.qa-app', { hasText: 'Support Lead' }).waitFor();
  clean(problems);
  await accessible(page, 'Quick apply on a phone'); // last: axe itself tries an inline style here, which the page refuses
});

// ---------- Chat (#418) ----------
const CHAT_POSTING = `Northwind Remote makes route planning software for delivery teams.

About the role
You will keep the billing API running and help two other engineers ship every week.

Requirements
- 4+ years of experience with Node.js and PostgreSQL
- Kubernetes and Terraform
Salary: $90,000 - $120,000 per year.`;
/** Gives every posting a text with something to ask about: the fixture's own say nothing. */
const withPosting = (context: Context) => context.route(/\/api\/postings\/\d+$/, async (route) => {
  const r = await route.fetch(), d = await r.json();
  return route.fulfill({ response: r, json: { ...d, description: CHAT_POSTING, facts: { ...d.facts, ...jobFacts({ title: d.title, location: d.location, workplace: d.workplace, description: CHAT_POSTING }) } } });
});
const jordan = { id: 'd1', name: 'General', kind: 'resume', type: 'text/plain', size: 0, text: 'Jordan Sample\nBackend Engineer\nI build APIs with Node.js and PostgreSQL.', textFrom: 'typed', addedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' };
/** Axe tries an inline style here, which the page refuses: what came before it is looked at first. */
const usable = async (page: Page, problems: Problems, where: string) => { clean(problems); await accessible(page, where); problems.errors.length = 0; };
const bubble = (page: Page, text: string | RegExp) => page.locator('.ct-m', { hasText: text }).last();
const rowsIn = (page: Page) => page.locator('.ct-list .ct-item-b');

journey('Chat from the first visit: what you want, where you are, and back to Advanced with one button (#418)', async () => {
  const { page, problems } = await app();
  await page.getByRole('dialog', { name: 'How do you want to look for jobs?' }).getByRole('button', { name: /^Chat/ }).click();
  await bubble(page, 'What kind of work do you want?').waitFor();
  await page.getByRole('button', { name: 'Software Engineering', exact: true }).click();
  await usable(page, problems, 'Chat, what kind of work');
  await page.getByRole('button', { name: 'Show me these' }).click();
  await page.getByLabel('I am a citizen of').fill('Germany');
  await page.getByRole('button', { name: 'That’s me' }).click();
  await bubble(page, /open jobs fit what you asked for/).waitFor();
  const pf = await kvOf(page, 'profile');
  assert.deepEqual([pf.categories, pf.citizenship], [['swe'], 'Germany']);
  assert.equal((await kvOf(page, 'setup')).how, 'chat');
  await page.getByRole('button', { name: 'Which can I do from anywhere?' }).click();
  await bubble(page, /can be done from anywhere/).waitFor();
  const card = page.locator('.ct-job').first();
  const title = await card.locator('strong').innerText();
  await card.click();
  await until(async () => (await page.locator('.ct-name p').innerText()) === title, 'the job behind the card');
  assert.doesNotMatch(page.url(), /#/);
  // It opens in Chat again, where you were.
  await page.reload();
  await until(async () => (await page.locator('.ct-name p').innerText()) === title, 'the same conversation after a reload');
  assert.equal(await page.locator('button.rn').first().isVisible(), false);
  await page.getByRole('button', { name: 'Advanced' }).click();
  await page.locator('button.rn').first().waitFor();
  await page.goBack();
  await page.locator('.ct-head').waitFor();
  await page.getByRole('button', { name: 'Advanced' }).click();
  await page.reload();
  await page.locator('button.rn').first().waitFor();
  assert.equal(await page.locator('.ct').count(), 0);
  clean(problems);
});

journey('Chat without an AI: ask, keep, pass and take it back, apply, and say how it went; Advanced has the same (#418)', async () => {
  const { page, context, problems } = await app({ kv: { ...RETURNING, documents: { d1: jordan }, profile: { categories: ['swe'], citizenship: 'Germany' } } });
  await withPosting(context);
  await context.route('https://jobs.example/**', (route) => route.fulfill({ contentType: 'text/html', body: 'a form' }));
  await page.getByRole('button', { name: 'Chat', exact: true }).click();
  const head = page.locator('.ct-head'), log = page.getByRole('log'), ask = (name: string) => page.locator('.ct-chips').getByRole('button', { name }).click();
  await head.getByRole('button', { name: 'Keep' }).waitFor();
  const key = await rowsIn(page).nth(1).getAttribute('data-key');
  await ask('What is the work?');
  await log.getByText('You will keep the billing API running').waitFor();
  await ask('What does it pay?');
  await log.getByText(/^(US)?\$90.*120.*from the posting/).waitFor();
  await ask('Do I fit?');
  await log.getByText(/^Your résumé shows .*Node\.js.* I can’t find .* on it\.$/).waitFor();
  const box = page.getByRole('textbox', { name: 'Ask about this job' });
  await box.fill('Do they have an office dog?');
  await box.press('Enter');
  await log.getByText(/I can’t answer that one by myself/).waitFor();
  await page.getByRole('button', { name: 'Keep it for them' }).click();
  await head.getByRole('button', { name: '1 to ask them' }).click();
  await page.locator('.ct-asks').getByText('Do they have an office dog?').waitFor();
  await head.getByRole('button', { name: 'Keep' }).click();
  await rowsIn(page).nth(1).getByRole('img', { name: 'Kept' }).waitFor();
  await usable(page, problems, 'Chat, a conversation');
  if (shots) await page.screenshot({ path: path.join(shots, 'chat.png') });
  // By keyboard: the next job, passed on, taken back.
  await rowsIn(page).nth(1).focus();
  await page.keyboard.press('ArrowDown');
  const second = await until(() => page.locator('.ct-item-b[aria-current]').getAttribute('data-key').then((k) => k !== key && k), 'the next job');
  await page.keyboard.press('x');
  await page.getByRole('button', { name: 'See the 1 you passed on' }).waitFor();
  assert.equal(await page.locator(`.ct-item-b[data-key="${second}"]`).count(), 0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.locator(`.ct-item-b[data-key="${second}"][aria-current]`).waitFor();
  assert.equal((await kvOf(page, 'tracker')).jobs[second]?.decision, undefined);
  // Applying: the résumé, their form in a new tab, and nothing counted until you say so.
  await page.locator(`.ct-item-b[data-key="${key}"]`).click();
  await ask('Help me apply');
  await page.locator('.ct-file', { hasText: 'General' }).click();
  const [form] = await Promise.all([context.waitForEvent('page'), page.getByRole('link', { name: /Open their form/ }).click()]);
  await form.close();
  await log.getByText(/^Did you send it to/).waitFor();
  assert.equal((await kvOf(page, 'tracker')).jobs[key!].appliedAt ?? null, null);
  await page.getByRole('button', { name: 'Yes, sent' }).click();
  await log.getByText(/^Noted, with today’s date and the résumé you used/).waitFor();
  await ask('They answered');
  await page.getByRole('button', { name: 'They want to talk' }).click();
  await page.locator('.ct-live').getByRole('button', { name: 'Prepare me' }).waitFor();
  const r = await until(async () => { const x = (await kvOf(page, 'tracker')).jobs[key!]; return x.appliedAt && x.docs?.resume === 'd1' && x; }, 'the application in the records');
  assert.ok(r.events.some((e: { type?: string; kind?: string }) => JSON.stringify(e).includes('interview')));
  await page.getByRole('button', { name: 'Applied', exact: true }).click();
  assert.deepEqual([await rowsIn(page).count(), await rowsIn(page).first().getAttribute('data-key')], [1, key]);
  await page.getByRole('button', { name: 'Advanced' }).click();
  await page.locator('button.area', { hasText: 'Applications' }).click();
  await page.getByRole('tab', { name: /^Submitted/ }).click();
  await page.locator('.apps-view').getByText(r.title).first().waitFor();
  clean(problems);
});

journey('Chat with an AI: says what goes where first, reads the posting, and shows as a quote only what is in it (#418)', async () => {
  const { page, context, problems } = await app({ kv: { ...RETURNING, documents: { d1: jordan }, profile: { categories: ['swe'], citizenship: 'Germany' }, settings: { keyMode: 'device', apiKey: 'sk-ant-test-0000' } } });
  await withPosting(context);
  const asked: any[] = [], toServer: string[] = [];
  page.on('request', (r) => { if (r.url().startsWith(fx.base)) toServer.push(`${r.url()} ${r.postData() ?? ''}`); });
  let hold: Promise<unknown> = Promise.resolve();
  const replies: unknown[][] = [
    [{ type: 'tool_use', id: 't1', name: 'get_resume', input: {} }],
    [{ type: 'text', text: 'They want Kubernetes, which I can’t find on your résumé.\n> Kubernetes and Terraform\n> We love beginners\nAsk them if it can wait.\n[[keep]]' }],
    [{ type: 'text', text: 'Late, and for the first job.' }],
  ];
  await context.route('https://api.anthropic.com/**', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    asked.push(route.request().postDataJSON());
    await hold;
    const content = replies.shift() ?? [{ type: 'text', text: 'Nothing more.' }];
    return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content, stop_reason: (content[0] as { type: string }).type === 'tool_use' ? 'tool_use' : 'end_turn', usage: { input_tokens: 2000, output_tokens: 200 } }) });
  });
  await page.getByRole('button', { name: 'Chat', exact: true }).click();
  const box = page.getByRole('textbox', { name: 'Ask anything about this job' }), log = page.getByRole('log');
  await box.fill('Can I get this without Kubernetes?');
  await box.press('Enter');
  await log.getByText(/It|it goes to Anthropic and never to Borderless/).last().waitFor();
  assert.equal(asked.length, 0, 'nothing sent before you agree');
  await page.getByRole('button', { name: 'Ask it' }).click();
  await log.locator('blockquote', { hasText: 'Kubernetes and Terraform' }).waitFor();
  assert.equal(await log.locator('blockquote', { hasText: 'We love beginners' }).count(), 0, 'not in the posting, so no quote');
  await log.getByText(/^\$0\.\d+ · read your résumé$/).waitFor();
  assert.match(JSON.stringify(asked[0].messages), /keep the billing API running/);
  await log.getByRole('button', { name: 'Keep it as a question for them' }).click();
  await page.getByRole('button', { name: '1 to ask them' }).waitFor();
  // An answer that comes after you moved on goes to the job it was asked about.
  let go = () => {};
  hold = new Promise<void>((r) => { go = r; });
  await box.fill('And the team?');
  await box.press('Enter');
  await page.getByRole('button', { name: 'Stop' }).waitFor();
  const first = await page.locator('.ct-item-b[aria-current]').getAttribute('data-key');
  await rowsIn(page).nth(3).click();
  go();
  await page.locator(`.ct-item-b[data-key="${first}"]`).getByRole('img', { name: 'New answer' }).waitFor();
  assert.equal(await log.getByText('Late, and for the first job.').count(), 0);
  await page.locator(`.ct-item-b[data-key="${first}"]`).click();
  await log.getByText('Late, and for the first job.').waitFor();
  assert.ok(Object.values<number>(await kvOf(page, 'spend')).reduce((a, b) => a + b, 0) > 0, 'counted in what the AI cost');
  assert.ok(!toServer.some((x) => /Kubernetes|Jordan|sk-ant|team\?/.test(x)), 'your words, résumé and key stay away from Borderless');
  clean(problems);
});

journey('Chat on a phone: the list and a conversation are two screens, a swipe keeps or passes, Back goes back (#418)', async () => {
  const { page, context, problems } = await app({ width: 390, height: 844, kv: { ...RETURNING, profile: { categories: ['swe'], citizenship: 'Germany' } } });
  await withPosting(context);
  await page.getByRole('button', { name: 'Chat', exact: true }).click();
  await rowsIn(page).nth(3).waitFor();
  const keys = await Promise.all([1, 2].map((i) => rowsIn(page).nth(i).getAttribute('data-key')));
  const swipe = (key: string | null, dx: number) => page.evaluate(([k, d]) => {
    const el = document.querySelector(`.ct-item-b[data-key="${k}"]`)!, at = (type: string, x: number) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: 180 + x, clientY: 300 }));
    el.setPointerCapture = () => {};
    at('pointerdown', 0); at('pointermove', Number(d) / 4); at('pointermove', Number(d)); at('pointerup', Number(d));
  }, [key, dx] as [string | null, number]);
  await swipe(keys[0], 170);
  await page.locator(`.ct-item-b[data-key="${keys[0]}"]`).getByRole('img', { name: 'Kept' }).waitFor();
  await swipe(keys[1], -170);
  await page.getByRole('button', { name: 'Undo' }).waitFor();
  assert.equal(await page.locator(`.ct-item-b[data-key="${keys[1]}"]`).count(), 0);
  await usable(page, problems, 'Chat on a phone, the list');
  await new Promise((r) => setTimeout(r, 100));
  await rowsIn(page).nth(1).click();
  await page.locator('.ct-head').waitFor();
  assert.equal(await page.locator('.ct-list').isVisible(), false);
  await page.locator('.ct-chips').getByRole('button', { name: 'What is the work?' }).click();
  await page.getByRole('log').getByText('You will keep the billing API running').waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing wider than the phone');
  await page.locator('.ct-chips').getByRole('button', { name: 'Whole posting' }).click();
  await page.locator('dialog.posting[open]').waitFor();
  await page.keyboard.press('Escape');
  await usable(page, problems, 'Chat on a phone, a conversation');
  if (shots) await page.screenshot({ path: path.join(shots, 'chat-phone.png') });
  await page.goBack();
  await page.locator('.ct-list').waitFor();
  await page.getByRole('button', { name: 'Advanced' }).click();
  await page.locator('.tabbar').waitFor();
});

/** A browser with the extension (extension/) in it, on the app, with stand-ins in place of the hiring systems. → also what the forms sent to "their" system */
async function appWithExtension(opts: AppOptions = {}) {
  const own = browserWithExtension(loadPlaywright(), await fx.extension());
  // Kept from the moment it exists: a browser of its own that is not closed keeps the run from ending.
  const a = await openApp({ ...own, newContext: async (o) => { const c = await own.newContext(o); open.push(c); return c; } }, fx.base, opts);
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
const GENERAL = { id: 'd1', name: 'General', kind: 'resume', type: 'text/plain', size: 0, text: JORDAN_TEXT, textFrom: 'typed', addedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' };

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
  const id = new URL((context as unknown as { serviceWorkers(): { url(): string }[] }).serviceWorkers()[0].url()).host, popup = await context.newPage();
  await popup.goto(`chrome-extension://${id}/popup.html`);
  await popup.getByRole('heading', { name: 'Nothing to do on this page' }).waitFor();
  if (shots) { await popup.setViewportSize({ width: 352, height: 420 }); await popup.screenshot({ path: path.join(shots, 'popup.png') }); }
  await (form as unknown as { bringToFront(): Promise<void> }).bringToFront();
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
  await byHand.waitForTimeout(2500);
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
  clean(problems);
});

// ---------- the company panel in one look, and Baby mode (#436 to #447) ----------
journey('the company panel: the roles come first with their number, the Where choice above them, and the rest is one line each (#436 to #439, #441)', async () => {
  // A layout saved by an older version, with nothing in it but a wider panel.
  const old = { order: { top: ['demand', 'watch', 'days'], aside: ['profile', 'activity', 'roles', 'news', 'signals', 'prepare', 'evidence'] }, hidden: {}, asideW: 560 };
  const { page, problems } = await app({ width: 1920, height: 929, kv: { ...RETURNING, layout: old } });
  await pick(page, 'Northwind');
  await aside(page).getByText(/^54 of 162 open roles$/).waitFor();
  const secs = await aside(page).locator(':scope > section').evaluateAll((els) => els.map((e) => e.dataset.sec));
  assert.deepEqual(secs, ['roles', 'effort', 'project', 'profile', 'activity', 'news', 'signals', 'prepare', 'evidence', 'note']);
  const top = async (l: Locator) => (await until(() => l.boundingBox(), 'on the page')).y;
  assert.ok(await top(aside(page).locator('[data-sec="roles"]')) < 500, 'the roles are on the first screen');
  assert.ok(await top(whereCtl(page)) < await top(aside(page).locator('.job').first()), 'the Where choice is above the roles');
  for (const sec of secs.slice(1)) assert.ok((await aside(page).locator(`[data-sec="${sec}"]`).boundingBox())!.height < 50, `${sec} is one line`);
  // Open one: it stays open for the next company, and folds again.
  const signals = aside(page).locator('[data-sec="signals"]');
  assert.match(await signals.locator('.fold-key').innerText(), /^Opened roles in \d+ of \d+ months? read$|^How steadily it hires$/);
  await signals.locator('summary').first().click();
  await signals.getByText('Stack fit').waitFor();
  await pick(page, 'Globex Anywhere');
  await aside(page).getByRole('heading', { name: 'Globex Anywhere' }).waitFor();
  await signals.getByText('Stack fit').waitFor();
  // The private note is its own line, and shows what it says.
  const note = aside(page).locator('[data-sec="note"]');
  await note.locator('summary').click();
  await note.getByRole('textbox', { name: 'Private note' }).fill('Ask Kim');
  await pick(page, 'Northwind');
  await pick(page, 'Globex Anywhere');
  await until(async () => (await note.getByRole('textbox').inputValue()) === 'Ask Kim', 'the note kept');
  await accessible(page, 'company panel');
  clean(problems);
});

journey('tips for the hiring system, with their sources and a copy for an AI (#442)', async () => {
  const { page, context, problems } = await app({ kv: RETURNING });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await pick(page, 'Northwind');
  await aside(page).getByText('Tips for applying through Greenhouse').click();
  const tips = aside(page).locator('.ats-tips');
  await tips.getByText(/Put your name and contact details in the text/).waitFor();
  assert.match(await tips.getByRole('link').first().getAttribute('href') as string, /^https:\/\/support\.greenhouse\.io\//);
  await tips.getByRole('button', { name: 'Copy the tips for your AI' }).click();
  await page.getByText('Tips copied.').waitFor();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(copied, /goes through Greenhouse/);
  assert.match(copied, /do not add a skill/);
  clean(problems);
});

journey('a project to show them: a plan without AI, and one from the posting with your own key (#443)', async () => {
  const { page, context, problems } = await app({ kv: { ...RETURNING, settings: { keyMode: 'device', apiKey: 'sk-ant-test-0000' } } });
  let asked: any = null;
  await context.route('https://api.anthropic.com/**', async (route) => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    asked = route.request().postDataJSON();
    const plan = { title: 'A tiny order book', what: 'Shows live prices.', why: 'The posting asks for APIs.', steps: [{ days: '1-2', text: 'Something runs.' }], show: ['A live link'] };
    return route.fulfill({ status: 200, headers, contentType: 'application/json', body: JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: asked.model, stop_reason: 'end_turn', usage: { input_tokens: 1000, output_tokens: 100 }, content: [{ type: 'text', text: JSON.stringify(plan) }] }) });
  });
  await pick(page, 'Northwind');
  const sec = aside(page).locator('[data-sec="project"]');
  await sec.locator('summary').click();
  await sec.getByText(/Too few of their roles closed lately/).waitFor();
  assert.equal(asked, null, 'nothing is sent before the button');
  await sec.getByRole('button', { name: '✦ Plan one with Claude' }).click();
  await sec.getByText('A tiny order book').waitFor();
  await sec.getByText('Day 1-2').waitFor();
  const sent = JSON.parse((asked as any).messages[0].content);
  assert.equal(sent.company, 'Northwind Remote');
  assert.ok(sent.posting.length > 20, 'the posting goes with it');
  clean(problems);
});

/** The number drawn for a control or a job, by its name. */
const numberFor = (page: Page, name: string) => page.locator('.hf-marks b').evaluateAll((els) => els.map((e) => [e.dataset.name!, e.textContent!] as const)).then((all) => (all.find(([x]) => x === name) ?? all.find(([x]) => x.startsWith(name)))?.[1]);
/** As a dictation app does it: the words arrive at once, and no Enter. */
const speaker = (page: Page) => { const box = page.getByRole('textbox', { name: 'Say or type a command' }); return async (text: string) => { await box.evaluate((el) => el.focus()); await page.keyboard.insertText(text); await until(async () => (await box.inputValue()) === '', `“${text}” taken`); }; };
/** Numbers that lie on a text or on something to press, in the phone's shadow root too. */
const covered = (page: Page) => page.evaluate(() => {
  const marks = [...document.querySelectorAll<HTMLElement>('.hf-marks b')].map((b) => ({ n: `${b.textContent} (${b.dataset.name})`, r: b.getBoundingClientRect() })), bad: string[] = [];
  const top = (x: number, y: number) => { let e = document.elementFromPoint(x, y); while (e?.shadowRoot?.elementFromPoint(x, y) && e.shadowRoot.elementFromPoint(x, y) !== e) e = e.shadowRoot.elementFromPoint(x, y); return e; };
  for (const { n, r } of marks) for (const fx of [0.1, 0.5, 0.9]) for (const fy of [0.1, 0.5, 0.9]) {
    const x = r.left + r.width * fx, y = r.top + r.height * fy, e = top(x, y);
    // A company's row can be one button: its number then lies in that button's own gutter.
    if (e?.closest('a, button, input, select, textarea, summary') && !(n.startsWith('C') && e.closest('.rn, .rk, .card, .mxr'))) bad.push(`${n} on ${e.textContent!.trim().slice(0, 30)}`);
    for (const t of e?.childNodes ?? []) if (t.nodeType === 3 && t.textContent!.trim()) { const g = document.createRange(); g.selectNodeContents(t); if ([...g.getClientRects()].some((c) => x > c.left && x < c.right && y > c.top && y < c.bottom)) bad.push(`${n} on “${t.textContent!.trim().slice(0, 30)}”`); }
  }
  return [...new Set(bad)];
});

journey('baby mode: one number for each job, its buttons when you choose it, and the rest when you ask (#500)', async () => {
  const { page, context, problems } = await app({ width: 1920, height: 1100, kv: RETURNING });
  await pick(page, 'Northwind');
  const jobs = aside(page).locator('.job'), told = page.locator('.hf-say'), marks = page.locator('.hf-marks b'), speak = speaker(page);
  await jobs.first().waitFor();
  await more(page).click();
  await page.getByRole('button', { name: '🍼 Baby mode' }).click();
  // Only the jobs, from one, beside them.
  const title = async (i: number) => (await jobs.nth(i).locator('.jt a').innerText()).trim();
  const [one, two] = [await title(0), await title(1)];
  await until(async () => (await numberFor(page, one)) === '1' && (await numberFor(page, two)) === '2', 'a number for each job');
  const others = page.locator('.hf-marks b:not(.hf-job):not(.hf-co)');
  assert.equal(await others.count(), 0, 'nothing else has one but the companies');
  assert.ok(await page.locator('.hf-co').count() > 3, 'the companies keep theirs beside the jobs');
  assert.deepEqual(await covered(page), []);
  // What to do and with which one, in one go. The numbers stay although the list is drawn again.
  await speak('Save job 2.');
  await jobs.nth(1).getByRole('button', { name: '★ Saved' }).waitFor();
  await told.getByText('Job 2: Pressed “☆ Save”.').waitFor();
  await page.locator('.hf-heard', { hasText: '“Save job 2.”' }).waitFor();
  await page.locator('.hf-pick').waitFor();
  await until(async () => (await numberFor(page, two)) === '2', 'the same number');
  await speak('save job two');
  await told.getByText('Job 2 is saved already.').waitFor();
  await speak('save job 40');
  await told.getByText('There is no job 40 on the screen.').waitFor();
  // Chosen: its own buttons from one, and no others.
  await speak('two');
  await told.getByText(/^Job 2, /).waitFor();
  await until(async () => (await numberFor(page, 'Mark applied')) && (await numberFor(page, one)) === 'J1' && (await numberFor(page, two)) === 'J2', 'its buttons, and the jobs keep their numbers');
  assert.equal(await numberFor(page, 'Difficulty'), '1', 'from one');
  assert.ok(await page.locator('.hf-co').count() > 3, 'and the companies');
  assert.equal(await page.locator('.hf-pick').count(), 1);
  assert.deepEqual(await covered(page), []);
  const prep = await numberFor(page, '⏱ Prep');
  await speak(`${await numberFor(page, '★ Saved')}`);
  await jobs.nth(1).getByRole('button', { name: '☆ Save' }).waitFor();
  await until(async () => (await numberFor(page, '☆ Save')) && (await numberFor(page, '⏱ Prep')) === prep, 'its buttons keep their numbers');
  await speak('mark applied');
  await jobs.nth(1).getByRole('button', { name: 'Applied ✓' }).waitFor();
  await speak('go back');
  await told.getByText('Back to the jobs.').waitFor();
  await until(async () => (await numberFor(page, one)) === '1' && !(await page.locator('.hf-pick').count()), 'the jobs again');
  await aside(page).getByRole('heading', { name: 'Northwind Remote' }).waitFor(); // and the page did not go back
  // Everything else, when asked for; then hidden and shown.
  await speak('show actions');
  await until(async () => (await marks.count()) > 25, 'everything');
  assert.equal(await numberFor(page, one), '1', 'the jobs keep theirs');
  assert.deepEqual(await covered(page), []);
  if (shots) await page.screenshot({ path: path.join(shots, 'hands-actions.png') });
  await accessible(page, 'Baby mode with actions');
  await speak('hide actions');
  await until(async () => (await marks.count()) > 0 && !(await others.count()), 'only the jobs and companies');
  assert.equal(await page.locator('[data-hf-room]').count(), 0, 'the page is as it was');
  await speak('hide numbers');
  await until(async () => (await marks.count()) === 0, 'hidden');
  await speak('hide numbers');
  assert.equal(await marks.count(), 0, 'and not flipped');
  await speak('show numbers');
  await until(async () => (await marks.count()) > 0, 'shown');
  await speak('show available commands');
  await page.locator('.hf-list').getByText(/save job three/).waitFor();
  await speak('close');
  // Opens here, however it is said; the employer's page only when asked for.
  for (const said of ['check requirements for job 1', 'Okay, can you open up the first job for me?', 'open one']) {
    await speak(said);
    await page.locator('dialog.posting').waitFor();
    await speak('close');
    await until(async () => !(await page.locator('dialog.posting').isVisible()), 'closed');
  }
  const [tab] = await Promise.all([context.waitForEvent('page'), speak('open employer page for job 1')]);
  await tab.close();
  // Another company, by its number beside the jobs.
  const other = (await numberFor(page, 'Globex Anywhere'))!;
  assert.match(other, /^C\d+$/);
  await speak(`open company ${other.slice(1)}`);
  await aside(page).getByRole('heading', { name: 'Globex Anywhere' }).waitFor();
  await speak('open company 90');
  await told.getByText('There is no company 90 on the screen.').waitFor();
  await page.keyboard.insertText('baby mode off'); // the box goes with it
  await until(async () => (await page.locator('.hf, html[data-hands]').count()) === 0, 'off');
  clean(problems, { outside: [/^https:\/\/jobs\.example\/northwind\//] }); // the employer's page, which was asked for
});

journey('baby mode: companies keep their numbers, and it starts by keys or with the app', async () => {
  const { page, problems } = await app({ width: 1920, height: 1100, kv: RETURNING });
  const box = page.getByRole('textbox', { name: 'Say or type a command' }), speak = speaker(page);
  await page.locator('button.rn').first().waitFor();
  await page.keyboard.press('Alt+Shift+V');
  await box.waitFor();
  const co = await until(() => numberFor(page, 'Globex Anywhere'), 'a number on the company');
  assert.deepEqual(await covered(page), []);
  if (shots) await page.screenshot({ path: path.join(shots, 'baby-companies.png') });
  await speak(`can you open up company ${co.slice(1)}`);
  await aside(page).getByRole('heading', { name: 'Globex Anywhere' }).waitFor();
  await until(async () => (await page.locator('.hf-job').count()) > 0, 'its jobs have numbers');
  assert.equal(await numberFor(page, 'Globex Anywhere'), co, 'and the company kept its own');
  await page.keyboard.press('Alt+Shift+V'); // also from inside the box
  await until(async () => (await box.count()) === 0, 'off');
  await more(page).click();
  await page.getByRole('button', { name: '⚙ Preferences' }).click();
  await page.getByRole('checkbox', { name: /Start in 🍼 Baby mode/ }).check();
  await page.reload();
  await box.waitFor();
  clean(problems);
});

journey('baby mode: numbers on everything, by number and by name, in dialogs too, and nothing risky without a yes (#447)', async () => {
  const { page, problems } = await app({ height: 1100, kv: RETURNING });
  await page.locator('button.rn').first().waitFor();
  await more(page).click();
  await page.getByRole('button', { name: '🍼 Baby mode' }).click();
  const box = page.getByRole('textbox', { name: 'Say or type a command' }), told = page.locator('.hf-say'), speak = speaker(page);
  await box.waitFor();
  await speak('Open Globex Anywhere.');
  await aside(page).getByRole('heading', { name: 'Globex Anywhere' }).waitFor();
  await aside(page).locator('.job').first().waitFor();
  // By number: the one drawn beside the Watch button.
  await speak('show actions');
  await speak(`number ${await until(() => numberFor(page, '★ Watch'), 'a number on Watch')}`);
  await until(async () => (await watchBtn(page).innerText()) === '★ Watching', 'watching');
  // Several with one name: says how to tell them apart, and “two” is job 2.
  await speak('read');
  await told.getByText(/^\d+ jobs have “read”: say “read job \d+”/).waitFor();
  await speak('read two');
  const posting = page.locator('dialog.posting');
  await posting.waitFor();
  // The box came along into the dialog, which makes the rest of the page dead.
  await box.waitFor();
  await speak('close');
  await until(async () => !(await posting.isVisible()), 'closed');
  // A choice from a list.
  await speak('by open roles');
  await page.locator('.hf-list li').first().waitFor();
  await speak('two');
  await told.getByText(/^Sort rows: /).waitFor();
  // Into a field, then out of it.
  await speak('search companies');
  await told.getByText(/^Writing in/).waitFor();
  await speak('Northwind');
  await page.getByText(/^Showing 1 of/).or(page.getByText(/^Showing 1 compan/)).first().waitFor();
  // In one line too, a second phrase goes after the first; and what is there can be changed (#526).
  const search = page.locator('header .search'), says = (text: string) => until(async () => (await search.inputValue()) === text, `“${text}” in the field`);
  await speak('Remote');
  await says('Northwind Remote');
  await speak('replace it with Globex');
  await says('Globex');
  await speak('clear');
  await says('');
  await speak('undo');
  await says('Globex');
  await speak('clear');
  await speak('Northwind');
  await says('Northwind');
  await speak('done');
  // What takes something away waits for a yes.
  await speak('clear all');
  await told.getByText(/Say yes or no/).waitFor();
  await speak('no');
  await told.getByText('Not pressed.').waitFor();
  await accessible(page, 'Baby mode');
  await page.keyboard.insertText('stop'); // the box goes with it
  await until(async () => (await page.locator('.hf').count()) === 0, 'off');
  clean(problems);
});

journey('a search typed just before the window gets narrow is still there in the phone layout, and back (#544)', async () => {
  const { page, problems } = await app({ width: 1400, height: 900, kv: RETURNING });
  const wide = page.locator('header .search'), typed = 'unsaved-query-123';
  await wide.click();
  await page.keyboard.type(typed);
  await page.setViewportSize({ width: 825, height: 900 });
  assert.equal(await wide.inputValue(), typed);
  await Promise.all([page.waitForEvent('load'), page.setViewportSize({ width: 815, height: 900 })]);
  const narrow = page.locator('.mb-host input[type=search]').first();
  await narrow.waitFor();
  assert.equal(await narrow.inputValue(), typed);
  await Promise.all([page.waitForEvent('load'), page.setViewportSize({ width: 825, height: 900 })]);
  await wide.waitFor();
  assert.equal(await wide.inputValue(), typed);
  clean(problems);
});

journey('crossing the width of the phone layout asks first while something is under way, and Baby mode comes along (#544)', async () => {
  const { page, problems } = await app({ width: 1300, height: 900, kv: RETURNING });
  const wide = { width: 1300, height: 900 }, narrow = { width: 700, height: 900 }, bar = page.getByRole('button', { name: 'Switch layout' });
  await page.evaluate(() => { (window as any).same = true; });
  await pick(page, 'Northwind Remote');
  const note = aside(page).locator('#note');
  await aside(page).locator('[data-sec="note"] summary').click();
  await note.fill('Ask about the time zone');
  await page.setViewportSize(narrow);
  await bar.waitFor();
  assert.equal(await page.evaluate(() => (window as any).same), true, 'nothing is thrown away');
  await page.setViewportSize(wide);
  await until(async () => !(await bar.isVisible()), 'back to the width it is for');
  await page.keyboard.type('!');
  assert.equal(await note.inputValue(), 'Ask about the time zone!', 'still writing');
  // Nothing under way: at once, as before. Nothing is lost by it.
  await note.evaluate((el) => (el as HTMLElement).blur());
  await Promise.all([page.waitForEvent('load'), page.setViewportSize(narrow)]);
  await page.locator('.mb-host').waitFor();
  // A sheet of the phone layout is under way too. Baby mode is on again after.
  await page.keyboard.press('Alt+Shift+V');
  const box = page.getByRole('textbox', { name: 'Say or type a command' });
  await box.waitFor();
  await page.setViewportSize(wide);
  await bar.waitFor();
  await Promise.all([page.waitForEvent('load'), speaker(page)('switch layout').catch(() => {})]);
  await page.locator('button.rn').first().waitFor();
  await box.waitFor();
  clean(problems);
});

journey('the tour walks through the real page: it leaves Chat, opens the folded note, and looks only when something moves (#543, #545)', async () => {
  const { page, problems } = await app({ width: 1500, height: 950, kv: RETURNING });
  await page.locator('button.rn').first().waitFor();
  await page.getByRole('button', { name: 'Chat', exact: true }).click();
  await page.locator('html.chat-on .ct').waitFor();
  // Help has the tour, and can be opened over Chat.
  await page.locator('.tour-btn').evaluate((b) => (b as HTMLButtonElement).click());
  await page.getByRole('button', { name: /^Take the tour/ }).click();
  const card = page.getByRole('dialog', { name: 'Welcome to Borderless' }), at = page.locator('.tcount'), ring = page.locator('.tring');
  await card.waitFor();
  assert.equal(await page.locator('html.chat-on').count(), 0, 'Chat is left');
  const next = page.locator('.tcard').getByRole('button', { name: 'Show me around' }).or(page.locator('.tcard').getByRole('button', { name: 'Next', exact: true }));
  const step = async (title: string) => { for (let i = 0; i < 15; i++) { if ((await page.locator('#tour-title').innerText()) === title) return; const was = await at.innerText(); await next.click(); await until(async () => (await at.innerText()) !== was, 'the next step'); } assert.fail(`no step ${title}`); };
  /** The ring lies around it, once what moved has settled. */
  const around = (sel: string) => until(async () => { const [r, t] = [await ring.boundingBox(), await page.locator(sel).first().boundingBox()]; return !!r && !!t && Math.abs(r.x + 6 - t.x) < 3 && Math.abs(r.y + 6 - t.y) < 3; }, `the ring around ${sel}`);
  await step('The company panel');
  await around('aside .hdr');
  // It follows what moves without asking all the time.
  await page.evaluate(() => { const w = window as any, real = window.requestAnimationFrame; w.asked = 0; window.requestAnimationFrame = (fn) => { w.asked++; return real.call(window, fn); }; });
  await page.waitForTimeout(700);
  await page.evaluate(() => { (window as any).asked = 0; });
  await page.waitForTimeout(1000);
  assert.ok(await page.evaluate(() => (window as any).asked) < 30, 'no frame after frame while nothing moves');
  await page.setViewportSize({ width: 1400, height: 900 });
  await around('aside .hdr');
  await step('Private notes');
  await page.locator('aside #note').waitFor();
  await around('aside #note');
  if (shots) await page.screenshot({ path: path.join(shots, 'tour-note.png') });
  await step('Claude is optional');
  await page.locator('.tcard').getByText('☰ More → ⚙ Preferences').waitFor();
  // Chat ends it, and explaining a chart does too.
  await page.locator('.chat-btn').evaluate((b) => (b as HTMLButtonElement).click());
  await page.locator('html.chat-on .ct').waitFor();
  assert.equal(await page.locator('.tcard').isVisible(), false);
  clean(problems);
});

journey('baby mode in a dialog: the box survives a redraw, the numbers stay outside, and a field you chose by hand keeps the keys (#542)', async () => {
  const { page, problems } = await app({ width: 1400, height: 900, kv: RETURNING });
  await aside(page).locator('.job').first().waitFor();
  await page.evaluate(() => { const w = window as any; w.moved = []; new PerformanceObserver((l) => { for (const e of l.getEntries() as any) for (const x of e.sources) if (x.node?.closest?.('.hf')) w.moved.push([x.previousRect.y, x.currentRect.y]); }).observe({ type: 'layout-shift' }); });
  await page.keyboard.press('Alt+Shift+V');
  const box = page.getByRole('textbox', { name: 'Say or type a command' }), speak = speaker(page);
  await box.waitFor();
  await until(async () => (await page.locator('.hf-marks b').count()) > 3, 'numbers');
  await page.waitForTimeout(400);
  assert.deepEqual(await page.evaluate(() => (window as any).moved), [], 'the box does not jump once it is there');
  await more(page).click();
  await speak('preferences');
  await page.locator('.hf-say').getByText(/Pressed/).waitFor();
  const d = page.getByRole('dialog', { name: 'Your preferences' }), lives = page.locator('#pr-lives');
  await d.waitFor();
  const boxed = () => box.evaluate((el) => el === document.activeElement);
  await until(boxed, 'a dialog that opened by voice leaves the keys with the box');
  await until(async () => (await page.locator('.hf-marks b').count()) > 5, 'its numbers');
  assert.deepEqual(await page.locator('.hf-marks').evaluate((m) => [m.parentElement === document.body, m.matches(':popover-open')]), [true, true], 'the numbers are not in the dialog');
  // Nothing outside an open dialog can be used, so the box is in it; but it covers nothing of it.
  const over = () => page.evaluate(() => { const [a, b] = ['dialog[open]', '.hf-bar'].map((q) => document.querySelector(q)!.getBoundingClientRect()); return Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)); });
  await until(async () => (await over()) === 0, 'the dialog ends above the box');
  assert.equal(await box.evaluate((el) => { const r = el.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el; }), true, 'the box can be pressed and written in');
  assert.deepEqual(await covered(page), []);
  // The dialog draws itself again in the middle of a phrase.
  await page.keyboard.type('scr');
  await d.evaluate((el) => el.replaceChildren(...[...el.childNodes].filter((n) => !(n as Element).classList?.contains('hf'))));
  await until(boxed, 'the box is back, with the keys');
  assert.equal(await box.inputValue(), 'scr');
  await box.fill('');
  // By hand in a field: neither coming back to the window nor a redraw takes the keys.
  await lives.click();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await d.evaluate((el) => el.append(...[...el.childNodes].filter((n) => (n as Element).classList?.contains('hf'))));
  await page.waitForTimeout(400);
  await page.keyboard.type('Spain');
  assert.equal(await lives.inputValue(), 'Spain');
  // And by voice again: nothing else to press first.
  await speak('close');
  await until(async () => !(await d.isVisible()), 'closed');
  await until(boxed, 'the box on the page');
  await until(async () => (await page.locator('.hf-marks b').count()) > 3, 'the numbers of the page');
  // While charts are explained its own buttons still work, and are not explained (#545).
  await page.locator('.helpmode-btn').first().click();
  await page.getByText('Tap or click any chart to see how it is worked out.').waitFor();
  const ask = page.locator('.helpmode-btn').first();
  assert.equal(await ask.getAttribute('aria-pressed'), 'true');
  // The first one is Listen. Stands in for the browser's own, without which this Chromium ends the page.
  await page.evaluate(() => { (window as any).SpeechRecognition = class { static available = async () => 'unavailable'; get processLocally() { return true; } }; });
  await page.locator('.hf-bar button:visible').first().click();
  await page.locator('.hf-say').getByText(/cannot turn speech into text on your computer/).waitFor();
  assert.equal(await page.locator('dialog[open]').count(), 0, 'no explanation in its place');
  await page.locator('.hf-bar').getByRole('button', { name: 'Turn off' }).click();
  await until(async () => (await page.locator('.hf').count()) === 0, 'off');
  assert.equal(await page.locator('dialog[open]').count(), 0);
  await ask.click();
  assert.equal(await ask.getAttribute('aria-pressed'), 'false', 'nothing is in the way of turning it off');
  clean(problems);
});

journey('baby mode in Quick apply: an answer dictated in several phrases is written whole (#470)', async () => {
  const { page, problems } = await app({ kv: { ...RETURNING, documents: { d1: GENERAL } } });
  await pick(page, 'Northwind Remote');
  await more(page).click();
  await page.getByRole('button', { name: '🍼 Baby mode' }).click();
  await aside(page).locator('.job').first().getByRole('button', { name: '⚡ Quick apply' }).click();
  const why = page.getByRole('dialog', { name: 'Quick apply' }).locator('.qa-field', { hasText: 'Why do you want to work at this company?' }).locator('.inp');
  await why.scrollIntoViewIfNeeded();
  const box = page.getByRole('textbox', { name: 'Say or type a command' }), told = page.locator('.hf-say');
  await box.waitFor();
  const speak = async (text: string) => { await box.evaluate((el) => el.focus()); await page.keyboard.insertText(text); await until(async () => (await box.inputValue()) === '', `“${text}” taken`); };
  const number = () => numberFor(page, 'Why do you want to work at this company?');
  await speak(`number ${await until(number, 'a number on the question')}`);
  await told.getByText(/^Writing in “Why do you want/).waitFor();
  assert.deepEqual(await covered(page), [], 'the numbers lie beside the questions');
  const kept = (text: string) => until(async () => Object.values((await kvOf(page, 'quickApply')).prepared as Record<string, { answers: Record<string, { value: unknown }> }>)[0].answers.question_2?.value === text, `“${text}” kept`);
  await speak('I have built APIs for eight years.');
  await kept('I have built APIs for eight years.');
  await speak('I like remote teams.');
  await kept('I have built APIs for eight years. I like remote teams.');
  assert.equal(await why.inputValue(), 'I have built APIs for eight years. I like remote teams.');
  await speak('done');
  await told.getByText(/^Done\./).waitFor();
  clean(problems);
});

journey('baby mode listens only where speech becomes text on this computer (#447)', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  const fake = (can: string) => page.evaluate((answer) => {
    const w = window as any;
    w.SpeechRecognition = class { static available = async () => answer; static install = async () => false; get processLocally() { return this.local; } set processLocally(v) { this.local = v; } local = false; start() { w.started = { local: this.local }; w.ear = this; } abort() {} };
  }, can);
  await fake('unavailable');
  const open = async () => { await more(page).click(); await page.getByRole('button', { name: '🍼 Baby mode' }).click(); };
  await open();
  await page.getByRole('button', { name: 'Listen', exact: true }).click();
  await page.locator('.hf-say').getByText(/cannot turn speech into text on your computer/).waitFor();
  assert.equal(await page.evaluate(() => (window as any).started), undefined, 'it does not fall back to sending sound away');
  await page.getByRole('button', { name: 'Turn off' }).click();
  await fake('available');
  await open();
  await page.getByRole('button', { name: 'Listen', exact: true }).click();
  await page.getByRole('button', { name: '● Listening' }).waitFor();
  assert.deepEqual(await page.evaluate(() => (window as any).started), { local: true });
  await page.evaluate(() => { const r: any = [{ transcript: ' opportunities' }]; r.isFinal = true; (window as any).ear.onresult({ resultIndex: 0, results: [r] }); });
  await page.locator('button.area[aria-current="page"]', { hasText: 'Opportunities' }).waitFor();
  clean(problems);
});

journey('baby mode tells the browser what may be said, and tries its other guesses', async () => {
  const { page, problems } = await app({ width: 1920, height: 1100, kv: RETURNING });
  await pick(page, 'Northwind');
  await aside(page).locator('.job').first().waitFor();
  // Stands in for Chrome's: the first one takes no hints, which it says when it is started.
  await page.evaluate(() => {
    const w = window as any;
    w.starts = []; w.refuse = true;
    w.SpeechRecognitionPhrase = class { phrase; boost; constructor(phrase: string, boost: number) { this.phrase = phrase; this.boost = boost; } };
    w.SpeechRecognition = class {
      static available = async () => 'available';
      get processLocally() { return this.local; } set processLocally(v) { this.local = v; } local = false; phrases: any[] = [];
      start() { const me = this as any; w.ear = me; w.starts.push({ local: this.local, most: me.maxAlternatives, said: me.phrases.map((p: any) => p.phrase) }); if (w.refuse && me.phrases.length) setTimeout(() => me.onerror({ error: 'phrases-not-supported' })); }
      abort() { const me = this as any; setTimeout(() => me.onend?.()); }
    };
  });
  const starts = () => page.evaluate(() => (window as any).starts as { local: boolean; most: number; said: string[] }[]);
  const guess = (...all: string[]) => page.evaluate((list) => { const r: any = list.map((transcript) => ({ transcript })); r.isFinal = true; (window as any).ear.onresult({ resultIndex: 0, results: [r] }); }, all);
  const listen = page.getByRole('button', { name: 'Listen', exact: true }), heard = page.locator('.hf-heard');
  const toggle = () => page.keyboard.press('Alt+Shift+V');
  await toggle();
  await listen.click();
  await until(async () => (await starts()).length === 2, 'started again without hints');
  assert.deepEqual((await starts()).map((x) => x.said.length > 0), [true, false]);
  assert.ok((await starts()).every((x) => x.local), 'always on this computer');
  // Guesses work without hints too: the first that can be done here.
  await guess('open job tube', 'open job ninety', 'open job two');
  await page.locator('dialog.posting').waitFor();
  await until(async () => (await heard.textContent()) === '“open job two” · first heard as “open job tube”', 'both are shown');
  await guess('clothes', 'close');
  await until(async () => !(await page.locator('dialog.posting').isVisible()), 'closed');
  // What takes something away still asks, whichever guess it was.
  await guess('search companies');
  await guess('Northwind', 'close'); // in a field the first guess is written
  await until(async () => (await page.locator('header .search').inputValue()) === 'Northwind', 'written');
  await guess('done');
  await page.getByRole('button', { name: /clear all/i }).first().waitFor(); // drawn a moment after the last letter (#529), sooner than anybody speaks again
  await guess('clear hall', 'clear all');
  await page.locator('.hf-say').getByText(/Say yes or no/).waitFor();
  await guess('chess', 'yes');
  await page.locator('.hf-say').getByText(/Say yes or no again/).waitFor();
  await guess('know', 'no');
  await page.locator('.hf-say').getByText('Not pressed.').waitFor();
  await page.locator('header .search').fill('');
  await until(async () => (await page.locator('button.rn').count()) > 3, 'every company again');
  // One that takes hints gets what is on the screen, and again when that is something else. A page opened anew asks it again.
  await page.reload();
  await pick(page, 'Northwind');
  await page.evaluate(() => {
    const w = window as any;
    w.starts = [];
    w.SpeechRecognitionPhrase = class { phrase; boost; constructor(phrase: string, boost: number) { this.phrase = phrase; this.boost = boost; } };
    w.SpeechRecognition = class {
      static available = async () => 'available';
      get processLocally() { return this.local; } set processLocally(v) { this.local = v; } local = false; phrases: any[] = [];
      start() { const me = this as any; w.ear = me; w.starts.push({ local: this.local, most: me.maxAlternatives, said: me.phrases.map((p: any) => p.phrase) }); }
      abort() { const me = this as any; setTimeout(() => me.onend?.()); }
    };
  });
  await toggle();
  await listen.click();
  await until(async () => (await starts()).length > 0, 'started');
  const first = (await starts())[0];
  assert.equal(first.most, 5);
  for (const p of ['open job two', 'open company two', 'globex anywhere', 'quick apply']) assert.ok(first.said.includes(p), p);
  const before = (await starts()).length;
  await page.evaluate(() => (window as any).ear.onspeechstart());
  await guess('opportunities');
  await page.locator('button.area[aria-current="page"]', { hasText: 'Opportunities' }).waitFor();
  await page.waitForTimeout(3500);
  assert.equal((await starts()).length, before, 'not while you talk');
  await page.evaluate(() => (window as any).ear.onspeechend());
  await until(async () => (await starts()).length > before && !(await starts()).at(-1)!.said.includes('open company two'), 'told what is there now');
  clean(problems);
});

journey('phone: roles first and the rest folded, and Baby mode works there (#439, #447)', async () => {
  const { page, problems } = await app({ width: 390, height: 844, hash: '#northwind', kv: RETURNING });
  const at = page.getByRole('dialog', { name: 'Company profile' });
  await at.getByRole('heading', { name: '54 of 162 open roles' }).waitFor();
  assert.ok((await at.locator('[data-sec="roles"]').boundingBox())!.y < 560, 'on the first screen');
  assert.equal(await at.getByText('Technology', { exact: true }).isVisible(), false);
  if (shots) await page.screenshot({ path: path.join(shots, 'phone-company.png') });
  await usable(page, problems, 'phone company');
  await page.goBack().catch(() => {});
  await page.goto(`${fx.base}/`);
  await page.getByRole('button', { name: 'Settings and profile' }).click();
  await page.getByRole('button', { name: '🍼 Baby mode: use it with your voice' }).click();
  const box = page.getByRole('textbox', { name: 'Say or type a command' });
  await box.waitFor();
  await until(async () => (await page.locator('.hf-marks .hf-co').count()) > 5, 'the numbers');
  assert.equal(await page.locator('.hf-marks b:not(.hf-co)').count(), 0, 'only the companies');
  assert.deepEqual(await covered(page), []);
  // No jobs here, so the number alone is enough.
  await box.fill((await numberFor(page, 'Northwind Remote'))!.slice(1));
  await box.press('Enter');
  await at.getByRole('heading', { name: 'Northwind Remote' }).waitFor();
  const n = () => page.locator('.hf-marks b').count();
  // Where there are jobs, one number each; the rest when asked.
  await until(async () => (await n()) > 0 && (await n()) === (await page.locator('.hf-marks :is(.hf-job, .hf-co)').count()), 'its own numbers');
  await box.fill('show actions');
  await box.press('Enter');
  await until(async () => (await n()) > 5, 'everything');
  assert.deepEqual(await covered(page), []);
  if (shots) { await page.waitForTimeout(700); await page.screenshot({ path: path.join(shots, 'phone-hands.png') }); }
  clean(problems);
});

// ---------- is it worth applying? (#501) ----------
const SENIOR = { ...RETURNING, profile: { about: '', stack: ['React'], level: 'mid', categories: [], where: { mode: 'anywhere' } } };
journey('is it worth applying: the matrix sorts and filters by what applying asks, and the company says why (#501)', async () => {
  const { page, problems } = await app({ width: 1920, height: 1080, kv: SENIOR });
  const row = (name: string) => page.locator('table.mx tbody tr', { hasText: name });
  await until(async () => /\d+ \w+/.test(await row('Cedar Works').locator('.ef-td').innerText()), 'a difficulty and its word');
  assert.match(await row('Cedar Works').locator('.ef-td').getAttribute('title') ?? '', /The middle of 4 roles, which go from \d+ to \d+/);
  // Sorted by the best opportunity, the column shows it, and employers without a score come last.
  await page.getByLabel('Sort rows').selectOption('worth');
  await page.getByRole('columnheader', { name: 'Overall' }).waitFor();
  const figures = async () => (await page.locator('.ef-td').allInnerTexts()).map((t) => parseInt(t, 10));
  const now = await figures(), known = now.filter((n) => !Number.isNaN(n));
  assert.ok(known.length > 0);
  assert.deepEqual(now.slice(0, known.length), [...known].sort((a, b) => b - a), 'best first, not known last');
  // Only Cedar Works has a role that asks for a cover letter.
  await page.locator('.morefilt > summary').click();
  await page.getByRole('combobox', { name: 'Cover letter' }).selectOption('yes');
  await until(async () => (await page.locator('table.mx tbody tr').count()) === 1, 'one employer');
  await page.locator('.fnote').getByText('Cover letter: Asks for a cover letter').waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'effort-filters.png') });
  await accessible(page, 'the filters about applying');
  await page.keyboard.press('Escape');
  // Why: each estimate opens to its factors, with the employer's own words.
  const sec = aside(page).locator('[data-sec="effort"]');
  await sec.locator('summary').first().click();
  await sec.getByText('From its 4 remote roles.').waitFor();
  await sec.locator('.ef-m > summary', { hasText: 'Application difficulty' }).click();
  await sec.getByText(/Not known, so not counted: /).first().waitFor();
  const role = aside(page).locator('.job', { hasText: 'Backend Engineer' }).locator('.ef-role');
  assert.match(await role.locator('summary').first().innerText(), /^(?:▸ )?(?:Hard|Very hard) to apply · \d+ · 40\+ min/);
  await role.locator('summary').first().click();
  await role.locator('.ef-m > summary', { hasText: 'Application difficulty' }).click();
  await role.locator('q', { hasText: 'include a cover letter' }).waitFor();
  // What you weigh changes the overall score, and is kept.
  const overall = () => sec.locator('.ef-m > summary', { hasText: 'Overall opportunity' }).locator('.ef-s').innerText();
  const before = await overall();
  await sec.locator('.ef-w > summary').click();
  for (const k of ['match', 'effort', 'competition', 'fresh', 'place']) await sec.locator(`input[data-w="${k}"]`).fill('0');
  await until(async () => (await overall()) !== before, 'another score');
  await until(async () => (await kvOf(page, 'effortWeights'))?.match === 0, 'the weights kept');
  await aside(page).evaluate((el) => { el.scrollTop = 0; }); // not half under the heading that stays in sight
  await accessible(page, 'why it is worth applying');
  await sec.evaluate((el) => el.scrollIntoView());
  if (shots) await page.screenshot({ path: path.join(shots, 'effort-why.png') });
  // The sort, the filter and the weights are there after a reload.
  await page.reload();
  await until(async () => (await page.locator('table.mx tbody tr').count()) === 1, 'the filter kept');
  assert.equal(await page.getByLabel('Sort rows').inputValue(), 'worth');
  await aside(page).getByRole('heading', { name: 'Cedar Works' }).waitFor();
  await sec.locator('summary').first().click();
  await sec.locator('.ef-w > summary').click();
  await until(async () => (await sec.locator('input[data-w="match"]').inputValue()) === '0', 'the weights read again');
  clean(problems);
});

journey('phone: the same estimates, sorts and filters (#501)', async () => {
  const { page, problems } = await app({ width: 390, height: 844, kv: SENIOR });
  await page.getByLabel('Sort companies').selectOption('hardest');
  await page.locator('.mxh .op', { hasText: 'DIFF' }).waitFor();
  await until(async () => /Application difficulty: \d+ of 100/.test(await page.locator('.mxr').first().getAttribute('aria-label') ?? ''), 'a score on the first row');
  await page.getByRole('button', { name: /^Filters/ }).click();
  await page.getByText('Has a role with: difficulty, time, match…').click();
  if (shots) await page.screenshot({ path: path.join(shots, 'phone-effort-filters.png') });
  await page.getByRole('combobox', { name: /^Tests/ }).selectOption('yes');
  await until(async () => (await page.locator('.mxr').count()) === 1, 'one employer');
  await usable(page, problems, 'phone filters about applying');
  await page.locator('.mxr').first().click();
  const at = page.getByRole('dialog', { name: 'Company profile: Cedar Works' });
  const sec = at.locator('[data-sec="effort"]');
  await sec.locator('summary').first().click();
  await sec.locator('.ef-m > summary', { hasText: 'Time to apply' }).click();
  await sec.getByText('The form and your résumé').waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing wider than the screen');
  if (shots) await sec.screenshot({ path: path.join(shots, 'phone-effort.png') });
  await usable(page, problems, 'phone estimates');
  clean(problems);
});

journey('hiding a company asks the owner why: nothing but a hide for “I don’t want to see it”, an issue for the rest (#504)', async () => {
  const { page, problems } = await app({ kv: RETURNING, cookie: await fx.ownerCookie() });
  const d = page.getByRole('dialog', { name: 'Hide a company' }), n = fx.filed.length;
  await pick(page, 'Globex');
  await aside(page).getByRole('button', { name: 'Hide', exact: true }).click();
  await d.getByRole('button', { name: 'Hide', exact: true }).click();
  await page.locator('.toast', { hasText: 'is hidden in this browser' }).waitFor();
  assert.equal(fx.filed.length, n, 'nothing is filed');
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await aside(page).getByRole('button', { name: 'Hide', exact: true }).click();
  await d.getByRole('radio', { name: /Its postings are years old/ }).check();
  await d.getByRole('button', { name: 'Hide and report' }).click();
  await d.getByRole('alert').getByText(/Say what is wrong/).waitFor();
  await d.getByRole('textbox', { name: 'What is wrong?' }).fill('Every posting is from 2021');
  await accessible(page, 'why you hide a company');
  problems.errors.length = 0; // axe itself tries an inline style here, which the page refuses
  if (shots) await page.screenshot({ path: path.join(shots, 'hide-why.png') });
  await d.getByRole('button', { name: 'Hide and report' }).click();
  await page.locator('.toast', { hasText: /hidden, and reported as #\d+/ }).waitFor();
  assert.match(fx.filed[n].title, /^Bad company \(its postings are years old\): Globex/);
  assert.match(fx.filed[n].body, /Every posting is from 2021/);
  await aside(page).getByText(/^You hid Globex/).waitFor();
  clean(problems);
});

journey('a visitor hides a company with one press, and is asked nothing (#504)', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await pick(page, 'Globex');
  await aside(page).getByRole('button', { name: 'Hide', exact: true }).click();
  await page.locator('.toast', { hasText: 'is hidden in this browser' }).waitFor();
  assert.equal(await page.getByRole('dialog', { name: 'Hide a company' }).count(), 0);
  clean(problems);
});

journey('Refine with AI: the words go in to read and change, can be put back, and a failure stops nothing (#514)', async () => {
  const { page, context, problems } = await app({ kv: { ...RETURNING, settings: { keyMode: 'device', apiKey: 'sk-ant-test-0000' } }, cookie: await fx.ownerCookie() });
  const asked: any[] = [];
  let down = false;
  await context.route('https://api.anthropic.com/**', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (down) return route.fulfill({ status: 400, headers: cors, contentType: 'application/json', body: JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'no' } }) });
    asked.push(route.request().postDataJSON());
    return route.fulfill(claudeSays({ title: 'The matrix scrolls slowly', body: 'Scrolling the matrix is slow on a laptop.' }));
  });
  await page.getByRole('button', { name: '✦ Ask' }).waitFor(); // the key was read
  await page.keyboard.press('Alt+Shift+KeyI');
  const d = page.getByRole('dialog', { name: 'New issue' }), title = d.locator('#is-title'), body = d.locator('#is-body');
  await title.fill('matrix slow'); await body.fill('so um the matrix it scrolls like slow on my laptop');
  await d.getByRole('button', { name: '✦ Refine with AI' }).click();
  await d.getByText(/^✦ Refined by Claude/).waitFor();
  assert.deepEqual([await title.inputValue(), await body.inputValue()], ['The matrix scrolls slowly', 'Scrolling the matrix is slow on a laptop.']);
  assert.match(asked[0].model, /^claude-haiku/);
  if (shots) await page.screenshot({ path: path.join(shots, 'refine.png') });
  await d.getByRole('button', { name: 'Back to what I wrote' }).click();
  assert.equal(await title.inputValue(), 'matrix slow');
  // Before filing: refined once and shown, then filed on the next press.
  const n = fx.filed.length, file = d.getByRole('button', { name: 'File issue' });
  await d.getByRole('checkbox', { name: 'Refine before filing' }).check();
  await body.fill('it scrolls slow still');
  await file.click();
  await d.getByText(/^✦ Refined by Claude/).waitFor();
  assert.equal(fx.filed.length, n, 'you read it first');
  await file.click();
  await page.locator('.toast', { hasText: /Filed as #/ }).waitFor();
  assert.equal(fx.filed[n].title, 'The matrix scrolls slowly');
  assert.equal(asked.length, 2);
  // The service fails: said so, and the issue goes as it was written.
  down = true;
  await page.keyboard.press('Alt+Shift+KeyI');
  assert.ok(await d.getByRole('checkbox', { name: 'Refine before filing' }).evaluate((e) => (e as HTMLInputElement).checked), 'remembered');
  await title.fill('Another thing'); await file.click();
  await d.getByText(/Claude could not refine it: .*You can file it as it is\./).waitFor();
  await file.click();
  await until(() => fx.filed.length === n + 2, 'filed as written');
  assert.equal(fx.filed[n + 1].title, 'Another thing');
  await d.waitFor({ state: 'hidden' }); // the server has it a moment before the form closes
  // Without a title there is nothing to file it under: it asks for one, and then files without another try (#525).
  await page.keyboard.press('Alt+Shift+KeyI');
  await body.fill('no title yet'); await file.click();
  await d.getByText(/Claude could not refine it: .*Write a title yourself, then file it\./).waitFor();
  await until(() => title.evaluate((e) => e === document.activeElement), 'on the title');
  await file.click();
  assert.equal(await title.evaluate((e) => (e as HTMLInputElement).validity.valueMissing), true);
  assert.equal(fx.filed.length, n + 2, 'nothing sent without one');
  await title.fill('My own title'); await file.click();
  await until(() => fx.filed.length === n + 3, 'filed with the title');
  assert.equal(fx.filed[n + 2].title, 'My own title');
  problems.errors = problems.errors.filter((e) => !/status of 400/.test(e)); // the failure made above
  clean(problems);
});

journey('a key still being encrypted is there for everything or for nothing: Refine with AI is offered as soon as Ask is', async () => {
  const { page, problems } = await app({ kv: RETURNING, cookie: await fx.ownerCookie() });
  await signedIn(page);
  // A key from before keys were encrypted, and its encryption held until the page says so.
  await page.addInitScript(() => {
    const real = crypto.subtle.encrypt.bind(crypto.subtle), w = window as unknown as { release?: () => void };
    crypto.subtle.encrypt = async (...a) => { await new Promise<void>((r) => { w.release = r; }); return real(...a); };
  });
  await page.evaluate(() => new Promise<void>((done, fail) => {
    const o = indexedDB.open('borderless');
    o.onerror = () => fail(o.error);
    o.onsuccess = () => {
      const t = o.result.transaction('kv', 'readwrite');
      t.objectStore('kv').put({ keyMode: 'device', apiKey: 'sk-ant-test-0000' }, 'settings');
      t.oncomplete = () => { o.result.close(); done(); };
    };
  }));
  await page.reload();
  await signedIn(page);
  await until(() => page.evaluate(() => 'release' in window), 'the key is being encrypted');
  // The page is drawn again meanwhile.
  await page.locator('header .search').fill('globex');
  await page.getByText('Showing 1 of 11 companies').waitFor();
  const ask = page.getByRole('button', { name: '✦ Ask' });
  assert.equal(await ask.isVisible(), false, 'no key yet, for anything');
  await page.evaluate(() => (window as unknown as { release(): void }).release());
  await ask.waitFor();
  await page.keyboard.press('Alt+Shift+KeyI');
  await page.getByRole('dialog', { name: 'New issue' }).getByRole('button', { name: '✦ Refine with AI' }).waitFor();
  clean(problems);
});

journey('the age filter, in the panel and the header, and a Where choice that stays in the panel (#510, #512)', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await pick(page, 'Northwind Remote');
  const roles = aside(page).locator('section[data-sec="roles"]'), jobs = roles.locator('.job');
  await jobs.first().waitFor();
  const saved = () => page.evaluate(async () => JSON.stringify((await (await import('/store.js' as string)).get('kv', 'profile'))?.where ?? null));
  const was = await saved();
  await roles.getByRole('button', { name: 'Anywhere' }).click();
  await roles.getByText('For this panel only.').waitFor();
  assert.equal(await saved(), was, 'the choice for the lists is as it was');
  if (shots) await page.screenshot({ path: path.join(shots, 'panel-where.png') });
  const all = await jobs.count();
  await roles.getByRole('combobox', { name: 'Posted in the last' }).selectOption('1');
  await until(async () => (await jobs.count()) <= all, 'the filter applied');
  await pick(page, 'Globex');
  await aside(page).getByText('For this panel only.').waitFor(); // for the whole panel, whichever company, once its roles are here
  await aside(page).getByRole('button', { name: 'Use it in every list' }).click();
  await until(async () => (await saved()) !== was, 'kept when you say so');
  clean(problems);
});

journey('sorting by an estimate does not count every role again for each company (#517)', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await page.locator('tbody th button.rn').first().waitFor();
  const sort = page.getByRole('combobox', { name: 'Sort rows' });
  await sort.selectOption('easy'); // the roles are here and read once
  await page.locator('.matrix, table').first().waitFor();
  // Looking up a role's AI score is a has() with "id:hash:profile". It froze the page on 52,000 roles: counted here, not timed.
  await page.evaluate(() => {
    const has = Map.prototype.has, w = window as unknown as { looked: number };
    w.looked = 0;
    Map.prototype.has = function (k: unknown) { if (typeof k === 'string' && /^\d+:[^:]*:[^:]*$/.test(k)) w.looked++; return has.call(this, k); };
  });
  await sort.selectOption('hardest');
  await sort.selectOption('worth');
  const looked = await page.evaluate(() => (window as unknown as { looked: number }).looked);
  assert.ok(looked < 1000, `${looked} looks at a role's score for two sorts of 11 companies`);
  clean(problems);
});
