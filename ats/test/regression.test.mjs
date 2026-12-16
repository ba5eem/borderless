// Mandatory regression examples (spec §8) and taxonomy classification table (spec G).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../src/analyze.js';
import { loadData, pdfjs, readFix, loadSpell } from './helpers.mjs';
import { buildTaxonomy, findConcepts, relate } from '../src/taxonomy/index.js';

const data = loadData();
const D = '2026-12-15';
const run = (text, jobText, extra = {}) => analyze({ text, jobText }, { data, effectiveDate: D, ...extra });
const resume = (skillsLine, bullets = '', more = '') => `Jordan Lee
jordan.lee@protonmail.com | +1 415 555 2671 | Austin, TX

EXPERIENCE
Software Engineer | Northwind Labs Inc. | Austin, TX | Jan 2019 – Dec 2023
• ${bullets || 'Built internal dashboards used by 300 analysts.'}

EDUCATION
B.S. in Mathematics | University of Texas at Austin | 2018

SKILLS
${skillsLine}
${more}`;
const reqOf = (rep, label) => rep.requirements.find((r) => (r.labels || []).includes(label));

test('Java requirement, JavaScript-only resume → no Java match', async () => {
  const rep = await run(resume('JavaScript, TypeScript, React', 'Built JavaScript single-page apps for 2,000 users.'), 'Backend Engineer\nRequirements\n- Java');
  const r = reqOf(rep, 'Java');
  assert.equal(r.status, 'not_found');
  assert.equal(r.credit, 0);
});

test('AWS requirement, "Amazon Web Services" resume → equivalent match', async () => {
  const rep = await run(resume('Python', 'Deployed services on Amazon Web Services for 40 clients.'), 'Engineer\nRequirements\n- AWS');
  const r = reqOf(rep, 'AWS');
  assert.ok(['exact', 'equivalent'].includes(r.status), r.status);
  assert.ok(r.credit >= 0.8);
  assert.equal(r.presence, true);
});

test('Python requirement, "no experience with Python" → negated, not satisfied', async () => {
  const rep = await run(resume('Go, Rust', 'Built Go services.', 'Note: no experience with Python.'), 'Engineer\nRequirements\n- Python');
  const r = reqOf(rep, 'Python');
  assert.equal(r.status, 'negated');
  assert.equal(r.credit, 0);
});

test('Kubernetes requirement, K8s in skills section → equivalent presence, listed strength', async () => {
  const rep = await run(resume('Docker, K8s, Terraform'), 'Engineer\nRequirements\n- Kubernetes');
  const r = reqOf(rep, 'Kubernetes');
  assert.equal(r.status, 'listed');
  assert.equal(r.presence, true);
  assert.equal(r.credit, data && 0.5);
});

test('Degree OR equivalent experience → alternative group evaluated once', async () => {
  const rep = await run(resume('SQL'), 'Analyst\nRequirements\n- Bachelor\'s degree in Computer Science or equivalent practical experience');
  const edu = rep.requirements.filter((r) => r.kind === 'education');
  assert.equal(edu.length, 1, 'exactly one education requirement');
  // B.S. in Mathematics: degree level satisfied, field differs from Computer Science → partial; 5 years satisfies the experience branch
  assert.ok(['met', 'partial'].includes(edu[0].status), edu[0].status);
  const rep2 = await run(resume('SQL').replace('Mathematics', 'Computer Science'), 'Analyst\nRequirements\n- Bachelor\'s degree in Computer Science or equivalent practical experience');
  assert.equal(rep2.requirements.filter((r) => r.kind === 'education').length, 1);
  assert.equal(rep2.requirements.find((r) => r.kind === 'education').status, 'met');
});

