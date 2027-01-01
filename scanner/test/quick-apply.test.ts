// Quick apply (#415): what goes into a form's fields and where it came from, when an application is
// ready, which résumé goes with it, and that nothing about your right to work is ever answered for you.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanAnswers, cleanData, cleanDetails, detailsCount, detailsMissing, knownDetails, nameOnTop, qKey, suggestDetails } from '../../web/apply/details.ts';
import { blocks, fill, fillOne, kindOf, learned, markOf, toSend, type FillContext } from '../../web/apply/fill.ts';
import { alreadyApplied, pickCover, nextStep, pickResume, readiness } from '../../web/apply/ready.ts';
import { SYSTEMS, systemOf } from '../../web/apply/systems.ts';
import type { ApplyForm, Doc, FormField, JobRecord } from '../../web/types.ts';
import type { Details, Prepared } from '../../web/apply/types.ts';

const field = (name: string, label: string, over: Partial<FormField> = {}): FormField => ({ name, label, type: 'text', required: true, group: 'main', ...over });
const yn = (name: string, label: string, over: Partial<FormField> = {}) => field(name, label, { type: 'select', options: ['Yes', 'No'], ...over });
const DETAILS: Partial<Details> = { firstName: 'Ana', lastName: 'Reyes', email: 'ana@example.com', phone: '+63 917 555 0100', city: 'Cebu City', country: 'Philippines', linkedin: 'https://linkedin.com/in/anareyes', workIn: 'US, Philippines', relocate: 'no', salary: 'USD 90,000 a year' };
const doc = (id: string, over: Partial<Doc> = {}): Doc => ({ id, name: `${id}.pdf`, kind: 'resume', size: 10, text: 'Node.js and React for eight years', addedAt: '2026-01-01', updatedAt: '2026-01-01', ...over });
const ctx = (over: Partial<FillContext> = {}): FillContext => ({ details: DETAILS, answers: {}, given: {}, resume: doc('cv'), cover: null, job: { location: 'Remote' }, ...over });

test('a field is told by its name in the form, else by its label, and anything else is a question for you', () => {
  const k = (name: string, label: string, over?: Partial<FormField>) => kindOf(field(name, label, over));
  assert.deepEqual([k('first_name', 'First Name'), k('last_name', 'Last Name'), k('name', 'Full name'), k('email', 'Email'), k('phone', 'Phone'), k('org', 'Current company'), k('location', 'Current location')], ['first', 'last', 'full', 'email', 'phone', 'company', 'location']);
  assert.deepEqual([k('urls[LinkedIn]', 'LinkedIn URL'), k('urls[GitHub]', 'GitHub URL'), k('urls[Other]', 'Other website')], ['linkedin', 'github', 'website']);
  assert.deepEqual([k('question_1', 'LinkedIn Profile'), k('question_2', 'What’s the name you’d prefer us to use throughout the interview process?'), k('question_3', 'Salary expectations'), k('q', 'When can you start?')], ['linkedin', 'preferred', 'salary', 'notice']);
  assert.equal(k('resume', 'Resume/CV', { type: 'file' }), 'resume');
  assert.equal(k('cover_letter', 'Cover Letter', { type: 'file' }), 'cover');
  assert.equal(k('question_9', 'Work samples', { type: 'file' }), 'file');
  assert.equal(k('q', 'What is your current country of residence?', { type: 'select', options: ['Philippines'] }), 'country');
  assert.equal(k('q', 'Will you now or in the future require sponsorship for a visa to remain in your current location?', { type: 'select', options: ['Yes', 'No'] }), 'sponsorship');
  assert.equal(k('q', 'Are you legally authorized to work in the United States?', { type: 'select', options: ['Yes', 'No'] }), 'workauth');
  assert.equal(k('q', 'Are you currently based out of the Netherlands?', { type: 'select', options: ['Yes', 'No'] }), 'question');
  assert.equal(k('q', 'Have you previously worked at or consulted for GitLab?', { type: 'select', options: ['Yes', 'No'] }), 'question');
  // A choice is never taken for a box to type a name or a link into.
  assert.equal(k('q', 'LinkedIn', { type: 'select', options: ['Yes', 'No'] }), 'question');
  assert.equal(k('q', 'I agree to the privacy policy', { type: 'multiselect', options: ['Yes'] }), 'consent');
  assert.equal(k('data_compliance', 'Consent', { type: 'select', options: ['I agree'] }), 'consent');
  assert.equal(k('eeo[gender]', 'Gender', { type: 'select', options: ['Male'], group: 'voluntary' }), 'voluntary');
});

