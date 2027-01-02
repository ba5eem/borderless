// The phone layout takes its colours from the page (#528): its stylesheet, inside a shadow root, names the
// theme's variables and brings no colour of its own, so a theme is the same there as on the desktop.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const css = (f: string) => fs.readFileSync(new URL(`../../web/${f}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const set = (s: string) => new Set([...s.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));

test('mobile.css brings no colour of its own and sets none of the theme’s variables', () => {
  const mobile = css('mobile.css'), theirs = set(css('app.css').match(/:root[^{]*\{([^}]*)\}/)![1]);
  assert.deepEqual(mobile.match(/#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\([^)]*\)/gi) ?? [], []);
  assert.deepEqual([...set(mobile)].filter((v) => theirs.has(v)), []);
  assert.doesNotMatch(mobile, /color-scheme/);
});

test('every variable the phone’s stylesheets use is set by them, or for every theme', () => {
  const known = new Set([...set(css('mobile.css')), ...set(css('intel.css')), ...[...css('app.css').matchAll(/:root[^{]*\{([^}]*)\}/g)].flatMap((m) => [...set(m[1])])]);
  for (const f of ['mobile.css', 'intel.css', 'readings.css']) {
    const unknown = [...css(f).matchAll(/var\((--[\w-]+)(,)?/g)].filter(([, v, fallback]) => !fallback && !known.has(v)).map(([, v]) => v);
    assert.deepEqual([...new Set(unknown)], [], f);
  }
});

test('what is over what is one scale, in app.css: no stylesheet has a z-index of its own (#540)', () => {
  const scale = new Map([...css('app.css').matchAll(/(--z-[\w-]+): (\d+);/g)].map((m) => [m[1], +m[2]]));
  const order = [...scale.values()];
  assert.ok(order.length > 10);
  assert.deepEqual(order, [...new Set(order)].sort((a, b) => a - b), 'named from the bottom up, each at its own height');
  const files = fs.readdirSync(new URL('../../web/', import.meta.url)).filter((f) => f.endsWith('.css') && f !== 'boot.css').concat('chat/chat.css');
  for (const f of files) for (const [, v] of css(f).matchAll(/z-index:\s*([^;}]+)/g)) {
    // 0 with `isolation` only keeps a part's own layers inside it.
    assert.ok(v === '0' || scale.has(v.match(/^var\((--z-[\w-]+)\)$/)?.[1] ?? ''), `${f}: z-index: ${v}`);
  }
});
