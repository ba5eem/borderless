// Baby mode: numbers instead of a mouse, and a voice.

import assert from 'node:assert/strict';
import path from 'node:path';
import { RETURNING } from '../harness.ts';
import { NOW } from '../fixture.ts';
import { fx, app, clean, shots, journey, until, more, pick, aside, watchBtn, accessible, kvOf, usable, GENERAL, speaker, atRest, lull } from '../journey.ts';
import type { Locator, Page } from '../harness.ts';

interface Shift extends PerformanceEntry { sources: { node: Node | null; previousRect: DOMRectReadOnly; currentRect: DOMRectReadOnly }[] }
type Said = { resultIndex: number; results: ({ transcript: string }[] & { isFinal?: boolean })[] };
interface Ear { onresult: ((e: Said) => void) | null; onspeechstart: (() => void) | null; onspeechend: (() => void) | null }
/** What the stand-ins for the browser's speech recognition leave on the page, and where the box moved. */
declare global {
  interface Window {
    SpeechRecognition?: unknown; SpeechRecognitionPhrase?: unknown;
    /** The one that listens now. */ ear?: Ear;
    started?: { local: boolean };
    /** Each start: on this computer, how many guesses it may give, and the hints it got. */ starts?: { local: boolean; most: number; said: string[] }[];
    moved?: number[][];
  }
}
/** Stands in for Chrome's speech recognition, which is given hints on what may be said; `refuse`: it says that it takes none. */
const fakeSpeech = (page: Page, refuse: boolean) => page.evaluate((no) => {
  window.starts = [];
  window.SpeechRecognitionPhrase = class { phrase; boost; constructor(phrase: string, boost: number) { this.phrase = phrase; this.boost = boost; } };
  window.SpeechRecognition = class implements Ear {
    static available = async () => 'available';
    get processLocally() { return this.local; } set processLocally(v) { this.local = v; }
    local = false; phrases: { phrase: string }[] = []; maxAlternatives = 1;
    onresult: Ear['onresult'] = null; onspeechstart: Ear['onspeechstart'] = null; onspeechend: Ear['onspeechend'] = null;
    onerror: ((e: { error: string }) => void) | null = null; onend: (() => void) | null = null;
    start() {
      window.ear = this;
      window.starts!.push({ local: this.local, most: this.maxAlternatives, said: this.phrases.map((p) => p.phrase) });
      if (no && this.phrases.length) setTimeout(() => this.onerror!({ error: 'phrases-not-supported' }));
    }
    abort() { setTimeout(() => this.onend?.()); }
  };
}, refuse);
/** Something was said; what it may have been, the likeliest first. */
const hear = (page: Page, guesses: string[]) => page.evaluate((list) => { window.ear!.onresult!({ resultIndex: 0, results: [Object.assign(list.map((transcript) => ({ transcript })), { isFinal: true })] }); }, guesses);