test('your details fill the fields every form asks, marked as yours', () => {
  const f = fill({ platform: 'lever', applyUrl: 'https://x.test/apply', from: 'page', readAt: '', fields: [field('name', 'Full name'), field('email', 'Email'), field('location', 'Current location', { required: false }), field('org', 'Current company', { required: false }), field('urls[LinkedIn]', 'LinkedIn URL'), field('resume', 'Resume/CV', { type: 'file' })] }, ctx());
  assert.deepEqual(f.map((x) => [x.value, x.from]), [['Ana Reyes', 'verified'], ['ana@example.com', 'verified'], ['Cebu City, Philippines', 'verified'], [null, 'missing'], ['https://linkedin.com/in/anareyes', 'verified'], ['cv.pdf', 'verified']]);
  assert.equal(f[5].doc, 'cv');
  assert.equal(f[0].why, 'From your application details');
  assert.deepEqual(f.filter(blocks), []);
  assert.deepEqual(toSend(f).map((x) => x.field.name), ['name', 'email', 'location', 'urls[LinkedIn]', 'resume']);
});

test('a full name needs both names, and an empty detail is asked for and never made up', () => {
  const one = fillOne(field('name', 'Full name'), ctx({ details: { firstName: 'Ana' } }));
  assert.deepEqual([one.value, one.from, one.why], [null, 'missing', 'Not in your application details yet']);
  assert.ok(blocks(one));
  assert.equal(fillOne(field('phone', 'Phone'), ctx({ details: {} })).from, 'missing');
});

test('a choice is filled only with one of the form’s own choices', () => {
  const countries = ['Netherlands', 'Philippines', 'United States', 'United States Minor Outlying Islands'];
  const country = (c: string, options = countries) => fillOne(field('q', 'What is your current country of residence?', { type: 'select', options }), ctx({ details: { country: c } }));
  assert.deepEqual([country('Philippines').value, country('philippines').value, country('US').value, country('USA').value, country('Holland').value], ['Philippines', 'Philippines', 'United States', 'United States', 'Netherlands']);
  assert.equal(country('US', ['United States of America', 'Canada']).value, 'United States of America');
  const none = country('Atlantis');
  assert.deepEqual([none.value, none.from, none.why], [null, 'missing', 'Your details do not match one of its choices: pick one']);
  assert.equal(fillOne(yn('q', 'Are you willing to relocate?'), ctx()).value, 'No');
  assert.equal(fillOne(field('q', 'Are you willing to relocate?', { type: 'select', options: ['Yes', 'No', 'Maybe'] }), ctx()).from, 'missing');
});

test('an answer you saved is used for the same question in any punctuation, and only if the form has that choice', () => {
  const answers = cleanAnswers({ [qKey('Have you previously worked at Acme?')]: { q: 'Have you previously worked at Acme?', a: 'No', at: '2027-01-01' }, [qKey('Which languages?')]: { q: 'Which languages?', a: ['English', 'Spanish'], at: '' } });
  const a = fillOne(yn('question_5', 'have you previously worked at ACME'), ctx({ answers }));
  assert.deepEqual([a.value, a.from, a.why], ['No', 'verified', 'Your saved answer to this question']);
  assert.equal(fillOne(yn('question_5', 'Have you previously worked at Globex?'), ctx({ answers })).from, 'missing');
  assert.equal(fillOne(field('q', 'Have you previously worked at Acme?', { type: 'select', options: ['I have', 'I have not'] }), ctx({ answers })).from, 'missing');
  assert.deepEqual(fillOne(field('q', 'Which languages?', { type: 'multiselect', options: ['English', 'French', 'Spanish'] }), ctx({ answers })).value, ['English', 'Spanish']);
  assert.equal(fillOne(field('q', 'Which languages?', { type: 'multiselect', options: ['English', 'French'] }), ctx({ answers })).from, 'missing');
});