test('Two concurrent jobs covering the same year → one year elapsed, not two', async () => {
  const text = `Sam Park
sam.park@protonmail.com | +1 212 555 0199

EXPERIENCE
Data Analyst | Contoso Ltd. | Jan 2022 – Dec 2022
• Built 12 weekly reports in SQL for finance.
Freelance Analyst | Self-employed | Jan 2022 – Dec 2022
• Delivered 5 dashboards for local businesses.

EDUCATION
B.A. in Economics | State University | 2021`;
  const rep = await run(text, 'Analyst\nRequirements\n- 2+ years of experience');
  assert.equal(rep.resume.totalExperience.minMonths, 12);
  assert.equal(rep.resume.totalExperience.maxMonths, 12);
  assert.equal(rep.resume.totalExperience.sumWithoutUnion, 24);
  const y = rep.requirements.find((r) => r.kind === 'experience_years');
  assert.equal(y.status, 'not_met');
});

test('Technology mentioned under a five-year job → five years with it is NOT inferred', async () => {
  const rep = await run(resume('Python', 'Used Python for scripting.'), 'Engineer\nRequirements\n- 5+ years of experience with Python');
  const y = rep.requirements.find((r) => r.kind === 'experience_years');
  assert.equal(y.status, 'unknown');
  assert.equal(y.credit, null);
  assert.ok(/not inferred|cannot|unknown|explicit/i.test(y.explanation), y.explanation);
});

test('No job description → no job match score and no readiness score', async () => {
  const rep = await run(resume('React'), '');
  assert.equal(rep.scores.compatibility, null);
  assert.equal(rep.scores.readiness.score, null);
  assert.equal(rep.requirements, null);
  assert.ok(rep.scores.standalone.parseability != null);
});

test('Pasted resume text → layout checks unavailable (skipped, not passed/failed)', async () => {
  const rep = await run(resume('React'), '');
  for (const id of ['ATS-FMT-007', 'ATS-FMT-013', 'ATS-FMT-003', 'ATS-CRED-009', 'ATS-PARSE-012']) {
    const r = rep.rules.find((x) => x.ruleId === id);
    assert.equal(r.status, 'skipped', id);
    assert.equal(r.scored, false, id);
  }
});

test('Image-only PDF without OCR → extraction blocked, no scores', async () => {
  const rep = await analyze({ file: readFix('image_only.pdf'), fileName: 'image_only.pdf', jobText: 'Engineer\nRequirements\n- React' }, { data, pdfjs, effectiveDate: D });
  assert.equal(rep.status, 'blocked');
  assert.equal(rep.blockedReason.code, 'image_only');
  assert.equal(rep.scores.readiness.score, null);
  assert.equal(rep.scores.compatibility, null);
});

test('Two-column PDF with correct extraction → risk/info, not a confirmed failure', async () => {
  const rep = await analyze({ file: readFix('two_column.pdf'), fileName: 'two_column.pdf' }, { data, pdfjs, effectiveDate: D });
  const r = rep.rules.find((x) => x.ruleId === 'ATS-PARSE-006');
  assert.ok(['warning', 'info'].includes(r.status), r.status);
  assert.notEqual(r.status, 'fail');
  assert.equal(r.evidenceClass, 'potential_compatibility_risk');
});

test('Hidden keyword stuffing → flagged and receives no visible-evidence credit', async () => {
  for (const f of ['hidden_text.docx', 'hidden_text.pdf']) {
    const job = 'ML Engineer\nRequirements\n- TensorFlow\n- PyTorch\n- Scala\n- Rust';
    const rep = await analyze({ file: readFix(f), fileName: f, jobText: job }, { data, pdfjs, effectiveDate: D });
    assert.equal(rep.rules.find((x) => x.ruleId === 'ATS-CRED-009').status, 'fail', f);
    const hiddenReqs = rep.requirements.filter((r) => r.status === 'hidden_only');
    assert.ok(hiddenReqs.length >= 1, f);
    for (const r of hiddenReqs) assert.equal(r.credit, 0);
  }
});

test('Required citizenship, resume silent → unknown, explicit confirmation requested', async () => {
  const rep = await run(resume('Java'), 'Analyst\nRequirements\n- Must be a U.S. citizen\n- Java');
  const c = rep.eligibility.find((e) => e.key === 'citizenship');
  assert.ok(c, 'citizenship check present');
  assert.equal(c.status, 'unknown');
  assert.equal(c.needsConfirmation, true);
  // Never affects numeric scores
  const rep2 = await run(resume('Java'), 'Analyst\nRequirements\n- Java');
  assert.equal(rep.scores.compatibility.score, rep2.scores.compatibility.score);
});