journey('a question before something goes: over the popup it is about, Escape is a no, and Baby mode can answer it (#541)', async () => {
  const search = (id: string, name: string) => ({ id, name, filters: { fCat: 'swe' }, layout: null, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' });
  const { page, problems } = await app({ height: 1000, kv: { ...RETURNING, savedSearches: { s1: search('s1', 'Engineers'), s2: search('s2', 'Support') } } });
  await page.locator('button.rn').first().waitFor();
  await page.getByRole('button', { name: /Searches/ }).first().click();
  const d = page.getByRole('dialog', { name: 'Saved searches' }), del = d.getByRole('button', { name: 'Delete search Engineers' });
  const q = page.getByRole('alertdialog', { name: 'Delete the saved search “Engineers”?' }), focused = (l: Locator) => l.evaluate((el) => el === document.activeElement);
  await del.click();
  await q.getByText('The filters in use stay as they are.').waitFor();
  assert.ok(await focused(q.getByRole('button', { name: 'Cancel' })), 'the focus is on what changes nothing');
  await accessible(page, 'A question');
  if (shots) await page.screenshot({ path: path.join(shots, 'question.png') });
  await page.keyboard.press('Escape');
  await q.waitFor({ state: 'detached' });
  assert.ok(await d.isVisible(), 'the popup under it stays');
  await until(() => focused(del), 'the focus back on Delete');
  // A name, asked for the same way.
  await d.locator('li', { hasText: 'Support' }).getByRole('button', { name: 'Rename' }).click();
  const name = page.getByRole('dialog', { name: 'Name of this search' }).getByRole('textbox', { name: 'Name of this search' });
  assert.equal(await name.inputValue(), 'Support');
  await name.fill('Support roles');
  await name.press('Enter');
  await d.getByRole('button', { name: 'Support roles', exact: true }).waitFor();
  // By voice: the question is said, and yes or no answers it.
  await page.keyboard.press('Alt+Shift+V');
  const told = page.locator('.hf-say'), speak = speaker(page), ask = async () => { await speak('delete search engineers'); await told.getByText(/^Press “Delete search Engineers”/).waitFor(); await speak('yes'); await told.getByText('Delete the saved search “Engineers”? Say yes or no.').waitFor(); };
  await page.getByRole('textbox', { name: 'Say or type a command' }).waitFor();
  await ask();
  await speak('no');
  await q.waitFor({ state: 'detached' });
  assert.ok(await del.isVisible());
  await ask();
  await speak('yes');
  await del.waitFor({ state: 'detached' });
  await until(async () => Object.keys(await kvOf(page, 'savedSearches')).join() === 's2', 'only the other one is kept');
  clean(problems);
});

/** The number drawn for a control or a job, by its name. */
const numberFor = (page: Page, name: string) => page.locator('.hf-marks b').evaluateAll((els) => els.map((e) => [e.dataset.name!, e.textContent!] as const)).then((all) => (all.find(([x]) => x === name) ?? all.find(([x]) => x.startsWith(name)))?.[1]);
/** Numbers that lie on a text or on something to press, in the phone's shadow root too. */
const covered = (page: Page) => page.evaluate(() => {
  const marks = [...document.querySelectorAll<HTMLElement>('.hf-marks b')].map((b) => ({ n: `${b.textContent} (${b.dataset.name})`, r: b.getBoundingClientRect() })), bad: string[] = [];
  const top = (x: number, y: number) => { let e = document.elementFromPoint(x, y); while (e?.shadowRoot?.elementFromPoint(x, y) && e.shadowRoot.elementFromPoint(x, y) !== e) e = e.shadowRoot.elementFromPoint(x, y); return e; };
  for (const { n, r } of marks) for (const fx of [0.1, 0.5, 0.9]) for (const fy of [0.1, 0.5, 0.9]) {
    const x = r.left + r.width * fx, y = r.top + r.height * fy, e = top(x, y);
    // A company's row can be one button: its number then lies in that button's own gutter.
    if (e?.closest('a, button, input, select, textarea, summary') && !(n.startsWith('C') && e.closest('.rn, .rk, .card, .mxr'))) bad.push(`${n} on ${e.textContent!.trim().slice(0, 30)}`);
    for (const t of e?.childNodes ?? []) if (t.nodeType === 3 && t.textContent!.trim()) { const g = document.createRange(); g.selectNodeContents(t); if ([...g.getClientRects()].some((c) => x > c.left && x < c.right && y > c.top && y < c.bottom)) bad.push(`${n} on “${t.textContent!.trim().slice(0, 30)}”`); }
  }
  return [...new Set(bad)];
});

journey('baby mode: one number for each job, its buttons when you choose it, and the rest when you ask (#500)', async () => {
  const { page, context, problems } = await app({ width: 1920, height: 1100, kv: RETURNING });
  await pick(page, 'Northwind');
  const jobs = aside(page).locator('.job'), told = page.locator('.hf-say'), marks = page.locator('.hf-marks b'), speak = speaker(page);
  await jobs.first().waitFor();
  await more(page).click();
  await page.getByRole('button', { name: '🍼 Baby mode' }).click();
  // Only the jobs, from one, beside them.
  const title = async (i: number) => (await jobs.nth(i).locator('.jt a').innerText()).trim();
  const [one, two] = [await title(0), await title(1)];
  await until(async () => (await numberFor(page, one)) === '1' && (await numberFor(page, two)) === '2', 'a number for each job');
  const others = page.locator('.hf-marks b:not(.hf-job):not(.hf-co)');
  assert.equal(await others.count(), 0, 'nothing else has one but the companies');
  assert.ok(await page.locator('.hf-co').count() > 3, 'the companies keep theirs beside the jobs');
  assert.deepEqual(await covered(page), []);
  // What to do and with which one, in one go. The numbers stay although the list is drawn again.
  await speak('Save job 2.');
  await jobs.nth(1).getByRole('button', { name: '★ Saved' }).waitFor();
  await told.getByText('Job 2: Pressed “☆ Save”.').waitFor();
  await page.locator('.hf-heard', { hasText: '“Save job 2.”' }).waitFor();
  await page.locator('.hf-pick').waitFor();
  await until(async () => (await numberFor(page, two)) === '2', 'the same number');
  await speak('save job two');
  await told.getByText('Job 2 is saved already.').waitFor();
  await speak('save job 40');
  await told.getByText('There is no job 40 on the screen.').waitFor();
  // Chosen: its own buttons from one, and no others.
  await speak('two');
  await told.getByText(/^Job 2, /).waitFor();
  await until(async () => (await numberFor(page, 'Mark applied')) && (await numberFor(page, one)) === 'J1' && (await numberFor(page, two)) === 'J2', 'its buttons, and the jobs keep their numbers');
  assert.equal(await numberFor(page, 'Difficulty'), '1', 'from one');
  assert.ok(await page.locator('.hf-co').count() > 3, 'and the companies');
  assert.equal(await page.locator('.hf-pick').count(), 1);
  assert.deepEqual(await covered(page), []);
  const prep = await numberFor(page, '⏱ Prep');
  await speak(`${await numberFor(page, '★ Saved')}`);
  await jobs.nth(1).getByRole('button', { name: '☆ Save' }).waitFor();
  await until(async () => (await numberFor(page, '☆ Save')) && (await numberFor(page, '⏱ Prep')) === prep, 'its buttons keep their numbers');
  await speak('mark applied');
  await jobs.nth(1).getByRole('button', { name: 'Applied ✓' }).waitFor();
  await speak('go back');
  await told.getByText('Back to the jobs.').waitFor();
  await until(async () => (await numberFor(page, one)) === '1' && !(await page.locator('.hf-pick').count()), 'the jobs again');
  await aside(page).getByRole('heading', { name: 'Northwind Remote' }).waitFor(); // and the page did not go back
  // Everything else, when asked for; then hidden and shown.
  await speak('show actions');
  await until(async () => (await marks.count()) > 25, 'everything');
  assert.equal(await numberFor(page, one), '1', 'the jobs keep theirs');
  assert.deepEqual(await covered(page), []);
  if (shots) await page.screenshot({ path: path.join(shots, 'hands-actions.png') });
  await accessible(page, 'Baby mode with actions');
  await speak('hide actions');
  await until(async () => (await marks.count()) > 0 && !(await others.count()), 'only the jobs and companies');
  assert.equal(await page.locator('[data-hf-room]').count(), 0, 'the page is as it was');
  await speak('hide numbers');
  await until(async () => (await marks.count()) === 0, 'hidden');
  await speak('hide numbers');
  assert.equal(await marks.count(), 0, 'and not flipped');
  await speak('show numbers');
  await until(async () => (await marks.count()) > 0, 'shown');
  await speak('show available commands');
  await page.locator('.hf-list').getByText(/save job three/).waitFor();
  await speak('close');
  // Opens here, however it is said; the employer's page only when asked for.
  for (const said of ['check requirements for job 1', 'Okay, can you open up the first job for me?', 'open one']) {
    await speak(said);
    await page.locator('dialog.posting').waitFor();
    await speak('close');
    await until(async () => !(await page.locator('dialog.posting').isVisible()), 'closed');
  }
  const [tab] = await Promise.all([context.waitForEvent('page'), speak('open employer page for job 1')]);
  await tab.close();
  // Another company, by its number beside the jobs.
  const other = (await numberFor(page, 'Globex Anywhere'))!;
  assert.match(other, /^C\d+$/);
  await speak(`open company ${other.slice(1)}`);
  await aside(page).getByRole('heading', { name: 'Globex Anywhere' }).waitFor();
  await speak('open company 90');
  await told.getByText('There is no company 90 on the screen.').waitFor();
  await page.keyboard.insertText('baby mode off'); // the box goes with it
  await until(async () => (await page.locator('.hf, html[data-hands]').count()) === 0, 'off');
  clean(problems, { outside: [/^https:\/\/jobs\.example\/northwind\//] }); // the employer's page, which was asked for
});

journey('baby mode: companies keep their numbers, and it starts by keys or with the app', async () => {
  const { page, problems } = await app({ width: 1920, height: 1100, kv: RETURNING });
  const box = page.getByRole('textbox', { name: 'Say or type a command' }), speak = speaker(page);
  await page.locator('button.rn').first().waitFor();
  await page.keyboard.press('Alt+Shift+V');
  await box.waitFor();
  const co = await until(() => numberFor(page, 'Globex Anywhere'), 'a number on the company');
  assert.deepEqual(await covered(page), []);
  if (shots) await page.screenshot({ path: path.join(shots, 'baby-companies.png') });
  await speak(`can you open up company ${co.slice(1)}`);
  await aside(page).getByRole('heading', { name: 'Globex Anywhere' }).waitFor();
  await until(async () => (await page.locator('.hf-job').count()) > 0, 'its jobs have numbers');
  assert.equal(await numberFor(page, 'Globex Anywhere'), co, 'and the company kept its own');
  await page.keyboard.press('Alt+Shift+V'); // also from inside the box
  await until(async () => (await box.count()) === 0, 'off');
  await more(page).click();
  await page.getByRole('button', { name: '⚙ Preferences' }).click();
  await page.getByRole('checkbox', { name: /Start in 🍼 Baby mode/ }).check();
  await page.reload();
  await box.waitFor();
  clean(problems);
});

journey('baby mode: numbers on everything, by number and by name, in dialogs too, and nothing risky without a yes (#447)', async () => {
  const { page, problems } = await app({ height: 1100, kv: RETURNING });
  await page.locator('button.rn').first().waitFor();
  await more(page).click();
  await page.getByRole('button', { name: '🍼 Baby mode' }).click();
  const box = page.getByRole('textbox', { name: 'Say or type a command' }), told = page.locator('.hf-say'), speak = speaker(page);
  await box.waitFor();
  await speak('Open Globex Anywhere.');
  await aside(page).getByRole('heading', { name: 'Globex Anywhere' }).waitFor();
  await aside(page).locator('.job').first().waitFor();
  // By number: the one drawn beside the Watch button.
  await speak('show actions');
  await speak(`number ${await until(() => numberFor(page, '★ Watch'), 'a number on Watch')}`);
  await until(async () => (await watchBtn(page).innerText()) === '★ Watching', 'watching');
  // Several with one name: says how to tell them apart, and “two” is job 2.
  await speak('read');
  await told.getByText(/^\d+ jobs have “read”: say “read job \d+”/).waitFor();
  await speak('read two');
  const posting = page.locator('dialog.posting');
  await posting.waitFor();
  // The box came along into the dialog, which makes the rest of the page dead.
  await box.waitFor();
  await speak('close');
  await until(async () => !(await posting.isVisible()), 'closed');
  // A choice from a list.
  await speak('by open roles');
  await page.locator('.hf-list li').first().waitFor();
  await speak('two');
  await told.getByText(/^Sort rows: /).waitFor();
  // Into a field, then out of it.
  await speak('search companies');
  await told.getByText(/^Writing in/).waitFor();
  await speak('Northwind');
  await page.getByText(/^Showing 1 of/).or(page.getByText(/^Showing 1 compan/)).first().waitFor();
  // In one line too, a second phrase goes after the first; and what is there can be changed (#526).
  const search = page.locator('header .search'), says = (text: string) => until(async () => (await search.inputValue()) === text, `“${text}” in the field`);
  await speak('Remote');
  await says('Northwind Remote');
  await speak('replace it with Globex');
  await says('Globex');
  await speak('clear');
  await says('');
  await speak('undo');
  await says('Globex');
  await speak('clear');
  await speak('Northwind');
  await says('Northwind');
  await speak('done');
  // What takes something away waits for a yes.
  await speak('clear all');
  await told.getByText(/Say yes or no/).waitFor();
  await speak('no');
  await told.getByText('Not pressed.').waitFor();
  await accessible(page, 'Baby mode');
  await page.keyboard.insertText('stop'); // the box goes with it
  await until(async () => (await page.locator('.hf').count()) === 0, 'off');
  clean(problems);
});

journey('baby mode in a dialog: the box survives a redraw, the numbers stay outside, and a field you chose by hand keeps the keys (#542)', async () => {
  const { page, problems } = await app({ width: 1400, height: 900, kv: RETURNING });
  await aside(page).locator('.job').first().waitFor();
  await page.evaluate(() => { const moved: number[][] = window.moved = []; new PerformanceObserver((l) => { for (const e of l.getEntries() as Shift[]) for (const x of e.sources) if (x.node instanceof Element && x.node.closest('.hf')) moved.push([x.previousRect.y, x.currentRect.y]); }).observe({ type: 'layout-shift' }); });
  await page.keyboard.press('Alt+Shift+V');
  const box = page.getByRole('textbox', { name: 'Say or type a command' }), speak = speaker(page);
  await box.waitFor();
  await until(async () => (await page.locator('.hf-marks b').count()) > 3, 'numbers');
  await atRest(page);
  assert.deepEqual(await page.evaluate(() => window.moved), [], 'the box does not jump once it is there');
  await more(page).click();
  await speak('preferences');
  await page.locator('.hf-say').getByText(/Pressed/).waitFor();
  const d = page.getByRole('dialog', { name: 'Your preferences' }), lives = page.locator('#pr-lives');
  await d.waitFor();
  const boxed = () => box.evaluate((el) => el === document.activeElement);
  await until(boxed, 'a dialog that opened by voice leaves the keys with the box');
  await until(async () => (await page.locator('.hf-marks b').count()) > 5, 'its numbers');
  assert.deepEqual(await page.locator('.hf-marks').evaluate((m) => [m.parentElement === document.body, m.matches(':popover-open')]), [true, true], 'the numbers are not in the dialog');
  // Nothing outside an open dialog can be used, so the box is in it; but it covers nothing of it.
  const over = () => page.evaluate(() => { const [a, b] = ['dialog[open]', '.hf-bar'].map((q) => document.querySelector(q)!.getBoundingClientRect()); return Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)); });
  await until(async () => (await over()) === 0, 'the dialog ends above the box');
  assert.equal(await box.evaluate((el) => { const r = el.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el; }), true, 'the box can be pressed and written in');
  assert.deepEqual(await covered(page), []);
  // The dialog draws itself again in the middle of a phrase.
  await page.keyboard.type('scr');
  await d.evaluate((el) => el.replaceChildren(...[...el.childNodes].filter((n) => !(n as Element).classList?.contains('hf'))));
  await until(boxed, 'the box is back, with the keys');
  assert.equal(await box.inputValue(), 'scr');
  await box.fill('');
  // By hand in a field: neither coming back to the window nor a redraw takes the keys.
  await lives.click();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await d.evaluate((el) => el.append(...[...el.childNodes].filter((n) => (n as Element).classList?.contains('hf'))));
  await lull(400, 'the numbers are drawn again 0.2 seconds after a change, which is when the box could take the keys');
  await page.keyboard.type('Spain');
  assert.equal(await lives.inputValue(), 'Spain');
  // And by voice again: nothing else to press first.
  await speak('close');
  await until(async () => !(await d.isVisible()), 'closed');
  await until(boxed, 'the box on the page');
  await until(async () => (await page.locator('.hf-marks b').count()) > 3, 'the numbers of the page');
  // While charts are explained its own buttons still work, and are not explained (#545).
  await page.locator('.helpmode-btn').first().click();
  await page.getByText('Tap or click any chart to see how it is worked out.').waitFor();
  const ask = page.locator('.helpmode-btn').first();
  assert.equal(await ask.getAttribute('aria-pressed'), 'true');
  // The first one is Listen. Stands in for the browser's own, without which this Chromium ends the page.
  await page.evaluate(() => { window.SpeechRecognition = class { static available = async () => 'unavailable'; get processLocally() { return true; } }; });
  await page.locator('.hf-bar button:visible').first().click();
  await page.locator('.hf-say').getByText(/cannot turn speech into text on your computer/).waitFor();
  assert.equal(await page.locator('dialog[open]').count(), 0, 'no explanation in its place');
  await page.locator('.hf-bar').getByRole('button', { name: 'Turn off' }).click();
  await until(async () => (await page.locator('.hf').count()) === 0, 'off');
  assert.equal(await page.locator('dialog[open]').count(), 0);
  await ask.click();
  assert.equal(await ask.getAttribute('aria-pressed'), 'false', 'nothing is in the way of turning it off');
  clean(problems);
});

journey('baby mode in Quick apply: an answer dictated in several phrases is written whole (#470)', async () => {
  const { page, problems } = await app({ kv: { ...RETURNING, documents: { d1: GENERAL } } });
  await pick(page, 'Northwind Remote');
  await more(page).click();
  await page.getByRole('button', { name: '🍼 Baby mode' }).click();
  await aside(page).locator('.job').first().getByRole('button', { name: '⚡ Quick apply' }).click();
  const why = page.getByRole('dialog', { name: 'Quick apply' }).locator('.qa-field', { hasText: 'Why do you want to work at this company?' }).locator('.inp');
  await why.scrollIntoViewIfNeeded();
  const box = page.getByRole('textbox', { name: 'Say or type a command' }), told = page.locator('.hf-say');
  await box.waitFor();
  const speak = async (text: string) => { await box.evaluate((el) => el.focus()); await page.keyboard.insertText(text); await until(async () => (await box.inputValue()) === '', `“${text}” taken`); };
  const number = () => numberFor(page, 'Why do you want to work at this company?');
  await speak(`number ${await until(number, 'a number on the question')}`);
  await told.getByText(/^Writing in “Why do you want/).waitFor();
  assert.deepEqual(await covered(page), [], 'the numbers lie beside the questions');
  const kept = (text: string) => until(async () => Object.values((await kvOf(page, 'quickApply')).prepared as Record<string, { answers: Record<string, { value: unknown }> }>)[0].answers.question_2?.value === text, `“${text}” kept`);
  await speak('I have built APIs for eight years.');
  await kept('I have built APIs for eight years.');
  await speak('I like remote teams.');
  await kept('I have built APIs for eight years. I like remote teams.');
  assert.equal(await why.inputValue(), 'I have built APIs for eight years. I like remote teams.');
  await speak('done');
  await told.getByText(/^Done\./).waitFor();
  clean(problems);
});

journey('baby mode listens only where speech becomes text on this computer (#447)', async () => {
  const { page, problems } = await app({ kv: RETURNING });
  const fake = (can: string) => page.evaluate((answer) => {
    window.SpeechRecognition = class { static available = async () => answer; static install = async () => false; get processLocally() { return this.local; } set processLocally(v) { this.local = v; } local = false; start() { window.started = { local: this.local }; window.ear = this; } abort() {} onresult = null; onspeechstart = null; onspeechend = null; };
  }, can);
  await fake('unavailable');
  const open = async () => { await more(page).click(); await page.getByRole('button', { name: '🍼 Baby mode' }).click(); };
  await open();
  await page.getByRole('button', { name: 'Listen', exact: true }).click();
  await page.locator('.hf-say').getByText(/cannot turn speech into text on your computer/).waitFor();
  assert.equal(await page.evaluate(() => window.started), undefined, 'it does not fall back to sending sound away');
  await page.getByRole('button', { name: 'Turn off' }).click();
  await fake('available');
  await open();
  await page.getByRole('button', { name: 'Listen', exact: true }).click();
  await page.getByRole('button', { name: '● Listening' }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.started), { local: true });
  await hear(page, [' opportunities']);
  await page.locator('button.area[aria-current="page"]', { hasText: 'Opportunities' }).waitFor();
  clean(problems);
});

journey('baby mode tells the browser what may be said, and tries its other guesses', async () => {
  const { page, context, problems } = await app({ width: 1920, height: 1100, kv: RETURNING });
  await pick(page, 'Northwind');
  await aside(page).locator('.job').first().waitFor();
  // The first one takes no hints, which it says when it is started.
  await fakeSpeech(page, true);
  const starts = () => page.evaluate(() => window.starts!);
  const guess = (...all: string[]) => hear(page, all);
  const listen = page.getByRole('button', { name: 'Listen', exact: true }), heard = page.locator('.hf-heard');
  const toggle = () => page.keyboard.press('Alt+Shift+V');
  await toggle();
  await listen.click();
  await until(async () => (await starts()).length === 2, 'started again without hints');
  assert.deepEqual((await starts()).map((x) => x.said.length > 0), [true, false]);
  assert.ok((await starts()).every((x) => x.local), 'always on this computer');
  // Guesses work without hints too: the first that can be done here.
  await guess('open job tube', 'open job ninety', 'open job two');
  await page.locator('dialog.posting').waitFor();
  await until(async () => (await heard.textContent()) === '“open job two” · first heard as “open job tube”', 'both are shown');
  await guess('clothes', 'close');
  await until(async () => !(await page.locator('dialog.posting').isVisible()), 'closed');
  // What takes something away still asks, whichever guess it was.
  await guess('search companies');
  await guess('Northwind', 'close'); // in a field the first guess is written
  await until(async () => (await page.locator('header .search').inputValue()) === 'Northwind', 'written');
  await guess('done');
  await page.getByRole('button', { name: /clear all/i }).first().waitFor(); // drawn a moment after the last letter (#529), sooner than anybody speaks again
  await guess('clear hall', 'clear all');
  await page.locator('.hf-say').getByText(/Say yes or no/).waitFor();
  await guess('chess', 'yes');
  await page.locator('.hf-say').getByText(/Say yes or no again/).waitFor();
  await guess('know', 'no');
  await page.locator('.hf-say').getByText('Not pressed.').waitFor();
  await page.locator('header .search').fill('');
  await until(async () => (await page.locator('button.rn').count()) > 3, 'every company again');
  // One that takes hints gets what is on the screen, and again when that is something else. A page opened anew asks it again.
  await page.reload();
  await pick(page, 'Northwind');
  await fakeSpeech(page, false);
  await toggle();
  await listen.click();
  await until(async () => (await starts()).length > 0, 'started');
  const first = (await starts())[0];
  assert.equal(first.most, 5);
  for (const p of ['open job two', 'open company two', 'globex anywhere', 'quick apply']) assert.ok(first.said.includes(p), p);
  const before = (await starts()).length;
  await page.evaluate(() => window.ear!.onspeechstart!());
  await context.clock.setFixedTime(new Date(Date.parse(NOW) + 60_000)); // the hints were given a while ago
  await guess('opportunities');
  await page.locator('button.area[aria-current="page"]', { hasText: 'Opportunities' }).waitFor();
  await lull(1500, 'new hints are given 0.6 seconds after the page has changed');
  assert.equal((await starts()).length, before, 'not while you talk');
  await page.evaluate(() => window.ear!.onspeechend!());
  await until(async () => (await starts()).length > before && !(await starts()).at(-1)!.said.includes('open company two'), 'told what is there now');
  clean(problems);
});

journey('phone: a company opened by voice has numbers above the box, and “down” scrolls it, not the list behind (#542)', async () => {
  const { page, problems } = await app({ width: 390, height: 844, kv: RETURNING });
  await page.getByRole('button', { name: 'Settings and profile' }).click();
  await page.getByRole('button', { name: '🍼 Baby mode: use it with your voice' }).click();
  const box = page.getByRole('textbox', { name: 'Say or type a command' });
  await until(async () => (await page.locator('.hf-marks .hf-co').count()) > 5, 'the numbers');
  const command = async (text: string) => { await box.fill(text); await box.press('Enter'); };
  await command((await numberFor(page, 'Northwind Remote'))!.slice(1));
  const at = page.getByRole('dialog', { name: 'Company profile' }), jobs = page.locator('.hf-marks .hf-job'), said = page.locator('.hf-say');
  await at.locator('[data-job]').first().waitFor();
  const top = () => at.evaluate((e) => e.scrollTop), behind = () => page.evaluate(() => scrollY);
  const list = await behind(), barTop = (await page.locator('.hf-bar').boundingBox())!.y;
  // The first job starts under the box. It cannot be seen, so it does not keep what can be seen from having a number.
  assert.ok((await at.locator('[data-job]').first().boundingBox())!.y > barTop - 16, 'the jobs start under the box');
  await until(async () => (await page.locator('.hf-marks b').count()) > 3, 'numbers for what is above the box');
  assert.equal(await jobs.count(), 0);
  // All at once: the numbers are drawn again whenever the page changes.
  const lowest = await page.evaluate(() => Math.max(...[...document.querySelectorAll('.hf-marks b')].map((b) => b.getBoundingClientRect().top)));
  assert.ok(lowest < barTop, `no number under the box: one at ${lowest}`);
  await command('down');
  await until(async () => (await top()) > 300, 'the company scrolled');
  assert.equal(await behind(), list, 'the list behind stayed');
  await until(async () => (await jobs.count()) > 1, 'the numbers of the jobs');
  assert.equal(await jobs.count(), await page.locator('.hf-marks b').count(), 'only the jobs');
  // At the very end the last of it stands above the box, not under it.
  await until(async () => { await command('bottom'); return (await said.textContent()) === 'This is the bottom already.'; }, 'the end');
  const last = await at.evaluate((e) => Math.max(...[...e.querySelectorAll('*')].filter((x) => x.checkVisibility()).map((x) => x.getBoundingClientRect().bottom)));
  assert.ok(last <= (await page.locator('.hf-bar').boundingBox())!.y, `the page ends at ${last}`);
  await command('top');
  await until(async () => (await top()) === 0, 'the top again');
  await command('up');
  await until(async () => (await said.textContent()) === 'This is the top already.', 'it says that nothing moved');
  clean(problems);
});
journey('phone: roles first and the rest folded, and Baby mode works there (#439, #447)', async () => {
  const { page, problems } = await app({ width: 390, height: 844, hash: '#northwind', kv: RETURNING });
  const at = page.getByRole('dialog', { name: 'Company profile' });
  await at.getByRole('heading', { name: '54 of 162 open roles' }).waitFor();
  await until(async () => ((await at.locator('[data-sec="roles"]').boundingBox())?.y ?? Infinity) < 560, 'the roles on the first screen');
  assert.equal(await at.getByText('Technology', { exact: true }).isVisible(), false);
  if (shots) await page.screenshot({ path: path.join(shots, 'phone-company.png') });
  await usable(page, problems, 'phone company');
  await page.goBack().catch(() => {});
  await page.goto(`${fx.base}/`);
  await page.getByRole('button', { name: 'Settings and profile' }).click();
  await page.getByRole('button', { name: '🍼 Baby mode: use it with your voice' }).click();
  const box = page.getByRole('textbox', { name: 'Say or type a command' });
  await box.waitFor();
  await until(async () => (await page.locator('.hf-marks .hf-co').count()) > 5, 'the numbers');
  assert.equal(await page.locator('.hf-marks b:not(.hf-co)').count(), 0, 'only the companies');
  assert.deepEqual(await covered(page), []);
  // No jobs here, so the number alone is enough.
  await box.fill((await numberFor(page, 'Northwind Remote'))!.slice(1));
  await box.press('Enter');
  await at.getByRole('heading', { name: 'Northwind Remote' }).waitFor();
  const n = () => page.locator('.hf-marks b').count(), jobs = () => page.locator('.hf-marks .hf-job').count();
  // Where there are jobs, one number each; the rest when asked. They start under the box of Baby mode, so they are scrolled up first.
  await at.locator('[data-job]').first().evaluate((e) => e.scrollIntoView({ block: 'start' }));
  await until(async () => (await jobs()) > 1 && (await n()) === (await jobs()), 'its own numbers');
  await box.fill('show actions');
  await box.press('Enter');
  await until(async () => (await n()) > (await jobs()), 'everything');
  assert.deepEqual(await covered(page), []);
  if (shots) { await atRest(page); await page.screenshot({ path: path.join(shots, 'phone-hands.png') }); }
  clean(problems);
});
