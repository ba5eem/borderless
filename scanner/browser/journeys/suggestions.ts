// Breaks and the one suggestion at a time (#413, #414).

import assert from 'node:assert/strict';
import path from 'node:path';
import { RETURNING } from '../harness.ts';
import { app, clean, shots, journey, until, more, aside, accessible, JORDAN_TEXT, trackerOf, kvOf, drawn, lull } from '../journey.ts';
import { ACTIVITIES } from '../../../web/breaks.ts';
import type { Page } from '../harness.ts';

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
    await drawn(page);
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
  await lull(500, 'a break that is due starts at once: its code is small and comes from this server');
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
    assert.deepEqual(h.shown.map((s: { kind: string; end: string }) => [s.kind, s.end]), [['browse', 'acted']]);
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
  await lull(2500, 'a suggestion comes 0.7 seconds after the page has what it needs (nudge.ts)');
  assert.equal(await quiet.page.locator('.focus-banner.hint').count(), 0);
});
