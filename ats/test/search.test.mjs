import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBoolean, runQuery, buildSearchIndex } from '../src/search/boolean.js';
import { ingest } from '../src/ingest/index.js';
import { buildResume } from '../src/resume/structure.js';
import { buildTaxonomy } from '../src/taxonomy/index.js';
import { loadData } from './helpers.mjs';

const tax = buildTaxonomy(loadData());
const doc = await ingest(`Pat Kim
pat@protonmail.com
Senior Software Engineer
EXPERIENCE
Senior Software Engineer | Acme Inc. | Jan 2020 – Present
• Built React and Node.js services on Amazon Web Services.
• Managed PostgreSQL databases.
SKILLS
JavaScript, K8s, Docker`, { pasted: true });
const resume = buildResume(doc, tax, { effectiveDate: '2026-12-15' });
const idx = buildSearchIndex(doc, resume);
const q = (s, mode = 'exact') => runQuery(s, idx, { mode, tax });

test('precedence: NOT > AND > OR', () => {
  const { ast } = parseBoolean('a OR b AND NOT c');
  assert.equal(ast.op, 'OR');
  assert.equal(ast.items[1].op, 'AND');
  assert.equal(ast.items[1].items[1].op, 'NOT');
});

test('nesting, phrases, wildcards, implicit AND, minus prefix', () => {
  assert.equal(q('(React OR Angular) AND "Node.js"').match, true);
  assert.equal(q('React Angular').match, false, 'implicit AND');
  assert.equal(q('Postgre*').match, true, 'wildcard prefix');
  assert.equal(q('React -Angular').match, true, 'minus = NOT');
  assert.equal(q('"React and Node.js"').match, true, 'phrase');
  assert.equal(q('"Node.js and React"').match, false, 'phrase order matters');
});

test('fields restrict the searched section', () => {
  assert.equal(q('title:Senior').match, true);
  assert.equal(q('skills:React').match, false);
  assert.equal(q('skills:Docker').match, true);
  assert.equal(q('title:(Senior AND Engineer)').match, true);
});

test('exact vs synonym-aware modes', () => {
  assert.equal(q('AWS').match, false, 'exact mode: AWS not literally present');
  assert.equal(q('AWS', 'synonyms').match, true, 'synonym mode expands to Amazon Web Services');
  assert.equal(q('Kubernetes', 'synonyms').match, true);
  assert.equal(q('Java', 'synonyms').match, false, 'Java never expands to JavaScript');
});

test('invalid syntax reports a position', () => {
  for (const bad of ['(React OR', 'React AND', 'OR React', '"unclosed', 'React)', '*', 'title:']) {
    const r = q(bad);
    assert.equal(r.ok, false, bad);
    assert.ok(Number.isInteger(r.pos), bad);
  }
});

test('smart quotes and lowercase operators produce warnings', () => {
  const r = q('“React” and Node');
  assert.equal(r.ok, true);
  assert.ok(r.warnings.some((w) => w.code === 'smart_quotes'));
  assert.ok(r.warnings.some((w) => w.code === 'lowercase_operator'));
});