test('what you answer for one application wins, and an answer the form cannot take is not used', () => {
  const f = yn('question_7', 'Are you fluent in Dutch?');
  assert.deepEqual(fillOne(f, ctx({ given: { question_7: { value: 'No', at: '' } } })).value, 'No');
  assert.equal(fillOne(f, ctx({ given: { question_7: { value: 'Maybe', at: '' } } })).from, 'missing');
  const mine = fillOne(field('email', 'Email'), ctx({ given: { email: { value: 'other@example.com', at: '' } } }));
  assert.deepEqual([mine.value, mine.why], ['other@example.com', 'Your answer for this application']);
});

test('your right to work is never answered for you: at most a suggestion, where the role names a country you named', () => {
  const sponsor = yn('q1', 'Will you now or in the future require sponsorship to work in the country in which this role is located?');
  const us = fillOne(sponsor, ctx({ job: { location: 'Remote, US' } }));
  assert.deepEqual([us.value, us.from], ['No', 'inferred']);
  assert.match(us.why, /You said you may work in US without a visa or sponsorship/);
  assert.ok(blocks(us), 'a suggestion does not count until you confirm it');
  assert.deepEqual(toSend([us]), []);
  // Confirmed: it is yours.
  assert.equal(fillOne(sponsor, ctx({ job: { location: 'Remote, US' }, given: { q1: { value: 'No', at: '' } } })).from, 'verified');
  const auth = fillOne(yn('q2', 'Are you legally authorized to work in the United States?'), ctx());
  assert.deepEqual([auth.value, auth.from], ['Yes', 'inferred']);
  // A country that is not on your list is no reason to answer for you, and neither is no country at all.
  for (const location of ['Remote, Netherlands', 'Remote', 'Join us from anywhere', null]) assert.deepEqual([fillOne(sponsor, ctx({ job: { location } })).value, fillOne(sponsor, ctx({ job: { location } })).from], [null, 'missing'], String(location));
  assert.equal(fillOne(sponsor, ctx({ job: { location: 'Remote, US' }, details: { ...DETAILS, workIn: '' } })).from, 'missing');
  // More than yes or no, or both questions in one, or a box to type into: asked.
  assert.equal(fillOne(field('q', 'Will you require sponsorship?', { type: 'select', options: ['Yes', 'No', 'In the future'] }), ctx({ job: { location: 'US' } })).from, 'missing');
  assert.equal(fillOne(yn('q', 'Are you authorized to work in the US without visa sponsorship?'), ctx()).from, 'missing');
  assert.equal(fillOne(field('q', 'If you hold a work permit, give its details.', { type: 'textarea', required: false }), ctx({ job: { location: 'US' } })).from, 'missing');
  // The same words can mean another country at another employer: an answer you saved is a suggestion here, not an answer.
  const before = fillOne(sponsor, ctx({ job: { location: 'Remote, Netherlands' }, answers: cleanAnswers({ [qKey(sponsor.label)]: { q: sponsor.label, a: 'No', at: '' } }) }));
  assert.deepEqual([before.value, before.from, before.why], ['No', 'inferred', 'You answered this question so before. Confirm it for this role, or change it.']);
});

test('consent and voluntary questions about you are left for the employer’s page, and never block', () => {
  const f = [field('data_compliance', 'Consent', { type: 'select', options: ['I agree'] }), field('gender', 'Gender', { type: 'select', options: ['Male', 'Female'], group: 'voluntary', required: false }), field('q', 'Portfolio file', { type: 'file' })].map((x) => fillOne(x, ctx({ answers: cleanAnswers({ gender: { q: 'Gender', a: 'Female', at: '' } }) })));
  assert.deepEqual(f.map((x) => [x.value, x.from]), [[null, 'yours'], [null, 'yours'], [null, 'yours']]);
  assert.deepEqual(f.filter(blocks), []);
});

