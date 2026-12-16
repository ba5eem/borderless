import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { analyze } from '../src/analyze.js';
import { redact } from '../src/export.js';
import { mergeConfig } from '../src/score/config.js';
import { readZipDirectory, readZipEntry, writeZipStored, ZipError } from '../src/util/zip.js';
import { ingestRtf } from '../src/ingest/rtf.js';
import { ingestDocx } from '../src/ingest/docx.js';
import { loadData, loadSpell, pdfjs, ROOT } from './helpers.mjs';

const DATA = loadData();
const BASE_OPTS = { data: DATA, pdfjs, effectiveDate: '2026-12-15' };

test('audit #41: redact removes locations, headline, employers, institutions, and case-insensitive PII', async () => {
  const text = [
    'Elena Vance',
    'Principal Platform Architect',
    'Seattle, WA | elena.vance@example.org',
    'EXPERIENCE',
    'Senior Engineer | Zephyr Robotics Inc. | Seattle, WA | Jan 2021 - Present',
    '• Built distributed services with Python and PostgreSQL.',
    'EDUCATION',
    'B.S. Computer Science, Stanford University, 2020',
  ].join('\n');
  const report = await analyze({ text, jobText: 'Requirements:\n- Python\n- PostgreSQL' }, BASE_OPTS);
  assert.ok(report.resume.headline, 'expected headline to be extracted before redaction');
  const red = redact(report);
  const json = JSON.stringify(red);
  assert.ok(!/elena\s*vance/i.test(json), 'name leaked (case-insensitive)');
  assert.ok(!/seattle/i.test(json), 'location leaked');
  assert.ok(!/zephyr robotics/i.test(json), 'employer leaked');
  assert.ok(!/stanford university/i.test(json), 'institution leaked');
  assert.equal(red.resume.headline, '[redacted]');
});

test('audit #42: hidden text gets zero credit for explicit years & credentials; C++ explicit years matches', async () => {
  const docxHidden = writeZipStored([
    ['word/document.xml', `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:r><w:t>Alex Rivera</w:t></w:r></w:p>
          <w:p><w:r><w:t>alex@example.org</w:t></w:r></w:p>
          <w:p><w:r><w:t>EXPERIENCE</w:t></w:r></w:p>
          <w:p><w:r><w:t>Software Engineer | Beta Corp | Jan 2024 - Present</w:t></w:r></w:p>
          <w:p><w:r><w:t>• 6 years of experience with C++ systems development.</w:t></w:r></w:p>
          <w:p><w:r><w:rPr><w:color w:val="FFFFFF"/></w:rPr><w:t>10 years of experience with Python. AWS Certified Solutions Architect.</w:t></w:r></w:p>
        </w:body>
      </w:document>`],
  ]);
  const jobText = 'Requirements:\n- 5+ years of experience with Python\n- 5+ years of experience with C++\n- AWS Certified Solutions Architect required';
  const report = await analyze({ file: docxHidden, fileName: 'alex.docx', jobText }, BASE_OPTS);
  const pyYears = report.requirements.find((r) => r.kind === 'experience_years' && /python/i.test(r.text));
  const cppYears = report.requirements.find((r) => r.kind === 'experience_years' && /c\+\+/i.test(r.text));
  const awsElig = report.eligibility.find((e) => e.key.startsWith('credential:'));
  assert.equal(pyYears.status, 'unknown', 'hidden Python years must not be met');
  assert.equal(cppYears.status, 'met', 'visible C++ explicit years should match');
  assert.equal(awsElig.status, 'unknown', 'hidden_only certification must not pass eligibility as met');
});

test('audit #43: eligibility country matching avoids substring false positives and language lookup is case-insensitive', async () => {
  const jobText = [
    'Senior Engineer',
    'Requirements:',
    '- Must be legally authorized to work in Australia.',
    '- Must be located in Ukraine.',
    '- Native English proficiency required.',
  ].join('\n');
  const resume = 'Alex Rivera\nalex@example.org\nEXPERIENCE\nEngineer | Acme | Jan 2022 - Present\n• Built APIs.';
  const rep1 = await analyze({ text: resume, jobText }, {
    ...BASE_OPTS,
    eligibilityAnswers: { workCountries: ['US'], residenceCountry: 'UK', languages: { english: 'fluent' } },
  });
  assert.equal(rep1.eligibility.find((e) => e.key === 'work_authorization').status, 'not_met');
  assert.equal(rep1.eligibility.find((e) => e.key === 'location').status, 'not_met');
  assert.equal(rep1.eligibility.find((e) => e.key === 'language:English').status, 'not_met');

  const rep2 = await analyze({ text: resume, jobText }, {
    ...BASE_OPTS,
    eligibilityAnswers: { workCountries: ['Australia'], residenceCountry: 'Ukraine', languages: { english: 'native' } },
  });
  assert.equal(rep2.eligibility.find((e) => e.key === 'work_authorization').status, 'met');
  assert.equal(rep2.eligibility.find((e) => e.key === 'location').status, 'met');
  assert.equal(rep2.eligibility.find((e) => e.key === 'language:English').status, 'met');
});

