// Writes ios/BorderlessPulseTests/Fixtures/parity.json: where-filter, category and region cases
// with the web app's answers. The iOS tests (ParityTests.swift) check Rules.swift and
// Categories.swift give the same ones; scanner/test/ios-parity.test.js checks the file still
// matches the web app. After changing a rule on purpose, change it on both sides and rerun:
//   node ios/scripts/gen-parity.mjs
import fs from 'node:fs';
import { eligibility, passesCodeFilter, reachKind, regionsFor, textLabel, whereShows } from '../../web/filters.js';
import { citizenOf, unsuited } from '../../web/seeker.js';
import { startupText } from '../../web/startup.js';
import { categoriesOf, CATEGORIES } from '../../web/categories.js';
const P = (livesIn = '', regions = [], citizenship = '') => ({ livesIn, regions, citizenship });
const C = (citizenship, livesIn = '') => P(livesIn, [], citizenship);
const R = [
  ['Remote', 'remote', null, P()],
  ['Worldwide', 'remote', null, P()],
  ['Remote - Anywhere', null, null, P()],
  ['Dublin, Ireland', null, 'Ireland', P()],
  ['Bangalore, India', null, 'India', P()],
  ['Prague, Czech Republic', null, null, P()],
  ['Remote (USA)', 'remote', 'United States', P()],
  ['Remote US', 'remote', 'United States', P()],
  ['Remote - North America', 'remote', null, P()],
  ['Canada / United States', 'remote', 'Canada, United States', P()],
  ['Remote', 'remote', 'France', P()],
  ['Worldwide', 'remote', 'Germany', P()],
  ['Hybrid', 'hybrid', null, P()],
  ['London (in-office)', 'remote', null, P()],
  ['Austin, TX', 'onsite', null, P()],
  ['Remote, Philippines', 'remote', 'Philippines', P('Philippines')],
  ['Remote - APAC', 'remote', null, P('Philippines')],
  ['Remote - APAC', 'remote', null, P()],
  ['Remote - EMEA', 'remote', null, P('Germany')],
  ['Remote - Europe', 'remote', null, P('Philippines')],
  ['Remote (US)', 'remote', 'United States', P('United States')],
  ['Remote, Philippines', 'remote', 'Philippines', P('Germany')],
  ['Worldwide except Russia', 'remote', null, P('Philippines')],
  ['Anywhere except United States', 'remote', null, P('United States')],
  ['Anywhere except United States', 'remote', null, P('Philippines')],
  ['Remote - Worldwide (excluding Philippines)', 'remote', null, P('Philippines')],
  ['Remote - Worldwide (excluding Philippines)', 'remote', null, P('Germany')],
  ['Global, not in India', 'remote', null, P('India')],
  ['Distributed', null, null, P()],
  ['', null, null, P()],
  ['Remote', 'remote', 'LATAM', P('', ['latam'])],
  ['Remote, Australia', 'remote', null, P('', ['asia pacific'])],
  // Citizenship (#273): your countries and their regions are yours wherever you are.
  ['Remote (US)', 'remote', 'United States', C('US')],
  ['Remote - North America', 'remote', null, C('American')],
  ['Remote - Europe', 'remote', null, C('US, Ireland')],
  ['Remote (US)', 'remote', 'United States', C('Ireland')],
  ['Remote (US)', 'remote', 'United States', C('United States', 'Philippines')],
  ['Remote, Philippines', 'remote', 'Philippines', C('United States', 'Philippines')],
  ['Remote (UK)', 'remote', null, C('British')],
  ['Remote, Germany', 'remote', 'Germany', C('United States', 'Philippines')],
  ['Anywhere except United States', 'remote', null, C('United States')],
  ['Anywhere except United States', 'remote', null, C('United States', 'Philippines')],
  ['Anywhere except Philippines', 'remote', null, C('United States', 'Philippines')],
  ['Remote - EMEA', 'remote', null, C('Bosnia and Herzegovina')],
  ['Remote', 'remote', 'Trinidad and Tobago', C('Trinidad & Tobago')],
];
const reach = R.map(([location, workplace, limit, profile]) => ({ location, workplace, limit, livesIn: profile.livesIn, regions: profile.regions, citizenship: profile.citizenship,
  expect: reachKind({ label: null, location, workplace, limit: limit ? { where: limit } : null }, profile),
  // The badge: can this person apply, from the location line alone.
  eligible: eligibility(textLabel({ location, workplace }), profile) }));
