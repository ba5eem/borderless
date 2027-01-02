// The changelog (#326): what the version number opens.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CHANGES, KINDS } from '../../web/changelog-data.ts';
import { RELEASED, VERSION } from '../../web/version.js';

const read = (f: string) => fs.readFileSync(new URL(`../../web/${f}`, import.meta.url), 'utf8');
const parts = (v: string) => v.split('.').map(Number);

test('the newest entry is this version, released that day', () => {
  assert.equal(CHANGES[0].version, VERSION, 'add what is new to web/changelog-data.ts');
  assert.equal(CHANGES[0].date, RELEASED);
});

test('versions go down one after the other, and each says what changed', () => {
  for (const [i, c] of CHANGES.entries()) {
    assert.match(c.version, /^\d+\.\d+\.\d+$/); assert.match(c.date, /^\d{4}-\d\d-\d\d$/);
    assert.ok(c.title && c.items.length, c.version);
    for (const [kind, text] of c.items) assert.ok(kind in KINDS && text.length > 10 && !/\b(TODO|undefined)\b/.test(text), `${c.version}: ${text}`);
    const next = CHANGES[i + 1];
    if (!next) { assert.equal(c.version, '1.0.0'); continue; }
    const [a, b] = [parts(c.version), parts(next.version)], at = a.findIndex((n, k) => n !== b[k]);
    assert.ok(at >= 0 && a[at] > b[at], `${c.version} after ${next.version}`);
    assert.ok(c.date >= next.date, c.version);
  }
});

test('every version number opens it: the app, the phone layout and the plain pages', () => {
  assert.match(read('desktop.ts'), /class: 'ver', href: '\/changelog'/);
  assert.match(read('mobile.ts'), /class: 'ver', href: '\/changelog'/);
  for (const f of fs.readdirSync(new URL('../../web', import.meta.url)).filter((x) => x.endsWith('.html'))) {
    const html = read(f);
    if (html.includes('data-version')) assert.match(html, /<a class="ver" href="\/changelog" data-version/, f);
  }
});
