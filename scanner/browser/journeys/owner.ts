// The owner: reports and new issues with pictures (GitHub is a stand-in), Admin, and pages that are not out of
// date.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { openApp, loadPlaywright, RETURNING } from '../harness.ts';
import { fx, app, signedIn, clean, shots, journey, until, more, pick, aside, atRest, accessible } from '../journey.ts';
import type { Box, Locator } from '../harness.ts';

// Chrome writes this when a page that has switched the camera off asks to share its tab. Sharing works all the same.
const NO_CAMERA = { errors: [/camera is not allowed in this document/] };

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

journey('Admin shows how the MCP server does, and says when it is degraded (#597)', async () => {
  const { page, context, problems } = await app({ kv: RETURNING, cookie: await fx.ownerCookie() });
  await signedIn(page);
  let mcp: object | null = null;
  await context.route('**/api/admin/overview', async (route) => { const r = await route.fetch(), d = await r.json(); return route.fulfill({ response: r, json: mcp ? { ...d, mcp } : d }); });
  const open = async () => { await more(page).click(); await page.getByRole('button', { name: 'Admin', exact: true }).click(); return page.getByRole('dialog', { name: 'Owner' }); };
  let d = await open();
  await d.getByText('No calls.').first().waitFor();
  await d.getByRole('button', { name: 'Close' }).first().click();
  const tool = { tool: 'search_open_roles', calls: 1200, outcomes: { ok: 1180, failed: 20 }, medianMs: 1400, p95Ms: 10_000, over: true, meanBytes: 15_000 };
  mcp = { day: [tool, { tool: 'door', calls: 3, outcomes: { limited: 3 }, medianMs: null, p95Ms: null, over: false, meanBytes: null }], month: [tool], degraded: ['more than 1% of the calls failed'] };
  d = await open();
  await d.getByRole('heading', { name: 'MCP server · degraded' }).waitFor();
  await d.getByText('In each of the last three hours with 20 calls or more, more than 1% of the calls failed.').waitFor();
  await d.getByText('search_open_roles 1,200 calls · half within about 1,400 ms, 95% within more than 10,000 ms · 15 KB each · 20 failed').first().waitFor();
  await d.getByText('Turned away before a tool 3 calls · 3 over the limit of their address').waitFor();
  clean(problems);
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
  await d.locator('.osay', { hasText: /High confidence needs/ }).waitFor();
  assert.equal(await d.getByLabel('Quote').first().inputValue(), 'work from anywhere');
  // The end of the work shows, with the form still there.
  running = false;
  await d.getByText('Scanning everything').waitFor({ state: 'detached' });
  assert.equal(await d.getByLabel('Quote').first().inputValue(), 'work from anywhere');
  assert.equal(await d.locator('#a-name').inputValue(), 'New co');
  clean(problems, { errors: [/status of 400/] });
});

