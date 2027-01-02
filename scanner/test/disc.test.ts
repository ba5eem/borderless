// The DISC reading (#398): what counts as evidence, how it is counted, and what is never said.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze, asksOf, besidePosting, besideWords, checkQuotes, combine, compare, findEvidence, inputKey, inputOf, looksEnglish, numbersLine, readingOf, readPosting, statementsOf, styleOf, tipsFor, toShares, wishFor, DIM_KEYS, TRAIT_KEYS, TRAITS } from '../../web/disc.ts';
import type { Trait } from '../../web/disc.ts';

const RESUME = `Jordan Sample
jordan@samplemail.org, +1 415 555 2671
Results-driven engineering manager.

Work Experience
Engineering Manager at Umbrella Health (Mar 2021 - Present)
- Led a team of 8 engineers and hired 3 of them.
- Cut page load time by 45% and grew weekly signups by 20%.
- Launched the billing product from scratch in
five months.
- Negotiated the hosting contract, saving $40,000 a year.
- Analyzed support tickets to find the root cause of failed payments.
- Mentored two junior developers.
Web Developer at Acme Tools (Jun 2017 - Feb 2021)
- Responsible for the online shop.
- Tested every release and documented the API.
- Worked closely with designers on the checkout.

Skills
Leadership, React, Node.js, PostgreSQL

Education
BSc Computer Science, University of Lisbon, 2017`;
const found = (text: string, section = 'Experience') => findEvidence(inputOf('resume', `${section}\n- ${text}`)).map((e) => e.trait);
const read = (text = RESUME) => analyze(inputOf('resume', text));

test('a résumé becomes lines under headings, without the name and the contact details', () => {
  const s = statementsOf(RESUME), all = s.map((x) => x.text).join('\n');
  assert.doesNotMatch(all, /Jordan|samplemail|415/);
  assert.ok(s.some((x) => x.text === 'Launched the billing product from scratch in five months.' && x.section === 'experience' && x.bullet), 'a broken line is put together');
  assert.equal(s.find((x) => /React/.test(x.text))!.section, 'skills');
  assert.equal(s.find((x) => /BSc/.test(x.text))!.section, 'education');
  assert.deepEqual(statementsOf(''), []);
});

test('the shares add up to 100, and the same text gives the same result', () => {
  const r = read();
  assert.equal(DIM_KEYS.reduce((n, d) => n + r.shares![d], 0), 100);
  assert.deepEqual(read(), r);
  assert.equal(inputKey(inputOf('resume', RESUME)), inputKey(inputOf('resume', RESUME.replace('415 555', '628 555'))), 'a new phone number is not a new version');
  assert.ok(r.shares!.D > r.shares!.I, JSON.stringify(r.shares));
  assert.match(r.style!, /^D/);
  for (const raw of [[1, 1, 1, 0], [0.3, 0.3, 0.3, 0.1], [5, 0, 0, 0], [1, 2, 3, 7]]) assert.equal(Object.values(toShares(raw)).reduce((a, b) => a + b), 100);
});

test('every piece of evidence is a line of the text, and a trait without any says so', () => {
  const r = read();
  const lines = statementsOf(RESUME).map((x) => x.text);
  for (const e of r.evidence) assert.ok(lines.includes(e.quote), e.quote);
  for (const t of TRAIT_KEYS) {
    const n = r.evidence.filter((e) => e.trait === t).length;
    assert.equal(r.traits[t].lines, n);
    assert.equal(r.traits[t].confidence === 'none', n === 0, t);
    assert.equal(r.traits[t].score > 0, n > 0, t);
  }
  assert.equal(r.traits.influence.confidence, 'none');
});

test('too little text gives no percentages, no style and no reading', () => {
  for (const t of ['', 'Jordan Sample\nWeb developer', 'Experience\n- Led a team of 4.']) {
    const r = read(t);
    assert.deepEqual([r.shares, r.style, r.confidence], [null, null, 'none'], t);
    assert.equal(readingOf(r), null);
    assert.match(r.limits[0], /too little/);
  }
});

