// What the browser journeys run on (#145): a throwaway database with the synthetic fixture, this
// server started in-process, and Chromium through Playwright. Nothing leaves the machine:
//
//   - every request a page makes to anywhere but this server is refused and recorded, so a test
//     fails if the app reaches for a third party (Claude, GitHub, a job board);
//   - GitHub issue filing goes to a stub that records the issue (no token, no real post);
//   - the owner's sign-in code is captured from a stub mailer (no email is sent);
//   - the browser's clock is fixed at the fixture's morning (fixture.ts NOW).
//
// Playwright is a development package of the scanner, at one version (package.json). A global install
// is used when it is not in node_modules.

import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import pg from 'pg';
import { connect, migrate } from '../src/db.ts';
import { createServer } from '../src/server.ts';
import { createAuth } from '../src/auth.ts';
import { createReports } from '../src/reports.ts';
import { formAnswers, greenhouseFields, leverFields, type FormRef } from '../src/ats/forms.ts';
import { greenhousePage, LEVER_PAGE_HTML } from './forms.ts';
import { buildExtension } from '../../scripts/build-extension.ts';
import { seedFixture, NOW } from './fixture.ts';
import { buildWeb } from '../../scripts/build-web.ts';

// The part of Playwright's API the journeys use, written out so that they also type-check and run
// with a global install.
interface Timeout { timeout?: number }
interface ByText { exact?: boolean }
interface HasText { hasText?: string | RegExp; has?: Locator }
export interface Box { x: number; y: number; width: number; height: number }
interface FilePayload { name: string; mimeType: string; buffer: Buffer }
interface Finders {
  locator(selector: string, options?: HasText): Locator;
  getByRole(role: string, options?: ByText & { name?: string | RegExp; includeHidden?: boolean; level?: number }): Locator;
  getByText(text: string | RegExp, options?: ByText): Locator;
  getByLabel(text: string | RegExp, options?: ByText): Locator;
}
export interface Locator extends Finders {
  first(): Locator;
  last(): Locator;
  nth(index: number): Locator;
  or(other: Locator): Locator;
  filter(options: HasText): Locator;
  all(): Promise<Locator[]>;
  count(): Promise<number>;
  waitFor(options?: Timeout & { state?: 'attached' | 'detached' | 'visible' | 'hidden' }): Promise<void>;
  click(options?: Timeout & { position?: { x: number; y: number } }): Promise<void>;
  check(): Promise<void>;
  selectText(): Promise<void>;
  fill(value: string): Promise<void>;
  focus(): Promise<void>;
  hover(): Promise<void>;
  press(key: string): Promise<void>;
  scrollIntoViewIfNeeded(): Promise<void>;
  selectOption(value: string | { label?: string; value?: string }): Promise<string[]>;
  setInputFiles(files: string | FilePayload | FilePayload[]): Promise<void>;
  allInnerTexts(): Promise<string[]>;
  innerText(): Promise<string>;
  textContent(): Promise<string | null>;
  inputValue(): Promise<string>;
  getAttribute(name: string): Promise<string | null>;
  boundingBox(): Promise<Box | null>;
  isDisabled(): Promise<boolean>;
  isEnabled(): Promise<boolean>;
  isVisible(): Promise<boolean>;
  screenshot(options?: { path?: string }): Promise<Buffer>;
  evaluate<R, E extends Element = HTMLElement>(fn: (el: E) => R | Promise<R>): Promise<R>;
  evaluateAll<R, E extends Element = HTMLElement>(fn: (els: E[]) => R | Promise<R>): Promise<R>;
}
export interface Request { url(): string; method(): string; headers(): Record<string, string>; postData(): string | null; postDataJSON(): any }
export interface Response { status(): number; json(): Promise<any> }
export interface Fulfill { status?: number; contentType?: string; headers?: Record<string, string>; body?: string; json?: unknown; response?: Response }
export interface Route {
  request(): Request;
  fetch(): Promise<Response>;
  continue(): Promise<void>;
  fallback(): Promise<void>;
  abort(errorCode?: string): Promise<void>;
  fulfill(options: Fulfill): Promise<void>;
}
export interface Dialog { type(): string; message(): string; accept(promptText?: string): Promise<void> }
export interface Download { suggestedFilename(): string; path(): Promise<string>; saveAs(path: string): Promise<void> }
interface CDPSession {
  on(event: 'ServiceWorker.workerVersionUpdated', fn: (e: { versions: { runningStatus: string }[] }) => void): void;
  send(method: string, params?: Record<string, unknown>): Promise<any>; detach(): Promise<void> }
