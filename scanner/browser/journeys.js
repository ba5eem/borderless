// Browser journeys (#145): the app in Chromium against this server and the synthetic fixture
// (fixture.js), each journey in a fresh browser profile. Run with `npm run test:browser`; needs
// DATABASE_URL (a throwaway database is made and dropped) and Playwright (harness.js).
//
// Nothing leaves the machine: requests to anywhere but this server are refused and fail the
// journey unless it expects them (Apply opening a posting, the GitHub draft link).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startFixture, openApp, loadPlaywright, RETURNING, REPO } from './harness.js';
import { BACKLOG } from './fixture.js';

const url = process.env.DATABASE_URL;
// In CI (REQUIRE_DB=1) a missing database fails the run instead of skipping the journeys.
if (!url && process.env.REQUIRE_DB === '1') throw new Error('REQUIRE_DB=1 but DATABASE_URL is not set');
const skip = url ? false : 'DATABASE_URL not set';
let fx, browser;
const open = [];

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
async function app(opts = {}) {
  const a = await openApp(browser, fx.base, opts);
  a.context.setDefaultTimeout(10_000);
  open.push(a.context);
  return a;
}
/** No page errors, no console errors and no request outside this server, except those listed. */
function clean(problems, { errors = [], outside = [] } = {}) {
  const errs = problems.errors.filter((e) => !errors.some((re) => re.test(e)));
  const out = problems.outside.filter((u) => !outside.some((re) => re.test(u)));
  assert.deepEqual(errs, [], 'page or console errors');
  assert.deepEqual(out, [], 'requests outside this server');
}
// A failed journey leaves a screenshot of each of its pages in JOURNEY_ARTIFACTS, if set (CI uploads them).
const shots = process.env.JOURNEY_ARTIFACTS;
const journey = (name, fn) => test(name, { skip }, async () => {
  try {
    await fn();
  } catch (err) {
    if (shots) {
      fs.mkdirSync(shots, { recursive: true });
      const pages = open.flatMap((c) => c.pages());
      for (const [i, p] of pages.entries()) await p.screenshot({ path: path.join(shots, `${name.replace(/[^\w]+/g, '-').slice(0, 60)}-${i}.png`) }).catch(() => {});
    }
    throw err;
  } finally { while (open.length) await open.pop().close(); }
});
/** Waits until fn() is truthy (an assertion that settles), failing with `what`. */
async function until(fn, what, ms = 10_000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try { last = await fn(); if (last) return last; } catch (e) { last = e; }
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`timed out waiting for ${what} (last: ${last})`);
}
const more = (page) => page.locator('summary', { hasText: 'More' });
const pick = (page, name) => page.locator('button.rn', { hasText: name }).click();
const aside = (page) => page.locator('aside[aria-label="Company detail"]');
const watchBtn = (page) => aside(page).getByRole('button', { name: /^★ (Watch|Watching)$/ });
async function settings(page) {
  await more(page).click();
  await page.getByRole('button', { name: '✦ Claude settings' }).click();
  const d = page.getByRole('dialog', { name: 'Claude settings' });
  await d.getByRole('button', { name: 'Export backup' }).waitFor();
  return d;
}
async function preferences(page) {
  await more(page).click();
  await page.getByRole('button', { name: '? Help' }).click();
  await page.getByRole('dialog', { name: 'Help' }).getByRole('button', { name: 'Preferences' }).click();
  return page.getByRole('dialog', { name: 'Your preferences' });
}
const limitedNote = (page) => page.getByText(/remote roles? limited to a country or region outside your profile hidden/);

journey('first launch: three optional steps, saved in this browser only', async () => {
  const { page, problems } = await app();
  const d = page.getByRole('dialog', { name: /Get started/ });
  await d.getByText('Where do you work from?').waitFor();
  assert.equal(await page.locator('#su-where').evaluate((e) => e === document.activeElement), true, 'the country field has focus');
  await page.keyboard.type('Germany');
  await page.keyboard.press('Enter');
  await d.getByText('What kind of role?').waitFor();
  await d.locator('[data-k]', { hasText: 'Software Engineering' }).click();
  await d.locator('[data-k][aria-pressed="true"]').waitFor();
  await d.getByRole('button', { name: 'Next' }).click();
  await d.getByText('Watch an employer').waitFor();
  await page.locator('#su-find').fill('northwind');
  await d.getByRole('button', { name: '☆ Watch' }).click();
  await d.getByText('1 on your watchlist.').waitFor();
  await d.getByRole('button', { name: 'Show results' }).click();
  await d.waitFor({ state: 'hidden' });

  // The choices hold after a reload, and the setup is not offered again.
  await page.reload();
  await pick(page, 'Northwind Remote');
  await until(async () => (await watchBtn(page).innerText()) === '★ Watching', 'Northwind watched');
  await limitedNote(page).waitFor();
  assert.equal(await page.getByRole('dialog', { name: /Get started/ }).isVisible(), false);
  clean(problems);
});

