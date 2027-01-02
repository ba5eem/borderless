// What a posting says about applying, read with fixed rules (#501).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asksOf, packAsks, unpackAsks } from '../../web/asks.ts';

const pad = ' We are a small remote company that makes tools for people who work from home, and we like to write things down.';
const read = (s: string) => asksOf(s + pad)!;

test('a posting with no text says nothing, which is not the same as asking nothing', () => {
  assert.equal(asksOf(''), null);
  assert.equal(asksOf(null), null);
  assert.deepEqual(read('We need a writer.'), { degree: null, cover: null, test: null, stages: null, extra: [], reader: null });
});

test('degree: the lowest one that will do, and how firmly it is asked', () => {
  const d = (s: string) => { const x = read(s).degree; return x && [x.level, x.need]; };
  assert.deepEqual(d('Bachelor’s degree in Computer Science.'), ['bachelor', 'required']);
  assert.deepEqual(d("Bachelor's or Master's degree in a related field."), ['bachelor', 'required']);
  assert.deepEqual(d('BS degree in CS or equivalent practical experience.'), ['bachelor', 'equivalent']);
  assert.deepEqual(d('A Master’s degree is a plus.'), ['master', 'preferred']);
  assert.deepEqual(d('PhD in machine learning required.'), ['phd', 'required']);
  assert.deepEqual(d('No degree required.'), ['none', 'required']);
  assert.deepEqual(d('You do not need a degree to apply.'), ['none', 'required']);
  assert.deepEqual(d('Nice to have:\n- Python\n- Bachelor’s degree in any field\n'), ['bachelor', 'preferred']);
  for (const s of ['Our founders hold PhDs from MIT.', 'We offer tuition support for a bachelor’s degree.', 'A high degree of autonomy.', 'You are a Scrum Master.', 'You have mastered SQL.']) assert.equal(d(s), null, s);
});

test('cover letter: asked, optional or not wanted', () => {
  const c = (s: string) => read(s).cover?.need ?? null;
  assert.equal(c('Please send your CV and a cover letter.'), 'asked');
  assert.equal(c('A cover letter is optional.'), 'optional');
  assert.equal(c('No cover letter needed.'), 'no');
  assert.equal(c('Please don’t send a cover letter.'), 'no');
  assert.equal(c('You write clear letters to customers.'), null);
});

test('tests count only where the text is about hiring, not about the work', () => {
  const t = (s: string) => read(s).test?.kind ?? null;
  assert.equal(t('The interview process includes a take-home assignment.'), 'takehome');
  assert.equal(t('Candidates complete a coding challenge.'), 'test');
  assert.equal(t('Our hiring process: a call, then a technical assessment.'), 'test');
  for (const s of ['You carry out technical assessments of vendors.', 'Write test plans and coding exercises for students.', 'Your take-home pay is yours.', 'Publish case studies.']) assert.equal(t(s), null, s);
});

test('interview stages: a number in words, or the steps listed under a heading', () => {
  const n = (s: string) => read(s).stages?.n ?? null;
  assert.equal(n('We have a four-stage interview process.'), 4);
  assert.equal(n('There are 3 rounds of interviews.'), 3);
  assert.equal(n('Interview process\n- Recruiter call\n- Technical interview\n- Team conversation\n- Offer\n\nBenefits\n- Health'), 3);
  assert.equal(n('You run a 5-step sales process.'), null);
  assert.equal(n('Interview process\nWe will be in touch.'), null);
});

test('what else the application needs, and who reads it', () => {
  const e = (s: string) => read(s).extra.map((x) => x.kind);
  assert.deepEqual(e('Please include a short video introduction with your application.'), ['video']);
  assert.deepEqual(e('Answer the following questions in your application.'), ['questions']);
  assert.deepEqual(e('Please submit a link to your portfolio.'), ['portfolio']);
  assert.deepEqual(e('You manage a portfolio of 40 clients and submit reports.'), []);
  const r = (s: string) => read(s).reader?.who ?? null;
  assert.equal(r('We may use artificial intelligence (AI) tools to support parts of the hiring process, such as reviewing applications.'), 'ai');
  assert.equal(r('Every application is read by a real person.'), 'person');
  assert.equal(r('We do not use AI to screen applications.'), 'person');
  assert.equal(r('Send your CV to jobs@acme.example'), 'email');
  for (const s of ['If you use AI in the hiring process, tell us.', 'We use AI to make better maps.', 'Agencies: do not send a CV to jobs@acme.example', 'For accommodation with your application, email help@acme.example']) assert.equal(r(s), null, s);
});

test('each finding carries the words it came from, cut short', () => {
  const x = read('Hello there. Please send a cover letter with your CV. Thanks.');
  assert.equal(x.cover!.quote, 'Please send a cover letter with your CV.');
  assert.ok(read(`Cover letter ${'x '.repeat(400)}`).cover!.quote.length <= 200);
});

test('the compact form for the list of roles comes back as it was, without the quotes', () => {
  const f = { years: 5, asks: read('Bachelor’s degree or equivalent experience. Please send a cover letter and a link to your portfolio. The interview process has 4 stages and a take-home assignment. Every application is read by a person.') };
  const s = packAsks(f, { baseline: true, skills: [0, 37] })!;
  assert.deepEqual(unpackAsks(s, Array.from({ length: 40 }, (_, i) => `k${i}`)), {
    years: 5, degree: { level: 'bachelor', need: 'equivalent' }, cover: 'asked', test: 'takehome', stages: 4, extra: ['portfolio'], reader: 'person', baseline: true, skills: ['k0', 'k37'],
  });
  assert.ok(s.length < 40, s);
  assert.equal(packAsks({ years: null, asks: read('We need a writer.') }), '', 'text read, nothing found');
  assert.equal(unpackAsks(undefined, []), null, 'an older server');
  assert.deepEqual(unpackAsks('y3;zz;kzz', ['a'])?.skills, [], 'a newer server’s words are passed over');
});

test('a posting without a text still says whether it was there at the first read, and the skills of its title (#524)', () => {
  const keys = ['react', 'go'], nothing = { years: null, degree: null, cover: null, test: null, stages: null, extra: [], reader: null, unread: true };
  for (const f of [{ years: null, asks: null }, null]) {
    assert.deepEqual(unpackAsks(packAsks(f, { baseline: true }), keys), { ...nothing, baseline: true, skills: [] });
    assert.deepEqual(unpackAsks(packAsks(f, { skills: [1] }), keys), { ...nothing, baseline: false, skills: ['go'] });
  }
  assert.equal(unpackAsks(packAsks({ years: null, asks: read('We need a writer.') }), keys)!.unread, undefined, 'a text that asks for nothing is not one that is missing');
  assert.equal(unpackAsks(null, keys), null, 'an answer of a server from before, or one kept by the browser: nothing is known');
});

test('long and hostile texts take no time', () => {
  for (const s of ['a '.repeat(300_000), 'cover letter '.repeat(40_000), 'interview process\n'.repeat(30_000), '1 '.repeat(200_000), `send ${'cv '.repeat(100_000)}`, ' '.repeat(600_000), 'we use ai '.repeat(50_000)]) {
    const t = performance.now(); asksOf(s);
    assert.ok(performance.now() - t < 1500, `${s.slice(0, 20)}: ${Math.round(performance.now() - t)} ms`);
  }
});
