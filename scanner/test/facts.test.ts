// Facts read from postings without AI (issues #82, #83).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jobFacts, remoteLimit, yearsAsked, seniorityOf, salaryOf, employmentOf, salaryText } from '../../web/facts.ts';

test('remote limited to a country by the description (Kake) or the location field', () => {
  const kake = remoteLimit({ location: 'Remote', description: 'About the role\nLocation: Remote within the United States.\nWe build tools.' })!;
  assert.equal(kake.scope, 'country');
  assert.equal(kake.where, 'United States');
  assert.match(kake.quote, /Remote within the United States/);
  assert.equal(remoteLimit({ location: 'Massachusetts Remote' })!.where, 'United States');
  assert.equal(remoteLimit({ location: 'Remote - US' })!.where, 'United States');
  assert.equal(remoteLimit({ location: 'Philippines Remote' })!.where, 'Philippines');
  assert.equal(remoteLimit({ location: 'Bengaluru' })!.where, 'India');
  assert.equal(remoteLimit({ location: 'Remote - EMEA' })!.scope, 'region');
  assert.equal(remoteLimit({ location: 'Remote - US; Remote - Canada' })!.scope, 'region');
  assert.equal(remoteLimit({ location: 'Remote', description: 'You must be located in Canada to apply.' })!.where, 'Canada');
  assert.equal(remoteLimit({ location: 'Remote', description: 'Candidates must be legally authorized to work in the US.' })!.where, 'United States');
  assert.equal(remoteLimit({ location: 'Remote', description: 'We are hiring US-based candidates only.' })!.where, 'United States');
  assert.equal(remoteLimit({ location: 'Remote', description: 'Remote in Latin America, any country.' })!.where, 'LATAM', 'a region, even with any country in it');
});

test('worldwide roles and plain text are not limited', () => {
  assert.equal(remoteLimit({ location: 'Remote - Global' }), null);
  assert.equal(remoteLimit({ location: 'Anywhere' }), null);
  assert.equal(remoteLimit({ location: 'Remote', description: 'Join us in building the future. Work from anywhere in the world.' }), null);
  assert.equal(remoteLimit({ location: 'Remote', description: 'Come work with us in a friendly team.' }), null, '"us" the pronoun is not the United States');
  assert.equal(remoteLimit({ location: 'Remote', description: 'Help us grow in Europe and beyond.' }), null);
  assert.equal(remoteLimit({}), null);
});

test('years of experience: ranges, plus signs, words and minimums', () => {
  assert.equal(yearsAsked('5+ years of experience with Python'), 5);
  assert.equal(yearsAsked('3-5 years of professional experience'), 3);
  assert.equal(yearsAsked('At least four years in support'), 4);
  assert.equal(yearsAsked('Minimum of 2 years'), 2);
  assert.equal(yearsAsked('7 years of backend engineering experience'), 7);
  assert.equal(yearsAsked('We have been around for 10 years.'), null);
  assert.equal(yearsAsked(''), null);
});

test('seniority from the title', () => {
  assert.equal(seniorityOf('Senior Data Engineer'), 'senior');
  assert.equal(seniorityOf('Staff Software Engineer - Infra & Database'), 'staff');
  assert.equal(seniorityOf('Sr. Product Designer'), 'senior');
  assert.equal(seniorityOf('Software Engineer II'), 'mid');
  assert.equal(seniorityOf('Junior Support Agent'), 'junior');
  assert.equal(seniorityOf('Head of Growth'), 'director');
  assert.equal(seniorityOf('Customer Support Specialist'), null);
  // #97: mid-level and intermediate anywhere in the title, not only at the end.
  assert.equal(seniorityOf('Mid-Level Software Engineer'), 'mid');
  assert.equal(seniorityOf('Intermediate Product Designer'), 'mid');
  assert.equal(seniorityOf('Engineer 2'), 'mid');
});

test('salary ranges in several forms', () => {
  assert.deepEqual(salaryOf('The range is $120,000 - $150,000 per year.'), { min: 120000, max: 150000, cur: 'USD', per: 'year' });
  assert.deepEqual(salaryOf('Pay: $120K–$150K'), { min: 120000, max: 150000, cur: 'USD', per: 'year' });
  assert.deepEqual(salaryOf('€60.000 - €75.000'), { min: 60000, max: 75000, cur: 'EUR', per: 'year' });
  assert.deepEqual(salaryOf('$25 - $35 per hour'), { min: 25, max: 35, cur: 'USD', per: 'hour' });
  assert.deepEqual(salaryOf('CAD 90,000 to 110,000'), { min: 90000, max: 110000, cur: 'CAD', per: 'year' });
  assert.equal(salaryOf('We have 3 - 5 offices'), null);
  // #97: a trailing currency code and the pay period are read.
  assert.deepEqual(salaryOf('$120k - $150k CAD'), { min: 120000, max: 150000, cur: 'CAD', per: 'year' });
  assert.deepEqual(salaryOf('$4,000 - $6,000 / month'), { min: 4000, max: 6000, cur: 'USD', per: 'month' });
  assert.deepEqual(salaryOf('₱50,000 - ₱80,000 / month'), { min: 50000, max: 80000, cur: 'PHP', per: 'month' });
  assert.deepEqual(salaryOf('$30 - $45 / hour'), { min: 30, max: 45, cur: 'USD', per: 'hour' });
  assert.equal(salaryText({ min: 120000, max: 150000, cur: 'USD', per: 'year' }), '$120k–150k/yr');
});

