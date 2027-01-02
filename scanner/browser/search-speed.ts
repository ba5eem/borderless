#!/usr/bin/env node
// How long a search takes for the person who searches (#592): every search of search.json, typed into the real page in
// Chromium, from Enter to the results on the screen.
//   node browser/search-speed.ts http://localhost:3000 [--record]
// The server must have a scanned database and the built page. --record writes evals/search-browser.json.

import fs from 'node:fs';
import { loadPlaywright, prime, RETURNING } from './harness.ts';
import { evalFile } from '../evals/search.ts';
import { spread } from '../evals/search-speed.ts';
import type { Spread } from '../evals/search-speed.ts';

export interface BrowserSpeed {
  at: string; roles: number;
  /** Milliseconds from Enter to the drawn results, and the first search with everything it loads from this computer. */
  desktop: { first: number; search: Spread };
  /** The same with a phone's screen, and the page's own work slowed down four times (Chromium cannot slow the worker). */
  phone: { first: number; search: Spread };
}

if (process.argv[1]?.endsWith('browser/search-speed.ts')) {
  const url = process.argv[2] ?? 'http://localhost:3000', { chromium } = loadPlaywright(), browser = await chromium.launch();
  let roles = 0;
  const go = async (phone: boolean) => {
    const context = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1360, height: 900 } }), page = await context.newPage();
    await prime(page, url, RETURNING);
    await page.goto(url);
    await page.locator('[data-area=opportunities]:visible').first().click();
    await page.getByRole('button', { name: 'Describe it' }).click();
    if (phone) await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const box = page.getByLabel('Describe the work you want'), took: number[] = [];
    const time = (press: () => Promise<unknown>) => page.evaluate(() => {
      const w = window as Window & { took?: Promise<number> }, from = { t: 0 }, root = document.body;
      w.took = new Promise((ok) => {
        document.addEventListener('submit', () => { from.t = performance.now(); }, { capture: true, once: true });
        document.addEventListener('click', () => { from.t ||= performance.now(); }, { capture: true, once: true });
        const o = new MutationObserver(() => { if (!/(?:\d ms|\d s), in this browser\.|These are only the nearest|No open role fits|None of the roles that fit/.test(root.textContent ?? '') || root.querySelector('[aria-busy=true]')) return; o.disconnect(); requestAnimationFrame(() => setTimeout(() => ok(performance.now() - from.t))); });
        o.observe(root, { childList: true, subtree: true, characterData: true });
      });
    }).then(press).then(() => page.evaluate(() => (window as Window & { took?: Promise<number> }).took ?? 0));
    await box.fill('backend engineer'); await box.press('Enter');
    const first = await time(() => page.getByRole('button', { name: 'Download and search' }).click());
    for (const q of evalFile().queries.filter((x) => !x.after)) {
      const again = page.getByRole('button', { name: 'Start over' });
      if (await again.count()) await again.click();
      await box.fill(q.query);
      took.push(await time(() => box.press('Enter')));
    }
    roles = await page.evaluate(async () => { const r = await fetch('/api/open'), d = await r.json() as { rows: unknown[] }; return d.rows.length; });
    await context.close();
    return { first: Math.round(first), search: spread(took) };
  };
  const desktop = await go(false), phone = await go(true), out: BrowserSpeed = { at: new Date().toISOString().slice(0, 10), roles, desktop, phone };
  await browser.close();
  console.log(JSON.stringify(out, null, 1));
  if (process.argv.includes('--record')) fs.writeFileSync(new URL('../evals/search-browser.json', import.meta.url), `${JSON.stringify(out, null, 1)}\n`);
}