type RouteHandler = (route: Route) => unknown;
export interface Page extends Finders {
  keyboard: { press(key: string): Promise<void>; type(text: string, options?: { delay?: number }): Promise<void>; insertText(text: string): Promise<void> };
  mouse: { click(x: number, y: number): Promise<void>; move(x: number, y: number, options?: { steps?: number }): Promise<void>; down(): Promise<void>; up(): Promise<void> };
  context(): Context;
  goto(url: string, options?: { waitUntil?: 'commit' | 'load' }): Promise<Response | null>;
  goBack(): Promise<Response | null>;
  reload(): Promise<Response | null>;
  close(): Promise<void>;
  url(): string;
  evaluate<R>(fn: () => R | Promise<R>): Promise<R>;
  evaluate<R, const A>(fn: (arg: A) => R | Promise<R>, arg: A): Promise<R>;
  route(url: string | RegExp, handler: RouteHandler): Promise<void>;
  unroute(url: string | RegExp): Promise<void>;
  screenshot(options?: { path?: string; fullPage?: boolean }): Promise<Buffer>;
  setDefaultTimeout(ms: number): void;
  setViewportSize(size: { width: number; height: number }): Promise<void>;
  bringToFront(): Promise<void>;
  addInitScript(script: () => void): Promise<void>;
  waitForURL(url: string | RegExp | ((url: URL) => boolean)): Promise<void>;
  waitForEvent(event: 'download'): Promise<Download>;
  waitForEvent(event: 'load'): Promise<Page>;
  on(event: 'pageerror', fn: (err: Error) => void): void;
  on(event: 'console', fn: (message: { type(): string; text(): string }) => void): void;
  on(event: 'request', fn: (request: Request) => void): void;
  on(event: 'dialog', fn: (dialog: Dialog) => void): void;
}
export interface Cookie { name: string; value: string; url: string }
export interface Context {
  clock: { setFixedTime(time: Date): Promise<void> };
  addCookies(cookies: Cookie[]): Promise<void>;
  addInitScript(script: () => void): Promise<void>;
  /** The background workers of its extensions. */
  serviceWorkers(): { url(): string }[];
  grantPermissions(permissions: string[]): Promise<void>;
  newPage(): Promise<Page>;
  newCDPSession(page: Page): Promise<CDPSession>;
  pages(): Page[];
  route(url: string | RegExp, handler: RouteHandler): Promise<void>;
  unroute(url: string | RegExp): Promise<void>;
  on(event: 'page', fn: (page: Page) => void): void;
  waitForEvent(event: 'page'): Promise<Page>;
  setDefaultTimeout(ms: number): void;
  close(): Promise<void>;
}
export interface Browser { newContext(options?: Record<string, unknown>): Promise<Context>; close(): Promise<void> }
export interface Playwright { chromium: { launch(options?: { channel?: string; args?: string[] }): Promise<Browser>; launchPersistentContext(dir: string, options?: Record<string, unknown>): Promise<Context> } }

/** An issue as it was sent to GitHub, with the number it got. */
export interface FiledIssue { number: number; title: string; body: string; labels: string[] }
/** What went wrong on a journey's pages, and what they asked for outside this server. */
export interface Problems { errors: string[]; outside: string[] }
export interface AppOptions { width?: number; height?: number; kv?: Record<string, unknown> | null; cookie?: Cookie | null; hash?: string }
export type Fixture = Awaited<ReturnType<typeof startFixture>>;

const require = createRequire(import.meta.url);
export function loadPlaywright(): Playwright {
  try { return require('playwright'); } catch { /* not installed here: try the global one */ }
  try { return require(path.join(execSync('npm root -g', { encoding: 'utf8' }).trim(), 'playwright')); } catch {
    throw new Error('Playwright is not installed. In scanner/, run: npm install && npx playwright install chromium');
  }
}

export const OWNER = 'owner@example.test';
export const REPO = 'example/borderless';

/** A stand-in for api.github.com: files issues into `filed`, finds none when asked. */
function fakeGitHub(filed: FiledIssue[]) {
  return async (url: string | URL | globalThis.Request, init: RequestInit = {}) => {
    const u = new URL(url as string);
    if (u.hostname !== 'api.github.com') throw new Error(`unexpected request to ${u.hostname}`);
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if ((init.method ?? 'GET') === 'GET') return json(200, []);
    const body = JSON.parse(init.body as string);
    const number = 1000 + filed.length;
    filed.push({ number, ...body });
    return json(201, { number, html_url: `https://github.com/${REPO}/issues/${number}` });
  };
}