test('employment type and the whole fact set', () => {
  assert.equal(employmentOf('This is a full-time role.'), 'full_time');
  assert.equal(employmentOf('', 'Contract Data Analyst'), 'contract');
  assert.equal(employmentOf('Part-time, 20 hours a week'), 'part_time');
  const f = jobFacts({ title: 'Senior Data Engineer', location: 'Remote', description: 'Remote within the United States. 5+ years of experience. $150,000 - $180,000. Full-time.' });
  assert.equal(f.years, 5);
  assert.equal(f.seniority, 'senior');
  assert.equal(f.salary!.min, 150000);
  assert.equal(f.type, 'full_time');
  assert.equal(f.limit!.where, 'United States');
});

test('regions are not the United States, and a state or province says which city (#240)', () => {
  const where = (location: string) => remoteLimit({ location })?.where ?? null;
  for (const [loc, want] of [
    ['Remote - Latin America', 'LATAM'], ['Remote, South America', 'LATAM'], ['Remote - North America', 'North America'], ['LATAM', 'LATAM'],
    ['Remote - US', 'United States'], ['Remote - America', 'United States'], ['Remote - Atlanta, Georgia', 'United States'],
    ['Tbilisi, Georgia', 'Georgia'], ['London, Ontario', 'Canada'], ['London', 'United Kingdom'], ['Vancouver', 'Canada'],
    ['Vancouver, WA', 'United States'], ['Vancouver, Washington', 'United States'], ['Paris, Texas', 'United States'], ['Berlin, DE', 'Germany'],
    ['Remote - Greece', 'Greece'], ['Remote - Costa Rica', 'Costa Rica'],
  ]) assert.equal(where(loc), want, loc);
});

test('an age or the company\'s history is not years of experience (#241)', () => {
  for (const [text, want] of [
    ['You must be at least 18 years of age.', null], ['Must be at least 21 years old. 5+ years experience.', 5],
    ['For over 10 years we have built software. 3+ years of experience required.', 3], ['For over 10 years we have built software.', null],
    ['At least 5 years building APIs', 5], ['5-7 years of experience', 5], ['Over 6 years of experience', 6],
  ] as [string, number | null][]) assert.equal(yearsAsked(text), want, text);
});

test('a range with "k" on one side only (#371)', () => {
  const pay = { min: 120000, max: 150000, cur: 'USD', per: 'year' };
  for (const t of ['$120k - $150,000', '$120k - $150k', '$120k - 150', '$120 - 150k', '$120,000 - $150k']) assert.deepEqual(salaryOf(t), pay, t);
});

test('a worldwide or distributed location does not hide a rule in the text (#370)', () => {
  const us = 'Must be located in the United States.';
  for (const location of ['Distributed', 'Global', 'Worldwide', 'Remote']) assert.equal(remoteLimit({ location, description: us })?.where, 'United States', location);
  assert.equal(remoteLimit({ location: 'Worldwide', description: 'Candidates based in the US are paid $100,000.' }), null, 'where some people are is not a rule');
  assert.equal(remoteLimit({ location: 'Distributed - Canada' })?.where, 'Canada');
});

test('a location line with an exclusion or a global team (#359)', () => {
  assert.equal(remoteLimit({ location: 'Remote, excluding US' }), null);
  assert.equal(remoteLimit({ location: 'Europe, excluding UK' })?.where, 'Europe');
  assert.equal(remoteLimit({ location: 'Remote - US (Global team)' })?.where, 'United States');
  assert.equal(remoteLimit({ location: 'Anywhere in the US' })?.where, 'United States');
  assert.equal(remoteLimit({ location: 'Anywhere in the world' }), null);
});

test('funding, budgets and prices are not pay, and the range that is pay is found after them (#465)', () => {
  const year = { min: 120000, max: 150000, cur: 'USD', per: 'year' };
  for (const t of ['We raised $10 - $20 million. Salary $120,000 - $150,000', 'You manage budgets of $50,000 to $500,000. Salary: $120,000 - $150,000', 'Quota of $500k - $800k with a base salary of $120k - $150k', 'The salary range (excluding equity) is $120k-$150k']) assert.deepEqual(salaryOf(t), year, t);
  for (const t of ['companies from $50-100M in revenue', 'We help companies with $50,000 - $100,000 in annual revenue', 'Our plans are $10 - $20 per user', 'A signing bonus of $5,000 - $10,000', 'Revenue of $100,000 to $200,000', '$1,000 - $1,500 per week', 'We sell $120,000 and $150,000 machines']) assert.equal(salaryOf(t), null, t);
});

