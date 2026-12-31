// The first screen (#279): the outline paints from one small sheet, and rarely opened parts are
// not in the first download.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { moduleGraph } from '../src/server.js';

const web = path.join(import.meta.dirname, '..', '..', 'web');
const read = (f) => fs.readFileSync(path.join(web, f), 'utf8');

test('only boot.css holds up the first paint; the app’s sheets come after the outline', () => {
  const html = read('index.html');
  const head = html.slice(0, html.indexOf('</head>')), body = html.slice(html.indexOf('<body>'));
  assert.deepEqual([...head.matchAll(/rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]), ['boot.css']);
  assert.ok(body.indexOf('id="boot"') < body.indexOf('href="app.css"'), 'the outline comes first');
  assert.ok(body.indexOf('href="app.css"') < body.indexOf('href="themes.css"'), 'themes override app.css');
  assert.ok(fs.statSync(path.join(web, 'boot.css')).size < 6000, 'boot.css stays small');
});

test('the outline’s colours are the themes’ colours', () => {
  const vars = (css, sel) => { const at = css.indexOf(`${sel} {`); assert.ok(at >= 0, sel); return Object.fromEntries([...css.slice(at, css.indexOf('}', at)).matchAll(/--([\w-]+): ([^;]+);/g)].map((m) => [m[1], m[2]])); };
  const boot = read('boot.css'), themes = read('themes.css');
  const names = [...new Set([...themes.matchAll(/^\[data-theme="([a-z]+)"\] \{/gm)].map((m) => m[1]))];
  assert.ok(names.length >= 6);
  for (const [sel, src] of [[':root', vars(read('app.css'), ':root, [data-theme="night"]')], ...names.map((n) => [`[data-theme="${n}"]`, vars(themes, `\n[data-theme="${n}"]`)])]) {
    const b = vars(boot, sel);
    for (const [k, from] of [['bg', 'bg'], ['fg', 'fg'], ['mut', 'mut'], ['line', 'line'], ['bar', 'panel2'], ['blue', 'blue']]) assert.equal(b[`sk-${k}`], src[from], `${sel} --sk-${k}`);
  }
});

test('the first download leaves out the phone layout, the games, the tour and the job workspace', () => {
  const g = moduleGraph(web);
  for (const m of ['mobile.js', 'arcade.js', 'tour.js', 'workspace.js', 'customize.js', 'ats-worker.js', 'vendor/ats/analyze.js']) assert.ok(!g.includes(m), m);
});