journey('skipping the setup goes straight to the results and saves nothing', async () => {
  const { page, problems } = await app();
  const d = page.getByRole('dialog', { name: /Get started/ });
  await d.getByRole('button', { name: 'Skip' }).click();
  await d.waitFor({ state: 'hidden' });
  await page.reload();
  await page.locator('button.rn').first().waitFor();
  assert.equal(await d.isVisible(), false);
  await pick(page, 'Northwind Remote');
  assert.equal(await watchBtn(page).innerText(), '★ Watch');
  assert.equal(await limitedNote(page).count(), 0, 'no location: nothing hidden for where it can be done from');
  clean(problems);
});

journey('changing location changes which roles are open to you', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await pick(page, 'Northwind Remote');
  await aside(page).getByText(/^Roles · 162$/).waitFor();
  const setPlace = async (place) => {
    const d = await preferences(page);
    await page.locator('#pr-lives').fill(place);
    await d.getByRole('button', { name: 'Save preferences' }).click();
    await d.getByText(/^Saved in this browser/).waitFor();
    await d.getByRole('button', { name: 'Close' }).click();
  };
  // 27 of Northwind's 162 roles are US-only, 27 Germany-only and 27 EMEA-only.
  await setPlace('Germany');
  await until(async () => /^27 remote roles/.test(await limitedNote(page).innerText()), '27 hidden for Germany');
  await aside(page).getByText(/^Roles · 135$/).waitFor();
  await setPlace('United States');
  await until(async () => /^54 remote roles/.test(await limitedNote(page).innerText()), '54 hidden for the United States');
  await limitedNote(page).getByRole('button', { name: 'Show them' }).click();
  await aside(page).getByText(/^Roles · 162$/).waitFor();
  await setPlace('');
  await page.reload();
  await pick(page, 'Northwind Remote');
  await aside(page).getByText(/^Roles · 162$/).waitFor();
  assert.equal(await limitedNote(page).count(), 0);
  clean(problems);
});