journey('a picture for an issue leaves out what is folded away', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await page.locator('button.rn').first().waitFor();
  const [folded, empty] = await page.evaluate(async () => {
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

journey('a picture for an issue shows the page, and what is yours as bars (#578)', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await page.locator('button.rn').first().waitFor();
  const { said, empty, full } = await page.evaluate(async () => {
    const { redraw } = await import('/redraw.js');
    const d = document.createElement('div');
    d.style.cssText = 'position:fixed;left:20px;top:150px;width:600px;z-index:9999;background:#fff;color:#000';
    d.innerHTML = `<h3>A heading of the page</h3><p>Write to jordan@mail.example or +1 (415) 555-2671, by 2027-01-02.</p>
      <label>Citizenship <input value="Ruritania"></label><input placeholder="A skill or tool"><textarea>I know someone there</textarea>
      <div class="apps"><h4>Waiting</h4><span>Umbrella Health</span><button>Follow up</button><select><option>Soylent resume.pdf</option></select></div>
      <div class="ct-m me">In hospital last year</div><article class="paper"><h2>Jordan Sample</h2></article>
      <svg class="apps" width="200" height="20"><text y="15">Vandelay</text></svg>`;
    document.body.append(d);
    // Every word put on the canvas, and every picture handed to it.
    const said: string[] = [], was = CanvasRenderingContext2D.prototype.fillText, src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')!;
    CanvasRenderingContext2D.prototype.fillText = function (t, ...at) { said.push(t); return was.call(this, t, ...at); };
    Object.defineProperty(HTMLImageElement.prototype, 'src', { ...src, set(v: string) { said.push(decodeURIComponent(v)); src.set!.call(this, v); } });
    const rect = { x: 20, y: 150, w: 600, h: 300 }, full = await redraw(rect);
    CanvasRenderingContext2D.prototype.fillText = was; Object.defineProperty(HTMLImageElement.prototype, 'src', src);
    d.querySelector('textarea')!.value = ''; d.querySelector('input')!.value = '';
    const empty = await redraw(rect);
    d.remove();
    return { said: said.join(' '), full, empty };
  });
  for (const mine of ['jordan@', '555-2671', 'Ruritania', 'someone', 'Umbrella', 'Soylent', 'hospital', 'Jordan', 'Vandelay']) assert.ok(!said.split(/[\s>]+/).some((w) => w.includes(mine)), `${mine} is in the picture`);
  for (const page of ['A heading of the page', 'Citizenship', 'A skill or tool', 'Waiting', 'Follow up', 'by 2027-01-02.']) assert.ok(said.includes(page), `${page} is not in the picture: ${said}`);
  assert.notEqual(full, empty, 'a filled field can be told from an empty one');
  if (shots) { fs.mkdirSync(shots, { recursive: true }); fs.writeFileSync(path.join(shots, 'pick-private.webp'), Buffer.from(full.split(',')[1], 'base64')); }
  clean(problems);
});

// Everything of the person's holds "Zq" here. What a picture would write, and what is written down about a pick, must not.
for (const width of [1400, 390]) journey(`nothing of yours is readable in a picture or a pick, in the lists, popups and questions of the app: ${width} px wide (#578)`, async () => {
  const phone = width < 800, at = '2026-12-10T09:00:00Z', job = (key: string, more = {}) => ({ key, title: `Zqtitle ${key}`, companyName: `Zqemployer ${key}`, url: `https://elsewhere.example/${key}`, savedAt: at, prepMs: 0, events: [], ...more });
  const { page, context, problems } = await app({ width, height: 900, hash: '#northwind', cookie: await fx.ownerCookie(), kv: { ...RETURNING, mine: { notes: { northwind: 'Zqnote: my cousin works there' } },
    documents: { d1: { id: 'd1', name: 'Zqfile CV', kind: 'resume', type: 'text/plain', size: 0, text: 'Zqname Sample\nSkills\nNode.js', textFrom: 'typed', addedAt: at, updatedAt: at } },
    savedSearches: { s1: { id: 's1', name: 'Zqsearch', filters: { q: 'Zqwords' }, updatedAt: at } },
    tracker: { jobs: { x1: job('x1'), x2: job('x2', { appliedAt: at, source: 'you', note: 'Zqremark', events: [{ type: 'submitted', at }] }) }, opens: [], browse: {} } } });
  const look = async (where: string, shown: RegExp) => {
    await atRest(page);
    const { leaks, words } = await page.evaluate(async () => {
      const { redraw } = await import('/redraw.js'), { describe } = await import('/picker.js'), leaks: string[] = [], words: string[] = [];
      const was = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function (t, ...to) { words.push(t); return was.call(this, t, ...to); };
      try { await redraw({ x: 0, y: 0, w: innerWidth, h: innerHeight }); } finally { CanvasRenderingContext2D.prototype.fillText = was; }
      const walk = (root: Document | ShadowRoot) => { for (const el of root.querySelectorAll('*')) { if (el.shadowRoot) walk(el.shadowRoot); if (el.getBoundingClientRect().width) { const facts = JSON.stringify(describe(el)); if (/zq/i.test(facts)) leaks.push(facts); } } };
      walk(document);
      return { leaks: [...leaks, ...words.filter((w) => /zq/i.test(w))], words: words.join(' ') };
    });
    assert.deepEqual(leaks.slice(0, 5), [], where); assert.match(words, shown, `${where}: what it is about shows`);
  };
  const note = page.locator('[data-sec="note"]');
  await note.locator('.fold-key').getByText('Zqnote').waitFor(); await atRest(page); await note.scrollIntoViewIfNeeded();
  await look('the note of a company, folded', /note/i);
  await page.goto(`${fx.base}/`);
  const box = page.getByRole('searchbox', { name: 'Search companies' });
  await box.fill('Zqsought'); await page.locator('.fnote').getByText('Zqsought').first().waitFor();
  await look('what you searched for', /0 of \d+/); await box.fill('');
  await page.getByRole('button', { name: 'Applications' }).first().click();
  await page.getByText('Zqtitle').first().waitFor(); await look('Applications', /Applications|Saved/);
  await page.getByRole('button', { name: /Résumés/ }).first().click();
  const files = page.getByRole('dialog', { name: 'Résumés and cover letters' }); await files.getByText('Zqfile').first().waitFor();
  await look('your files', /Remove/);
  await files.getByRole('button', { name: 'Remove Zqfile CV' }).click(); await page.locator('.ask-dlg').getByText('Zqfile').waitFor();
  await look('the question before a file goes', /Cancel/);
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  if (!phone) {
    await signedIn(page); await page.keyboard.press('Escape');
    await context.route('**/api/admin/companies', (r) => r.fulfill({ status: 201, json: { id: 'zqnew', checking: true } }));
    await more(page).click(); await page.getByRole('button', { name: 'Admin', exact: true }).click(); await page.locator('#a-name').fill('Zqcompany'); await page.locator('#a-site').fill('https://zqcompany.example');
    await page.getByRole('button', { name: 'Add and find its job board' }).click(); await page.locator('.osay, .olive').getByText('Zqcompany').first().waitFor();
    await look('Admin, a company just typed', /Owner admin/i); await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /Searches/ }).first().click(); await page.getByRole('dialog', { name: 'Saved searches' }).getByText('Zqsearch').first().waitFor();
    await look('saved searches', /Your searches/i);
    await page.getByRole('button', { name: 'Zqsearch', exact: true }).click(); await page.locator('.fchip').getByText('Zqwords').waitFor(); await page.keyboard.press('Escape');
    await look('a saved search in use', /Clear all/);
  }
  clean(problems, { errors: [/status of 401/] });
});

