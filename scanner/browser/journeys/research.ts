// Research: as a visitor with a key, as the owner, and by itself in several tabs (#281, #452).

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { RETURNING } from '../harness.ts';
import { fx, app, signedIn, clean, shots, journey, until, more, claudeSays, lull } from '../journey.ts';
import type { Context, Page } from '../harness.ts';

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
  return (await import('/store.js')).get('kv', k as 'mine');
}, key);
const mergeKv = (page: Page, key: string, patch: object) => page.evaluate(async ([k, x]) => {
  await (await import('/store.js')).update('kv', k as 'mine', (was) => ({ ...was, ...x }));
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
/** Automatic research starts 8 seconds after the page has opened. In these pages it waits for `start` instead. */
async function heldStart(context: Context) {
  await context.addInitScript(() => {
    const real = window.setTimeout, w = window as unknown as { held: (() => void)[] };
    w.held = [];
    window.setTimeout = ((fn: () => void, ms?: number, ...rest: unknown[]) => (ms === 8000 ? w.held.push(fn) : real(fn, ms, ...rest))) as typeof window.setTimeout;
  });
  return {
    /** The page has read its settings, and research is due by them. */
    due: (page: Page) => until(() => page.evaluate(() => (window as unknown as { held?: unknown[] }).held?.length), 'automatic research is due'),
    /** The 8 seconds are over. */
    start: (page: Page) => page.evaluate(() => { for (const fn of (window as unknown as { held: (() => void)[] }).held.splice(0)) fn(); }),
  };
}
const AT_ONCE = [1000, 'a run that starts asks the AI at once'] as const;

journey('two tabs share the schedule, the spending and the off switch of automatic research (#452)', async () => {
  const research = { on: true, every: '24h', dailyCap: 0.5, last: null, spent: {} };
  const { page, context, problems } = await app({ kv: { ...RETURNING, settings: { keyMode: 'device', apiKey: 'sk-ant-test-0000' }, research }, hash: '#a' });
  const asked = await claudeFindsNothing(context);
  const today = await page.evaluate(() => new Date().toISOString().slice(0, 10));
  const other = await context.newPage(); // writes what another tab would, and tells nobody
  await other.goto(fx.base + '/about.html');
  const held = await heldStart(context);
  /** Opens the app again, until it has read its settings. */
  const readAgain = async () => { await page.reload(); await held.due(page); };

  // The day's money is spent elsewhere after this tab has read its copy.
  await readAgain();
  await mergeKv(other, 'research', { spent: { [today]: 0.6 } });
  await held.start(page);
  await lull(...AT_ONCE);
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
  await held.start(page);
  await lull(...AT_ONCE);
  assert.equal(asked.length, 0, 'off is off in both tabs');
  assert.equal((await readKv(other, 'research')).on, false, 'and it does not switch itself on again');

  // Two tabs, one run a day.
  await mergeKv(other, 'research', { on: true });
  const tabs = [page, await context.newPage()];
  for (const t of tabs) { await t.goto(fx.base + '/?again=1#a'); await held.due(t); }
  await Promise.all(tabs.map(held.start));
  await until(async () => (await readKv(other, 'research')).last, 'a run', 20_000);
  await until(() => asked.length >= 2, 'both providers asked');
  await lull(...AT_ONCE);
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
  const held = await heldStart(context);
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
  await held.due(page);
  usd = 1; // another device of the owner's
  await held.start(page);
  await lull(...AT_ONCE);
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

journey('research shows what a run may cost before it, asks at the daily limit, and counts what it found and cost after it (#548)', async () => {
  const { page, context, problems } = await app({ kv: { ...RETURNING, settings: { keyMode: 'device', apiKey: 'sk-ant-test-0000' }, research: { on: false, dailyCap: 0.01, spent: {} } } });
  const asked: any[] = [];
  await context.route('https://api.anthropic.com/**', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
    asked.push(route.request().postDataJSON());
    return asked.length === 1 ? route.fulfill(claudeSays({ jobs: [found('Support Lead', 1), found('Office Manager', 2, { workplace: 'onsite', worldwide: false })] }, { input_tokens: 150_000, output_tokens: 2_000 })) : route.fulfill({ status: 400, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'The server could not be reached' } }) });
  });
  await page.locator('button.area', { hasText: 'Opportunities' }).click();
  await page.locator('.research-open').click();
  const d = page.getByRole('dialog', { name: 'More job boards' }), section = (name: string) => d.locator('section').filter({ has: page.getByRole('heading', { name, exact: true }) }).last();
  await d.getByText('● within the limit').waitFor();
  await section('Recent runs').getByText('No runs in the last 14 days.').waitFor();
  assert.match(await section('What each provider adds').innerText(), /Himalayas\s+No runs yet/);

  // Before: what would run, for how much, and what is sent where.
  await d.getByRole('button', { name: 'Preview cost' }).click();
  const before = d.getByRole('region', { name: 'Cost preview' });
  const says = await before.innerText();
  assert.match(says, /Himalayas\s+remote worldwide\s+6\s+\$[\d.]+–\$[\d.]+ \*[\s\S]*Jobicy\s+remote worldwide\s+6\s/);
  assert.match(says, /Today’s allowance left: \$0\.01\. The high end is over what is left/);
  assert.match(says, /No history yet with this model[\s\S]*your searches, no country \(none set in your ✦ profile\)[\s\S]*sent to api\.anthropic\.com only[\s\S]*Automatic runs are off\./);
  await before.getByRole('button', { name: 'Close preview' }).click();
  await before.waitFor({ state: 'detached' });
  assert.equal(asked.length, 0, 'nothing was sent for it');

  // It may cost more than the day's limit: it asks, and no is no.
  await d.getByRole('button', { name: 'Run all now' }).click();
  const limit = d.getByRole('alertdialog', { name: 'Over the daily limit' });
  await limit.getByText(/could pass your daily limit of \$0\.01\. This run is estimated at .* with \$0\.01 of today’s \$0\.01 left\./).waitFor();
  await limit.getByRole('button', { name: 'Don’t run' }).click();
  await d.getByText('Not run.').waitFor();
  assert.equal(asked.length, 0);
  await d.getByRole('button', { name: 'Run all now' }).click();
  await limit.getByRole('button', { name: 'Run anyway, this once' }).click();
  await d.getByText(/^Found 2, kept 1, 1 new to you · \$0\.02\. Left out: 1 onsite\. Jobicy: API error 400/).waitFor(); // both are done
  await d.getByText('● limit reached').waitFor();
  await d.getByText('$0.02 of $0.01 today · $0.00 left.').waitFor();
  assert.equal(asked.length, 2, 'one request for each');
  await section('Recent runs').getByText('ok · 2 found').waitFor();
  const runs = await section('Recent runs').innerText();
  assert.match(runs, /Himalayas\s+ok · 2 found\s+150,000\s+2,000\s+0\s+\$0\.02\s+1 · 1/);
  assert.match(runs, /Jobicy\s+failed\s/);
  const adds = await section('What each provider adds').innerText();
  assert.match(adds, /Himalayas\s+1\s+0% of 1\s[\s\S]*1 of 1\s+0% · 0% · 0%\s+\$0\.02\s+too little history/, 'the office job is not eligible');
  assert.match(adds, /Jobicy\s+1\s+100% of 1\s+–\s+0 of 0\s/);
  assert.match(adds, /These counts are kept in this browser only\./);
  // “This once” was once.
  await d.getByRole('button', { name: 'Run all now' }).click();
  await limit.getByText(/Daily limit|limit of \$0\.01/).first().waitFor();
  assert.equal(asked.length, 2, 'the next one asks again');
  clean(problems, { errors: [/400/] });
});
