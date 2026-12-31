// Contrast of every theme's palette (issue #137): text at 4.5:1 and marks or boundaries at 3:1
// against the backgrounds they sit on.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

type Palette = Record<string, string>;
const css = (f: string) => fs.readFileSync(new URL(`../../web/${f}`, import.meta.url), 'utf8');
const vars = (block: string): Palette => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6}|var\(--[\w-]+\))/g)].map((m) => [m[1], m[2]]));

function palettes() {
  const app = css('app.css'), themes = css('themes.css');
  const out: Record<string, Palette> = { night: vars(app.match(/:root[^{]*\{([^}]*)\}/)![1]) };
  // A rule can name several themes; later rules add to the earlier ones.
  for (const m of themes.matchAll(/((?:\[data-theme="\w+"\](?:,\s*)?)+)\s*\{([^}]*)\}/g)) {
    for (const [, name] of m[1].matchAll(/\[data-theme="(\w+)"\]/g)) out[name] = { ...out[name], ...vars(m[2]) };
  }
  return out;
}
const hex = (p: Palette, k: string) => { let v = p[k]; for (let i = 0; v?.startsWith('var(') && i < 5; i++) v = p[v.slice(6, -1)]; return v; };
const lum = (h: string) => {
  const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('every theme keeps text at 4.5:1 and marks at 3:1', () => {
  const all = palettes();
  assert.ok(['night', 'paper', 'glacier', 'departures'].every((t) => all[t]), 'themes found');
  const bad: string[] = [];
  const need = (t: string, p: Palette, fg: string, bg: string, min: number) => {
    const r = ratio(hex(p, fg), hex(p, bg));
    if (r < min) bad.push(`${t}: ${fg} on ${bg} is ${r.toFixed(2)}:1, needs ${min}`);
  };
  for (const [t, p] of Object.entries(all)) {
    for (const bg of ['bg', 'panel', 'panel2']) {
      for (const fg of ['fg', 'fg2', 'mut', 'blue']) need(t, p, fg, bg, 4.5);
      need(t, p, 'mut2', bg, 3); // borders of tags and status rings, dividers
    }
    // Score chips print the number in --bg on their colour.
    for (const chip of [p['score-hi'] ? 'score-hi' : 'green', 'gold', 'mut']) need(t, p, 'bg', chip, 4.5);
  }
  assert.deepEqual(bad, []);
});

test('ages and placeholders use the text grey, not the mark grey', () => {
  const app = css('app.css');
  assert.match(app, /\.f4 \.age, \.f5 \.age \{ color: var\(--mut\); \}/);
  assert.match(app, /\.score\.slo \{ background: var\(--mut\); \}/);
  assert.doesNotMatch(app, /\.opn \.q \{ color: var\(--mut2\)/);
});