test('audit #44: DOCX white text on dark paragraph or table-cell shading is not flagged as hidden', async () => {
  const docx = writeZipStored([
    ['word/document.xml', `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:pPr><w:shd w:val="clear" w:fill="1A2B3C"/></w:pPr><w:r><w:rPr><w:color w:val="FFFFFF"/></w:rPr><w:t>ALEX RIVERA</w:t></w:r></w:p>
          <w:tbl><w:tr><w:tc><w:tcPr><w:shd w:val="clear" w:fill="222222"/></w:tcPr><w:p><w:r><w:rPr><w:color w:val="FFFFFF"/></w:rPr><w:t>Python, TypeScript, Kubernetes</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
        </w:body>
      </w:document>`],
  ]);
  const doc = await ingestDocx(docx, { fileName: 'shaded.docx' });
  assert.ok(doc.lines.every((l) => !l.hidden), 'white text on dark shading should not be marked hidden');

  const noBody = writeZipStored([['word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>']]);
  await assert.rejects(() => ingestDocx(noBody, { fileName: 'bad.docx' }), (e) => e.code === 'corrupt');
});

test('audit #45: ZIP bounds/budget checks throw ZipError and RTF ignores malformed escapes without NULs', async () => {
  const goodZip = writeZipStored([['a.txt', 'hello world']]);
  // Truncate inside central directory while keeping EOCD-like signature at end
  const bad = new Uint8Array(goodZip.length);
  bad.set(goodZip);
  // Corrupt entry count in EOCD to 50 so loop runs past buffer
  const dv = new DataView(bad.buffer);
  dv.setUint16(bad.length - 12, 50, true);
  assert.throws(() => readZipDirectory(bad), ZipError);

  const entries = readZipDirectory(goodZip);
  const entry = entries.get('a.txt');
  await assert.rejects(() => readZipEntry(goodZip, entry, { maxEntries: 10, maxEntryBytes: 100, maxTotalBytes: 5, maxRatio: 10 }, { used: 0 }), ZipError);

  const rtf = ingestRtf(new TextEncoder().encode('{\\rtf1\\ansi Hello \\\'zz \\u world}'), { fileName: 'bad.rtf' });
  const joined = rtf.lines.map((l) => l.text).join(' ');
  assert.ok(!joined.includes('\u0000'), 'RTF must not emit NUL bytes on malformed escapes');
});

test('audit #46: GB spelling region, May/June date format consistency, and out-of-order current role', async () => {
  const spell = await loadSpell();
  const resume = [
    'Alex Rivera',
    'alex@example.org',
    'EXPERIENCE',
    'Software Engineer | Old Corp | May 2019 - June 2021',
    '• Optimised server colour pipelines for enterprise teams.',
    'Senior Engineer | Current Corp | July 2021 - Present',
    '• Organised backend deployment workflows.',
  ].join('\n');
  const rep = await analyze({ text: resume }, { ...BASE_OPTS, spell, spellingRegion: 'GB' });
  const grm7 = rep.rules.find((r) => r.ruleId === 'ATS-GRM-007');
  const fmt15 = rep.rules.find((r) => r.ruleId === 'ATS-FMT-015');
  const cred4 = rep.rules.find((r) => r.ruleId === 'ATS-CRED-004');
  assert.equal(grm7.status, 'pass', 'consistent British spelling under GB region should pass');
  assert.equal(fmt15.status, 'pass', 'May alongside June/July full month names should pass');
  assert.equal(cred4.status, 'info', 'current role listed below ended older role should be flagged');
});

test('audit #47: mergeConfig validates invalid weights and CLI accepts flags before file path', () => {
  assert.throws(() => mergeConfig({ compatibilityWeights: null }), /must be an object/i);
  assert.throws(() => mergeConfig({ readinessWeights: { compatibility: -10 } }), /non-negative number/i);
  assert.throws(() => mergeConfig({ stuffingRepeatThreshold: 'bad' }), /non-negative number/i);

  const out = execFileSync(process.execPath, [path.join(ROOT, 'scripts/cli.mjs'), '--no-spell', '--format', 'json', '-'], {
    input: 'Alex Rivera\nalex@example.org\nEXPERIENCE\nEngineer | Acme | Jan 2022 - Present\n• Built APIs.',
    encoding: 'utf8',
  });
  const parsed = JSON.parse(out);
  assert.equal(parsed.status, 'ok');
});