const shows = [];
for (const citizenship of ['', 'US', 'Ireland']) for (const where of [{}, { us: true }, { home: true }, { unstated: true }, { mode: 'anywhere' }])
  shows.push({ citizenship, where, expect: ['worldwide', 'unstated', 'us', 'home', 'elsewhere', 'office'].filter((k) => whereShows(k, { citizenship, where })) });
const citizens = ['', 'US, Ireland', 'american and u.s.a.', 'Canada and France', 'UK; UAE / the Philippines', 'Bosnia and Herzegovina', 'Trinidad and Tobago', 'Antigua and Barbuda',
  'Saint Kitts and Nevis', 'St. Kitts & Nevis, Sao Tome and Principe', 'São Tomé and Príncipe', 'Saint Vincent and the Grenadines and Canada', 'Finland and Iceland', 'Bosnia'].map((citizenship) => ({ citizenship, expect: citizenOf({ citizenship }) }));
const S = [
  ...['Backend Engineer', 'Junior Developer', 'Software Engineer II', 'Senior Engineer', 'Sr. Engineer', 'Engineer III', 'Staff Engineer', 'Engineering Manager', 'Head of Product', 'VP Sales', 'Graduate Program', 'Data Intern', 'Mid-level Designer']
    .flatMap((t) => [['mid', ''], ['mid', 'choosy'], ['senior', 'open'], ['lead', 'any'], ['junior', 'choosy'], ['', 'any'], ['nonsense', '']].map(([level, urgency]) => [t, { level, urgency }])),
  ['Support Agent', { languages: ['english'] }], ['Support Agent (German-speaking)', { languages: [] }], ['Support Agent (German-speaking)', { languages: ['english'] }],
  ['Support, German & English', { languages: ['english'] }], ['Support, German & English', { languages: ['English', ' german '] }], ['Support, French or Spanish', { languages: ['spanish'] }],
  ['Support, French/Spanish', { languages: ['english'] }], ['Chinese Translator', { languages: ['mandarin'] }], ['Mandarin Tutor', { languages: ['chinese'] }], ['Tagalog Interpreter', { languages: ['filipino'] }],
  ['Senior Support (Dutch)', { languages: ['english'], level: 'junior', urgency: 'choosy' }],
];
const suited = S.map(([title, p]) => {
  const profile = { languages: [], level: '', urgency: '', ...p };
  // passes: the whole title filter, so a rule that is written but not applied shows too.
  return { title, ...profile, expect: unsuited(title, profile), passes: passesCodeFilter({ title, location: 'Remote', workplace: 'remote' }, profile) };
});
const startups = [{}, { founded: 2021, stage: 'Series B', team: '254 (LinkedIn); 230 (Built In)', detail: 'x' }, { team: '51-100' }, { founded: 2020, team: '' }].map((startup) => ({ startup, expect: startupText({ startup }) }));
const titles = [
  ['Senior Software Engineer'], ['Sales Engineer'], ['Customer Support Specialist'], ['Technical Account Manager'], ['Account Manager'],
  ['Engineering Manager, Platform'], ['Help Desk Technician'], ['QA Engineer'], ['Technical Writer'], ['Product Manager'],
  ['Data Annotator'], ['Barista'], ['Specialist', ['Customer Support']], ['Developer Advocate'], ['DevOps Engineer'],
];
const categories = titles.map(([title, departments = []]) => ({ title, departments, expect: categoriesOf(title, departments).map((i) => CATEGORIES[i].key) }));
const regions = ['Germany', 'Philippines', 'India', 'United States', 'Mexico', 'Brazil', 'Nigeria', 'Atlantis', ''].map((country) => ({ country, expect: regionsFor(country) }));
fs.writeFileSync(new URL('../BorderlessPulseTests/Fixtures/parity.json', import.meta.url), JSON.stringify({ note: 'Cases both the web app (web/filters.js, web/seeker.js, web/startup.js, web/categories.js) and the iOS app (Rules.swift, Seeker.swift, Models.swift, Categories.swift) must answer the same way. Checked by scanner/test/ios-parity.test.js and BorderlessPulseTests/ParityTests.swift.', reach, shows, citizens, suited, startups, categories, regions }, null, 1) + '\n');