test('a currency code wins over "$", and cents, units on both sides, "and" and a day rate are read (#465)', () => {
  const pay = (min: number, max: number, cur: string, per: string) => ({ min, max, cur, per });
  for (const [t, want] of [
    ['CAD $120,000 - $150,000', pay(120000, 150000, 'CAD', 'year')], ['AUD $120,000 - $150,000', pay(120000, 150000, 'AUD', 'year')], ['$120,000 CAD - $150,000 CAD', pay(120000, 150000, 'CAD', 'year')], ['$120,000 to $150,000 (CAD)', pay(120000, 150000, 'CAD', 'year')], ['C$90k - C$110k', pay(90000, 110000, 'CAD', 'year')], ['NZD $100,000 - $120,000', pay(100000, 120000, 'NZD', 'year')],
    ['$120,000.00 - $150,000.00 per year', pay(120000, 150000, 'USD', 'year')], ['€60.000,00 - €75.000,00', pay(60000, 75000, 'EUR', 'year')], ['between $120,000 and $150,000', pay(120000, 150000, 'USD', 'year')], ['$120K/yr - $150K/yr', pay(120000, 150000, 'USD', 'year')], ['$30/hr - $45/hr', pay(30, 45, 'USD', 'hour')],
    ['$400 - $450 per day', pay(400, 450, 'USD', 'day')], ['Hourly pay\n$25 - $35', pay(25, 35, 'USD', 'hour')],
  ] as [string, unknown][]) assert.deepEqual(salaryOf(t), want, t);
  assert.equal(salaryText({ min: 400, max: 450, cur: 'USD', per: 'day' }), '$400–450/day');
});

test('a word that is a rank in one job and the job itself in another (#466)', () => {
  for (const t of ['Customer Success Manager', 'Product Manager', 'Account Manager', 'Assistant Manager', 'Business Development Manager', 'Engineering Program Manager', 'Staff Accountant', 'Staff Nurse', 'Staff Registered Nurse', 'Kitchen Staff', 'Lead Generation Specialist', 'Executive Assistant to the CEO', 'Assistant to the Director', 'Chief of Staff', 'Associate General Counsel']) assert.equal(seniorityOf(t), null, t);
  for (const [t, want] of [['Engineering Manager', 'manager'], ['Manager, Software Engineering', 'manager'], ['Customer Support Manager', 'manager'], ['General Manager', 'manager'], ['Senior Product Manager', 'senior'], ['Junior Account Manager', 'junior'], ['Engineer, Staff', 'staff'], ['Senior Staff Engineer', 'staff'], ['Chief Technology Officer', 'vp'], ['Lead Engineer', 'lead'], ['Associate Director', 'director'], ['Sales Associate', 'junior']]) assert.equal(seniorityOf(t), want, t);
});

test('pay: a long run of spaces after an amount takes no time (#489)', () => {
  const from = performance.now();
  assert.equal(salaryOf(`$100${' '.repeat(100_000)}`), null);
  assert.ok(performance.now() - from < 2000);
  assert.deepEqual(salaryOf(`Salary: $100,000${' '.repeat(50)}-\n\n$120,000`), { min: 100000, max: 120000, cur: 'USD', per: 'year' });
});

test('who a role is open to, where its location line says only Remote (#502)', () => {
  const limit = (title: string, description = '', location = 'Remote') => { const l = remoteLimit({ title, location, description }); return l && [l.where, l.from]; };
  assert.deepEqual(limit('Software Engineer (Mid/Senior), AI Training (Remote, Hourly, Ireland)'), ['Ireland', 'title']);
  assert.deepEqual(limit('Data Engineer - Remote US'), ['United States', 'title']);
  assert.deepEqual(limit('Support Agent, Remote (Canada or Mexico)'), null, 'the place has to stand with the word');
  assert.deepEqual(limit('Support Agent (Remote - Canada or Mexico)'), ['Canada, Mexico', 'title']);
  // A place without "remote" beside it may be the market, not where you live.
  for (const t of ['Sales Director, EMEA', 'Account Executive (Germany)', 'Manager, Remote Sales EMEA', 'Engineer (Remote)', 'Engineer (Remote, Worldwide)', 'Remote Support Lead, Japan market']) assert.equal(limit(t), null, t);
  assert.equal(limit('Engineer (Remote, Ireland)', '', 'Worldwide'), null, 'a location line that says worldwide stays');
  for (const d of ['Open only to residents of Ireland.', 'This role is only open to residents of Ireland', 'Available only to candidates living in Ireland.', 'Applications are restricted to people based in Ireland.', 'We are only considering applicants who are based in Ireland.']) assert.deepEqual(limit('Engineer', d), ['Ireland', 'description'], d);
  assert.deepEqual(limit('Engineer', 'Open only to residents of Ireland. We have people worldwide.'), ['Ireland', 'description']);
  for (const d of ['Our citizens of Ireland programme is open to all.', 'Open only to residents with a passion for data.', 'We are open to residents of Ireland and everywhere else.']) assert.equal(limit('Engineer', d), null, d);
});
