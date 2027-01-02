// The page at every width, the change from one layout to the other, the tour, the changelog and the maps.

import assert from 'node:assert/strict';
import path from 'node:path';
import { RETURNING } from '../harness.ts';
import { fx, app, clean, shots, journey, until, pick, aside, accessible, metBefore, speaker, drawn, atRest, lull, watchBtn, kvOf } from '../journey.ts';

/** What a journey writes on the page, to read it later: that it is still the same page, and how often frames were asked for. */
declare global { interface Window { same?: boolean; asked?: number } }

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
        await drawn(page);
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

journey('the name at the top left goes back to the first view, on desktop and phone (#338)', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await page.locator('button.area', { hasText: 'Applications' }).click();
  await page.locator('header a.brand').click();
  await until(async () => (await page.locator('button.area[aria-current=page]').textContent()) === 'Discover', 'Discover again');
  await page.goBack();
  await until(async () => /^Applications/.test(await page.locator('button.area[aria-current=page]').textContent() as string), 'and Back works');
  clean(problems);
});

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
  await page.evaluate(() => { window.same = true; });
  await pick(page, 'Northwind Remote');
  const note = aside(page).locator('#note');
  await aside(page).locator('[data-sec="note"] summary').click();
  await note.fill('Ask about the time zone');
  await page.setViewportSize(narrow);
  await bar.waitFor();
  assert.equal(await page.evaluate(() => window.same), true, 'nothing is thrown away');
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
  await page.evaluate(() => { const real = window.requestAnimationFrame; window.asked = 0; window.requestAnimationFrame = (fn) => { window.asked!++; return real.call(window, fn); }; });
  await atRest(page);
  await page.evaluate(() => { window.asked = 0; });
  await lull(1000, 'what is measured is how often it looks in one second');
  assert.ok((await page.evaluate(() => window.asked!)) < 30, 'no frame after frame while nothing moves');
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

journey('the tour from its link: what you try is checked before it goes on, Back and the arrows work, and Escape ends it for good (#548)', async () => {
  const { page, problems } = await app({ width: 1500, height: 950 }); // a first visit
  await page.goto(`${fx.base}/?tour`);
  const card = page.locator('.tcard'), button = (name: string) => card.getByRole('button', { name, exact: true }), heading = (t: string) => card.getByRole('heading', { name: t }).waitFor();
  await heading('Welcome to Borderless');
  assert.equal(new URL(page.url()).search, '', 'a reload does not start it again');
  assert.equal(await page.getByRole('dialog', { name: /set ?up/i }).count(), 0, 'one thing at a time: no setup over it');
  assert.equal(await button('Back').isVisible(), false);
  await button('Show me around').click();
  await heading('One row per company');
  await button('Back').click();
  await heading('Welcome to Borderless');
  // The keys do the same, and Tab stays in the card.
  await until(() => card.evaluate((c) => c.contains(document.activeElement)), 'the keyboard in the card');
  for (let i = 0; i < 4; i++) { await page.keyboard.press('Tab'); assert.ok(await card.evaluate((c) => c.contains(document.activeElement)), 'Tab stays in the card'); }
  for (const t of ['One row per company', 'The squares are hiring, month by month', 'Narrow it down', 'Only companies hiring now']) { await page.keyboard.press('ArrowRight'); await heading(t); }

  // Something to try: it says what came of it, and goes on by itself.
  const rows = () => page.locator('.mx tbody tr').count(), before = await rows();
  await page.locator('[data-tour="toggles"] button', { hasText: 'Hiring now' }).click();
  await card.getByText('The list now has the companies with nothing open too.').waitFor();
  assert.ok(await rows() > before);
  await heading('Sort the list');
  await page.keyboard.press('ArrowLeft');
  await heading('Only companies hiring now');
  // The same button now does the opposite, and the tour does not call that done.
  await page.locator('[data-tour="toggles"] button', { hasText: 'Hiring now' }).click();
  await card.getByText('“Hiring now” is on. Click it to see the companies with nothing open, or press Next.').waitFor();
  await button('Next').click();
  await heading('Sort the list');
  await page.keyboard.press('ArrowRight');
  await heading('Open a company');
  await page.locator('button.rn', { hasText: 'Globex Anywhere' }).click();
  await heading('The company panel');
  await page.keyboard.press('ArrowRight');
  await heading('Watch the ones you like');
  await watchBtn(page).click();
  await card.getByText('Saved in this browser: it stays on your watchlist after a reload.').waitFor();
  await heading('Every open role, straight from their board');
  // Watched already, so the step does not ask for a press that would take it off again.
  await page.keyboard.press('ArrowLeft');
  await card.getByText('Globex Anywhere is already on your watchlist.').waitFor();

  await page.keyboard.press('Escape');
  await card.waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => document.activeElement?.closest('header') !== null), true, 'the keyboard is back on the page');
  await until(async () => typeof await kvOf(page, 'tourSeen') === 'string', 'kept as seen');
  await page.reload();
  await page.locator('button.rn').first().waitFor();
  await lull(800, 'the tour and the setup start 400 ms after the page, if they do');
  assert.deepEqual([await card.isVisible(), await page.locator('dialog[open]').count()], [false, 0], 'neither starts again');
  clean(problems);
});
