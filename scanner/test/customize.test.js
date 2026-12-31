// Customize résumé (#288): what may be in a draft, the rounds, the Word file and the scanner.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { onlyYours, notInResume, fit, fileName } from '../../web/customize.js';
import { resumeDocx, resumeText } from '../../web/resume-file.js';
import { textOf } from '../../web/documents.js';
import { digest } from '../../web/ats-worker.js';
import { analyze } from '../../web/vendor/ats/analyze.js';

const ORIGINAL = `Jordan Sample
jordan@samplemail.org, Lisbon
Umbrella Health. Backend Engineer. Mar 2021 - Present
Built a Node.js billing API, 2,000,000 invoices a month.
Skills: JavaScript, Node.js, PostgreSQL
BSc Computer Science, University of Lisbon, 2017`;
const draft = (over = {}) => ({
  name: 'Jordan Sample', headline: 'Backend Engineer', contact: ['jordan@samplemail.org', 'Lisbon'], summary: 'Backend engineer.',
  experience: [{ role: 'Backend Engineer', company: 'Umbrella Health', location: '', dates: 'Mar 2021 - Present', bullets: ['Built a Node.js billing API for 2,000,000 invoices a month.'] }],
  skills: [{ group: 'Languages', items: ['JavaScript', 'Node.js', 'PostgreSQL'] }], education: ['BSc Computer Science, University of Lisbon, 2017'], other: [], ...over,
});
const POSTING = 'Requirements\n- 3+ years of Node.js\n- PostgreSQL\n- Kubernetes';

test('skills that are not in your résumé are taken out, and other new claims are named', () => {
  const { resume, dropped } = onlyYours(draft({ skills: [{ group: 'Tools', items: ['Node.js', 'Kubernetes', ' '] }, { group: 'Cloud', items: ['Terraform'] }] }), ORIGINAL);
  assert.deepEqual(resume.skills, [{ group: 'Tools', items: ['Node.js'] }]);
  assert.deepEqual(dropped, ['Kubernetes', 'Terraform']);
  assert.deepEqual(notInResume(onlyYours(draft(), ORIGINAL).resume, ORIGINAL, POSTING), []);
  const bad = onlyYours(draft({ summary: 'Runs Kubernetes and saved 35% of cost.', experience: [{ role: 'Staff Engineer', company: 'Initech', location: '', dates: '', bullets: [] }], education: ['MSc, Stanford University'] }), ORIGINAL).resume;
  const said = notInResume(bad, ORIGINAL, POSTING).join('; ');
  for (const re of [/number 35/, /employer “Initech”/, /job title “Staff Engineer”/, /Stanford/, /Kubernetes/]) assert.match(said, re);
});

test('it stops at 90, tries three times at most, and a truthful draft beats a higher score', async () => {
  const run = (scores, drafts = []) => {
    const asked = []; let n = -1;
    return fit({ original: ORIGINAL, posting: POSTING, score: async (x) => ({ score: x.text ? 40 : scores[n], missing: ['Kubernetes'], notes: ['n'] }),
      write: async (earlier) => { n++; asked.push(earlier); return { resume: drafts[n] ?? draft(), missing: ['Kubernetes'], usd: 0.1 }; } }).then((r) => ({ ...r, asked }));
  };
  const one = await run([93]);
  assert.deepEqual([one.rounds, one.score, one.before], [1, 93, 40]);
  assert.deepEqual(one.missing, ['Kubernetes']);
  const three = await run([70, 82, 78]);
  assert.deepEqual([three.rounds, three.score], [3, 82]);
  assert.equal(three.asked[0], null);
  assert.equal(three.asked[1].score, 70);
  assert.ok(Math.abs(three.usd - 0.3) < 1e-9);
  const lied = await run([97, 80, 80], [draft({ summary: 'Saved 35%.' })]);
  assert.equal(lied.score, 80);
  assert.deepEqual(lied.extra, []);
  assert.match(lied.asked[1].not_in_resume.join(), /35/);
});

test('without the scanner one draft is enough; a failed first round fails with its cost, a later one does not', async () => {
  const base = { original: ORIGINAL, posting: POSTING };
  const warn = console.warn; console.warn = () => {};
  try {
    const r = await fit({ ...base, score: async () => { throw new Error('no worker'); }, write: async () => ({ resume: draft(), missing: [], usd: 0.1 }) });
    assert.deepEqual([r.rounds, r.score, r.before], [1, null, null]);
  } finally { console.warn = warn; }
  const score = async () => ({ score: 60, missing: [], notes: [] });
  await assert.rejects(fit({ ...base, score, write: async () => { throw Object.assign(new Error('x'), { usd: 0.2 }); } }), (e) => e.usd === 0.2);
  let n = 0;
  const later = await fit({ ...base, score, write: async () => { if (n++) throw Object.assign(new Error('x'), { usd: 0.2 }); return { resume: draft(), missing: [], usd: 0.1 }; } });
  assert.equal(later.score, 60);
  assert.ok(Math.abs(later.usd - 0.3) < 1e-9);
});

test('the Word file reads back as the same words, with odd characters kept whole', async () => {
  const r = onlyYours(draft({ name: 'Ana <Núñez> & Co', summary: 'Tabs\tand\u0007 “quotes”.' }), ORIGINAL).resume;
  const text = await textOf('r.docx', resumeDocx(r));
  assert.match(text, /Ana <Núñez> & Co/);
  assert.match(text, /Tabs and “quotes”\./);
  assert.match(text, /Backend Engineer, Umbrella Health \| Mar 2021 - Present/);
  assert.match(resumeText(r), /^- Built a Node\.js billing API/m);
  assert.equal(fileName({ name: 'Ana / N' }, { title: 'Dev: "A"', companyName: 'Co' }), 'Ana N - Dev A - Co.docx');
});

test('the vendored scanner scores the file and names what is missing', async () => {
  const dir = path.join(import.meta.dirname, '..', '..', 'web', 'vendor', 'ats', 'data');
  const [onet, linguist] = ['onet', 'linguist'].map((n) => JSON.parse(fs.readFileSync(path.join(dir, `${n}.json`), 'utf8')));
  const scan = async (r) => digest(await analyze({ file: resumeDocx(r), fileName: 'resume.docx', jobText: `Backend Engineer\n\n${POSTING}` }, { data: { onet, linguist }, effectiveDate: '2026-12-31' }));
  const good = await scan(onlyYours(draft(), ORIGINAL).resume);
  assert.ok(good.score > 50 && good.score <= 100, String(good.score));
  assert.ok(good.missing.some((m) => /Kubernetes/.test(m)), good.missing.join());
  assert.ok(!good.missing.some((m) => /Node\.js|PostgreSQL/.test(m)), good.missing.join());
  assert.ok((await scan({ ...draft(), experience: [], skills: [] })).score < good.score);
});
