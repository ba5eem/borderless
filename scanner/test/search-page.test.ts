// /ai-infrastructure says what was measured: each number that comes from a file is the one in the file, and each part has
// what the page promises (the comments on #588 to #592).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const at = (f: string) => new URL(`../../${f}`, import.meta.url), read = (f: string) => fs.readFileSync(at(f), 'utf8'), page = read('web/ai-infrastructure.html');
const data: Record<string, unknown> = Object.fromEntries([['r', 'search-results'], ['s', 'search-speed'], ['b', 'search-browser']].map(([k, f]) => [k!, JSON.parse(read(`scanner/evals/${f}.json`))]));
const how: Record<string, (x: number) => string> = {
  '': String, 3: (x) => x.toFixed(3), ms: (x) => `${Math.round(x).toLocaleString('en-US')} ms`, n: (x) => x.toLocaleString('en-US'), mb: (x) => `${(x / 1e6).toFixed(1)} MB`, s: (x) => `${(x / 1000).toFixed(1)} s`,
};
test('every number with a source is the number in its source', () => {
  const all = [...page.matchAll(/<span data-n="([^"]+)">([^<]*)<\/span>/g)];
  assert.ok(all.length > 100, `${all.length}`);
  for (const [, key = '', shown] of all) {
    const [where = '', as = ''] = key.split('|'), [file = '', rest = ''] = where.split(':');
    const value = rest.split('/').reduce<unknown>((v, k) => (v as Record<string, unknown>)[k], data[file]);
    assert.ok(typeof value === 'number', key);
    assert.equal(shown, how[as]!(value), `${key} on web/ai-infrastructure.html`);
  }
});
test('five parts, each with an address and a How It Works that covers all of it', () => {
  const parts = ['job-search', 'evaluation', 'retrieval', 'prompt-injection', 'performance'];
  for (const id of parts) {
    const s = page.split(`<section class="sc-sec ai-sec" id="${id}"`)[1]?.split('</section>')[0] ?? '', inside = /<details class="how">\s*<summary>How It Works<\/summary>([\s\S]*)<\/details>/.exec(s)?.[1] ?? '';
    for (const k of ['flow', 'tech', 'trouble', 'risk', 'run', 'evidence']) assert.ok(inside.includes(`id="${id}-${k}"`), `${id}: ${k}`);
    assert.ok(page.includes(`href="#${id}"`), id);
  }
});
test('the code it points at is there', () => {
  const files = [...page.matchAll(/blob\/main\/([^"#]+)"/g)].map((m) => m[1]!);
  assert.ok(files.length > 15);
  for (const f of files) assert.ok(fs.existsSync(at(f)), f);
});