/** What a Greenhouse board says a form asks: the usual boxes, its own questions, a right-to-work question and a voluntary one. */
const GREENHOUSE_FORM = {
  questions: [
    { label: 'First Name', required: true, fields: [{ name: 'first_name', type: 'input_text' }] },
    { label: 'Last Name', required: true, fields: [{ name: 'last_name', type: 'input_text' }] },
    { label: 'Email', required: true, fields: [{ name: 'email', type: 'input_text' }] },
    { label: 'Phone', required: false, fields: [{ name: 'phone', type: 'input_text' }] },
    { label: 'Resume/CV', required: true, fields: [{ name: 'resume', type: 'input_file' }, { name: 'resume_text', type: 'textarea' }] },
    { label: 'Cover Letter', required: false, fields: [{ name: 'cover_letter', type: 'input_file' }, { name: 'cover_letter_text', type: 'textarea' }] },
    { label: 'LinkedIn Profile', required: false, fields: [{ name: 'question_1', type: 'input_text' }] },
    { label: 'Why do you want to work at this company?', required: true, fields: [{ name: 'question_2', type: 'textarea' }] },
    { label: 'Are you legally authorized to work in the United States?', required: true, fields: [{ name: 'question_3', type: 'multi_value_single_select', values: [{ label: 'Yes', value: 1 }, { label: 'No', value: 0 }] }] },
    { label: 'Which time zone do you work in?', required: false, fields: [{ name: 'question_4', type: 'input_text' }] },
    { label: 'Which days can you take a call?', required: false, fields: [{ name: 'question_5[]', type: 'multi_value_multi_select', values: [{ label: 'Monday', value: 1 }, { label: 'Wednesday', value: 3 }, { label: 'Friday', value: 5 }] }] },
  ],
  compliance: [{ type: 'eeoc', questions: [{ label: 'Gender', required: false, fields: [{ name: 'gender', type: 'multi_value_single_select', values: [{ label: 'Decline to self-identify', value: 3 }] }] }] }],
};

/** Makes the database, seeds it and starts the server. Returns what the journeys need. */
export async function startFixture(url = process.env.DATABASE_URL) {
  const dbName = `borderless_browser_${process.pid}`;
  const admin = new pg.Client({ connectionString: url });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName}`);
  await admin.query(`CREATE DATABASE ${dbName}`);
  const u = new URL(url!);
  u.pathname = `/${dbName}`;
  const db = connect(u.toString());
  await migrate(db);
  const { markBefore } = await seedFixture(db);
  // What the server serves, in a place of its own, so that two runs can go on at once.
  // run.ts has built it already, once for all files of journeys, which only read it.
  const ready = process.env.JOURNEY_WEB, webDir = ready ?? path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bl-web-')), 'web');
  if (!ready) await buildWeb({ to: webDir });

  const codes: string[] = [], filed: FiledIssue[] = [];
  const auth = createAuth(db, { ownerEmail: OWNER, mailer: async ({ code }) => { codes.push(code); }, log: () => {} });
  const reports = createReports(db, { token: 'stub', repo: REPO, fetchFn: fakeGitHub(filed), log: () => {} });
  // The application form of a Greenhouse role (#415), as its board gives it: never read from the network here.
  const formReads: FormRef[] = [];
  const forms = formAnswers({ readers: {
    greenhouse: { from: 'feed', applyUrl: (r) => r.url, read: async (r) => { formReads.push(r); return greenhouseFields(GREENHOUSE_FORM); } },
    lever: { from: 'page', applyUrl: (r) => `${r.url}/apply`, read: async (r) => { formReads.push(r); return leverFields(LEVER_PAGE_HTML); } },
  } });
  const server = createServer(db, { auth, reports, secureCookie: false, webDir, forms });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  /** Signs the owner in through the real code flow, once: the server limits sign-ins. Returns the session cookie for a browser. */
  let cookie: Promise<Cookie> | null = null;
  const ownerCookie = () => (cookie ??= signIn());
  async function signIn(): Promise<Cookie> {
    const post = (p: string, body: unknown) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify(body) });
    await post('/api/auth/request', { email: OWNER });
    const r = await post('/api/auth/verify', { email: OWNER, code: codes.at(-1) });
    if (r.status !== 200) throw new Error(`owner sign-in failed: ${r.status}`);
    const [name, value] = r.headers.get('set-cookie')!.split(';')[0].split('=');
    return { name, value, url: base };
  }

  async function close() {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
    await db.end();
    await admin.query(`DROP DATABASE IF EXISTS ${dbName}`);
    await admin.end();
    if (!ready) fs.rmSync(path.dirname(webDir), { recursive: true, force: true });
    if (built) fs.rmSync(path.dirname(await built), { recursive: true, force: true });
  }
  /** The browser extension (extension/), built for this server's address. Built once, when a journey first asks. */
  let built: Promise<string> | null = null;
  const extension = () => (built ??= buildExtension({ to: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bl-ext-')), 'extension'), sites: [base] }).then((b) => b.to));
  return { base, db, markBefore, filed, formReads, ownerCookie, extension, close };
}

/**
 * A fresh browser profile (its own IndexedDB and localStorage) at a viewport size. Collects page
 * errors, console errors and refused outside requests in `problems`. kv: entries to put in the
 * app's IndexedDB `kv` store before the app first loads (a returning visitor).
 */
export async function openApp(browser: Browser, base: string, { width = 1400, height = 900, kv = null, cookie = null, hash = '' }: AppOptions = {}) {
  const context = await browser.newContext({ viewport: { width, height }, acceptDownloads: true, reducedMotion: 'reduce' });
  const problems: Problems = { errors: [], outside: [] };
  await context.route('**/*', (route) => {
    const u = route.request().url();
    if (u.startsWith(base + '/') || u.startsWith('blob:') || u.startsWith('data:') || u.startsWith('chrome-extension:')) return route.continue();
    problems.outside.push(u);
    return route.abort('blockedbyclient');
  });
  await context.clock.setFixedTime(new Date(NOW));
  if (cookie) await context.addCookies([cookie]);
  const watch = (page: Page) => {
    page.on('pageerror', (e) => problems.errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') problems.errors.push(`console: ${m.text()}`); });
  };
  context.on('page', watch);
  const page = await context.newPage();
  if (kv) await prime(page, base, kv);
  await page.goto(base + '/' + hash);
  await page.locator('#app').waitFor();
  return { context, page, problems };
}

/**
 * A browser with the extension in it, in the shape openApp takes. An extension needs a profile of
 * its own and the full Chromium, so each context is a browser by itself; closing it closes that.
 *
 * It can reach this computer only: everything else is sent to a proxy that is not there. A tab that
 * the extension opens begins to load before a route can stand in for its address, so without this
 * the first load of such a tab would go to the real site. With it that load fails; see formTab in
 * journeys/quick-apply.ts. (A rule for looking up hosts would not do: behind a proxy the browser looks up none.)
 */
export function browserWithExtension(pw: Playwright, dir: string): Browser {
  return {
    newContext: (options = {}) => pw.chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'bl-profile-')), { ...options, channel: 'chromium', headless: true, proxy: { server: 'http://127.0.0.1:9', bypass: '127.0.0.1' }, args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`] }),
    close: async () => {},
  };
}

