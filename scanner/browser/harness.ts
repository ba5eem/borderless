// What the browser journeys run on (#145): a throwaway database with the synthetic fixture, this
// server started in-process, and Chromium through Playwright. Nothing leaves the machine:
//
//   - every request a page makes to anywhere but this server is refused and recorded, so a test
//     fails if the app reaches for a third party (Claude, GitHub, a job board);
//   - GitHub issue filing goes to a stub that records the issue (no token, no real post);
//   - the owner's sign-in code is captured from a stub mailer (no email is sent);
//   - the browser's clock is fixed at the fixture's morning (fixture.js NOW).
//
// Playwright is not a dependency of the scanner: it is used from a global install
// (npm install -g playwright@<version>; CI pins the version in .github/workflows/test.yml).

import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import path from 'node:path';
import pg from 'pg';
import { connect, migrate } from '../src/db.ts';
import { createServer } from '../src/server.ts';
import { createAuth } from '../src/auth.ts';
import { createReports } from '../src/reports.ts';
import { seedFixture, NOW } from './fixture.ts';
import { buildWeb } from '../../scripts/build-web.mjs';

const require = createRequire(import.meta.url);
export function loadPlaywright() {
  try { return require('playwright'); } catch { /* not installed here: try the global one */ }
  try { return require(path.join(execSync('npm root -g', { encoding: 'utf8' }).trim(), 'playwright')); } catch {
    throw new Error('Playwright is not installed. Run: npm install -g playwright && npx playwright install chromium');
  }
}

export const OWNER = 'owner@example.test';
export const REPO = 'example/borderless';

/** A stand-in for api.github.com: files issues into `filed`, finds none when asked. */
function fakeGitHub(filed) {
  return async (url, init = {}) => {
    const u = new URL(url);
    if (u.hostname !== 'api.github.com') throw new Error(`unexpected request to ${u.hostname}`);
    const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if ((init.method ?? 'GET') === 'GET') return json(200, []);
    const body = JSON.parse(init.body);
    const number = 1000 + filed.length;
    filed.push({ number, ...body });
    return json(201, { number, html_url: `https://github.com/${REPO}/issues/${number}` });
  };
}

/** Makes the database, seeds it and starts the server. Returns what the journeys need. */
export async function startFixture(url = process.env.DATABASE_URL) {
  const dbName = `borderless_browser_${process.pid}`;
  const admin = new pg.Client({ connectionString: url });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${dbName}`);
  await admin.query(`CREATE DATABASE ${dbName}`);
  const u = new URL(url);
  u.pathname = `/${dbName}`;
  const db = connect(u.toString());
  await migrate(db);
  const { markBefore } = await seedFixture(db);
  await buildWeb(); // what the server serves

  const codes = [], filed = [];
  const auth = createAuth(db, { ownerEmail: OWNER, mailer: async ({ code }) => { codes.push(code); }, log: () => {} });
  const reports = createReports(db, { token: 'stub', repo: REPO, fetchFn: fakeGitHub(filed), log: () => {} });
  const server = createServer(db, { auth, reports, secureCookie: false });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;

  /** Signs the owner in through the real code flow, once: the server limits sign-ins. Returns the session cookie for a browser. */
  let cookie = null;
  const ownerCookie = () => (cookie ??= signIn());
  async function signIn() {
    const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify(body) });
    await post('/api/auth/request', { email: OWNER });
    const r = await post('/api/auth/verify', { email: OWNER, code: codes.at(-1) });
    if (r.status !== 200) throw new Error(`owner sign-in failed: ${r.status}`);
    const [name, value] = r.headers.get('set-cookie').split(';')[0].split('=');
    return { name, value, url: base };
  }

  async function close() {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
    await db.end();
    await admin.query(`DROP DATABASE IF EXISTS ${dbName}`);
    await admin.end();
  }
  return { base, db, markBefore, filed, ownerCookie, close };
}

/**
 * A fresh browser profile (its own IndexedDB and localStorage) at a viewport size. Collects page
 * errors, console errors and refused outside requests in `problems`. kv: entries to put in the
 * app's IndexedDB `kv` store before the app first loads (a returning visitor).
 */
export async function openApp(browser, base, { width = 1400, height = 900, kv = null, cookie = null, hash = '' } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, acceptDownloads: true, reducedMotion: 'reduce' });
  const problems = { errors: [], outside: [] };
  await context.route('**/*', (route) => {
    const u = route.request().url();
    if (u.startsWith(base + '/') || u.startsWith('blob:') || u.startsWith('data:')) return route.continue();
    problems.outside.push(u);
    return route.abort('blockedbyclient');
  });
  await context.clock.setFixedTime(new Date(NOW));
  if (cookie) await context.addCookies([cookie]);
  const watch = (page) => {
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

/** Puts entries in the app's IndexedDB `kv` store from a page that does not run the app. */
export async function prime(page, base, kv) {
  await page.goto(base + '/about.html');
  await page.evaluate(async (entries) => {
    const store = await import('/store.js');
    for (const [k, v] of Object.entries(entries)) await store.put('kv', k, v);
  }, kv);
}

/** A visitor who finished the first-visit setup before (no setup dialog). */
export const RETURNING = { setup: { at: '2026-12-10T09:00:00.000Z', how: 'skipped', steps: [] } };
