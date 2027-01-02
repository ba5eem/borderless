// What a résumé may not say about you (#334), years that are missing (#331), what you confirmed yourself
// (#333), and the page you edit by hand (#332, #335).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { noDenials, undated, onlyYours, notInResume } from '../../web/customize.ts';
import { answerFor, catOf, cleanCareer, confirmedText, keyOf } from '../../web/career.ts';
import { rowsOf, tidyParts } from '../../web/paper.ts';
import { letterDocx, letterText, resumeText } from '../../web/resume-file.ts';
import { textOf } from '../../web/documents.ts';
import { mergeKv, summarize, validateBackup } from '../../web/backup.ts';
import type { Doc, LetterParts, ResumeParts } from '../../web/types.ts';

const at = '2027-01-01T00:00:00.000Z';
const resume = (over: Partial<ResumeParts> = {}): ResumeParts => ({ name: 'Jordan Sample', headline: 'Engineer', contact: ['a@b.test', 'Lisbon'], summary: 'Engineer.', experience: [{ role: 'Engineer', company: 'Umbrella', location: 'Lisbon', dates: '2020 - Present', bullets: ['Built APIs.', 'Ran them.'] }], skills: [{ group: 'Tools', items: ['Linux', 'Bash'] }], education: ['BSc, University of Lisbon, 2017'], other: [], ...over });

test('a résumé never says what you have not done (#334)', () => {
  const said = 'Full-stack developer with 8 years of Node.js. Does not have hands-on experience with Yocto, Linux kernel drivers, Device Tree or board bring-up. Reviews AI-written code.';
  assert.deepEqual(noDenials(said), { text: 'Full-stack developer with 8 years of Node.js. Reviews AI-written code.', cut: ['Does not have hands-on experience with Yocto, Linux kernel drivers, Device Tree or board bring-up.'] });
  for (const s of ['No experience with Yocto.', 'I have not worked with Kubernetes yet.', 'Lacks formal training in embedded systems.', 'Not yet familiar with Rust.', 'Has no direct experience in finance.', 'Limited exposure to Go.', 'Haven’t used Terraform in production.', 'Candidate does not hold a CPA.', 'Without prior experience in C++.']) assert.equal(noDenials(s).text, '', s);
  assert.equal(noDenials('Jordan has never worked with FPGA boards.', 'Jordan Sample').text, '');
  assert.equal(noDenials('Strong in Linux and Bash, but has no experience with Yocto.').text, 'Strong in Linux and Bash.');
  assert.equal(noDenials('Built IoT dashboards, although not experienced with Device Tree').text, 'Built IoT dashboards');
  // Work that is about a “no” is work.
  for (const s of ['Cut deploys to 5 minutes without downtime.', 'Built no-code tools for teams with no technical background.', 'Trained staff who had never used a computer.', 'Migrated 40 services with no data loss.', 'Designed forms for people without experience of online banking.', 'Required no training for new staff.', 'Users have no knowledge of the old system.', 'Found why clients did not receive invoices.']) assert.equal(noDenials(s).text, s, s);
  const r = onlyYours(resume({ summary: said, experience: [{ role: 'Engineer', company: 'Umbrella', location: '', dates: '', bullets: ['No experience with Yocto.', 'Built APIs.'] }] }), 'Linux Bash').resume;
  assert.doesNotMatch(resumeText(r), /Yocto/);
  assert.deepEqual(r.experience[0].bullets, ['Built APIs.']);
});

test('training with no year is pointed out, with the year another résumé gives (#331)', () => {
  const r = resume({ education: ['Bachelor of Arts, Metropolitan State University, Aug 2019', 'Full-Stack Web Development Bootcamp, DevLeague, Honolulu'] });
  assert.deepEqual(undated(r, ['nothing here 2020']), [{ i: 1, line: r.education[1], year: '' }]);
  assert.equal(undated(r, ['Bachelor of Arts 2019', 'Work 2018\nDevLeague bootcamp, Honolulu, Jan 2015 - Apr 2015\nOther 2012'])[0].year, '2015');
  assert.deepEqual(undated(resume(), []), []);
});