test('words that only look like a sign are not one', () => {
  for (const [text, not] of [['Installed LED lighting in 40 shops', 'leadership'], ['Kept patient records for a clinic', 'support'], ['Parsed structured data from invoices', 'structure'], ['Built data-driven dashboards', 'results'], ['Promoted to senior engineer in 2020', 'influence'], ['Generated monthly reports', 'results']] as [string, Trait][]) assert.ok(!found(text).includes(not), `${text}: ${found(text)}`);
  const title = (t: string) => findEvidence(inputOf('resume', `Experience\n${t} at Acme (Jan 2020 - Present)`)).map((e) => e.trait);
  assert.deepEqual(title('Product Manager'), []);
  assert.deepEqual(title('Head of Support'), ['leadership']);
});

test('a claim counts less than a deed, and the same word again counts less each time', () => {
  const s = (text: string) => read(text).traits;
  assert.ok(s('Summary\nAn analytical mind.').analysis.score < s('Experience\n- Analyzed 200 failed payments.').analysis.score);
  const many = (n: number) => s(`Experience\n${Array.from({ length: n }, (_, i) => `- Supported the ${i} shop.`).join('\n')}`).support;
  assert.ok(many(12).score < 75, `${many(12).score}`);
  assert.equal(many(12).confidence, 'low', 'one word repeated is not much to go on');
});

test('another language is not scored as if it said nothing of behavior', () => {
  const es = inputOf('resume', `Experiencia\n${'Dirigí el equipo de ventas de la empresa para los clientes del norte.\n'.repeat(8)}`);
  assert.equal(looksEnglish(es), false);
  const r = analyze(es);
  assert.equal(r.shares, null);
  assert.match(r.limits[0], /another language/);
  assert.equal(looksEnglish(inputOf('resume', RESUME)), true);
});

test('what an AI points out counts only when the line says it', () => {
  const x = inputOf('resume', RESUME), n = x.statements.findIndex((s) => /^Led a team/.test(s.text)) + 1;
  const ok = checkQuotes(x, [{ n, trait: 'leadership', kind: 'shown', quote: '“led a team of 8 engineers”' }, { n, trait: 'leadership', kind: 'shown', quote: 'hired 3' },
    { n, trait: 'influence', kind: 'shown', quote: 'inspired everyone' }, { n: 999, trait: 'results', kind: 'shown', quote: 'Led a team' }, { n, trait: 'genius', kind: 'shown', quote: 'Led a team' }]);
  assert.deepEqual(ok.map((e) => [e.trait, e.kind]), [['leadership', 'shown']]);
  assert.match(ok[0].quote, /^Led a team of 8 engineers and hired/);
});

test('several résumés together: a line in two of them counts once', () => {
  const a = read(), two = combine([a, read(`${RESUME}\n\nProjects\n- Presented the results to 200 people.`)])!;
  assert.deepEqual(combine([a, read()])!.shares, a.shares);
  assert.equal(two.evidence.length, a.evidence.length + 1);
  assert.equal(two.traits.communication.lines, 1);
  assert.equal(combine([]), null);
  assert.equal(combine([a, analyze(inputOf('linkedin', RESUME))])!.source, 'both');
});

test('two texts side by side: what differs, and what only one shows', () => {
  const calm = `Summary\nI like to help.\n\nExperience\n- Supported 40 teachers with their lessons and their software.\n- Mentored new colleagues for three years.\n- Collaborated with parents on reading plans for the children.\n- Coached the school team.\n- Maintained the library and its lending records for 9 years.\n\nSkills\nFigma`;
  const d = compare(read(), analyze(inputOf('linkedin', calm)));
  assert.ok(d.dims!.find((x) => x.d === 'S')!.diff >= 15);
  assert.match(d.notes.join(' '), /Steadiness is \d+ points higher in the second/);
  assert.ok(d.onlyA.includes('React') && d.onlyB.includes('Figma'));
  assert.equal(compare(read(), read('')).dims, null);
  assert.deepEqual(compare(read(), read()).notes, []);
});

test('advice names a line or a count, and never a mix to aim for', () => {
  const tips = tipsFor(read(RESUME.replace('Results-driven', 'Passionate')));
  assert.ok(tips.some((t) => t.quote === 'Responsible for the online shop.'));
  assert.ok(tips.some((t) => /claims persuasion/.test(t.text) && /Passionate/.test(t.quote!)));
  const all = JSON.stringify([tips, readingOf(read())]);
  assert.doesNotMatch(all, /you should be|ideal|better suited|perform/i);
  assert.ok(readingOf(read())!.strengths.every((t) => t in TRAITS));
});