test('a résumé or letter written here is marked as written here; a letter is missing until there is one for this role', () => {
  const made = fillOne(field('resume', 'Resume/CV', { type: 'file' }), ctx({ resume: doc('made', { resume: { name: 'Ana Reyes', headline: '', contact: [], summary: '', experience: [], skills: [], education: [], other: [] } }) }));
  assert.deepEqual([made.from, made.why], ['generated', 'A résumé made here from your own résumés']);
  assert.equal(fillOne(field('resume', 'Resume/CV', { type: 'file' }), ctx({ resume: null })).from, 'missing');
  const letter = field('cover_letter', 'Cover Letter', { type: 'file', required: false });
  assert.deepEqual([fillOne(letter, ctx()).from, blocks(fillOne(letter, ctx()))], ['missing', false]);
  assert.equal(fillOne(letter, ctx({ cover: doc('l', { kind: 'cover' }) })).from, 'verified');
});

test('the mark of an application changes with what would be sent, and with nothing else', () => {
  const form: ApplyForm = { platform: 'greenhouse', applyUrl: 'u', from: 'feed', readAt: '', fields: [field('email', 'Email'), yn('q', 'Dutch?')] };
  const a = markOf('u', fill(form, ctx()), 'cv', null);
  assert.equal(a, markOf('u', fill(form, ctx({ job: { location: 'Elsewhere' } })), 'cv', null));
  assert.notEqual(a, markOf('u', fill(form, ctx({ given: { q: { value: 'Yes', at: '' } } })), 'cv', null));
  assert.notEqual(a, markOf('u', fill(form, ctx()), 'other', null));
  assert.notEqual(a, markOf('u', fill(form, ctx({ details: { ...DETAILS, email: 'b@example.com' } })), 'cv', null));
});

// ---------- your details ----------
test('details: tidied, counted, and the three no form goes without', () => {
  assert.deepEqual(cleanDetails({ firstName: '  Ana  ', lastName: '', relocate: 'maybe', email: 'a@b.co', other: 'x', phone: 5 }), { firstName: 'Ana', email: 'a@b.co', phone: '5' });
  assert.deepEqual(detailsMissing({ firstName: 'Ana' }), ['Last name', 'Email']);
  assert.deepEqual(detailsMissing(DETAILS), []);
  assert.deepEqual(detailsCount({ firstName: 'Ana', relocate: 'no' }), [2, 15]);
  assert.deepEqual(cleanDetails(null), {});
});

test('suggestions come from your résumé and profile with where each was read, and only for boxes still empty', () => {
  const cv = { name: 'ana-reyes.pdf', text: 'Ana Reyes\nana.reyes@example.com | +63 917 555 0100 | linkedin.com/in/ana-reyes | github.com/anar\n2019 - 2024 Acme', resume: { name: 'Ana Maria Reyes', headline: '', contact: [], summary: '', experience: [], skills: [], education: [], other: [] } };
  const s = suggestDetails({ email: 'mine@example.com' }, [cv], { livesIn: 'Philippines', citizenship: 'US, Ireland' });
  assert.deepEqual(s.values, { firstName: 'Ana', lastName: 'Maria Reyes', phone: '+63 917 555 0100', linkedin: 'linkedin.com/in/ana-reyes', github: 'github.com/anar', country: 'Philippines', workIn: 'US, Ireland' });
  assert.equal(s.from.firstName, 'From ana-reyes.pdf');
  assert.equal(s.from.workIn, 'From your citizenship in your profile');
  assert.equal(suggestDetails({}, [{ name: 'cv.txt', text: 'Curriculum Vitae\nana@example.com' }], null).values.firstName, undefined);
  assert.deepEqual(suggestDetails({}, [], null), { values: {}, from: {} });
  // Years are not a phone number.
  assert.equal(suggestDetails({}, [{ name: 'cv.txt', text: 'Acme 2019 - 2024, 2015-2018' }], null).values.phone, undefined);
});

