// Writes ios/BorderlessPulseTests/Fixtures/parity.json: where-filter, category and region cases
// with the web app's answers. The iOS tests (ParityTests.swift) check Rules.swift and
// Categories.swift give the same ones; scanner/test/ios-parity.test.js checks the file still
// matches the web app. After changing a rule on purpose, change it on both sides and rerun:
//   node ios/scripts/gen-parity.mjs
import fs from 'node:fs';
import { reachKind, regionsFor } from '../../web/filters.js';
import { categoriesOf, CATEGORIES } from '../../web/categories.js';
const P = (livesIn = '', regions = []) => ({ livesIn, regions });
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
];
const reach = R.map(([location, workplace, limit, profile]) => ({ location, workplace, limit, livesIn: profile.livesIn, regions: profile.regions,
  expect: reachKind({ label: null, location, workplace, limit: limit ? { where: limit } : null }, profile) }));
const titles = [
  ['Senior Software Engineer'], ['Sales Engineer'], ['Customer Support Specialist'], ['Technical Account Manager'], ['Account Manager'],
  ['Engineering Manager, Platform'], ['Help Desk Technician'], ['QA Engineer'], ['Technical Writer'], ['Product Manager'],
  ['Data Annotator'], ['Barista'], ['Specialist', ['Customer Support']], ['Developer Advocate'], ['DevOps Engineer'],
];
const categories = titles.map(([title, departments = []]) => ({ title, departments, expect: categoriesOf(title, departments).map((i) => CATEGORIES[i].key) }));
const regions = ['Germany', 'Philippines', 'India', 'United States', 'Mexico', 'Brazil', 'Nigeria', 'Atlantis', ''].map((country) => ({ country, expect: regionsFor(country) }));
fs.writeFileSync(new URL('../BorderlessPulseTests/Fixtures/parity.json', import.meta.url), JSON.stringify({ note: 'Cases both the web app (web/filters.js, web/categories.js) and the iOS app (Rules.swift, Categories.swift) must answer the same way. Checked by scanner/test/ios-parity.test.js and BorderlessPulseTests/ParityTests.swift.', reach, categories, regions }, null, 1) + '\n');
