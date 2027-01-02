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
  const known = new Set([...set(css('mobile.css')), ...set(css('intel.css')), ...set(css('app.css').match(/:root[^{]*\{([^}]*)\}/)![1])]);
  for (const f of ['mobile.css', 'intel.css']) {
    const unknown = [...css(f).matchAll(/var\((--[\w-]+)(,)?/g)].filter(([, v, fallback]) => !fallback && !known.has(v)).map(([, v]) => v);
    assert.deepEqual([...new Set(unknown)], [], f);
  }
});
