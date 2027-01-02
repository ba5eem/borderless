// Your data: export, erase and bring back, and several open tabs that share it.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RETURNING } from '../harness.ts';
import { fx, app, clean, shots, journey, until, more, pick, aside, watchBtn, preferences, accessible, kvOf } from '../journey.ts';
import type { Page } from '../harness.ts';

async function yourData(page: Page) {
  await more(page).click();
  await page.getByRole('button', { name: '⇅ Your data', exact: true }).click();
  const d = page.getByRole('dialog', { name: 'Your data' });
  await d.getByRole('button', { name: 'Export everything' }).waitFor();
  return d;
}
/** Waits until the watchlist in this browser's storage has `id` (saves are batched). */
const stored = (page: Page, id: string) => until(() => page.evaluate(async (k) => !!(await (await import('/store.js')).get('kv', 'mine'))?.watch?.[k], id), `${id} saved`);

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

journey('two open tabs: a saved search deleted in one stays deleted when its layout is changed in the other (#546)', async () => {
  const search = (id: string, name: string) => ({ id, name, filters: {}, layout: 'Wide', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' });
  const { page: a, context, problems } = await app({ kv: { ...RETURNING, savedSearches: { s1: search('s1', 'First'), s2: search('s2', 'Second') } } });
  const b = await context.newPage();
  await b.goto(a.url());
  const open = async (p: Page) => { await p.locator('button.rn').first().waitFor(); await p.getByRole('button', { name: /Searches/ }).first().click(); return p.getByRole('dialog', { name: 'Saved searches' }); };
  const inA = await open(a), inB = await open(b);
  const errors: string[] = [];
  b.on('pageerror', (e) => errors.push(e.message));
  await inB.locator('#ss-name').fill('A name being typed'); // so its list is not drawn again
  await inA.getByRole('button', { name: 'Delete search First' }).click();
  await a.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await until(async () => Object.keys(await kvOf(a, 'savedSearches')).join() === 's2', 'the first one is gone');
  await b.locator('button', { hasText: 'Searches 1' }).first().waitFor(); // the other tab has read it
  await inB.locator('li', { hasText: 'First' }).getByLabel('Layout to use with this search').selectOption('');
  await inB.locator('li', { hasText: 'Second' }).getByLabel('Layout to use with this search').selectOption('');
  await until(async () => !(await kvOf(a, 'savedSearches')).s2.layout, 'the layout of the second');
  assert.deepEqual([Object.keys(await kvOf(a, 'savedSearches')), errors], [['s2'], []]);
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
    const s = await import('/store.js');
    await s.update('kv', 'tracker', (t) => { delete t!.jobs![k]; return t!; });
    await s.update('kv', 'profile', (x) => ({ ...x, stack: [] }));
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
