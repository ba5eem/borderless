// The first screen (#279): the outline paints from one small sheet, and rarely opened parts are
// not in the first download.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildWeb } from '../../scripts/build-web.ts';

const web = path.join(import.meta.dirname, '..', '..', 'web');
const read = (f: string) => fs.readFileSync(path.join(web, f), 'utf8');

test('only boot.css holds up the first paint; the app’s sheets come after the outline', () => {
  const html = read('index.html');
  const head = html.slice(0, html.indexOf('</head>')), body = html.slice(html.indexOf('<body>'));
  assert.deepEqual([...head.matchAll(/rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]), ['boot.css']);
  assert.ok(body.indexOf('id="boot"') < body.indexOf('href="app.css"'), 'the outline comes first');
  assert.ok(body.indexOf('href="app.css"') < body.indexOf('href="themes.css"'), 'themes override app.css');
  assert.ok(fs.statSync(path.join(web, 'boot.css')).size < 6000, 'boot.css stays small');
});

test('the outline’s colours are the themes’ colours', () => {
  const vars = (css: string, sel: string) => { const at = css.indexOf(`${sel} {`); assert.ok(at >= 0, sel); return Object.fromEntries([...css.slice(at, css.indexOf('}', at)).matchAll(/--([\w-]+): ([^;]+);/g)].map((m) => [m[1], m[2]])); };
  const boot = read('boot.css'), themes = read('themes.css');
  const names = [...new Set([...themes.matchAll(/^\[data-theme="([a-z]+)"\] \{/gm)].map((m) => m[1]))];
  assert.ok(names.length >= 6);
  for (const [sel, src] of [[':root', vars(read('app.css'), ':root, [data-theme="night"]')], ...names.map((n) => [`[data-theme="${n}"]`, vars(themes, `\n[data-theme="${n}"]`)])] as [string, Record<string, string>][]) {
    const b = vars(boot, sel);
    for (const [k, from] of [['bg', 'bg'], ['fg', 'fg'], ['mut', 'mut'], ['line', 'line'], ['bar', 'panel2'], ['blue', 'blue']]) assert.equal(b[`sk-${k}`], src[from], `${sel} --sk-${k}`);
  }
});

test('the first download leaves out the other layout, the games, the tour, the job workspace, and every view and popup that is opened later', async () => {
  const to = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-load-'));
  const { first, phone } = await buildWeb({ to });
  fs.rmSync(to, { recursive: true, force: true });
  for (const g of [first, phone]) {
    assert.ok(g.length > 40);
    for (const m of ['arcade.js', 'tour.js', 'workspace.js', 'customize.js', 'ats-worker.js', 'vendor/ats/analyze.js',
      'opportunities.js', 'matches.js', 'applications.js', 'focus.js', 'compare.js', 'skills.js', 'stats.js', 'prefs.js', 'setup.js', 'helpmode.js', 'issue.js', 'report.js', 'admin.js', 'ai-settings.js', 'claude.js']) // #530
      assert.ok(!g.includes(m), m);
  }
  // Each gets its own layout and not the other's (#530).
  for (const m of ['desktop.js', 'matrix.js', 'company-panel.js', 'layout.js', 'themes.js']) assert.deepEqual([first.includes(m), phone.includes(m)], [true, false], m);
  for (const m of ['mobile.js', 'mobile-parts.js']) assert.deepEqual([first.includes(m), phone.includes(m)], [false, true], m);
});

test('every plain page links to every other, the links work, and Loops says which loop is not built (#283)', () => {
  const pages = ['features', 'visualize', 'quality', 'loops', 'typescript', 'about', 'security', 'privacy', 'terms', 'wiring', 'backend', 'changelog', 'ai-infrastructure'];
  for (const p of pages) {
    const html = read(`${p}.html`);
    for (const to of ['features', 'loops', 'ai-infrastructure', 'changelog', 'about', 'security', 'privacy', 'terms']) assert.ok(html.includes(`href="/${to}"`), `${p} → ${to}`);
    const top = /<nav aria-label="Site">[\s\S]*?<\/nav>/.exec(html)![0];
    assert.match(top, /href="\/loops"[^>]*>Loops<\/a>\s*<a href="\/typescript"/, `${p}: TypeScript next to Loops, at the top (#404)`);
    assert.doesNotMatch(html, /elev[eé]\b/i, p);
    for (const [, to, id] of html.matchAll(/href="(?:\/([a-z-]+))?#([\w-]+)"/g)) assert.ok(read(`${to ?? p}.html`).includes(`id="${id}"`), `${p}: ${to ?? ''}#${id}`);
    assert.ok(read('sitemap.xml').includes(`/${p}<`), p);
  }
  assert.match(read('loops.html'), /designed and approved, but not built/);
  assert.match(read('about.html'), /id="research"/, 'the Research popup links here');
});