journey('Admin: a button says at once that it works and then what came of it, where you pressed it (#570)', async () => {
  const { page, context, problems } = await app({ kv: RETURNING, cookie: await fx.ownerCookie() });
  await signedIn(page);
  const boards = Array.from({ length: 30 }, (_, i) => ({ platform: 'lever', token: `t${i}`, last_status: 'error', consecutive_errors: 99 - i, consecutive_empty: 0, error: 'HTTP 404', companies: [i === 20 ? 'globex' : i === 21 ? 'northwind' : 'initrode'] }));
  // The server's side is played here: how far the check is, and how long an answer takes.
  const at = '2026-12-16T10:00:00Z';
  let checks: Record<string, object> = {}, attention = boards, asked = 0, answer!: () => void, held = new Promise<void>((ok) => { answer = ok; });
  await context.route('**/api/admin/overview', async (route) => { const r = await route.fetch(); return route.fulfill({ response: r, json: { ...await r.json(), attention, checks } }); });
  await context.route('**/api/admin/companies/*/recheck', async (route) => {
    asked++;
    if (route.request().url().includes('northwind')) return route.fulfill({ status: 409, json: { error: 'Already checking this company' } });
    await held;
    checks = { globex: { state: 'checking', at } };
    return route.fulfill({ status: 202, json: { id: 'globex', checking: true } });
  });
  await more(page).click();
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  const d = page.getByRole('dialog', { name: 'Owner' }), row = d.locator('.arow', { hasText: 'lever/t20 ' }), button = row.getByRole('button', { name: 'Re-check board' });
  await button.waitFor();
  await button.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await atRest(page);
  const y = async () => Math.round((await button.boundingBox())!.y), was = await y();
  assert.ok(await d.evaluate((el) => el.scrollTop) > 300, 'far down a long dialog');
  await button.click();
  await row.getByText('Asking for a re-check of Globex Anywhere…').waitFor();
  assert.equal(await button.getAttribute('aria-disabled'), 'true');
  await button.evaluate((el: HTMLElement) => el.click());
  assert.equal(asked, 1, 'pressed once');
  answer();
  await row.getByText('Looking for Globex Anywhere’s job board on its site…').waitFor();
  assert.ok(await button.evaluate((el) => el === document.activeElement), 'the keyboard is where it was');
  checks = { globex: { state: 'scanning', at, boards: [{ platform: 'ashby', token: 'globex' }] } };
  await row.getByText('Found ashby/globex. Reading its roles…').waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'admin-recheck.png') });
  // Done, and the board is no longer on the list: its row stays to say so.
  checks = { globex: { state: 'done', at, boards: [{ platform: 'ashby', token: 'globex' }], scan: { state: 'read', seen: 12, errors: 0 } } };
  attention = boards.filter((b) => b.token !== 't20');
  await row.getByText('Found ashby/globex. 12 roles read.').waitFor();
  await row.getByText('no longer needs attention').waitFor();
  assert.ok(Math.abs(await y() - was) <= 2, `nothing jumped: ${was} to ${await y()}`);
  assert.equal(await button.getAttribute('aria-disabled'), null);
  // Refused: the reason is beside the button too.
  const other = d.locator('.arow', { hasText: 'lever/t21 ' });
  await other.getByRole('button', { name: 'Re-check board' }).click();
  await other.getByText('Already checking this company').waitFor();
  // No answer at all.
  held = Promise.resolve();
  await context.route('**/api/admin/companies/initrode/recheck', (route) => route.abort('failed'));
  const third = d.locator('.arow', { hasText: 'lever/t22 ' });
  await third.getByRole('button', { name: 'Re-check board' }).click();
  await third.getByText(/^The server did not answer/).waitFor();
  clean(problems, { errors: [/status of 409/, /ERR_FAILED/] });
});

