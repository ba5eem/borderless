// For everyone: the keyboard, themes, contrast, the automatic accessibility checks, popups and notices.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { RETURNING } from '../harness.ts';
import { fx, browser, app, clean, journey, until, more, pick, aside, watchBtn, settings, preferences, accessible, rowsIn, drawn, atRest } from '../journey.ts';
import type { Locator, Page } from '../harness.ts';

journey('keyboard: search, pick a company and use dialogs without a mouse', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await page.locator('button.rn').first().waitFor();
  const focused = () => page.evaluate(() => { const e = document.activeElement!; return `${e.tagName.toLowerCase()}${e.className ? '.' + e.className.split(' ')[0] : ''}:${(e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 40)}`; });
  await page.locator('header .search').focus();
  await page.keyboard.type('globex');
  await until(async () => (await page.locator('button.rn').count()) === 1, 'one company left');
  // Tab moves on through the page to the company's row; Enter opens it.
  for (let i = 0; i < 40 && !(await focused()).startsWith('button.rn:Globex'); i++) await page.keyboard.press('Tab');
  assert.match(await focused(), /^button\.rn:Globex/);
  await page.keyboard.press('Enter');
  await aside(page).getByText(/^35 (?:of \d+ )?open roles$/).waitFor();

  // A dialog opened from the keyboard takes focus and gives it back on Escape.
  await page.locator('.newjobs-btn').focus();
  await page.keyboard.press('Enter');
  const d = page.getByRole('dialog', { name: 'New jobs' });
  await d.waitFor();
  assert.equal(await d.evaluate((el) => el.contains(document.activeElement)), true, 'focus is in the dialog');
  await page.keyboard.press('Escape');
  await d.waitFor({ state: 'hidden' });
  // Checked by the element, not its text: the button's label changes as New jobs re-counts, and
  // on a slow runner focus was once read mid-close (CI run 49967581735) before it landed back.
  await until(() => page.evaluate(() => document.activeElement?.classList.contains('newjobs-btn')), 'focus back on New jobs', 3000);
  clean(problems);
});

journey('keyboard: what you press keeps the focus when the page is drawn again (#473)', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  await page.locator('button.rn').first().waitFor();
  const on = () => page.evaluate(() => { const e = document.activeElement!; return e === document.body ? 'the page' : (e.getAttribute('aria-label') || e.textContent || '').trim(); });
  const press = async (l: Locator, want: RegExp) => { await l.focus(); await page.keyboard.press('Enter'); await drawn(page); await until(async () => want.test(await on()), `the keyboard on ${want}`); };
  // The header and the list's own controls.
  await press(page.locator('header .segs button', { hasText: 'Sourced' }), /^Sourced/);
  await page.locator('header .segs button').first().click();
  await pick(page, 'Globex Anywhere');
  // The company panel: a button whose words change, and one that is gone after the last press.
  await press(watchBtn(page), /Watching/);
  const row = aside(page).locator('.job').nth(1);
  await press(row.getByRole('button', { name: '☆ Save' }), /^★ Saved/);
  assert.equal(await row.evaluate((el) => el.contains(document.activeElement)), true, 'in the same row');
  await press(row.getByRole('button', { name: 'Mark applied' }), /^Applied/);

  // A note being written is not taken from under you by a refresh.
  const note = aside(page).locator('#note');
  if (!(await note.isVisible())) await aside(page).locator('[data-sec=note] summary').click();
  await note.focus();
  await page.keyboard.type('Ask about the tema');
  await note.evaluate((el) => { (el as HTMLTextAreaElement & { mark?: number }).mark = 1; });
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft');
  await page.locator('header .segs button').first().evaluate((b) => { (b as HTMLButtonElement).click(); });
  await page.keyboard.type('X');
  assert.equal(await note.inputValue(), 'Ask about the tXema');
  assert.equal(await note.evaluate((el) => (el as HTMLTextAreaElement & { mark?: number }).mark), 1, 'the same field, so undo still works');

  // A dialog opened from More gives the focus back to More, which is what is left of the menu.
  await more(page).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: '⚙ Preferences', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('dialog', { name: 'Your preferences' }).waitFor();
  await page.keyboard.press('Escape');
  await until(async () => /^More/.test(await on()), 'focus back on More');
  clean(problems);
});

