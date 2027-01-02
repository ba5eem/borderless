// What every file of journeys (journeys/) has in common: its own fixture and browser, started before the first journey
// and gone after the last (so files can run at the same time), and the steps and made-up people several of them use.
//
// Nothing leaves the machine: requests to anywhere but this server are refused and fail the journey unless it expects
// them (Apply opening a posting, the GitHub draft link).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { startFixture, openApp, loadPlaywright } from './harness.ts';
import type { AppOptions, Browser, Context, Fixture, Fulfill, Page, Problems } from './harness.ts';

const url = process.env.DATABASE_URL;
// In CI (REQUIRE_DB=1) a missing database fails the run instead of skipping the journeys.
if (!url && process.env.REQUIRE_DB === '1') throw new Error('REQUIRE_DB=1 but DATABASE_URL is not set');
const skip = url ? false : 'DATABASE_URL not set';
export let fx: Fixture, browser: Browser;
/** Closed after the journey, each with a picture when it failed. */
export const contexts: Context[] = [];

before(async () => {
  if (skip) return;
  fx = await startFixture(url);
  browser = await loadPlaywright().chromium.launch();
});
after(async () => {
  if (skip) return;
  await browser?.close();
  await fx?.close();
});

/** A fresh profile; closed after the journey. */
export async function app(opts: AppOptions = {}) {
  const a = await openApp(browser, fx.base, opts);
  a.context.setDefaultTimeout(10_000);
  contexts.push(a.context);
  return a;
}

/** The page knows the owner is signed in: the issue shortcuts do nothing before that. */
export const signedIn = (page: Page) => until(async () => (await page.locator('.owner-btn').textContent()) === 'Admin', 'signed in');

/** No page errors, no console errors and no request outside this server, except those listed. */
export function clean(problems: Problems, { errors = [], outside = [] }: { errors?: RegExp[]; outside?: RegExp[] } = {}) {
  const errs = problems.errors.filter((e) => !errors.some((re) => re.test(e)));
  const out = problems.outside.filter((u) => !outside.some((re) => re.test(u)));
  assert.deepEqual(errs, [], 'page or console errors');
  assert.deepEqual(out, [], 'requests outside this server');
}
// A failed journey leaves a screenshot of each of its pages in JOURNEY_ARTIFACTS, if set (CI uploads them).
export const shots = process.env.JOURNEY_ARTIFACTS;
export const journey = (name: string, fn: () => Promise<void>) => test(name, { skip }, async () => {
  try {
    await fn();
  } catch (err) {
    if (shots) {
      fs.mkdirSync(shots, { recursive: true });
      const pages = contexts.flatMap((c) => c.pages());
      for (const [i, p] of pages.entries()) await p.screenshot({ path: path.join(shots, `${name.replace(/[^\w]+/g, '-').slice(0, 60)}-${i}.png`) }).catch(() => {});
    }
    throw err;
  } finally { while (contexts.length) await contexts.pop()!.close(); }
});

/** Waits until fn() is truthy (an assertion that settles), failing with `what`. */
export async function until<T>(fn: () => T | Promise<T>, what: string, ms = 10_000): Promise<Exclude<T, false | null | undefined>> {
  const end = Date.now() + ms;
  let last: unknown;
  while (Date.now() < end) {
    try { last = await fn(); if (last) return last as Exclude<T, false | null | undefined>; } catch (e) { last = e; }
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`timed out waiting for ${what} (last: ${last})`);
}

