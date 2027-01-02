// /ai-infrastructure (#593): its anchors stay, every part has its three parts, a status and an evidence log,
// and every link inside the site leads somewhere. Tested on the page as it is built.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildWeb } from '../../scripts/build-web.ts';

const root = path.join(import.meta.dirname, '..', '..'), dir = path.join(root, 'web', 'ai-infrastructure');
/** Published anchors. Other pages and people link to them: add to this list, never take away or rename. */
const ANCHORS = ['job-board-agent', 'verification-agent', 'agent-traces', 'evals', 'semantic-search', 'ai-providers', 'mcp-server', 'assistant'];

const to = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-ai-'));
await buildWeb({ to });
const read = (f: string) => fs.readFileSync(path.join(to, f), 'utf8');
const html = read('ai-infrastructure.html');
const parts = fs.readdirSync(to).filter((f) => f.endsWith('.html'));
test.after(() => fs.rmSync(to, { recursive: true, force: true }));

test('every published anchor is there, once, and is linked at the top', () => {
  const list = (JSON.parse(fs.readFileSync(path.join(dir, 'sections.json'), 'utf8')) as { anchor: string }[]).map((s) => s.anchor);
  assert.deepEqual([...list].sort(), [...ANCHORS].sort(), 'sections.json and the list of published anchors');
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.endsWith('.html')).map((f) => f.slice(0, -5)).sort(), [...list].sort(), 'a file without its line, or a line without its file');
  for (const a of ANCHORS) {
    assert.equal(html.split(`<section class="loop" id="${a}">`).length, 2, a);
    assert.ok(html.includes(`<a href="#${a}">`), a);
  }
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'an id is used twice');
});

test('every part has a status, a How it works with its three parts, and an evidence log', () => {
  for (const a of ANCHORS) {
    const s = fs.readFileSync(path.join(dir, `${a}.html`), 'utf8'), how = s.slice(s.indexOf('<details class="how">'), s.indexOf('</details>'));
    assert.match(s, /<em class="tag (?:lv|pl)">(?:Running|Built|Planned)/, `${a}: status`);
    assert.match(how, /<summary>How it works: /, a);
    const at = ([['technical', 'Technical explanation'], ['transfer', 'Knowledge transfer'], ['evidence', 'Engineering evidence']] as const).map(([id, name]) => how.indexOf(`<h3 id="${a}-${id}">${name}</h3>`));
    assert.ok(at.every((n) => n > 0), `${a}: one of the three parts is missing`);
    const ends = [...at.slice(1), how.length];
    at.forEach((n, i) => assert.ok(how.slice(n, ends[i]).replace(/<[^>]+>/g, '').length > 250, `${a}: part ${i + 1} says almost nothing`));
    assert.ok(how.includes(`docs/ai-infrastructure/${a}.md`), `${a}: link to its log`);
    assert.match(fs.readFileSync(path.join(root, 'docs', 'ai-infrastructure', `${a}.md`), 'utf8'), /^## 20\d\d-\d\d-\d\d: /m, `${a}: a dated entry`);
  }
});

test('links lead somewhere, files named in the text exist, and nothing comes from elsewhere', () => {
  for (const f of parts) for (const [, page, id] of read(f).matchAll(/href="(?:\/([a-z-]+))?#([\w-]+)"/g)) {
    if (f !== 'ai-infrastructure.html' && page !== 'ai-infrastructure') continue;
    assert.ok(read(page ? `${page}.html` : f).includes(`id="${id}"`), `${f}: ${page ?? ''}#${id}`);
  }
  for (const [, file] of html.matchAll(/<code>((?:scanner|web|docs|data|scripts)\/[^<\s]+)<\/code>/g)) assert.ok(fs.existsSync(path.join(root, file!)), file);
  for (const [, file] of html.matchAll(/borderless\/blob\/main\/([^"#]+)/g)) assert.ok(fs.existsSync(path.join(root, file!)), file);
  assert.doesNotMatch(html, /(?:src|<link[^>]*href)="https?:\/\/(?!borderless\.cyclebyte\.dev)/, 'loaded from elsewhere');
  for (const [, body] of html.matchAll(/<script[^>]*>([^<]*)<\/script>/g)) assert.equal(body, '', 'a script written in the page');
  assert.ok(!fs.existsSync(path.join(to, 'ai-infrastructure')), 'the loose sections are not published');
});