test('what you confirm counts as yours, a no is remembered, and both survive a backup (#333)', () => {
  const C = cleanCareer({ skills: { [keyOf('Yocto Project (layers, recipes)')]: { name: 'Yocto Project (layers, recipes)', have: true, where: 'At Umbrella I built images with Yocto.', at }, kubernetes: { name: 'Kubernetes', have: true, at }, boardbringup: { name: 'Board bring-up', have: false, at }, bad: 5 }, facts: { x: { about: 'DevLeague', text: 'Bootcamp, DevLeague, Honolulu, 2015', at } } });
  assert.deepEqual(Object.values(C.skills).map((s) => s.cat), ['hardware', 'cloud', 'hardware']);
  assert.equal(confirmedText(C), 'Yocto Project (layers, recipes): At Umbrella I built images with Yocto.\nSkills: Kubernetes\nBootcamp, DevLeague, Honolulu, 2015');
  assert.equal(answerFor(C, 'Board bring-up')!.have, false);
  assert.equal(answerFor(C, 'Kubernetes (k8s) in production')!.have, true, 'another wording of a skill with a known name');
  assert.equal(answerFor(C, 'Secure Boot'), null);
  const d = resume({ skills: [{ group: 'Tools', items: ['Yocto', 'Kubernetes', 'Secure Boot'] }] }), { dropped } = onlyYours(d, ['Linux', confirmedText(C)].join('\n'));
  assert.deepEqual(dropped, ['Secure Boot']);
  assert.ok(!notInResume(onlyYours(d, confirmedText(C)).resume, `${resumeText(resume())}\n${confirmedText(C)}`, 'Kubernetes').some((x) => /Kubernetes/.test(x)));
  assert.equal(catOf('Tagalog'), 'language'); assert.equal(catOf('TypeScript'), 'code'); assert.equal(catOf('Customer onboarding'), 'method');
  // A backup brings them along; where both sides have one, the side you chose wins.
  const a = { career: { skills: { x: { name: 'X', have: true, at } }, facts: {} } }, b = { career: { skills: { x: { name: 'X', have: false, at }, y: { name: 'Y', have: true, at } }, facts: {} } };
  const m = mergeKv(a, b, 'local');
  assert.deepEqual([m.kv.career.skills.x.have, m.kv.career.skills.y.have, m.conflicts.career], [true, true, 1]);
  assert.equal(mergeKv(a, b).kv.career.skills.x.have, false);
  assert.equal(summarize({ kv: b }).find(([k]) => k === 'career')![2], 2);
  assert.equal(validateBackup({ format: 'borderless-backup', version: 2, kv: { career: 'no' } }).ok, false);
});

test('the page: every line changes the part it shows, and an emptied one goes (#332, #335)', async () => {
  const r = resume(), rows = rowsOf({ resume: r });
  const said = (x: ReturnType<typeof rowsOf>) => x.map((row) => row.bits.filter((b) => b.text).map((b, i) => (i ? b.sep ?? '' : '') + b.text).join('')).join('\n');
  assert.equal(said(rows).replace(/\n/g, ''), resumeText(r).replace(/^- /gm, '').replace(/\n/g, ''), 'the same words as the files, in the same order');
  const set = (label: string, t: string, n = 0) => rows.flatMap((x) => x.bits).filter((b) => b.label === label)[n].set(t);
  set('Employer', 'Umbrella Health'); set('What you did', ' ', 1); set('Skills, with commas between them', 'Linux, SQL ,'); set('Contact details, with | between them', 'x@y.test | Porto');
  const t = tidyParts({ resume: r }).resume!;
  assert.deepEqual([t.experience[0].company, t.experience[0].bullets, t.skills[0].items, t.contact], ['Umbrella Health', ['Built APIs.'], ['Linux', 'SQL'], ['x@y.test', 'Porto']]);
  const letter: LetterParts = { name: 'Jordan Sample', contact: ['a@b.test'], date: 'January 1, 2027', to: ['Acme'], greeting: 'Dear Acme team,', body: ['I build APIs.', 'I would like to talk.'], closing: 'Kind regards,' };
  assert.equal(letterText(letter), 'Jordan Sample\na@b.test\n\nJanuary 1, 2027\n\nAcme\n\nDear Acme team,\n\nI build APIs.\n\nI would like to talk.\n\nKind regards,\n\nJordan Sample');
  assert.match(await textOf('l.docx', letterDocx(letter).buffer as ArrayBuffer), /Dear Acme team,\nI build APIs\./);
  assert.equal(said(rowsOf({ letter })).split('\n').length, 9);
});

// ---------- what a search says about you (career-stats.ts, #336) ----------
const { beside, findings, profileOf, wantedIn } = await import('../../web/career-stats.ts');
const NOW = Date.parse('2026-12-17T12:00:00');
const sent = (k: string, title: string, back: '' | 'interview' | 'rejected', o: object = {}, day = '2026-12-01') => ({ key: k, title, companyName: `Co ${k}`, appliedAt: `${day}T12:00:00`, prepMs: 0, events: [{ type: 'submitted', at: `${day}T12:00:00` }, ...(back ? [{ type: back, at: '2026-12-06T12:00:00' }] : [])], ...o });
const general = (o: Partial<Doc> = {}): Doc => ({ id: 'r1', name: 'General', kind: 'resume', type: 'text/plain', size: 1, text: 'React and Node.js developer. PostgreSQL.', addedAt: '2026-11-01', updatedAt: '2026-11-01', ...o });
const inputOf = (jobs: any[], o: object = {}): any => ({ T: { jobs: Object.fromEntries(jobs.map((j) => [j.key, j])) }, docs: [general()], career: { skills: {}, facts: {} }, postings: new Map(), now: NOW, ...o });
const say = (F: ReturnType<typeof findings>, p: keyof typeof F, kind?: string) => F[p].filter((f) => !kind || f.kind === kind).map((f) => f.text).join(' | ');