test('the style is the letters that stand out', () => {
  assert.equal(styleOf({ D: 50, I: 20, S: 20, C: 10 }), 'D');
  assert.equal(styleOf({ D: 40, I: 10, S: 15, C: 35 }), 'DC');
  assert.equal(styleOf({ D: 28, I: 24, S: 22, C: 26 }), 'even');
});

test('a résumé and LinkedIn together are as long as both, and say which text the numbers are of', () => {
  const a = read(), li = analyze(inputOf('linkedin', 'About\nI help people grow.\n\nExperience\n- Mentored new colleagues for three years.')), both = combine([a, a, li])!;
  assert.equal(both.observed.words, a.observed.words + li.observed.words, 'the résumé once');
  assert.equal(both.observed.lines, a.observed.lines + li.observed.lines);
  assert.ok(both.observed.signals <= both.observed.lines);
  assert.match(numbersLine(both.observed), /in the text that says the most about it\.$/);
  assert.match(numbersLine(a.observed), /^\d+ of \d+ lines about your work have a number in them\.$/);
  assert.equal(both.source, 'both');
});

const POSTING = `About us
Acme is an ambitious, results-driven company. We lead the market and sell to everyone.

What you will do
- Plan and organize the migration of our AWS accounts
- Document our runbooks and improve deployment processes
- Troubleshoot incidents and find their root causes
- Collaborate with product teams
- Automate the infrastructure with Terraform

Requirements
Strong attention to detail
Excellent communication skills
Ability to meet deadlines with several projects at the same time

Benefits
- Mentoring, and a team that supports you
We are an equal opportunity employer.`;

test('a posting is read for what it asks of the person, not for what it says about itself (#568)', () => {
  const lines = asksOf(POSTING).map((s) => s.text);
  assert.ok(lines.includes('Strong attention to detail'), 'a list without its dots is still a list');
  assert.doesNotMatch(lines.join('\n'), /ambitious|sell to|Mentoring|equal opportunity|Requirements/);
  const p = readPosting(POSTING);
  for (const e of p.evidence) assert.ok(lines.includes(e.quote), e.quote);
  assert.equal(p.traits.leadership.lines + p.traits.influence.lines, 0);
  assert.equal(p.traits.support.lines, 0);
});

test('beside a posting: the one it asks more of, with its own words; else alike, or not known (#568)', () => {
  const r = read(`${RESUME.slice(0, RESUME.indexOf('- Analyzed'))}- Worked closely with designers on the checkout.`), x = besidePosting(r, POSTING);
  assert.equal(x.more?.d, 'C');
  assert.ok(x.more!.asked > x.more!.shown);
  for (const t of x.more!.traits) for (const q of t.quotes) assert.ok(POSTING.includes(q), q);
  const say = besideWords(x);
  assert.match(say.asks, /The posting’s words ask more of Conscientiousness \(planning and structure/);
  assert.match(say.own, /Planning and structure: no line of this résumé/);
  assert.match(wishFor(x.more!), /where my résumés say it/);
  // A résumé that shows it as much is not told to show more.
  const planner = `Jordan Sample\nExperience\nOperations Lead at Acme (2019 - Present)\n${['Planned and scheduled every release of the warehouse software', 'Documented the procedures for the night shift in full', 'Analyzed the delays and found their root causes', 'Tested and verified each delivery before it left the building', 'Worked closely with the drivers on their routes'].map((l) => `- ${l}.`).join('\n')}`;
  assert.deepEqual(besidePosting(read(planner), POSTING), { why: '', more: null });
  assert.match(besideWords({ why: '', more: null }).asks, /about alike/);
});

test('beside a posting: too little, another language, or a résumé that says too little is not known (#568)', () => {
  assert.match(besidePosting(read(), 'You know React and plan your work.').why, /says too little/);
  assert.match(besidePosting(read(), ' ').why, /are not here/);
  const german = Array.from({ length: 6 }, (_, i) => `- Du planst die Arbeit von Team ${i} und dokumentierst die Ergebnisse für unsere Kunden und Partner in der ganzen Welt`).join('\n');
  assert.match(besidePosting(read(), german).why, /another language/);
  assert.match(besidePosting(read('Jordan Sample\nSkills\nReact'), POSTING).why, /résumé says too little/);
  assert.match(besideWords({ why: 'Because.', more: null }).asks, /not known/);
});
