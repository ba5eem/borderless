import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ingest } from '../src/ingest/index.js';
import { parseXml } from '../src/util/xml.js';
import { pdfjs, readFix } from './helpers.mjs';

const ing = (f) => ingest(readFix(f), { fileName: f, pdfjs });

test('clean resume extracts in every supported format', async () => {
  for (const f of ['clean.docx', 'clean.pdf', 'clean.rtf', 'clean.txt']) {
    const d = await ing(f);
    assert.equal(d.status, 'ok', f);
    assert.match(d.text, /Alex Rivera/, f);
    assert.match(d.text, /Northwind Labs/, f);
    assert.ok(d.extraction.wordCount > 150, f);
    assert.equal(d.extraction.garbledRatio, 0, f);
  }
});

test('blocked inputs: empty, encrypted, corrupt, ZIP bomb, encrypted Office', async () => {
  const cases = { 'empty.txt': 'empty_file', 'encrypted.pdf': 'encrypted', 'corrupt.pdf': 'corrupt', 'corrupt.docx': 'corrupt', 'zipbomb.docx': 'limits', 'encrypted_office.docx': 'encrypted', 'image_only.pdf': 'image_only' };
  for (const [f, code] of Object.entries(cases)) {
    const d = await ing(f);
    assert.equal(d.status, 'blocked', f);
    assert.equal(d.blockedReason.code, code, f);
  }
});

test('oversized files are blocked by the local safety limit', async () => {
  const d = await ingest(readFix('clean.pdf'), { fileName: 'clean.pdf', pdfjs, limits: { maxBytes: 1000 } });
  assert.equal(d.status, 'blocked');
  assert.equal(d.blockedReason.code, 'oversized');
});

test('file type is detected from content, not extension', async () => {
  const d = await ing('text_named_as.pdf');
  assert.equal(d.format, 'txt');
  assert.equal(d.detected.extensionMismatch, true);
});

test('DOCX: header, table, text box, image are recognized as regions/objects', async () => {
  const d = await ing('header_table_textbox_photo.docx');
  assert.ok(d.lines.some((l) => l.region === 'header'));
  assert.ok(d.lines.some((l) => l.region === 'table'));
  assert.ok(d.lines.some((l) => l.region === 'textbox'));
  assert.ok(d.layout.images.length >= 1);
  assert.ok(d.layout.tables.some((t) => t.nested));
});

test('hidden text is detected in DOCX (white, vanish) and PDF (white fill, render mode 3)', async () => {
  const docx = await ing('hidden_text.docx');
  assert.ok(docx.lines.filter((l) => l.hidden).length >= 2);
  const pdf = await ing('hidden_text.pdf');
  const hidden = pdf.lines.filter((l) => l.hidden).map((l) => l.text);
  assert.ok(hidden.some((t) => /TensorFlow/.test(t)), 'render mode 3');
  assert.ok(hidden.some((t) => /Kubernetes Kafka/.test(t)), 'white fill');
  assert.ok(pdf.layout.duplicateRuns.some((r) => r.text === 'Duplicate'), 'duplicate layer');
});

test('two-column PDF: columns detected and reading order reconstructed', async () => {
  const d = await ing('two_column.pdf');
  const c = d.layout.columns.find((x) => x.count === 2);
  assert.ok(c);
  const t = d.text;
  // left column content stays contiguous: experience heading before its bullets, skills after
  assert.ok(t.indexOf('EXPERIENCE') < t.indexOf('Northwind'));
});

test('mojibake and letter spacing are measurable', async () => {
  const m = await ing('mojibake.txt');
  assert.ok(m.extraction.mojibakeSequences > 0);
  const ls = await ing('letter_spaced.pdf');
  assert.match(ls.lines[0].text, /^A L E X/);
});

test('XML parser rejects DOCTYPE/ENTITY declarations (XXE / billion laughs)', () => {
  assert.throws(() => parseXml('<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "aaaa">]><x>&a;</x>'));
  const root = parseXml('<a><b c="1">t</b></a>'); const a = root.name === 'a' ? root : root.children.find((c) => c.name === 'a'); assert.equal(a.children[0].name, 'b'); assert.equal(a.children[0].attrs.c, '1');
});

test('pasted text never yields layout capabilities', async () => {
  const d = await ingest('Jane Doe\nEXPERIENCE\nEngineer at X', { pasted: true });
  assert.equal(d.format, 'paste');
  assert.equal(Object.values(d.capabilities).some(Boolean), false);
});

test('low-contrast PDF text is detected and flagged, but not treated as hidden', async () => {
  const d = await ing('low_contrast.pdf');
  const light = d.lines.filter((l) => l.lowContrast);
  assert.equal(light.length, 1);
  assert.match(light[0].text, /References available/);
  assert.equal(light[0].hidden, false);
  assert.deepEqual(light[0].colors, ['#E0E0E0']);
  const clean = await ing('clean.pdf');
  assert.equal(clean.lines.filter((l) => l.lowContrast).length, 0, 'black text is not low contrast');
});