test('a pattern needs enough answers and a clear difference; a few rejections are never one', () => {
  const all = { used: 40, answered: 40, interviews: 4 };
  assert.equal(beside({ used: 7, answered: 7, interviews: 0 }, all), '');
  assert.equal(beside({ used: 9, answered: 9, interviews: 0 }, all), '', 'fewer than one interview was to be expected');
  assert.equal(beside({ used: 20, answered: 20, interviews: 0 }, all), 'weaker');
  assert.equal(beside({ used: 8, answered: 8, interviews: 1 }, all), '', 'one interview is luck');
  assert.equal(beside({ used: 10, answered: 10, interviews: 3 }, all), 'better');
  const F = findings(inputOf(Array.from({ length: 5 }, (_, i) => sent(`a${i}`, 'Backend Engineer', 'rejected'))));
  assert.equal(Object.values(F).flat().filter((f) => f.kind === 'pattern').length, 0);
});

test('kinds of jobs that go better or worse are patterns, beside your own average', () => {
  const jobs = [...Array.from({ length: 10 }, (_, i) => sent(`b${i}`, 'Backend Engineer', i < 5 ? 'interview' : 'rejected')), ...Array.from({ length: 20 }, (_, i) => sent(`d${i}`, 'Customer Support Specialist', 'rejected'))];
  const F = findings(inputOf(jobs));
  assert.match(say(F, 'strengths', 'pattern'), /invited more often for/);
  assert.match(F.strengths.find((f) => f.kind === 'pattern')!.from, /5 interviews from 10 with an answer\. Your average: 5 interviews from 30/);
  assert.match(say(F, 'gaps', 'pattern'), /fewer invitations/);
  assert.match(F.gaps.find((f) => f.kind === 'pattern')!.from, /does not say that you cannot/);
  assert.match(say(F, 'behavior'), /An invitation came after 5 days \(middle of 5\)/);
});

test('recurring requirements: what you have, what is missing, what you confirmed or said no to', () => {
  const jobs = Array.from({ length: 5 }, (_, i) => sent(`j${i}`, 'Engineer', '')), postings = new Map(jobs.map((j) => [j.key, 'You know React, Kubernetes, Terraform and Docker.']));
  const at = '2026-12-01', career = { skills: { docker: { name: 'Docker', cat: 'cloud', have: true, at }, terraform: { name: 'Terraform', cat: 'cloud', have: false, at } }, facts: {} };
  const I = inputOf(jobs, { postings, career }), F = findings(I);
  assert.equal(wantedIn(I).read, 5);
  assert.match(say(F, 'strengths', 'fact'), /React \(5\)/);
  assert.match(say(F, 'gaps', 'fact'), /not in your résumés: Kubernetes \(5\)\./);
  assert.match(say(F, 'opportunities', 'fact'), /main résumés do not say so: Docker \(5\).*learn one thing next.*Terraform \(5\)/);
  assert.match(say(F, 'opportunities'), /5 applications sent 10 to 45 days ago/);
});

test('the skills profile joins résumés and answers, one entry for a skill, without the ones you said no to', () => {
  const at = '2026-12-01', P = profileOf([general(), general({ id: 'x', text: 'Rust programming language', off: true })], { skills: { postgres: { name: 'Postgres', cat: 'data', have: true, where: 'At Acme', at }, yocto: { name: 'Yocto Project', cat: 'hardware', have: true, at }, kafka: { name: 'Kafka', cat: 'data', have: false, at } }, facts: {} });
  const all = [...P.values()].flat();
  assert.deepEqual(all.map((x) => [x.name, x.from]).sort(), [['Node.js', 'résumé'], ['Postgres', 'both'], ['React', 'résumé'], ['Yocto Project', 'you']]);
  assert.equal(P.get('hardware')![0].name, 'Yocto Project');
});

test('a no because of your region is told as it is, and is no gap (#407)', () => {
  const jobs = [...Array.from({ length: 10 }, (_, i) => sent(`b${i}`, 'Backend Engineer', i < 5 ? 'interview' : 'rejected')),
    ...Array.from({ length: 20 }, (_, i) => { const r = sent(`d${i}`, 'Customer Support Specialist', 'rejected'); Object.assign(r.events[1], { why: 'region' }); return r; })];
  const F = findings(inputOf(jobs));
  assert.equal(F.gaps.filter((f) => f.kind === 'pattern').length, 0);
  assert.ok(F.behavior.some((f) => /^Turned down with a reason: region not allowed \(20\)\.$/.test(f.text)));
  assert.ok(F.opportunities.some((f) => /^20 employers said no because of your region/.test(f.text)));
});