let standIn: string | null = null;
/**
 * Stand-ins for the hiring systems' application pages (forms.ts), at their real addresses, in one
 * browser context. Nothing reaches the real ones. Returns what the pages sent to "their" system:
 * the method, the host and the path of each request that was not a plain read.
 */
export async function hiringSystems(context: Context) {
  standIn ??= (require('esbuild') as typeof import('esbuild')).buildSync({ entryPoints: [path.join(import.meta.dirname, 'forms-page.ts')], bundle: true, write: false, format: 'esm', target: 'chrome116' }).outputFiles[0].text;
  const sent: string[] = [], script = standIn;
  await context.route(/^https:\/\/((job-boards|boards)(\.eu)?\.greenhouse\.io|jobs(\.eu)?\.lever\.co)\//, (route) => {
    const r = route.request(), u = new URL(r.url());
    if (r.method() !== 'GET') { sent.push(`${r.method()} ${u.hostname}${u.pathname}${u.search}`); return route.fulfill({ status: 200, contentType: 'text/plain', body: 'ok' }); }
    if (u.pathname === '/stand-in.js') return route.fulfill({ contentType: 'text/javascript', body: script });
    return route.fulfill({ contentType: 'text/html', body: u.hostname.endsWith('.lever.co') ? LEVER_PAGE_HTML : greenhousePage(GREENHOUSE_FORM) });
  });
  return sent;
}

/** Puts entries in the app's IndexedDB `kv` store from a page that does not run the app. */
export async function prime(page: Page, base: string, kv: Record<string, unknown>) {
  await page.goto(base + '/about.html');
  await page.evaluate(async (entries) => {
    const store = await import('/store.js');
    for (const [k, v] of Object.entries(entries)) await store.put('kv', k as 'mine', v as object);
  }, kv);
}

/** A visitor who finished the first-visit setup before (no setup dialog). */
export const RETURNING = { setup: { at: '2026-12-10T09:00:00.000Z', how: 'skipped', steps: [] } };