journey('phone: sheets and profiles hold the keyboard, and give it back (#474, #494)', async () => {
  const { page, problems } = await app({ width: 390, height: 844, kv: RETURNING });
  const row = page.locator('.mxr[data-co]').first();
  await row.waitFor();
  const on = () => page.evaluate(() => { let a = document.activeElement; while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
    return { text: (a?.getAttribute('aria-label') || a?.textContent || '').trim(), sheet: !!a?.closest('.sheet'), prof: !!a?.closest('.prof'), panel: !!a?.closest('.fpanel'), co: a?.getAttribute('data-co') ?? null, body: a === document.body }; });
  // The folded filters are not there for the keyboard.
  for (let i = 0; i < 30; i++) { await page.keyboard.press('Tab'); assert.equal((await on()).panel, false, 'never in the folded filters'); }

  const gear = page.getByRole('button', { name: /^(Settings and profile|Profile and title filters)$/ }).first();
  await gear.focus();
  await page.keyboard.press('Enter');
  await page.locator('.sheet.open').waitFor();
  assert.equal((await on()).sheet, true, 'the sheet has the focus');
  for (let i = 0; i < 60; i++) { await page.keyboard.press('Tab'); const at = await on(); assert.ok(at.sheet || at.body, `stays in the sheet, not on ${at.text}`); }
  await page.keyboard.press('Escape');
  await page.locator('.sheet.open').waitFor({ state: 'detached' });
  await until(async () => /^(Settings|Profile) and/.test((await on()).text), 'focus back on the gear');

  const id = await row.getAttribute('data-co');
  await row.focus();
  await page.keyboard.press('Enter');
  const prof = page.getByRole('dialog', { name: 'Company profile' });
  await prof.waitFor();
  assert.equal((await on()).prof, true, 'the profile has the focus');
  for (let i = 0; i < 40; i++) { await page.keyboard.press('Tab'); assert.equal((await on()).co, null, 'not in the list behind it'); }
  const watch = prof.getByRole('button', { name: /^Watch(ing)?$/ });
  await watch.focus();
  await page.keyboard.press('Enter');
  await prof.getByRole('button', { name: 'Watching', exact: true }).waitFor();
  assert.match((await on()).text, /Watching/);
  // The list behind it has the star already (#494).
  assert.equal(await page.locator(`.mxr[data-co="${id}"] .st`).count(), 1);
  await page.keyboard.press('Escape');
  await until(async () => (await on()).co === id, 'focus back on its row');
  clean(problems);
  // Last, as the check itself sets styles the page's rules refuse.
  await gear.click();
  await accessible(page, 'the phone settings');
});