test('saved data that is damaged is left out, piece by piece', () => {
  const d = cleanData({ details: { firstName: 'Ana' }, answers: { [qKey('Dutch?')]: { q: 'Dutch?', a: 'No', at: '' }, wrong: { q: 'Another question', a: 'Yes' }, empty: { q: 'empty', a: '' }, bad: 5 },
    prepared: { a: { key: 'a', job: { title: 'Engineer' }, answers: null, log: [{ what: 'Prepared' }, 5], form: { fields: 'no' } }, b: { key: 'other', job: {} }, c: 7 } });
  assert.deepEqual(d.details, { firstName: 'Ana' });
  assert.deepEqual(Object.keys(d.answers), ['dutch']);
  assert.deepEqual(Object.keys(d.prepared), ['a']);
  assert.deepEqual([d.prepared.a.answers, d.prepared.a.log, d.prepared.a.form], [{}, [{ what: 'Prepared' }], null]);
  assert.deepEqual(cleanData(undefined), { details: {}, answers: {}, prepared: {}, out: {} });
  assert.deepEqual(cleanData({ out: { gone: '2027-01-01', bad: 5, a: '2027-01-01' }, prepared: { a: { key: 'a', job: {} } } }).out, { gone: '2027-01-01' });
});

// ---------- hiring systems ----------
test('each hiring system says what can be read of its form, where the form is, and why you send it yourself', () => {
  assert.deepEqual(Object.values(SYSTEMS).filter((s) => s.reads === 'form').map((s) => s.key).sort(), ['greenhouse', 'lever']);
  for (const k of ['greenhouse', 'lever', 'ashby', 'workable']) { assert.ok(SYSTEMS[k].sources.length && SYSTEMS[k].sends, k); for (const s of SYSTEMS[k].sources) assert.match(s.url, /^https:\/\//); }
  assert.equal(SYSTEMS.lever.applyUrl('https://jobs.lever.co/acme/abc?lever-source=x'), 'https://jobs.lever.co/acme/abc/apply');
  assert.equal(SYSTEMS.lever.applyUrl('https://jobs.lever.co/acme/abc/apply'), 'https://jobs.lever.co/acme/abc/apply');
  assert.equal(SYSTEMS.ashby.applyUrl('https://jobs.ashbyhq.com/acme/1/'), 'https://jobs.ashbyhq.com/acme/1/application');
  assert.equal(systemOf({ platform: 'greenhouse', url: null })?.key, 'greenhouse');
  assert.equal(systemOf({ platform: null, url: 'https://apply.workable.com/acme/j/ABC/' })?.key, 'workable');
  assert.equal(systemOf({ platform: 'hiringcafe', url: 'https://hiring.cafe/job/1' }), null);
  assert.equal(systemOf({ platform: 'constructor', url: 'https://acme.test/careers/1' }), null);
  assert.equal(SYSTEMS.workday.reads, 'details');
});

test('a name is read off the top of a résumé only where it is plainly one (#430)', () => {
  const top = (first: string, rest = 'ana@example.com') => nameOnTop(`${first}\n${rest}\nAcme, 2019 - 2024`);
  assert.deepEqual([top('Ana Reyes'), top('  Ana   María O’Neil '), top('ANA REYES-CRUZ'), top('Ana B. Reyes')], ['Ana Reyes', 'Ana María O’Neil', 'Ana Reyes-Cruz', 'Ana B. Reyes']);
  for (const no of ['Curriculum Vitae', 'Backend Engineer', 'Ana', 'ana reyes', 'Ana Reyes, PhD', 'A N A R E Y E S', 'I build APIs', 'Ana Reyes Backend Engineer', '']) assert.equal(top(no), null, no);
  assert.equal(top('New York', 'I build things'), null, 'nothing to reach a person by under it');
  assert.equal(nameOnTop(undefined), null);
});

test('what your résumé says is put in with where it was read, and yours takes its place (#430)', () => {
  const k = knownDetails({ email: 'mine@example.com' }, [{ name: 'cv.pdf', text: 'Ana Reyes\nother@example.com' }], null);
  assert.deepEqual(k.details, { firstName: 'Ana', lastName: 'Reyes', email: 'mine@example.com' });
  const c = ctx({ details: k.details, found: k.found }), name = fillOne(field('name', 'Full name'), c);
  assert.deepEqual([name.value, name.from, name.why], ['Ana Reyes', 'found', 'From cv.pdf. Check it.']);
  assert.equal(fillOne(field('email', 'Email'), c).from, 'verified');
  assert.equal(blocks(name), false);
  assert.equal(toSend([name]).length, 1);
  // Your right to work is still only a suggestion, also where your citizenship speaks for it.
  const w = knownDetails({}, [], { citizenship: 'US' }), q = fillOne(yn('q', 'Are you legally authorized to work in the United States?'), ctx({ details: w.details, found: w.found }));
  assert.deepEqual([q.value, q.from], ['Yes', 'inferred']);
  assert.match(q.why, /^From your citizenship in your profile/);
});

test('a name or email typed into a form is kept for the next one; an answer for one employer is not (#429)', () => {
  assert.deepEqual(learned('first', ' Ana ', {}), { firstName: 'Ana' });
  assert.deepEqual(learned('full', 'Ana Maria Reyes', {}), { firstName: 'Ana', lastName: 'Maria Reyes' });
  assert.deepEqual([learned('email', 'new@b.co', { email: 'a@b.co' }), learned('full', 'Ana', {}), learned('salary', '90000', {}), learned('question', 'Yes', {}), learned('email', '  ', {})], [{}, {}, {}, {}, {}]);
});

// ---------- ready or not ----------
const FORM: ApplyForm = { platform: 'greenhouse', applyUrl: 'https://boards.test/acme/1', from: 'feed', readAt: '2027-01-01T00:00:00Z', fields: [
  field('first_name', 'First Name'), field('last_name', 'Last Name'), field('email', 'Email'), field('resume', 'Resume/CV', { type: 'file' }), field('cover_letter', 'Cover Letter', { type: 'file', required: false }),
  yn('question_1', 'Are you fluent in Dutch?'), yn('question_2', 'Will you require sponsorship to work in the United States?'), field('gender', 'Gender', { type: 'select', options: ['Male'], group: 'voluntary', required: false })] };
const prepared = (over: Partial<Prepared> = {}): Prepared => ({ key: '7', job: { id: 7, title: 'Backend Engineer', companyName: 'Acme', location: 'Remote' }, system: 'greenhouse', url: FORM.applyUrl, form: FORM, resume: 'cv', resumeWhy: 'Your only résumé.', cover: null, answers: {}, preparedAt: '2027-01-01T00:00:00Z', log: [], ...over });
const docs = (id: string | null | undefined) => (id === 'cv' ? doc('cv') : id === 'letter' ? doc('letter', { kind: 'cover', name: 'letter.docx' }) : null);
const ready = (p: Prepared, over: Partial<Parameters<typeof readiness>[1]> = {}) => readiness(p, { details: DETAILS, answers: {}, doc: docs, ...over });

test('an application needs your input until every required field is yours, then it is ready', () => {
  const a = ready(prepared());
  assert.equal(a.status, 'input');
  assert.deepEqual(a.checks.map((c) => [c.key, c.state]), [['resume', 'ok'], ['cover', 'note'], ['questions', 'todo'], ['work', 'todo'], ['form', 'note']]);
  assert.equal(a.checks[2].text, '1 required field needs your answer, and 1 suggestion waits for your yes.');
  assert.equal(a.checks[4].text, '1 question is left for you on the employer’s page: consent, and voluntary ones about who you are.');
  const b = ready(prepared({ answers: { question_1: { value: 'No', at: '' }, question_2: { value: 'No', at: '' } } }));
  assert.equal(b.status, 'ready');
  assert.deepEqual(b.checks.map((c) => [c.key, c.state]), [['resume', 'ok'], ['cover', 'note'], ['questions', 'ok'], ['work', 'ok'], ['form', 'note']]);
  assert.equal(b.checks[2].text, 'All 5 required fields are filled in.');
});

test('no résumé, missing details or a required letter each keep it from being ready', () => {
  const given = { question_1: { value: 'No', at: '' }, question_2: { value: 'No', at: '' } };
  assert.equal(ready(prepared({ answers: given, resume: null })).status, 'input');
  const lacking = ready(prepared({ answers: given }), { details: { firstName: 'Ana' } });
  assert.deepEqual([lacking.status, lacking.checks[2].text], ['input', '2 required fields need your answer.']);
  // Typed into the form itself, they need not be in your details as well (#429).
  assert.equal(ready(prepared({ answers: { ...given, last_name: { value: 'Reyes', at: '' }, email: { value: 'a@b.co', at: '' } } }), { details: { firstName: 'Ana' } }).status, 'ready');
  // Without its form here, they have to be there to copy.
  assert.ok(ready(prepared({ form: null, system: 'lever', noForm: 'not-followed' }), { details: { firstName: 'Ana' } }).checks.some((c) => c.state === 'todo' && c.text === 'Your details lack: Last name, Email.'));
  const must: ApplyForm = { ...FORM, fields: FORM.fields.map((f) => (f.name === 'cover_letter' ? { ...f, required: true } : f)) };
  assert.deepEqual([ready(prepared({ answers: given, form: must })).status, ready(prepared({ answers: given, form: must })).checks[1].state], ['input', 'todo']);
  assert.equal(ready(prepared({ answers: given, form: must, cover: 'letter' })).status, 'ready');
});

test('there is always one next thing to do, in the order of the page (#429)', () => {
  const given = { question_1: { value: 'No', at: '' }, question_2: { value: 'No', at: '' } };
  const next = (p: Prepared, over: Parameters<typeof ready>[1] = {}) => { const n = nextStep(p, ready(p, over)); return [n.do, n.step, n.field, n.left]; };
  assert.deepEqual(next(prepared({ resume: null })), ['resume', 1, undefined, 3]);
  assert.deepEqual(next(prepared()), ['field', 2, 'question_1', 2]);
  assert.equal(nextStep(prepared(), ready(prepared())).text, 'Next: answer “Are you fluent in Dutch?”');
  assert.match(nextStep(prepared({ answers: { question_1: given.question_1 } }), ready(prepared({ answers: { question_1: given.question_1 } }))).text, /^Next: confirm “Will you require sponsorship/);
  assert.deepEqual(next(prepared({ answers: given })), ['send', 3, undefined, 0]);
  assert.deepEqual(next(prepared({ form: null, noForm: 'not-followed' }), { details: {} }), ['details', 2, undefined, 1]);
  assert.equal(next(prepared({ form: null, noForm: 'not-followed' }))[0], 'send');
  for (const p of [prepared({ form: null, noForm: 'closed' }), prepared({ url: null, form: null, noForm: 'no-link' }), prepared({ answers: given, submitted: { at: '2027-01-02', method: 'on-the-employers-page' } })]) assert.equal(next(p)[0], 'none');
});

test('approval covers what you read: it lapses when an answer, a detail or a file changes', () => {
  const given = { question_1: { value: 'No', at: '' }, question_2: { value: 'No', at: '' } };
  const mark = ready(prepared({ answers: given })).mark;
  const p = prepared({ answers: given, approved: { at: '2027-01-01', mark } });
  assert.equal(ready(p).approved, true);
  assert.equal(ready({ ...p, answers: { ...given, question_1: { value: 'Yes', at: '' } } }).approved, false);
  assert.equal(ready(p, { details: { ...DETAILS, email: 'new@example.com' } }).approved, false);
  assert.equal(ready({ ...p, cover: 'letter' }).approved, false);
  assert.equal(ready(prepared({ answers: given })).approved, false);
});

test('a form that cannot be read means finishing on the employer’s page; no link or a closed role cannot be prepared', () => {
  const a = ready(prepared({ form: null, system: 'ashby', noForm: 'unsupported' }));
  assert.deepEqual([a.status, a.filled, a.checks.at(-1)], ['manual', [], { key: 'form', state: 'note', text: 'Ashby: Its public job feed lists roles only. The questions of a form are given to the employer’s own key.' }]);
  assert.equal(ready(prepared({ form: null, noForm: 'failed' })).status, 'manual');
  assert.match(ready(prepared({ form: null, noForm: 'failed' })).checks.at(-1)!.text, /Greenhouse did not answer just now/);
  assert.equal(ready(prepared({ form: null, system: 'lever', noForm: 'not-followed' })).status, 'manual');
  assert.equal(ready(prepared({ form: null, noForm: 'closed' })).status, 'unsupported');
  assert.equal(ready(prepared({ form: null, url: null, system: null, noForm: 'no-link' })).status, 'unsupported');
  assert.equal(ready(prepared({ form: null, system: null, noForm: 'unknown-system' })).status, 'unsupported');
  assert.equal(ready(prepared({ submitted: { at: '2027-01-02', method: 'on-the-employers-page' } })).status, 'submitted');
});

test('a role you already applied to says so, under this record or another one that is the same role', () => {
  const rec = (key: string, over: Partial<JobRecord> = {}): JobRecord => ({ key, title: 'Backend Engineer', companyName: 'Acme', url: `https://boards.test/acme/${key}`, ...over });
  assert.equal(alreadyApplied('7', { 7: rec('7') }), null);
  assert.equal(alreadyApplied('7', { 7: rec('7', { appliedAt: '2026-12-01T00:00:00Z' }) })?.key, '7');
  // The same role found through a search source, applied to there.
  const jobs = { 7: rec('7'), 'url:x': rec('url:x', { source: 'hiringcafe', appliedAt: '2026-12-01T00:00:00Z' }), 9: rec('9', { title: 'Designer', appliedAt: '2026-12-02T00:00:00Z' }) };
  assert.equal(alreadyApplied('7', jobs)?.key, 'url:x');
  assert.equal(alreadyApplied('nope', jobs), null);
  const a = ready(prepared(), { applied: jobs['url:x'] });
  assert.deepEqual(a.checks.at(-1), { key: 'applied', state: 'todo', text: 'You already applied to this role.' });
});

test('the résumé for a role: the attached one, one made for it, else the one that names most of what the posting asks', () => {
  const node = doc('node', { text: 'Node.js, React, PostgreSQL and TypeScript', addedAt: '2026-01-01' }), py = doc('py', { text: 'Python, Django and PostgreSQL', addedAt: '2026-06-01' });
  const posting = { title: 'Backend Engineer', text: 'We use Python and Django on PostgreSQL.' };
  assert.deepEqual(pickResume('7', 'node', [node, py], posting), { id: 'node', why: 'The one you attached to this application.' });
  assert.deepEqual(pickResume('7', null, [node, py, doc('made', { forJob: '7' })], posting), { id: 'made', why: 'Made for this role.' });
  assert.deepEqual(pickResume('7', null, [node, py, doc('other', { forJob: '8' })], posting), { id: 'py', why: 'It names 3 of the 3 skills this posting asks for, the most of your 2 résumés.' });
  assert.deepEqual(pickResume('7', null, [node, py], { title: 'Backend Engineer', text: '' }), { id: 'py', why: 'Your newest résumé.' });
  assert.deepEqual(pickResume('7', null, [{ ...node, general: true }, py], { title: 'Chef', text: 'Cooking.' }), { id: 'node', why: 'Your main résumé.' });
  assert.deepEqual(pickResume('7', null, [node], posting), { id: 'node', why: 'Your only résumé.' });
  assert.deepEqual(pickResume('7', 'gone', [doc('scan', { text: '' }), doc('off', { off: true })], posting), { id: null, why: '' });
});

test('a cover letter is only ever the one written for this role', () => {
  const letters = [doc('a', { kind: 'cover', forJob: '8' }), doc('b', { kind: 'cover', forJob: '7', updatedAt: '2026-01-01' }), doc('c', { kind: 'cover', forJob: '7', updatedAt: '2026-02-01' }), doc('d', { kind: 'cover' })];
  assert.equal(pickCover('7', null, letters), 'c');
  assert.equal(pickCover('7', 'd', letters), 'd');
  assert.equal(pickCover('9', null, letters), null);
});