journey('Admin: adding a company says so by the button, slow or refused, and keeps what was typed (#570)', async () => {
  const { page, context, problems } = await app({ kv: RETURNING, cookie: await fx.ownerCookie() });
  await signedIn(page);
  let checks: Record<string, object> = {}, answer!: () => void, sent = 0;
  const held = new Promise<void>((ok) => { answer = ok; });
  await context.route('**/api/admin/overview', async (route) => { const r = await route.fetch(); return route.fulfill({ response: r, json: { ...await r.json(), checks } }); });
  await context.route('**/api/admin/companies', async (route) => {
    if (!sent++) return route.fulfill({ status: 409, json: { error: 'A company with the id "growe" already exists' } });
    await held;
    checks = { growe: { state: 'checking', at: '2026-12-16T10:00:00Z' } };
    return route.fulfill({ status: 201, json: { id: 'growe', checking: true } });
  });
  await more(page).click();
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  const d = page.getByRole('dialog', { name: 'Owner' }), form = d.locator('form', { has: page.locator('#a-name') }), go = form.getByRole('button', { name: 'Add and find its job board' });
  await d.locator('#a-name').fill('Growe');
  await d.locator('#a-site').fill('https://growe.example');
  await go.click();
  await form.getByText(/already exists/).waitFor();
  assert.equal(await d.locator('#a-name').inputValue(), 'Growe');
  await go.click();
  await form.getByText('Adding Growe…').waitFor();
  await go.evaluate((el: HTMLElement) => el.click());
  answer();
  await form.getByText('Added Growe. Looking for Growe’s job board on its site…').waitFor();
  assert.equal(sent, 2);
  assert.equal(await d.locator('#a-name').inputValue(), '', 'ready for the next one');
  checks = { growe: { state: 'done', at: '2026-12-16T10:00:00Z', boards: [], page: null, why: 'page https://growe.example: HTTP 403' } };
  await form.getByText('Added Growe. No job board or careers page found: page https://growe.example: HTTP 403.').waitFor();
  if (shots) await page.screenshot({ path: path.join(shots, 'admin-add.png') });
  clean(problems, { errors: [/status of 409/] });
  await accessible(page, 'Admin with an answer');
});

journey('Admin: what came of a button whose row is gone is said at the top, which stays in view (#570)', async () => {
  const { page, problems } = await app({ kv: RETURNING, cookie: await fx.ownerCookie() });
  await signedIn(page);
  await more(page).click();
  await page.getByRole('button', { name: 'Admin', exact: true }).click();
  const d = page.getByRole('dialog', { name: 'Owner' });
  await d.locator('summary', { hasText: 'Worldwide evidence' }).first().click();
  await d.getByRole('button', { name: 'Defer', exact: true }).first().click();
  await page.getByRole('dialog').last().getByRole('button', { name: 'Defer', exact: true }).click();
  const top = d.locator('.olive');
  await top.filter({ hasText: /^Deferred .+ for 14 days\.$/ }).waitFor();
  await until(async () => !(await top.getAttribute('class'))!.includes('vh'), 'seen, not only heard');
  if (shots) await page.screenshot({ path: path.join(shots, 'admin-top.png') });
  clean(problems);
});
