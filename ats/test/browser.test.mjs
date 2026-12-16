// End-to-end check of the browser app, offline: every request that leaves the local server is
// aborted and recorded, and the scan must still complete with no request attempted. Skipped when
// Playwright and a Chromium build are not installed (they are not a dependency of this project).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { ROOT, FIX } from './helpers.mjs';
import { BASE, JOB } from './samples.mjs';

let chromium = null;
try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch { /* not installed */ }
const PORT = 8791;

test('the app scans with the network cut off and makes no outside requests', { skip: !chromium && 'Playwright is not installed', timeout: 120000 }, async () => {
  const server = spawn(process.execPath, [path.join(ROOT, 'scripts/serve.mjs')], { env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((res, rej) => { server.stdout.once('data', res); server.once('error', rej); });
  let browser;
  try {
    try { browser = await chromium.launch(); } catch (e) { return; } // no browser binary: nothing to check here
    const ctx = await browser.newContext();
    const outside = [], errors = [];
    await ctx.route('**/*', (route) => { const u = route.request().url(); if (u.startsWith(`http://127.0.0.1:${PORT}/`) || u.startsWith('blob:') || u.startsWith('data:')) return route.continue(); outside.push(u); return route.abort(); });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`http://127.0.0.1:${PORT}/app/index.html`);

    // A PDF upload exercises pdf.js, the dictionary and the data files inside the worker.
    await page.setInputFiles('#file', FIX('clean.pdf'));
    await page.fill('#job', JOB + '\n\nYou need at least 4 hours of overlap with EST business hours.');
    await page.click('summary:has-text("Eligibility answers")');
    await page.fill('#e-tz', 'UTC+8');
    await page.click('button[type=submit]');
    await page.waitForSelector('#tab-overview', { timeout: 90000 });
    const overview = await page.textContent('#panel-overview');
    assert.match(overview, /Contact details as parsed/);
    assert.match(overview, /4 h required/);

    // Paste, then edit one requirement and check that the rescan shows the edit.
    await page.fill('#paste', BASE);
    await page.click('button[type=submit]');
    await page.waitForFunction(() => /pasted text/.test(document.querySelector('#results h2')?.textContent || ''), null, { timeout: 60000 });
    await page.click('#tab-requirements');
    const row = page.locator('#panel-requirements tbody tr', { hasText: 'PostgreSQL' }).first();
    await row.locator('details.edit summary').click();
    await row.locator('details.edit input').fill('MySQL or PostgreSQL');
    await row.locator('details.edit button', { hasText: 'Rescan' }).click();
    await page.waitForFunction(() => /You edited: PostgreSQL/.test(document.querySelector('#panel-requirements')?.textContent || ''), null, { timeout: 60000 }).catch(async () => { await page.click('#tab-requirements'); });
    assert.match(await page.textContent('#panel-requirements'), /You edited: PostgreSQL/);

    await page.click('#tab-export');
    assert.equal(await page.isChecked('#redact'), true, 'redaction is on by default');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#panel-export button:has-text("PDF")')]);
    assert.match(dl.suggestedFilename(), /\.pdf$/);

    assert.deepEqual(outside, [], 'no request left the local server');
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    server.kill();
  }
});
