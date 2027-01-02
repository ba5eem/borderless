// Everything that asks an AI outside résumés and Chat: articles, ideas, questions, another service. The AI is a
// stand-in.

import assert from 'node:assert/strict';
import path from 'node:path';
import { RETURNING } from '../harness.ts';
import { fx, app, signedIn, clean, shots, journey, until, pick, aside, settings, cors, claudeSays } from '../journey.ts';
import type { Locator, Page } from '../harness.ts';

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
    const { summaryControl } = await import('/summary.js');
    let has = true;
    const el = summaryControl({ url: `https://news.example.test/${n}`, title: 'News', company: 'Acme' }, { getKey: () => (has ? key : '') })!;
    document.body.append(el);
    const btn = el.querySelector('button')!;
    btn.click(); has = false;
    while (btn.disabled) await new Promise((r) => setTimeout(r, 20));
    const text = el.querySelector('.asum')!.textContent;
    btn.click(); btn.click(); // closed and opened again, without a key
    return [text, el.querySelector('.asum')!.textContent];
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
    let refuse = false, lose = false, asked = 0;
    await context.route('https://api.anthropic.com/**', async (route) => {
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
      if (lose) { if (route.request().method() === 'POST') asked++; return route.abort('connectionreset'); }
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      const { model } = route.request().postDataJSON();
      const said = { summary: 'An office opened.', points: [], fetched: true, ideas: [{ title: 'Read their handbook', text: 'It is public.' }] };
      return route.fulfill({ status: 200, headers, contentType: 'application/json', body: JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model, stop_reason: refuse ? 'refusal' : 'end_turn', usage: { input_tokens: 50_000, output_tokens: 0 }, content: [{ type: 'text', text: JSON.stringify(said) }] }) });
    });
    await page.reload(); // the first employer is read at the start, before these routes were there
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
    // The connection goes while it is asked (#598): said so, not asked again by itself, and noted beside the month's cost.
    lose = true;
    await until(async () => ideas.isEnabled(), 'ready for another try');
    await ideas.click();
    await at.getByText(/Could not reach Claude, or the connection was lost.*may charge for it/).waitFor();
    assert.ok(asked <= 1, `asked ${asked} times`);
    await reaches(0.205, 'an unknown cost is not added up');
    await until(() => page.evaluate(async () => Object.values<number>((await (await import('/store.js')).get('kv', 'lost')) ?? {})[0] === 1), 'one request without an answer');
    if (!size.width) { await settings(page); await page.locator('.spend').getByText('+ 1 without an answer').waitFor(); }
    clean(problems, { errors: [/ERR_CONNECTION_RESET/] });
  }
});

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
  const kept = await page.evaluate(async () => JSON.stringify(await (await import('/store.js')).get('kv', 'llm')));
  assert.ok(!kept.includes('sk-openai-test-9876'), 'the key is sealed');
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
