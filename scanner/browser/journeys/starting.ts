// Getting started, and what the page does when something is late, broken or gone: the first visit, a failing
// API, a deploy, a store that does not answer, and back from another page.

import assert from 'node:assert/strict';
import path from 'node:path';
import { RETURNING } from '../harness.ts';
import { NOW } from '../fixture.ts';
import { fx, app, clean, shots, journey, until, pick, aside, watchBtn, limitedNote, accessible, kvOf, atRest, lull } from '../journey.ts';

declare global { interface Window { /** boot.ts has asked how wide the window is. */ widthRead?: boolean } }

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
  const pf = (await page.evaluate(async () => (await import('/store.js')).get('kv', 'profile')))!;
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

journey('a tab still starting when another one resets drops its writes without an error', async () => {
  const { page: first, context, problems } = await app({ kv: RETURNING });
  await first.locator('tbody th button.rn').first().waitFor();
  // On a page without the app, which reloads at its first dropped write, and writes on its own too.
  await first.close();
  const page = await context.newPage();
  await page.goto(`${fx.base}/terms`);
  const said = await page.evaluate(async () => {
    const store = await import('/store.js?alone');
    await store.get('kv', 'profile');
    const db = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open('borderless'); r.onsuccess = () => ok(r.result); });
    await new Promise((ok) => { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put('another', 'dbGeneration'); tx.oncomplete = ok; });
    const tries = [];
    for (let i = 0; i < 2; i++) tries.push(await store.put('kv', 'x' as 'mine', {}).then(() => 'written', (e: Error) => [e.name, store.isReset(e)].join()));
    return tries;
  });
  assert.deepEqual(said, ['ResetError,true', 'ResetError,true']);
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
    await atRest(page); // New jobs is counted a moment after the page is drawn
    const moved = await page.evaluate(() => (window as unknown as { shifts: number[] }).shifts.reduce((a, v) => a + v, 0));
    assert.ok(moved < .005, `${width}x${height}: the page moved by ${moved.toFixed(4)}`);
    clean(problems);
  }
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
    window.matchMedia = (q) => { if (q === '(max-width: 820px)') window.widthRead = true; return real.call(window, q); };
  });
  await late.goto(`${fx.base}/`, { waitUntil: 'commit' });
  await until(() => asked, 'the data was asked for');
  await until(() => late.evaluate(() => window.widthRead), 'the page looked at the width');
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
  await until(() => asked === 2, 'asked for once more');
  await lull(1000, 'a page that tried again would load at once, and take less');
  assert.equal(asked, 2, 'once more, not again and again');
  clean(problems, { errors: [/status of 404/] });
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
    await page.evaluate(async () => (await import('/store.js')).clearAll());
    assert.equal(await page.evaluate(() => caches.has('borderless-pulse')), false);
    clean(problems, { errors: [/status of 500/] });
  }
});
