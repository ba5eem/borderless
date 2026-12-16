import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze, getTaxonomy } from '../src/analyze.js';
import { ingest } from '../src/ingest/index.js';
import { libraryEntriesFromDoc, searchLibrary, insertIntoText } from '../src/library.js';
import { ruleFixImpacts, unresolvable, simulateAdditions, requirementImpacts, bestAttainable } from '../src/whatif.js';
import { compareReports, strongestForJob } from '../src/compare.js';
import { redact, toMarkdown } from '../src/export.js';
import { loadData, pdfjs, readFix } from './helpers.mjs';

const data = loadData(); const D = '2026-12-15';
const opts = { data, effectiveDate: D };
const current = 'Pat Kim\npat@protonmail.com\nEXPERIENCE\nEngineer | Acme Inc. | Jan 2020 – Present\n• Built React apps for 2,000 users.\nSKILLS\nReact';
const old = 'Pat Kim\npat@protonmail.com\nEXPERIENCE\nEngineer | Acme Inc. | Jan 2020 – Present\n• Built React apps for 2,000 users.\n• Migrated 40 services to Kubernetes, cutting deploy time by 30%.\nIntern | Beta LLC | Jun 2018 – Aug 2018\n• Wrote Python scripts for data cleanup.';
const job = 'Engineer\nRequirements\n- React\n- Kubernetes\n- Rust';

test('library: finds verified content gaps with provenance; reports possible skill gaps', async () => {
  const { tax } = getTaxonomy(data);
  const rep = await analyze({ text: current, jobText: job }, opts);
  const oldDoc = await ingest(old, { pasted: true });
  const entries = libraryEntriesFromDoc(oldDoc, tax, { sourceName: 'resume-2024.docx', effectiveDate: D });
  const res = searchLibrary(entries, rep, tax);
  const k8s = res.results.find((r) => r.requirement === 'Kubernetes');
  assert.ok(k8s, 'Kubernetes content gap found');
  assert.equal(k8s.classification, 'content_gap');
  assert.equal(k8s.suggestions[0].entry.provenance.source, 'resume-2024.docx');
  assert.equal(k8s.suggestions[0].entry.provenance.employer, 'Acme Inc.');
  assert.match(k8s.suggestions[0].entry.text, /Kubernetes/);
  assert.ok(res.gaps.some((g) => g.requirement === 'Rust' && g.classification === 'possible_skill_gap'));
  // Lines already in the resume are never suggested
  assert.ok(!res.results.flatMap((r) => r.suggestions).some((s) => /Built React apps/.test(s.entry.text)));
  // Insertion keeps the original employer
  const text = insertIntoText((await ingest(current, { pasted: true })).lines, [k8s.suggestions[0].entry]);
  assert.match(text, /Acme Inc\.[^\n]*\n• Built React[^\n]*\n• Migrated 40 services/);
  const sim = await simulateAdditions(rep, (await ingest(current, { pasted: true })).lines, [k8s.suggestions[0].entry], { jobText: job }, opts);
  assert.ok(sim.compatibilityAfter > sim.compatibilityBefore);
  assert.ok(sim.changedRequirements.some((c) => c.label === 'Kubernetes'));
});

test('what-if: rule fix impacts sorted, combined fix recomputed (no double counting)', async () => {
  const rep = await analyze({ file: readFix('header_table_textbox_photo.docx'), fileName: 'x.docx', jobText: job }, { ...opts, pdfjs });
  const w = ruleFixImpacts(rep);
  assert.ok(w.each.length > 0);
  for (let i = 1; i < w.each.length; i++) assert.ok(w.each[i - 1].delta >= w.each[i].delta);
  assert.ok(w.allFixed >= w.base);
  assert.ok(w.allFixed <= 100);
  const sumDeltas = w.each.reduce((a, x) => a + x.delta, 0);
  // Scores are linear in each rule's status, so the joint gain equals the sum of single gains up to
  // rounding: each delta, the base and the joint score are rounded to 0.1 (and buckets before them).
  const tol = 0.05 * (w.each.length + 2) + 0.1;
  assert.ok(Math.abs((w.allFixed - w.base) - sumDeltas) <= tol, `joint ${w.allFixed - w.base} vs sum ${sumDeltas}`);
});

test('what-if: each improvable requirement gets a score delta; best attainable combines fixes', async () => {
  const rep = await analyze({ text: current, jobText: job }, opts);
  const w = requirementImpacts(rep);
  assert.deepEqual(w.each.map((x) => x.label).sort(), ['Kubernetes', 'Rust']);
  for (const x of w.each) { assert.ok(x.compatibilityDelta > 0, x.label); assert.ok(x.readinessDelta > 0, x.label); }
  // With nothing changed, the recomputation reproduces the report's own score.
  assert.equal(bestAttainable(rep, []).compatibilityAfter, rep.scores.compatibility.score);
  const k8s = w.each.find((x) => x.label === 'Kubernetes');
  const best = bestAttainable(rep, [k8s.requirementId]);
  assert.equal(best.compatibilityAfter, k8s.compatibilityAfter);
  assert.ok(best.best >= k8s.readinessAfter);
  assert.ok(best.best < 100, 'Rust stays unevidenced');
});

test('library: a stored degree is suggested for an unmet degree requirement', async () => {
  const { tax } = getTaxonomy(data);
  const rep = await analyze({ text: current, jobText: "Engineer\nRequirements\n- Bachelor's degree in Computer Science\n- React" }, opts);
  const oldDoc = await ingest(old + '\nEDUCATION\nB.S. in Computer Science | Ohio State University | 2018', { pasted: true });
  const res = searchLibrary(libraryEntriesFromDoc(oldDoc, tax, { sourceName: 'resume-2024.docx', effectiveDate: D }), rep, tax);
  const deg = res.results.find((r) => /Bachelor/.test(r.requirement));
  assert.ok(deg, 'degree suggestion');
  assert.equal(deg.suggestions[0].entry.degree.level, 'bachelor');
  assert.match(deg.suggestions[0].entry.text, /Ohio State University/);
});

test('unresolvable requirements are separated', async () => {
  const rep = await analyze({ text: current, jobText: 'Engineer\nRequirements\n- 10+ years of experience' }, opts);
  assert.ok(unresolvable(rep).some((u) => u.kind === 'experience'));
});

test('compare: PDF vs DOCX of the same resume, keyword diffs, version compatibility', async () => {
  const a = await analyze({ file: readFix('clean.docx'), fileName: 'clean.docx', jobText: job }, { ...opts, pdfjs });
  const b = await analyze({ file: readFix('two_column.pdf'), fileName: 'two.pdf', jobText: job }, { ...opts, pdfjs });
  const c = compareReports(a, b);
  assert.equal(c.versions.compatible, true);
  assert.equal(c.sameJob, true);
  assert.ok(Array.isArray(c.keywordsAdded));
  const odd = structuredClone(b); odd.versions.ruleset = '1999.1';
  assert.equal(compareReports(a, odd).versions.compatible, false);
  assert.equal(strongestForJob([b, a]).ranking.length, 2);
});

test('export: redaction removes contact details and resume text', async () => {
  const rep = await analyze({ file: readFix('clean.docx'), fileName: 'Alex-Rivera.docx', jobText: job }, { ...opts, pdfjs });
  const r = redact(rep);
  const s = JSON.stringify(r);
  for (const secret of ['alex.rivera@', 'Alex Rivera', '415 555', 'Alex-Rivera.docx']) assert.ok(!s.includes(secret), secret);
  const md = toMarkdown(rep);
  assert.match(md, /# ATS scan report/);
  assert.match(md, /ATS-PARSE-001/);
});
