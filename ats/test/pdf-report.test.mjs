// The PDF report: valid structure, deterministic bytes, and text that a PDF reader extracts back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../src/analyze.js';
import { toPdf, textToPdf, winAnsiBytes } from '../src/pdf-report.js';
import { redact } from '../src/export.js';
import { loadData, pdfjs } from './helpers.mjs';
import { BASE, JOB } from './samples.mjs';

const data = loadData();

async function pdfText(bytes) {
  const doc = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) pages.push((await (await doc.getPage(i)).getTextContent()).items.map((x) => x.str).join('\n'));
  return { pages: doc.numPages, text: pages.join('\n') };
}

test('WinAnsi mapping keeps typographic punctuation and replaces what it cannot encode', () => {
  assert.deepEqual(winAnsiBytes('a–b’c'), [0x61, 0x96, 0x62, 0x92, 0x63]);
  assert.deepEqual(winAnsiBytes('→'), [0x2d, 0x3e]);
  assert.deepEqual(winAnsiBytes('中'), [0x3f]);
});

test('a long text wraps and paginates, and every line is readable by a PDF reader', async () => {
  const lines = Array.from({ length: 130 }, (_, i) => `Line ${i + 1} (with parentheses) and a backslash \\ – café`);
  const bytes = textToPdf(lines.join('\n') + '\n' + 'word '.repeat(60));
  const out = await pdfText(bytes);
  assert.ok(out.pages >= 3);
  assert.match(out.text, /Line 1 \(with parentheses\) and a backslash \\ – café/);
  assert.match(out.text, /Line 130 /);
  assert.match(out.text, /Page 1 of \d/);
});

test('the report PDF is deterministic and carries the scores and findings', async () => {
  const rep = await analyze({ text: BASE, jobText: JOB }, { data, effectiveDate: '2026-12-15' });
  const a = toPdf(rep), b = toPdf(rep);
  assert.deepEqual(a, b);
  const out = await pdfText(a);
  assert.match(out.text, /Application readiness/i);
  for (const r of rep.rules.slice(0, 5)) assert.ok(out.text.includes(r.ruleId), r.ruleId);
  assert.ok(out.text.includes(rep.versions.ruleset));
  const red = await pdfText(toPdf(redact(rep)));
  assert.ok(!red.text.includes('Jordan Lee'), 'redacted PDF has no name');
});
