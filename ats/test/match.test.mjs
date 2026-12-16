// Requirement matching details: per-match confidence, proficiency evidence, contradictions,
// people-management fit, certification issuers and leadership signals.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../src/analyze.js';
import { certIssuer } from '../src/resume/structure.js';
import { loadData } from './helpers.mjs';
import { BASE, JOB } from './samples.mjs';

const data = loadData();
const run = (text, jobText = JOB) => analyze({ text, jobText }, { data, effectiveDate: '2026-12-15' });
const req = (rep, pred) => rep.requirements.find(pred);

test('every evaluated requirement has a match confidence from the fixed table', async () => {
  const rep = await run(BASE);
  for (const r of rep.requirements) if (r.applicable) assert.ok(r.matchConfidence > 0 && r.matchConfidence <= 1, `${r.text}: ${r.matchConfidence}`);
  assert.equal(req(rep, (r) => r.labels?.includes('React')).matchConfidence, 0.95);
});

test('a skill that is only listed is marked as insufficient evidence of proficiency', async () => {
  const rep = await run(BASE.replace('Optimized PostgreSQL queries', 'Optimized SQL queries'));
  const pg = req(rep, (r) => r.labels?.includes('PostgreSQL'));
  assert.equal(pg.status, 'listed');
  assert.equal(pg.proficiency, 'insufficient');
  assert.equal(req(rep, (r) => r.labels?.includes('React')).proficiency, 'demonstrated');
});

test('the resume\'s own years statement below the requirement is a contradiction', async () => {
  const job = JOB.replace('- 5+ years of experience', '- 10+ years of experience');
  const rep = await run(BASE, job);
  const y = req(rep, (r) => r.kind === 'experience_years');
  assert.equal(y.status, 'contradicted');
  assert.match(y.explanation, /states 6 years of experience; 10\+ years required/);
  assert.ok(rep.recommendations.some((x) => x.requirementId === y.id));
  // Without the statement, the same gap is only partly met, not a contradiction.
  const rep2 = await run(BASE.replace('with 6 years of experience ', ''), job);
  assert.equal(req(rep2, (r) => r.kind === 'experience_years').status, 'partial');
});

test('an explicit skill duration below the requirement is a contradiction', async () => {
  const rep = await run(BASE.replace('Software engineer with 6 years of experience building', 'Software engineer with 2 years of experience in React, building'), JOB.replace('- React', '- 4+ years of React experience'));
  const y = req(rep, (r) => r.kind === 'experience_years' && r.conceptIds?.length);
  assert.equal(y.status, 'contradicted');
  assert.match(y.explanation, /2 years with React\) is below the 4\+ years required/);
});

test('people management expected by the posting is compared with the resume', async () => {
  const job = 'Engineering Manager\nRequirements\n- Manage a team of 8 engineers, including hiring and performance reviews\n- React';
  const noMgr = await run(BASE.replace('• Led a team of 5 engineers to rebuild', '• Rebuilt'), job);
  const t = req(noMgr, (r) => r.kind === 'title');
  assert.equal(t.management.jobExpectsManagement, true);
  assert.equal(t.management.resumeShowsManagement, false);
  assert.match(t.management.note, /no role on the resume shows managing people/);
  const mgr = await run(BASE, job);
  assert.match(req(mgr, (r) => r.kind === 'title').management.note, /People management shown in 1 role/);
});

test('certification issuers come from a dictionary or an explicit "issued by"', () => {
  assert.equal(certIssuer('AWS Certified Developer – Associate (2022)').name, 'Amazon Web Services');
  assert.equal(certIssuer('Certified Kubernetes Administrator (CKA), 2023').name, 'Cloud Native Computing Foundation');
  assert.equal(certIssuer('CompTIA Security+ (expires 2026)').name, 'CompTIA');
  assert.deepEqual(certIssuer('Data Analytics Certificate, issued by Northbridge Academy 2021'), { name: 'Northbridge Academy', source: 'stated' });
  assert.equal(certIssuer('Some certificate 2020'), null);
});

test('experience entries carry management, ownership and cross-functional signals', async () => {
  const rep = await run(BASE.replace('• Optimized PostgreSQL queries', '• Owned the reporting service end-to-end and partnered with product and design teams; optimized PostgreSQL queries'), JOB);
  assert.deepEqual(rep.resume.experience[0].signals, ['management']);
  assert.deepEqual(rep.resume.experience[1].signals, ['ownership', 'cross_functional']);
  const cert = (await run(BASE + '\nCERTIFICATIONS\nAWS Certified Developer – Associate (2022)\n')).resume.certifications[0];
  assert.equal(cert.issuer, 'Amazon Web Services');
});

test('an edited requirement is re-parsed from the new text and keeps its importance', async () => {
  const base = await analyze({ text: BASE, jobText: JOB }, { data, effectiveDate: '2026-12-15' });
  const pg = base.requirements.find((r) => r.labels?.includes('PostgreSQL'));
  const rep = await analyze({ text: BASE, jobText: JOB }, { data, effectiveDate: '2026-12-15', overrides: { requirements: { text: { [pg.id]: 'MySQL or PostgreSQL' } } } });
  const ed = rep.requirements.filter((r) => r.id.startsWith(pg.id + '-e'));
  assert.equal(ed.length, 1);
  assert.deepEqual(ed[0].labels, ['MySQL', 'PostgreSQL']);
  assert.equal(ed[0].original, 'PostgreSQL');
  assert.equal(ed[0].importance, pg.importance);
  assert.ok(!rep.requirements.some((r) => r.id === pg.id));
});

test('time-zone overlap is computed from stated offsets, as a range when daylight saving is unknown', async () => {
  const { timezoneFit, parseOffsets } = await import('../src/match/timezone.js');
  assert.deepEqual(parseOffsets('GMT-5 to GMT-3').offsets, [-5, -4, -3]);
  assert.equal(timezoneFit({ offsets: [-5], overlapHours: 4 }, { timezone: 'UTC+8' }).status, 'not_met');
  assert.equal(timezoneFit({ offsets: [-5], overlapHours: 4 }, { timezone: 'UTC+8', availableHours: '20:00-04:00' }).status, 'met');
  const dst = timezoneFit({ offsets: [-5, -4], overlapHours: 4 }, { timezone: 'UTC+8', availableHours: '17:00-01:00' });
  assert.equal(dst.status, 'unknown'); assert.deepEqual(dst.overlap, [3, 4]);
  const job = JOB + '\n\nYou must have at least 4 hours of overlap with EST business hours.';
  const rep = await analyze({ text: BASE, jobText: job }, { data, effectiveDate: '2026-12-15', eligibilityAnswers: { timezone: 'UTC+8', availableHours: '9am-5pm' } });
  const tz = rep.eligibility.find((e) => e.key === 'timezone');
  assert.equal(tz.status, 'not_met', tz.explanation);
  assert.match(tz.explanation, /4 h required/);
});
