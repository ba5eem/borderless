// The list of companies and the company panel: the Where choice, search, sort and filters, Watch, hiding an
// employer, and the estimates about applying.

import assert from 'node:assert/strict';
import path from 'node:path';
import { RETURNING } from '../harness.ts';
import { fx, app, clean, shots, journey, until, more, lull, pick, aside, watchBtn, preferences, limitedNote, accessible, kvOf, usable, atRest } from '../journey.ts';
import type { Box, Locator, Page } from '../harness.ts';

const whereCtl = (page: Page) => aside(page).locator('.where-ctl');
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

journey('searching draws the list once you pause, and only what it changes; no letter is lost (#529)', async () => {
  for (const phone of [false, true]) {
    const { page, problems } = await app({ kv: RETURNING, ...(phone ? { width: 390, height: 844 } : {}) });
    const row = page.locator(phone ? 'button.mxr' : 'button.rn'), box = page.getByRole('searchbox', { name: 'Search companies' }), all = await until(() => row.count(), 'the list');
    await atRest(page); // what starts late is drawn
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
    await page.keyboard.type('globx', { delay: 15 });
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

journey('an employer with a role a check found open worldwide is not grey, on a phone as on a desktop (#530)', async () => {
  const open = await (await fetch(`${fx.base}/api/open`)).json() as { boards: Record<string, unknown>; rows: (string | number | null)[][] };
  const board = Object.entries(open.boards).find(([, x]) => JSON.stringify(x).includes('birchworks'))?.[0], role = open.rows.find((r) => String(r[1]) === board);
  assert.ok(role, 'a role of Birch Works');
  const label = { scope: 'worldwide', confidence: 1, quote: '', where: [], countries: [], regions: [], requirements: [] };
  for (const size of [{ width: 1400, height: 900 }, { width: 390, height: 844 }]) {
    const { page, context, problems } = await app({ ...size, kv: { ...RETURNING, profile: { where: 'worldwide', country: 'KE', skills: [] } } });
    await context.route('**/api/pulse*', async (r) => {
      const res = await r.fetch(), j = await res.json() as { companies: { id: string; reach?: object }[] };
      for (const c of j.companies) if (c.id === 'birchworks' || c.id === 'elmworks') c.reach = { worldwide: 0, unstated: 0, us: 0, elsewhere: 2, office: 0 };
      await r.fulfill({ response: res, json: j });
    });
    await context.route('**/api/labels*', (r) => r.fulfill({ json: { fields: ['id', 'hash', 'source', 'promptVersion', 'result', 'model'], rows: [[role[0], role[6], 'owner', null, label, null]] } }));
    await page.reload();
    const grey = page.locator('.mxr.none, tr.none');
    await grey.filter({ hasText: 'Elm Works' }).first().waitFor();
    await until(async () => (await grey.filter({ hasText: 'Birch Works' }).count()) === 0, `Birch Works is not grey at ${size.width} px`);
    clean(problems);
  }
});

journey('phone: the page of an employer you hid still lists its roles, and says that you hid it (#538)', async () => {
  const { page, problems } = await app({ width: 390, height: 844, hash: '#birchworks', kv: { ...RETURNING, tracker: { jobs: {}, opens: [], browse: {}, away: { birchworks: { at: '2026-12-15T00:00:00Z' } }, limits: {} } } });
  const at = page.locator('.prof.open');
  await at.getByText('You hid Birch Works.').waitFor();
  await at.locator('[data-job]').first().waitFor();
  assert.equal(await at.getByText(/you reported or hid/).count(), 0, 'no role itself was hidden');
  clean(problems);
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

journey('the employers you hid stay listed when the page is drawn again right after the click', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  const states = await page.evaluate(async () => {
    const { hiddenList } = await import('/avoid.js');
    const draw = () => hiddenList({ data: { away: { globex: { at: '2026-12-14' } } } } as unknown as Parameters<typeof hiddenList>[0], () => 'Globex', () => {})!;
    let el = draw();
    document.body.append(el);
    const seen = [];
    for (let i = 0; i < 2; i++) { // the browser tells about a toggle later than the click: draw before that
      const was = el, told = new Promise((ok) => { was.addEventListener('toggle', ok, { once: true }); });
      el.querySelector('summary')!.click();
      const next = draw();
      el.replaceWith(next); el = next;
      await told;
      seen.push(el.open);
    }
    return seen;
  });
  assert.deepEqual(states, [true, false]);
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
  let asked = null as { model: string; messages: { content: string }[] } | null;
  await context.route('https://api.anthropic.com/**', async (route) => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    asked = route.request().postDataJSON();
    const plan = { title: 'A tiny order book', what: 'Shows live prices.', why: 'The posting asks for APIs.', steps: [{ days: '1-2', text: 'Something runs.' }], show: ['A live link'] };
    return route.fulfill({ status: 200, headers, contentType: 'application/json', body: JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: asked!.model, stop_reason: 'end_turn', usage: { input_tokens: 1000, output_tokens: 100 }, content: [{ type: 'text', text: JSON.stringify(plan) }] }) });
  });
  await pick(page, 'Northwind');
  const sec = aside(page).locator('[data-sec="project"]');
  await sec.locator('summary').click();
  await sec.getByText(/Too few of their roles closed lately/).waitFor();
  assert.equal(asked, null, 'nothing is sent before the button');
  await sec.getByRole('button', { name: '✦ Plan one with Claude' }).click();
  await sec.getByText('A tiny order book').waitFor();
  await sec.getByText('Day 1-2').waitFor();
  const sent = JSON.parse(asked!.messages[0].content);
  assert.equal(sent.company, 'Northwind Remote');
  assert.ok(sent.posting.length > 20, 'the posting goes with it');
  clean(problems);
});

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

/** What the browser would show by itself where the pointer is: the nearest title, in the phone's shadow root and in a drawing too. */
const nativeTitle = (page: Page, x: number, y: number) => page.evaluate(([x, y]) => {
  let at = document.elementFromPoint(x, y);
  while (at?.shadowRoot?.elementFromPoint(x, y) && at.shadowRoot.elementFromPoint(x, y) !== at) at = at.shadowRoot.elementFromPoint(x, y);
  for (let el: Element | null = at; el; el = el.parentElement ?? ((el.getRootNode() as ShadowRoot).host ?? null)) {
    const drawn = el instanceof SVGElement ? [...el.children].find((c) => c.localName === 'title')?.textContent : null;
    if (el.getAttribute('title') || drawn) return el.getAttribute('title') || drawn;
  }
  return null;
}, [x, y]);
const middle = async (l: Locator) => { await l.scrollIntoViewIfNeeded(); const b = await l.boundingBox() as Box; return [b.x + b.width / 2, b.y + b.height / 2] as const; };

journey('hover tips: on, a tip waits until the pointer rests; off, nothing pops up by itself, a click on a month says it (#565)', async () => {
  const { page, context, problems } = await app({ kv: RETURNING });
  const tip = page.locator('#tip'), row = page.locator('tr[data-co="globex"]'), square = row.locator('td.mc').nth(10), size = row.locator('td').nth(1);
  await row.waitFor();
  await atRest(page);
  // On: crossing things shows nothing, resting does, and the browser's own never comes: not that of the row around it either.
  await row.evaluate((el) => { el.title = 'The row'; });
  const at = await middle(square);
  for (let i = 0; i < 8; i++) { await page.mouse.move(at[0] - 200 + i * 25, at[1]); await lull(40, 'the pointer crosses the row'); assert.equal(await tip.isVisible(), false, 'nothing while crossing'); }
  await page.mouse.move(...at);
  await tip.filter({ hasText: /roles? posted/ }).waitFor();
  assert.equal(await nativeTitle(page, ...at), null);
  await page.mouse.move(5, 5);
  await tip.waitFor({ state: 'hidden' });
  assert.match(await square.getAttribute('title') ?? '', /roles? posted/, 'given back for screen readers');

  const d = await preferences(page);
  const box = d.getByRole('checkbox', { name: /^Show explanations/ });
  await box.click();
  await d.getByRole('button', { name: 'Close' }).click();
  /** Rests on it longer than any tip takes, ours or the browser's. */
  const quiet = async (l: Locator, what: string, p = page) => {
    const xy = await middle(l);
    await p.mouse.move(xy[0] - 1, xy[1]); await p.mouse.move(...xy);
    assert.equal(await nativeTitle(p, ...xy), null, `${what}: at once`);
    await lull(800, 'a tip comes after half a second');
    assert.equal(await p.locator('#tip').isVisible().catch(() => false), false, `${what}: ours`);
    assert.equal(await nativeTitle(p, ...xy), null, `${what}: the browser's`);
    return xy;
  };
  await quiet(square, 'a month');
  await quiet(size, 'a cell in a row with a title');
  await page.locator('.growth').evaluate((el) => { el.insertAdjacentHTML('beforeend', '<svg width="20" height="16"><rect width="20" height="16"><title>Dec 1: 2 companies</title></rect></svg>'); });
  await quiet(page.locator('.growth rect'), 'a part of a drawing');
  await quiet(page.locator('.nav .sg').first(), 'a button');
  // Scrolling, Escape and a redraw under the pointer do not bring it back.
  const xy = await quiet(size, 'again');
  await page.keyboard.press('Escape');
  await page.evaluate(() => dispatchEvent(new Event('resize')));
  assert.equal(await nativeTitle(page, ...xy), null, 'after Escape and a resize');
  await size.evaluate((el) => { el.title = 'Set anew'; });
  await until(async () => await nativeTitle(page, ...xy) === null, 'a title given meanwhile');
  // A click is asking: the company opens as before, and the square says what it is, drawn anew or not.
  const there = await middle(square);
  await page.mouse.move(...there); await page.mouse.click(...there);
  await tip.filter({ hasText: /roles? posted/ }).waitFor();
  await aside(page).getByRole('heading', { name: 'Globex Anywhere' }).waitFor();
  await until(async () => await nativeTitle(page, ...there) === null, 'no title under the pointer after the redraw');
  await page.mouse.move(5, 5);
  await tip.waitFor({ state: 'hidden' });
  // In a dialog, and in another tab, where it can be put on again.
  await more(page).click();
  await page.getByRole('button', { name: '⚙ Preferences', exact: true }).click();
  await d.evaluate((el) => { el.querySelector('h2')!.title = 'In a dialog'; });
  await quiet(d.locator('h2'), 'in a dialog');
  const other = await context.newPage();
  await other.goto(page.url());
  await other.locator('tr[data-co="globex"]').waitFor();
  await atRest(other);
  await quiet(other.locator('tr[data-co="globex"] td.mc').nth(10), 'another tab', other);
  await box.check();
  await other.mouse.move(5, 5);
  await other.mouse.move(...await middle(other.locator('tr[data-co="globex"] td.mc').nth(10)));
  await other.locator('#tip').filter({ hasText: /roles? posted/ }).waitFor();
  clean(problems);
});

journey('hover tips: off is off in a narrow window too (#565)', async () => {
  const { page, problems } = await app({ kv: RETURNING, width: 390, height: 844 });
  const op = page.locator('.mxctl button[title]').first();
  await op.waitFor();
  await atRest(page);
  const xy = await middle(op);
  await page.mouse.move(...xy);
  assert.ok(await nativeTitle(page, ...xy), 'on: the browser shows it');
  await page.mouse.move(5, 400);
  await page.evaluate(() => localStorage.setItem('borderless.tips', 'off'));
  await page.mouse.move(...xy);
  assert.equal(await nativeTitle(page, ...xy), null);
  await page.mouse.move(5, 400);
  await until(async () => await op.count() === 1, 'its title back once the pointer left');
  clean(problems);
});

const eyes = (page: Page) => page.locator('[data-seen].on').evaluateAll((l) => [...new Set(l.map((x) => (x as HTMLElement).dataset.seen))].sort());
journey('companies opened today have an eye, in every list and tab, until the next day (#569)', async () => {
  const { page, context, problems } = await app({ kv: RETURNING });
  const row = page.locator('tr[data-co="globex"]'), name = row.locator('.rn .t');
  await row.waitFor();
  await atRest(page);
  assert.deepEqual(await eyes(page), [], 'the one the page opened on by itself is not one you looked at');
  const other = await context.newPage();
  await other.goto(page.url().split('#')[0]);
  await other.locator('tr[data-co="globex"]').waitFor();
  await atRest(other);
  const was = await row.boundingBox(), nameWas = await name.boundingBox();
  await pick(page, 'Globex Anywhere');
  await row.getByRole('img', { name: 'Opened today' }).waitFor();
  await atRest(page);
  assert.deepEqual([await row.boundingBox(), await name.boundingBox()], [was, nameWas], 'nothing moved');
  assert.deepEqual(await eyes(page), ['globex']);
  await until(async () => String(await eyes(other)) === 'globex', 'the other tab says so too');
  if (shots) await page.screenshot({ path: path.join(shots, 'seen-matrix.png') });
  // The one that is open already counts once you press it.
  const openNow = await other.evaluate(() => decodeURIComponent(location.hash.slice(1)));
  if (openNow !== 'globex') { await other.locator(`tr[data-co="${openNow}"] .rn`).click(); await until(async () => (await eyes(page)).includes(openNow), 'pressed there, seen here'); }
  const all = await eyes(page);
  for (const view of ['Ranking', 'Cards', 'Look ahead']) {
    await page.locator('.nav').getByRole('button', { name: view, exact: true }).click();
    if (view === 'Look ahead') await page.getByRole('group', { name: 'Month to look ahead to' }).getByRole('button', { name: 'Dec 27' }).click();
    await page.locator('[data-seen].on').first().waitFor();
    assert.deepEqual(await eyes(page), all, view);
    if (shots) await page.screenshot({ path: path.join(shots, `seen-${view}.png`) });
  }
  await usable(page, problems, 'Look ahead with a company seen');
  await page.goBack();
  await page.goBack();
  await page.goBack();
  await row.getByRole('img', { name: 'Opened today' }).waitFor();
  await page.reload();
  await row.getByRole('img', { name: 'Opened today' }).waitFor();
  // The next day there may be a new role: the page that stayed open says nothing about yesterday.
  await context.clock.setFixedTime(new Date(await page.evaluate(() => Date.now()) + 864e5));
  await page.evaluate(() => dispatchEvent(new Event('focus')));
  await until(async () => (await eyes(page)).length === 0, 'gone the next day');
  clean(problems);
});

journey('companies opened today on a phone: marked when you come back to the list (#569)', async () => {
  const { page, problems } = await app({ kv: RETURNING, width: 390, height: 844 });
  const row = page.locator('.mxr[data-co="globex"]');
  await row.waitFor();
  await atRest(page);
  assert.deepEqual(await eyes(page), []);
  const was = await row.locator('.t').boundingBox();
  await row.click();
  await page.getByRole('dialog', { name: 'Company profile' }).waitFor();
  await page.goBack();
  await until(async () => String(await eyes(page)) === 'globex', 'marked');
  assert.match(await row.getAttribute('aria-label') ?? '', /, opened today$/);
  await until(async () => JSON.stringify(await row.locator('.t').boundingBox()) === JSON.stringify(was), 'the name is where it was');
  if (shots) await page.screenshot({ path: path.join(shots, 'seen-phone.png') });
  await usable(page, problems, 'the phone list with a company seen');
  clean(problems);
});