// ---------- waiting ----------
/** What was asked to be drawn is on the page: two frames later. */
export const drawn = (page: Page) => page.evaluate(() => new Promise<void>((ok) => { requestAnimationFrame(() => requestAnimationFrame(() => ok())); }));
/** The page has come to rest: for half a second and a bit nothing on it changed, the phone layout included, and nothing moves. */
export const atRest = (page: Page, ms = 700) => page.evaluate((still) => new Promise<void>((ok) => {
  let last = performance.now();
  const o = new MutationObserver(() => { last = performance.now(); }), all = { childList: true, subtree: true, attributes: true, characterData: true };
  o.observe(document, all);
  const shadow = document.querySelector('.mb-host')?.shadowRoot;
  if (shadow) o.observe(shadow, all);
  const end = last + 10_000, look = setInterval(() => {
    const now = performance.now();
    if (document.getAnimations().some((a) => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime as number))) last = now;
    if (now - last > still || now > end) { clearInterval(look); o.disconnect(); ok(); }
  }, 50);
}), ms);
/**
 * A short wait to see that nothing happens, which is the one thing that cannot be waited for. `_why` says what it rules
 * out and how soon that would come. Never to wait for something: that is until().
 */
export const lull = (ms: number, _why: string) => new Promise<void>((ok) => { setTimeout(ok, ms); });
/** Counts the answers the page has got from this address. */
export async function countAnswers(page: Page, address: string) {
  const got = { n: 0 };
  await page.route(address, async (route) => { const response = await route.fetch(); await route.fulfill({ response }); got.n++; });
  return got;
}

// ---------- the page's parts ----------
export const more = (page: Page) => page.locator('summary', { hasText: 'More' });
export const pick = (page: Page, name: string) => page.locator('button.rn', { hasText: name }).click();
export const aside = (page: Page) => page.locator('aside[aria-label="Company detail"]');
export const watchBtn = (page: Page) => aside(page).getByRole('button', { name: /^★ (Watch|Watching)$/ });
export async function settings(page: Page) {
  await more(page).click();
  await page.getByRole('button', { name: '✦ AI (optional)' }).click();
  const d = page.getByRole('dialog', { name: 'AI settings' });
  await d.getByRole('button', { name: 'Clear AI results' }).waitFor();
  return d;
}
export async function preferences(page: Page) {
  // Preferences live only in the More menu (#201).
  await more(page).click();
  await page.getByRole('button', { name: '⚙ Preferences', exact: true }).click();
  return page.getByRole('dialog', { name: 'Your preferences' });
}
export const limitedNote = (page: Page) => aside(page).locator('.wnote');
// The rules a machine can check of WCAG 2.2 AA (#250): contrast, names, roles, target sizes.
const axe = fs.readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
export async function accessible(page: Page, where: string) {
  const cdp = await page.context().newCDPSession(page); // not addScriptTag: the page's CSP refuses it
  const { result, exceptionDetails } = await cdp.send('Runtime.evaluate', { awaitPromise: true, returnByValue: true,
    expression: `${axe};axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] }).then((r) => r.violations.flatMap((v) => v.nodes.map((n) => v.id + ': ' + n.html.slice(0, 160))))` });
  await cdp.detach();
  assert.equal(exceptionDetails, undefined, where);
  assert.deepEqual(result.value, [], `accessibility of ${where}`);
}
export const JORDAN = {
  name: 'Jordan Sample', headline: 'Backend Engineer', contact: ['jordan@samplemail.org', '+1 415 555 2671', 'Lisbon, Portugal'],
  summary: 'Backend engineer who builds APIs with Node.js and PostgreSQL.',
  experience: [
    { role: 'Backend Engineer', company: 'Umbrella Health', location: 'Remote', dates: 'Mar 2021 - Present', bullets: ['Built a Node.js and PostgreSQL billing API that handles 2 million invoices a month.', 'Reduced page load time by 45% in the React dashboard.'] },
    { role: 'Web Developer', company: 'Acme Tools', location: 'Lisbon', dates: 'Jun 2017 - Feb 2021', bullets: ['Developed REST APIs in JavaScript for 1,200 shops.'] },
  ],
  skills: [{ group: 'Languages', items: ['JavaScript', 'SQL'] }, { group: 'Tools', items: ['Node.js', 'React', 'PostgreSQL'] }],
  education: ['BSc Computer Science, University of Lisbon, 2017'], other: [], missing: ['Kubernetes'], conflicts: ['General says Mar 2021 for Umbrella Health, Acme.pdf says Mar 2020.'],
};
export const JORDAN_TEXT = 'Jordan Sample\nBackend Engineer\njordan@samplemail.org, +1 415 555 2671, Lisbon, Portugal\nI build APIs with Node.js and PostgreSQL.\nUmbrella Health, Remote. Backend Engineer. Mar 2021 - Present\nBuilt a Node.js and PostgreSQL billing API, 2 million invoices a month. Cut React dashboard load time by 45%.\nAcme Tools, Lisbon. Web Developer. Jun 2017 - Feb 2021\nREST APIs in JavaScript for 1,200 shops.\nSkills: JavaScript, SQL, Node.js, React, PostgreSQL\nBSc Computer Science, University of Lisbon, 2017';
export const metBefore = { jobs: { m1: { key: 'm1', title: 'Platform Engineer', companyName: 'Acme Remote', source: 'you', url: 'https://boards.greenhouse.io/acme/jobs/1', appliedAt: '2026-12-10T09:00:00Z', events: [{ type: 'submitted', at: '2026-12-10T09:00:00Z' }], prepMs: 0 } }, opens: [], browse: {}, applyFix: { at: '2026-01-01', keys: [], done: true, ordered: true } };