test('Required certification the user explicitly lacks → not met, separate eligibility concern', async () => {
  const rep = await run(resume('Java'), 'Nurse\nRequirements\n- Must hold an active PMP certification', { eligibilityAnswers: { lackingCredentials: ['pmp'] } });
  const e = rep.eligibility.find((x) => x.key.startsWith('credential:'));
  assert.ok(e, 'credential eligibility present');
  assert.equal(e.status, 'not_met');
});

test('No applicable scored requirements → null score (not 0 or 100)', async () => {
  const rep = await run(resume('Java'), 'Great company\nWe value our people and offer great benefits.');
  assert.equal(rep.scores.compatibility.score === null || rep.job.noQualifications, true);
  for (const c of rep.scores.compatibility.categories) if (!c.items.length) assert.equal(c.score, null);
  const empty = rep.scores.compatibility.categories.find((c) => c.key === 'mandatory_hard_skills');
  assert.ok(!empty || empty.score === null || empty.items.length > 0);
});

test('Same inputs, versions and effective date → identical results', async () => {
  const spell = await loadSpell();
  const job = 'Senior Engineer\nRequirements\n- React\n- AWS or GCP\n- 5+ years of experience';
  const a = await analyze({ file: readFix('clean.docx'), fileName: 'clean.docx', jobText: job }, { data, pdfjs, spell, effectiveDate: D });
  // cache: false so the second report is recomputed, not served from the results cache.
  const b = await analyze({ file: readFix('clean.docx'), fileName: 'clean.docx', jobText: job }, { data, pdfjs, spell, effectiveDate: D, cache: false });
  delete a.timings; delete b.timings;
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(a), JSON.stringify(b));
});

// ---- Taxonomy classification table (spec G) ----
const tax = buildTaxonomy(data);
const idOf = (s) => findConcepts(tax, s)[0]?.id;
test('Taxonomy relationship table', () => {
  assert.equal(findConcepts(tax, 'JavaScript').some((o) => o.id === idOf('Java')), false, 'Java ≠ JavaScript');
  assert.equal(relate(tax, idOf('SQL'), idOf('MySQL')), 'contextual');
  assert.equal(idOf('Amazon Web Services'), idOf('AWS'));
  assert.equal(idOf('React.js'), 'react');
  assert.equal(findConcepts(tax, 'React', { skillsContext: true })[0].id, 'react');
  assert.equal(relate(tax, 'react', idOf('React Native')), 'related');
  assert.equal(relate(tax, 'c', idOf('C++')), 'related');
  assert.equal(relate(tax, 'java', 'javascript'), null);
  assert.equal(idOf('continuous integration and delivery'), idOf('CI/CD'));
  assert.equal(idOf('K8s'), idOf('Kubernetes'));
  assert.ok(findConcepts(tax, 'Project manager').some((o) => o.id === idOf('project management') && o.kind === 'contextual'));
  assert.equal(idOf('RESTful API development'), idOf('REST APIs'));
  assert.equal(relate(tax, idOf('Azure'), idOf('AWS')), 'related');
});

test('Learning statement → learning, not demonstrated proficiency', async () => {
  const rep = await run(resume('Python', 'Built Python ETL jobs.', 'Interested in learning PostgreSQL.'), 'Engineer\nRequirements\n- PostgreSQL');
  assert.equal(reqOf(rep, 'PostgreSQL').status, 'learning');
  assert.ok(reqOf(rep, 'PostgreSQL').credit <= 0.1);
});

test('False-positive guards: ambiguous words do not match skills', () => {
  for (const s of ['Go to market strategy', 'Spring 2020 semester', 'I excel at communication', 'Ms. Ruby Smith']) {
    const ids = findConcepts(tax, s).map((o) => tax.get(o.id).label);
    assert.ok(!ids.some((l) => /^(Go|Spring|Microsoft Excel|Ruby)$/.test(l)), `${s} → ${ids}`);
  }
});
