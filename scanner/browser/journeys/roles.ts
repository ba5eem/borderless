// Roles for you: New jobs, Matches, Opportunities, look ahead, and newer hiring data that comes in while you
// look.

import assert from 'node:assert/strict';
import path from 'node:path';
import { RETURNING } from '../harness.ts';
import { BACKLOG } from '../fixture.ts';
import { fx, app, clean, shots, journey, until, pick, aside, accessible, JORDAN_TEXT, lull, countAnswers } from '../journey.ts';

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

  const answers = await countAnswers(page, '**/api/postings/new*');
  await page.reload();
  await page.locator('button.rn').first().waitFor();
  await until(() => answers.n, 'the server says what is new');
  await lull(300, 'the popup opens as soon as the answer is read');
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
  await lull(500, 'the popup opens as soon as the roles are counted, which they are');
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
  // That scroll is smooth and may begin only after this, so it is at the top once it has stayed there.
  await d.evaluate((e) => new Promise<void>((done) => {
    let still = 0;
    const look = () => { if (e.scrollTop) { still = 0; e.scrollTo({ top: 0, behavior: 'instant' }); } else if (++still > 15) { done(); return; } requestAnimationFrame(look); };
    look();
  }));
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

for (const [where, size] of [['desktop', { width: 1280, height: 800 }], ['phone', { width: 390, height: 844 }]] as const) {
  journey(`Opportunities on ${where}: you can type a whole word, and what you save shows at once (#462, #477)`, async () => {
    const { page, problems } = await app({ ...size, kv: RETURNING });
    await page.locator('[data-co]').first().waitFor();
    await page.locator('[data-area=opportunities]').first().click();
    const q = page.getByRole('searchbox', { name: 'Search role titles or employers' });
    await q.click();
    await page.keyboard.type('globex', { delay: 80 }); // as fast as a person: the page is drawn between two letters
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

journey('Describe it: a search in your own words, in this browser only, and it goes on from there (#588)', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  const got: string[] = [], sent: string[] = [];
  page.on('request', (r) => { if (/semantic\/model|api\/meaning/.test(r.url())) got.push(r.url()); if (r.method() !== 'GET' || /support|philippines|cebu/i.test(r.url())) sent.push(r.url()); });
  await page.locator('button.area', { hasText: 'Opportunities' }).click();
  await page.getByRole('button', { name: 'Describe it' }).click();
  const box = page.getByLabel('Describe the work you want'), ask = async (q: string) => { await box.fill(q); await box.press('Enter'); };
  await ask('customer support I can do from Cebu as a US citizen');
  await page.getByText('Download it to search for').waitFor();
  assert.deepEqual(got, [], 'nothing downloaded before it is asked for');
  await page.getByRole('button', { name: 'Download and search' }).click();
  const hits = page.locator('.ds-hit'), chips = page.getByRole('group', { name: 'What was understood' });
  await hits.first().waitFor();
  assert.equal(got.length, 3, 'the model in two files, and the list');
  // Every support role here is for the United States only: their own country, where they do not live. Said, not hidden or promised.
  assert.doesNotMatch(await hits.first().innerText(), /Support Specialist/);
  await page.getByText(/are limited to a country you are a citizen of; such a role may still ask you to live there/).waitFor();
  await page.getByRole('button', { name: 'Search them too' }).click();
  await until(async () => /Customer Support Specialist/.test(await hits.first().innerText()), 'the support roles');
  for (const t of await hits.allInnerTexts()) assert.doesNotMatch(t, /Remote - Germany|Remote - EMEA/, 'nothing closed to someone in the Philippines');
  assert.match(await chips.innerText(), /customer support[\s\S]*Possible from the Philippines[\s\S]*Citizen: US/i);
  await accessible(page, 'Describe it');
  if (shots) await page.screenshot({ path: path.join(shots, 'describe.png') });

  // A change keeps the rest, a new kind of work too, and a condition comes off with a click.
  await ask('only worldwide');
  await until(async () => /Open worldwide/.test(await chips.innerText()) && /support/i.test(await chips.innerText()), 'the same work, worldwide');
  await ask('what about data analysis?');
  await until(async () => /Data Analyst/.test(await hits.first().innerText()), 'the new work');
  assert.match(await chips.innerText(), /Open worldwide/);
  // What cannot be known is said, and nonsense gets no confident answer.
  await ask('customer support paying over $90k');
  await page.getByText(/does not say pay/).waitFor();
  await ask('underwater basket weaving');
  await page.getByText(/Nothing here is clearly about that/).waitFor();
  await page.locator('.ds-perf summary').click();
  await page.getByRole('rowheader', { name: 'Whole search' }).waitFor();
  await page.getByRole('button', { name: 'Start over' }).click();
  await until(async () => (await hits.count()) === 0, 'nothing left of the search');
  // It is still on after a reload, and the words that were typed are nowhere.
  await page.reload();
  await page.locator('button.area', { hasText: 'Opportunities' }).click();
  await page.getByRole('button', { name: 'Describe it' }).click();
  await ask('technical writer');
  await until(async () => /Technical Writer/.test(await hits.first().innerText()), 'searching again');
  const kept = await page.evaluate(async () => { const store = await import('/store.js'); return JSON.stringify(await store.get('kv', 'searchPerf')); });
  assert.ok(kept.includes('"total"') && !/support|writer|weaving/i.test(kept), 'times only');
  await page.getByRole('button', { name: 'Turn off' }).click();
  await page.getByRole('button', { name: 'Download and turn on' }).waitFor();
  assert.deepEqual(sent, [], 'nothing that was typed is sent');
  clean(problems);
});

journey('Describe it on a phone, and when the list cannot be loaded (#588)', async () => {
  const { page, problems } = await app({ width: 390, height: 844, kv: { ...RETURNING, aiSearch: { on: true } } });
  await page.route('**/api/meaning', (r) => r.fulfill({ status: 500, body: 'no' }));
  await page.locator('.tabbar [data-area=opportunities]').click();
  await page.getByRole('button', { name: 'Describe it' }).click();
  const box = page.getByLabel('Describe the work you want');
  await box.fill('technical writer');
  await box.press('Enter');
  await until(async () => /Technical Writer/.test(await page.locator('.ds-hit').first().innerText()), 'titles are still searched');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'nothing wider than the screen');
  clean(problems, { errors: [/500/] });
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
    const store = await import('/store.js'), at = '2026-12-14T09:00:00.000Z';
    const role = (title: string) => ({ title, location: 'Anywhere', team: '', scope: 'worldwide' as const, regions: [], evidence: 'work from anywhere' });
    await store.put('pages', 'pagehouse:h1', { roles: [role('Editor of Pages')], url: 'https://pagehouse.example/careers', day: '2026-12-14', at });
  });
  await page.goto(fx.base);
  const role = page.locator('.match.page', { hasText: 'Editor of Pages' });
  const matches = async () => { await page.locator('button.area', { hasText: 'Opportunities' }).click(); await page.getByRole('button', { name: '✦ Matches' }).click(); };
  await matches();
  await role.waitFor();
  await page.evaluate(async () => {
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
  await lull(300, 'facts are drawn as soon as they are read');
  assert.equal(await page.evaluate(() => (window as unknown as { drawn: number }).drawn), 0);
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
  await lull(200, 'an answer is drawn as soon as it is read');
  assert.equal(await aside(page).getByText('Old answer').count(), 0);
  assert.ok(await aside(page).getByText('New answer').count() > 0);
  clean(problems);
});