journey('a popup: the name of a section stays right under the header, however tall that is (#557)', async () => {
  for (const width of [1400, 390]) {
    const { page, problems } = await app({ width, height: 844, kv: RETURNING });
    await page.locator('[data-co]').first().waitFor();
    if (width === 1400) await preferences(page);
    else { await page.getByRole('button', { name: /^(Settings and profile|Profile and title filters)$/ }).first().click(); await page.getByRole('button', { name: /^All preferences/ }).click(); }
    await page.getByRole('dialog', { name: 'Your preferences' }).waitFor();
    for (const long of [false, true]) {
      const gap = await page.evaluate(async (long) => {
        const el = document.querySelector('dialog.prefs')!, head = el.querySelector<HTMLElement>('.shead')!, h3 = el.querySelectorAll<HTMLElement>('section > h3.h')[1];
        if (long) head.querySelector('h2')!.textContent = 'Your preferences '.repeat(12);
        el.scrollTop = 0; el.scrollTop = h3.parentElement!.offsetTop + 60;
        // The popup learns of the scrolling a few frames later when the computer is busy, so this waits until it has.
        const off = () => Math.abs(Math.round(h3.getBoundingClientRect().top - head.getBoundingClientRect().bottom));
        for (const end = performance.now() + 3000; performance.now() < end;) { await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); if (!off()) break; }
        return off();
      }, long);
      assert.equal(gap, 0, `${width} px wide${long ? ', a title of several lines' : ''}`);
    }
    clean(problems);
  }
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

journey('accessibility: the main views and the plain pages pass the automatic checks', async () => {
  const { page } = await app({ kv: RETURNING });
  await page.locator('button.rn').first().waitFor();
  await accessible(page, 'the matrix');
  await page.locator('button.rn').first().click();
  await aside(page).getByRole('heading', { name: / open roles?$/ }).waitFor();
  await accessible(page, 'a company');
  const splitter = page.getByRole('separator', { name: 'Resize the company panel' });
  const width = Number(await splitter.getAttribute('aria-valuenow'));
  await splitter.focus();
  await page.keyboard.press('ArrowLeft');
  assert.ok(Number(await splitter.getAttribute('aria-valuenow')) > width, 'the splitter says how far it is');
  for (const p of ['about', 'features', 'quality', 'security', 'privacy', 'terms', 'visualize', 'typescript', 'wiring', 'backend', 'ai-infrastructure']) {
    await page.goto(`${fx.base}/${p}`);
    await accessible(page, p);
  }
  const phone = (await app({ width: 390, height: 844, kv: RETURNING })).page;
  await phone.locator('[data-co]').first().waitFor();
  await accessible(phone, 'the phone matrix');
});

journey('AI infrastructure: a link to a part opens it, on a phone too, and it reads without JavaScript (#593)', async () => {
  const anchors = (JSON.parse(fs.readFileSync(new URL('../../../web/ai-infrastructure/sections.json', import.meta.url), 'utf8')) as { anchor: string }[]).map((s) => s.anchor);
  for (const size of [{}, { width: 390, height: 844 }]) {
    const { page } = await app(size);
    await page.goto(`${fx.base}/ai-infrastructure`);
    for (const a of anchors) {
      assert.equal(await page.locator(`#${a} details`).getAttribute('open'), null, `${a} starts closed`);
      await page.locator(`.jump a[href="#${a}"]`).click();
      await page.locator(`#${a} details[open]`).waitFor();
    }
    await accessible(page, `every part open, ${size.width ?? 'desktop'}`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing is wider than the page');
    // Straight to one of the three parts, as from a link somebody sent.
    await page.goto(`${fx.base}/about`);
    await page.goto(`${fx.base}/ai-infrastructure#evals-evidence`);
    await page.locator('#evals details[open]').waitFor();
    await until(() => page.evaluate(() => { const y = document.getElementById('evals-evidence')!.getBoundingClientRect().top; return y > -5 && y < innerHeight; }), 'scrolled to the part');
  }
  const plain = await (await browser.newContext({ javaScriptEnabled: false })).newPage();
  await plain.goto(`${fx.base}/ai-infrastructure`);
  await plain.locator('#evals summary').click();
  assert.ok(await plain.locator('#evals-technical').isVisible());
  await plain.context().close();
});

journey('the dot by a name: filled is sourced, hollow is unproven, orange is regional, in every theme (#472)', async () => {
  const { page } = await app({ kv: RETURNING });
  await page.locator('button.rn').first().waitFor();
  const { page: phone } = await app({ width: 390, height: 844, kv: RETURNING });
  await phone.locator('.mxr').first().waitFor();
  for (const theme of ['', 'departures', 'blueprint', 'dusk', 'terminal', 'paper', 'glacier']) for (const [where, p] of [['desktop', page], ['phone', phone]] as const) {
    const fills = await p.evaluate(([theme, where]) => {
      if (theme) document.documentElement.dataset.theme = theme; else delete document.documentElement.dataset.theme;
      const list = where === 'desktop' ? document.querySelector('table.mx tbody')! : [...document.querySelectorAll('*')].map((e) => e.shadowRoot?.querySelector('.mxr')).find(Boolean)!.parentElement!;
      const out: Record<string, string> = {};
      for (const s of ['s-ok', 's-req', 's-reg']) for (const k of ['k-high', 'k-medium', 'k-low', 'k-unverified']) {
        const row = document.createElement('div'); row.className = `${s} ${k}`;
        const dot = document.createElement('span'); dot.className = 'cg'; row.append(dot); list.append(row);
        out[`${s} ${k}`] = getComputedStyle(dot).backgroundColor; row.remove();
      }
      const hue = document.createElement('i'); hue.style.color = 'var(--orange)'; list.append(hue); out.orange = getComputedStyle(hue).color; hue.remove();
      return out;
    }, [theme, where]);
    const clear = 'rgba(0, 0, 0, 0)', at = `${where} ${theme || 'night'}`;
    for (const k of ['k-high', 'k-medium', 'k-low', 'k-unverified']) {
      assert.ok(![clear, fills.orange].includes(fills[`s-ok ${k}`]), `sourced is filled: ${k}, ${at}`);
      assert.equal(fills[`s-req ${k}`], clear, `unproven is hollow: ${k}, ${at}`);
      assert.equal(fills[`s-reg ${k}`], fills.orange, `regional is orange: ${k}, ${at}`);
    }
  }
});

journey('phone: a chosen theme colours the whole page, the company and the settings too, and stays readable (#528)', async () => {
  const { page, problems } = await app({ width: 390, height: 844, kv: RETURNING });
  for (const theme of ['paper', 'glacier', 'departures']) {
    await page.evaluate((t) => localStorage.setItem('borderless.theme', t), theme);
    await page.goto(fx.base + '/');
    await page.reload();
    await page.locator('.mxr').first().waitFor();
    const look = await page.evaluate(() => {
      const host = document.querySelector('.mb-host')!, one = (s: string) => getComputedStyle(host.shadowRoot!.querySelector(s)!);
      const probe = document.createElement('i'); document.body.append(probe);
      const token = (k: string) => { probe.style.color = `var(--${k})`; return getComputedStyle(probe).color; };
      const out = { host: getComputedStyle(host).backgroundColor, body: getComputedStyle(document.body).backgroundColor, sheet: one('.sheet').backgroundColor, panel: token('panel'), scheme: one('.sheet').colorScheme, page: getComputedStyle(document.documentElement).colorScheme };
      probe.remove();
      return out;
    });
    assert.equal(look.host, look.body, `${theme}: the phone layout has the page's background`);
    assert.equal(look.sheet, look.panel, `${theme}: the sheet too`);
    assert.equal(look.scheme, look.page, `${theme}: and its fields are light or dark with it`);
    // The text of the list on what is really behind it, through the shadow root: 1.09 to 1 in Paper once.
    const ratio = await page.evaluate(() => {
      const row = document.querySelector('.mb-host')!.shadowRoot!.querySelector('.mxr')!, nums = (c: string) => c.match(/[\d.]+/g)!.map(Number);
      let el: Element | null = row, back = 'rgba(0, 0, 0, 0)';
      while (el && nums(back)[3] === 0) { back = getComputedStyle(el).backgroundColor; el = el.parentElement ?? (el.getRootNode() as ShadowRoot).host ?? null; }
      const light = (c: string) => { const [r, g, b] = nums(c).map((v) => { const x = v / 255; return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
      const [a, b] = [light(getComputedStyle(row).color), light(back)].sort((x, y) => y - x);
      return (a + .05) / (b + .05);
    });
    assert.ok(ratio > 7, `${theme}: the list has a contrast of ${ratio.toFixed(2)} to 1`);
    clean(problems);
    await accessible(page, `the phone list in ${theme}`);
    for (const area of ['opportunities', 'career', 'intelligence']) { await page.locator(`.tabbar [data-area="${area}"]`).click(); await accessible(page, `${area} on a phone in ${theme}`); }
    await page.goto(fx.base + '/#northwind');
    await page.locator('.prof.open h1').waitFor();
    await accessible(page, `a company on a phone in ${theme}`);
    problems.errors.length = 0; // axe itself tries an inline style here, which the page refuses
  }
});

journey('notices: two at once are both in sight with their Undo, and those at the bottom cover neither each other nor Chat (#540)', async () => {
  const boxes = (page: Page, sel: string) => page.locator(sel).evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; }).filter((r) => r.bottom > r.top));
  const apart = (all: { top: number; bottom: number; left: number; right: number }[], what: string) => { for (const [i, a] of all.entries()) for (const b of all.slice(i + 1)) assert.ok(a.bottom <= b.top + .5 || b.bottom <= a.top + .5 || a.right <= b.left + .5 || b.right <= a.left + .5, `${what}: ${JSON.stringify([a, b])}`); };
  for (const size of [{ width: 1400, height: 900 }, { width: 390, height: 844 }]) {
    const phone = size.width < 820;
    const { page, context, problems } = await app({ ...size, kv: { ...RETURNING, settings: { keyMode: 'device', apiKey: 'sk-ant-test-0000' } } });
    const open = async (name: string) => { if (phone) { await page.locator('button.mxr', { hasText: name }).click(); await page.locator('.prof.open').getByRole('heading', { name }).first().waitFor(); } else await pick(page, name); };
    const hide = () => (phone ? page.locator('.prof.open') : aside(page)).getByRole('button', { name: 'Hide', exact: true }).click();
    for (const name of ['Northwind Remote', 'Globex Anywhere']) { await open(name); await hide(); if (phone) await page.locator('.prof.open .back').click(); }
    const toasts = page.locator('.toast', { hasText: 'is hidden in this browser' });
    await until(async () => (await toasts.count()) === 2, 'both notices');
    await atRest(page); // they slide in
    apart(await boxes(page, '.toast'), 'the notices');
    // Each Undo does its own, the one that came first as well.
    for (const name of ['Northwind Remote', 'Globex Anywhere']) { await toasts.filter({ hasText: name }).getByRole('button', { name: 'Undo' }).click(); await page.locator(phone ? 'button.mxr' : 'button.rn', { hasText: name }).waitFor(); }
    // A new version is there: the bar, ✦ Ask and the tab bar each have their own place, and in Chat it lies under what you write.
    await page.locator('.build-bar').waitFor({ state: 'attached' });
    let builds = 0;
    await context.route('**/api/build', (x) => x.fulfill({ json: { build: `the-next-one-${++builds}` } }));
    await context.route('**/js/gone-*.js', (x) => x.fulfill({ status: 404, body: '' }));
    await until(async () => { await page.evaluate(() => { const s = document.createElement('link'); s.rel = 'modulepreload'; s.href = `/js/gone-${Math.floor(Math.random() * 1e9)}.js`; document.head.append(s); }); return page.locator('.build-bar').isVisible(); }, 'the bar for a new version');
    apart(await boxes(page, '.build-bar, .ask-float, .tabbar, .appfoot'), 'at the bottom');
    await page.locator('.chat-btn, .chatb').first().click();
    await rowsIn(page).first().waitFor();
    await until(async () => page.evaluate(() => document.querySelector('.ct')!.getBoundingClientRect().bottom <= document.querySelector('.build-bar')!.getBoundingClientRect().top), 'Chat ends above the bar');
    assert.ok(await page.locator('.build-bar button').isVisible(), 'and the bar can still be pressed');
    problems.errors.length = 0; // the missing file, which is how a new version is noticed here
  }
});

journey('accessibility: AI settings and the Paper theme (#495)', async () => {
  const { page } = await app({ kv: RETURNING });
  await page.locator('button.rn').first().waitFor();
  const d = await settings(page);
  await d.getByRole('combobox', { name: 'How your key is kept' }).waitFor();
  await accessible(page, 'AI settings');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'paper'; });
  await accessible(page, 'AI settings on Paper');
  await page.keyboard.press('Escape');
  await accessible(page, 'the matrix on Paper');
});