journey(`New jobs: a ${BACKLOG}-role backlog loads 100 at a time and stays unread until seen`, async () => {
  const { page, problems } = await app({ kv: { ...RETURNING, newJobsMark: fx.markBefore } });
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

journey('Watch: an employer with no openings stays on the watchlist', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await pick(page, 'Quiet Company');
  await watchBtn(page).click();
  await until(async () => (await watchBtn(page).innerText()) === '★ Watching', 'watching');
  await page.locator('button.area', { hasText: 'Watchlist' }).click();
  await page.locator('section.main').getByText('Quiet Company').first().waitFor();
  await page.reload();
  await page.locator('section.main').getByText('Quiet Company').first().waitFor();
  clean(problems);
});

journey('Apply only opens the posting; Mark applied is what records an application', async () => {
  const { page, context, problems } = await app({ kv: RETURNING });
  await pick(page, 'Globex Anywhere');
  const row = aside(page).locator('.job').first();
  const title = await row.locator('.jt a').innerText();
  const apply = row.getByRole('link', { name: 'Apply ↗' });
  assert.match(await apply.getAttribute('href'), /^https:\/\/jobs\.example\/globex\//);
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
  // Kept after a reload straight away: what you mark is written at once.
  await page.reload();
  await page.locator('button.area', { hasText: 'Applications' }).click();
  await apps.getByRole('tab', { name: 'Submitted 1' }).click();
  await apps.getByText(title).first().waitFor();
  clean(problems, { outside: [/^https:\/\/jobs\.example\/globex\//] });
});

// Marking applied or watching, then reloading at once, keeps the mark: these are written when
// you press them, not on a timer that a reload would cut short.
journey('Mark applied, then an immediate reload: still applied', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await pick(page, 'Globex Anywhere');
  const row = aside(page).locator('.job').first();
  const title = await row.locator('.jt a').innerText();
  await row.getByRole('button', { name: 'Mark applied' }).click();
  await row.getByRole('button', { name: 'Applied ✓' }).waitFor();
  await page.reload();
  await pick(page, 'Globex Anywhere');
  const again = aside(page).locator('.job', { hasText: title }).first();
  await again.getByRole('button', { name: 'Applied ✓' }).waitFor();
  clean(problems);
});

journey('Watch, then an immediate reload: still watching', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await pick(page, 'Northwind Remote');
  await watchBtn(page).click();
  await until(async () => (await watchBtn(page).innerText()) === '★ Watching', 'watching');
  await page.reload();
  await pick(page, 'Northwind Remote');
  await until(async () => (await watchBtn(page).innerText()) === '★ Watching', 'watching after the reload');
  clean(problems);
});

journey('two open tabs: a mark made in one is not written over by the other', async () => {
  const { page: a, context, problems } = await app({ kv: RETURNING });
  await pick(a, 'Globex Anywhere');
  const b = await context.newPage();
  await b.goto(fx.base + '/#globex');
  const rows = (p) => aside(p).locator('.job');
  await rows(b).first().getByRole('button', { name: 'Mark applied' }).waitFor();
  const [first, second] = [await rows(a).nth(0).locator('.jt a').innerText(), await rows(a).nth(1).locator('.jt a').innerText()];
  const row = (p, t) => rows(p).filter({ hasText: t }).first();
  // A marks one; B, open all along, hears of it and marks another. Neither write loses the other.
  await row(a, first).getByRole('button', { name: 'Mark applied' }).click();
  await row(a, first).getByRole('button', { name: 'Applied ✓' }).waitFor();
  await until(() => b.evaluate(async (t) => JSON.stringify(await (await import('/store.js')).get('kv', 'tracker')).includes(t), first), 'A’s mark stored');
  await b.waitForTimeout(300); // the message reaches B, which reads it back, before B writes
  await row(b, second).getByRole('button', { name: 'Mark applied' }).click();
  await row(b, second).getByRole('button', { name: 'Applied ✓' }).waitFor();
  for (const p of [a, b]) {
    await p.reload();
    await pick(p, 'Globex Anywhere');
    for (const t of [first, second]) await row(p, t).getByRole('button', { name: 'Applied ✓' }).waitFor();
  }
  clean(problems);
});

journey('reporting: a visitor gets a draft to send themselves; nothing is posted', async () => {
  const { page, context, problems } = await app({ kv: RETURNING });
  await pick(page, 'Globex Anywhere');
  const row = aside(page).locator('.job').first();
  await row.getByRole('button', { name: '⚑ Report' }).click();
  const d = page.getByRole('dialog', { name: 'Report a listing' });
  await d.getByText('Hybrid', { exact: true }).click();
  await d.getByRole('button', { name: 'Send report' }).click();
  const draft = d.getByRole('link', { name: 'Open the draft on GitHub ↗' });
  await draft.waitFor();
  const href = new URL(await draft.getAttribute('href'));
  assert.equal(href.origin + href.pathname, `https://github.com/${REPO}/issues/new`);
  assert.match(href.searchParams.get('title'), /^Bad listing \(hybrid\): /);
  assert.equal(href.searchParams.get('labels'), 'from-app,bad-listing,listing:hybrid');
  const [tab] = await Promise.all([context.waitForEvent('page'), draft.click()]);
  await tab.close();
  await d.getByRole('button', { name: 'Yes, I submitted it' }).click();
  await d.getByRole('heading', { name: 'Reported' }).waitFor();
  assert.equal(fx.filed.length, 0, 'the server filed nothing');
  clean(problems, { outside: [/^https:\/\/github\.com\/example\/borderless\/issues\/new\?/], errors: [/status of 401/] });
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

journey('backup and restore: export, reset, then import brings the watchlist back', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await pick(page, 'Northwind Remote');
  await watchBtn(page).click();
  await until(async () => (await watchBtn(page).innerText()) === '★ Watching', 'watching');

  let d = await settings(page);
  const [download] = await Promise.all([page.waitForEvent('download'), d.getByRole('button', { name: 'Export backup' }).click()]);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bl-backup-')), download.suggestedFilename());
  await download.saveAs(file);
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(data.format, 'borderless-backup');
  assert.equal(data.kv.mine.watch.northwind, true);
  assert.equal(data.kv.apiKey, undefined);

  page.on('dialog', (dlg) => dlg.accept(dlg.type() === 'prompt' ? 'RESET' : undefined));
  await Promise.all([page.waitForEvent('load'), d.getByRole('button', { name: 'Reset everything…' }).click()]);
  await page.getByRole('dialog', { name: /Get started/ }).getByRole('button', { name: 'Skip' }).click();
  await pick(page, 'Northwind Remote');
  assert.equal(await watchBtn(page).innerText(), '★ Watch', 'reset cleared the watchlist');

  d = await settings(page);
  await page.locator('#d-file').setInputFiles(file);
  const preview = d.getByRole('region', { name: 'Backup preview' });
  await preview.getByText(/^Backup: borderless-backup-/).waitFor();
  await Promise.all([page.waitForEvent('load'), preview.getByRole('button', { name: 'Restore' }).click()]);
  await pick(page, 'Northwind Remote');
  await until(async () => (await watchBtn(page).innerText()) === '★ Watching', 'watching again after the restore');
  fs.rmSync(path.dirname(file), { recursive: true, force: true });
  clean(problems);
});

journey('Reset everything in one tab empties the other open tab too', async () => {
  const { page: a, context, problems } = await app({ kv: RETURNING });
  await pick(a, 'Northwind Remote');
  await watchBtn(a).click();
  await until(async () => (await watchBtn(a).innerText()) === '★ Watching', 'watching');
  const b = await context.newPage();
  await b.goto(fx.base + '/#northwind');
  await until(async () => (await watchBtn(b).innerText()) === '★ Watching', 'the second tab sees the watch');

  const d = await settings(a);
  a.on('dialog', (dlg) => dlg.accept(dlg.type() === 'prompt' ? 'RESET' : undefined));
  const bReloaded = b.waitForEvent('load');
  await Promise.all([a.waitForEvent('load'), d.getByRole('button', { name: 'Reset everything…' }).click()]);
  await bReloaded;
  // Both tabs start over: the setup is offered again and nothing is watched.
  for (const p of [a, b]) {
    await p.getByRole('dialog', { name: /Get started/ }).getByRole('button', { name: 'Skip' }).click();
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
  await page.reload();
  await page.getByText('Could not load hiring data.').waitFor();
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
  await aside(page).getByText(/^Roles · 107$/).waitFor();

  // New jobs failing to check does not break the page or lose the mark.
  await context.route('**/api/postings/new*', (r) => r.abort('failed'));
  await page.reload();
  await page.locator('button.rn').first().waitFor();
  clean(problems, { errors: [/status of 50[03]/, /ERR_FAILED/] });
});

for (const [width, height, phone] of [[390, 844, true], [820, 1180, true], [1100, 800, false]]) {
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
      for (const tab of ['Watchlist', 'Opportunities', 'Applications', 'Intelligence', 'Discover']) {
        await page.getByRole('button', { name: tab, exact: true }).last().click();
        await page.waitForTimeout(150);
        assert.equal(await overflow(), 0, `no sideways scroll in ${tab}`);
      }
    } else {
      await page.locator('button.rn', { hasText: 'Globex Anywhere' }).click();
      await aside(page).getByText(/^Roles · 107$/).waitFor();
      assert.equal(await overflow(), 0, 'no sideways scroll');
      for (const tab of ['Watchlist', 'Opportunities', 'Applications', 'Intelligence', 'Discover']) {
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

journey('keyboard: search, pick a company and use dialogs without a mouse', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await page.locator('button.rn').first().waitFor();
  const focused = () => page.evaluate(() => { const e = document.activeElement; return `${e.tagName.toLowerCase()}${e.className ? '.' + e.className.split(' ')[0] : ''}:${(e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 40)}`; });
  await page.locator('header .search').focus();
  await page.keyboard.type('globex');
  await until(async () => (await page.locator('button.rn').count()) === 1, 'one company left');
  // Tab moves on through the page to the company's row; Enter opens it.
  for (let i = 0; i < 40 && !(await focused()).startsWith('button.rn:Globex'); i++) await page.keyboard.press('Tab');
  assert.match(await focused(), /^button\.rn:Globex/);
  await page.keyboard.press('Enter');
  await aside(page).getByText(/^Roles · 107$/).waitFor();

  // A dialog opened from the keyboard takes focus and gives it back on Escape.
  await page.locator('.newjobs-btn').focus();
  await page.keyboard.press('Enter');
  const d = page.getByRole('dialog', { name: 'New jobs' });
  await d.waitFor();
  assert.equal(await d.evaluate((el) => el.contains(document.activeElement)), true, 'focus is in the dialog');
  await page.keyboard.press('Escape');
  await d.waitFor({ state: 'hidden' });
  assert.match(await focused(), /newjobs-btn|New jobs/);
  clean(problems);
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