/** Applications in a tracker: [day, title, what came back]. */
export const trackerOf = (list: [day: string, title: string, back?: string, o?: object][]) => ({ jobs: Object.fromEntries(list.map(([day, title, back, o], i) => [`mine:${i}`, { key: `mine:${i}`, source: 'you', title, companyName: `Employer ${i}`, appliedAt: `${day}T12:00:00Z`, prepMs: 0, events: [{ type: 'submitted', at: `${day}T12:00:00Z` }, ...(back ? [{ type: back, at: '2026-12-12T12:00:00Z' }] : [])], ...o }])), opens: [], browse: {} });
export const kvOf = (page: Page, key: string) => page.evaluate((k) => new Promise<any>((ok) => { const r = indexedDB.open('borderless'); r.onsuccess = () => { const g = r.result.transaction('kv').objectStore('kv').get(k); g.onsuccess = () => { r.result.close(); ok(g.result ?? {}); }; }; }), key);
export const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
// A made-up answer in the shape Claude gives: jobs one at a time, as data.
export const claudeSays = (out: unknown, usage = { input_tokens: 40_000, output_tokens: 2_000 }): Fulfill => ({
  status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
  body: JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content: [{ type: 'text', text: JSON.stringify(out) }], stop_reason: 'end_turn', stop_sequence: null, usage }),
});
// The same as a stream, the way long answers come.
export const claudeStreams = (out: unknown, usage = { input_tokens: 5000, output_tokens: 3000 }): Fulfill => ({
  status: 200, contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' },
  body: [
    ['message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { ...usage, output_tokens: 1 } } }],
    ['content_block_start', { index: 0, content_block: { type: 'text', text: '' } }],
    ['content_block_delta', { index: 0, delta: { type: 'text_delta', text: JSON.stringify(out) } }],
    ['content_block_stop', { index: 0 }],
    ['message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage }],
    ['message_stop', {}],
  ].map(([type, d]) => `event: ${type}\ndata: ${JSON.stringify({ type, ...(d as object) })}\n\n`).join(''),
});

/** Axe tries an inline style here, which the page refuses: what came before it is looked at first. */
export const usable = async (page: Page, problems: Problems, where: string) => { clean(problems); await accessible(page, where); problems.errors.length = 0; };
export const rowsIn = (page: Page) => page.locator('.ct-list .ct-item-b');
export const GENERAL = { id: 'd1', name: 'General', kind: 'resume', type: 'text/plain', size: 0, text: JORDAN_TEXT, textFrom: 'typed', addedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' };

/** As a dictation app does it: the words arrive at once, and no Enter. */
export const speaker = (page: Page) => { const box = page.getByRole('textbox', { name: 'Say or type a command' }); return async (text: string) => { await box.evaluate((el) => el.focus()); await page.keyboard.insertText(text); await until(async () => (await box.inputValue()) === '', `“${text}” taken`); }; };
