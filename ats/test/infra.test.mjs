// Pipeline infrastructure: results cache, time limit, rule dependencies, schema migration,
// parsed-text export, provenance and rule-change reporting in comparisons.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze, clearAnalysisCache } from '../src/analyze.js';
import { runRules, orderRules } from '../src/rules/engine.js';
import { ALL_RULES } from '../src/rules/index.js';
import { migrateReport } from '../src/migrate.js';
import { toParsedText } from '../src/export.js';
import { compareReports } from '../src/compare.js';
import { REPORT_SCHEMA_VERSION } from '../src/version.js';
import { loadData, pdfjs, readFix } from './helpers.mjs';
import { BASE, JOB } from './samples.mjs';

const data = loadData();
const opts = { data, effectiveDate: '2026-12-15' };

test('cache: same inputs return an equal deep copy; any option change misses', async () => {
  clearAnalysisCache();
  const a = await analyze({ text: BASE, jobText: JOB }, opts);
  const b = await analyze({ text: BASE, jobText: JOB }, opts);
  assert.notEqual(a, b);
  assert.deepEqual(a, b);
  b.rules[0].status = 'tampered';
  assert.notEqual((await analyze({ text: BASE, jobText: JOB }, opts)).rules[0].status, 'tampered');
  const c = await analyze({ text: BASE, jobText: JOB }, { ...opts, effectiveDate: '2030-01-01' });
  assert.notEqual(c.effectiveDate, a.effectiveDate);
});

test('time limit: a scan over the limit stops with a TimeoutError', async () => {
  await assert.rejects(analyze({ text: BASE }, { ...opts, cache: false, limits: { timeMs: -1 } }), (e) => e.name === 'TimeoutError' && /time|limit/.test(e.message));
});

test('rule dependencies: dependents run after their dependency and are skipped if it did not run', () => {
  const dep = { id: 'X-1', name: 'a', category: 'grammar', severity: 'low', check: () => { throw new Error('boom'); } };
  const user = { id: 'X-2', name: 'b', category: 'grammar', severity: 'low', dependsOn: ['X-1'], check: () => ({ status: 'pass' }) };
  assert.deepEqual(orderRules([user, dep]).map((r) => r.id), ['X-1', 'X-2']);
  const ctx = { doc: { format: 'paste', capabilities: {}, extraction: {} }, resume: {}, env: {} };
  const out = runRules([user, dep], ctx);
  assert.deepEqual(out.map((r) => r.ruleId), ['X-2', 'X-1'], 'results keep catalog order');
  assert.equal(out[1].status, 'error');
  assert.equal(out[0].status, 'skipped');
  assert.match(out[0].message, /Depends on X-1/);
  assert.throws(() => orderRules([{ id: 'A', dependsOn: ['B'] }, { id: 'B', dependsOn: ['A'] }]), /cycle/);
  assert.deepEqual(ALL_RULES.find((r) => r.id === 'ATS-GRM-007').dependsOn, ['ATS-GRM-001']);
});

test('migration: a 1.0.0 report gains the 1.1.0 fields without recomputing anything', async () => {
  const cur = await analyze({ text: BASE, jobText: JOB }, opts);
  const old = structuredClone(cur);
  old.schemaVersion = '1.0.0';
  for (const q of old.requirements) { delete q.matchConfidence; delete q.proficiency; delete q.original; }
  for (const l of old.document.lines) delete l.bbox;
  delete old.input.correctedFrom;
  const m = migrateReport(old);
  assert.equal(m.schemaVersion, REPORT_SCHEMA_VERSION);
  assert.deepEqual(m.migrated, { from: '1.0.0', steps: ['1.0.0→1.1.0'] });
  assert.equal(m.requirements[0].matchConfidence, null);
  assert.equal(m.requirements[0].original, m.requirements[0].text);
  assert.equal(m.scores.readiness.score, cur.scores.readiness.score);
  assert.equal(migrateReport(cur).migrated, undefined);
  assert.throws(() => migrateReport({ ...cur, schemaVersion: '0.9.0' }), /Rescan/);
});

test('parsed text export: sections, pages and hidden lines are labelled', async () => {
  const rep = await analyze({ file: readFix('hidden_text.docx'), fileName: 'hidden_text.docx' }, { ...opts, pdfjs });
  const t = toParsedText(rep);
  assert.match(t, /\[section: experience\]/);
  assert.match(t, /\[hidden: /);
  const pdf = await analyze({ file: readFix('clean.pdf'), fileName: 'clean.pdf' }, { ...opts, pdfjs });
  assert.match(toParsedText(pdf), /--- page 1 ---[\s\S]*--- page 2 ---/);
  // PDF lines keep their position on the page in the report.
  assert.equal(pdf.document.lines[0].bbox.length, 4);
});

test('compare: rule version changes are listed and annotate status changes', async () => {
  const a = await analyze({ text: BASE.replace('Jordan Lee', 'John Doe') }, opts);
  const b = await analyze({ text: BASE }, opts);
  const old = structuredClone(a);
  old.rules.find((r) => r.ruleId === 'ATS-PARSE-014').ruleVersion = 0;
  old.rules = old.rules.filter((r) => r.ruleId !== 'ATS-GRM-008');
  const c = compareReports(old, b);
  assert.deepEqual(c.ruleChanges.added, ['ATS-GRM-008']);
  assert.deepEqual(c.ruleChanges.versionChanged, [{ ruleId: 'ATS-PARSE-014', from: 0, to: 1 }]);
  assert.equal(c.improved.find((x) => x.ruleId === 'ATS-PARSE-014').note, 'rule logic changed between these scans');
});

test('corrected text keeps a pointer to the original file', async () => {
  const rep = await analyze({ text: BASE, correctedFrom: { fileName: 'resume.pdf', hash: 'abc' } }, opts);
  assert.deepEqual(rep.input.correctedFrom, { fileName: 'resume.pdf', hash: 'abc' });
});
