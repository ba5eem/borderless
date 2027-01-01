// Writes where-filter, category, region, evidence and research cases with the web app's answers.
//   node ios/scripts/gen-parity.ts         scanner/test/fixtures/web-rules.json, which web-rules.test.ts holds the web app to
//   node ios/scripts/gen-parity.ts --ios   also ios/BorderlessPulseTests/Fixtures/parity.json, which ParityTests.swift holds
//                                          the iOS app to. Only when work on the app starts again (ios/README.md).
import fs from 'node:fs';
import { eligibility, passesCodeFilter, reachKind, regionsFor, textLabel, whereShows } from '../../web/filters.ts';
import { citizenOf, countryLabel, unsuited } from '../../web/seeker.ts';
import { startupText } from '../../web/startup.ts';
import type { Profile, Startup, Where } from '../../web/types.ts';
import { categoriesOf, CATEGORIES } from '../../web/categories.ts';
import { companyEvidence, evidenceShort } from '../../web/evidence.ts';
import { jobFacts, PLACE_WORDS, remoteLimit } from '../../web/facts.ts';
import { isRemoteRole, workplaceOf } from '../../web/jobui.ts';
import { hiringShows } from '../../web/listing.ts';
import { claudePrice, HAIKU } from '../../web/claude.ts';
import { dedupeKeys } from '../../web/dedupe.ts';
import { classify, defaultSearches } from '../../web/research/research.ts';
import { combine } from '../../web/research/evaluate.ts';
import type { ResultRow } from '../../web/research/evaluate.ts';
import type { FoundPosting } from '../../web/research/research.ts';
const P = (livesIn = '', regions: string[] = [], citizenship = '') => ({ livesIn, regions, citizenship });
const C = (citizenship: string, livesIn = '') => P(livesIn, [], citizenship);
const R: [string, string | null, string | null, ReturnType<typeof P>][] = [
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
  // A global team is not a worldwide role, and an exclusion with nothing before it is one (#359).
  ['Remote, excluding US', 'remote', null, P('Philippines')],
  ['Remote, excluding US', 'remote', null, P('United States')],
  ['Remote (outside the US)', 'remote', null, C('France')],
  ['Remote - US (Global team)', 'remote', 'United States', P('Philippines')],
  ['Global HQ: Austin', 'remote', 'United States', P('Philippines')],
  ['Anywhere in the US', 'remote', 'United States', P('Philippines')],
  ['Anywhere in EMEA', 'remote', 'EMEA', P('Germany')],
  ['Anywhere in the world', 'remote', null, P('Philippines')],
  ['Global / US', 'remote', null, P('Philippines')],
  ['Global Remote', 'remote', null, P('Philippines')],
  ['International', 'remote', null, P('Philippines')],
  ['Europe, excluding UK', 'remote', 'Europe', P('Germany')],
  ['Europe, excluding UK', 'remote', 'Europe', C('UK')],
  ['Remote - Americas', 'remote', 'Americas', P('Philippines')],
  // A region in the line and a country in the text: both have to fit (#369).
  ['Remote - Asia', 'remote', 'India', P('Philippines')],
  ['Remote - Asia', 'remote', 'India', P('India')],
  ['Remote - Africa', 'remote', 'United States', C('US')],
  ['Remote - Lyon', 'remote', 'France', P('France')],
  ['Remote - CET', 'remote', 'European time zones', P('Germany')],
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
const shows: unknown[] = [];
for (const citizenship of ['', 'US', 'Ireland']) for (const where of [{}, { us: true }, { home: true }, { unstated: true }, { mode: 'anywhere' }] as Partial<Where>[])
  shows.push({ citizenship, where, expect: (['worldwide', 'unstated', 'us', 'home', 'elsewhere', 'office'] as const).filter((k) => whereShows(k, { citizenship, where })) });
const citizens = ['', 'US, Ireland', 'american and u.s.a.', 'Canada and France', 'UK; UAE / the Philippines', 'Bosnia and Herzegovina', 'Trinidad and Tobago', 'Antigua and Barbuda',
  'Saint Kitts and Nevis', 'St. Kitts & Nevis, Sao Tome and Principe', 'São Tomé and Príncipe', 'Saint Vincent and the Grenadines and Canada', 'Finland and Iceland', 'Bosnia'].map((citizenship) => ({ citizenship, expect: citizenOf({ citizenship }) }));
const S: [string, { languages?: string[]; level?: string; urgency?: string }][] = [
  ...['Backend Engineer', 'Junior Developer', 'Software Engineer II', 'Senior Engineer', 'Sr. Engineer', 'Engineer III', 'Staff Engineer', 'Engineering Manager', 'Head of Product', 'VP Sales', 'Graduate Program', 'Data Intern', 'Mid-level Designer']
    .flatMap((t) => [['mid', ''], ['mid', 'choosy'], ['senior', 'open'], ['lead', 'any'], ['junior', 'choosy'], ['', 'any'], ['nonsense', '']].map(([level, urgency]): [string, { level: string; urgency: string }] => [t, { level, urgency }])),
  ['Support Agent', { languages: ['english'] }], ['Support Agent (German-speaking)', { languages: [] }], ['Support Agent (German-speaking)', { languages: ['english'] }],
  ['Support, German & English', { languages: ['english'] }], ['Support, German & English', { languages: ['English', ' german '] }], ['Support, French or Spanish', { languages: ['spanish'] }],
  ['Support, French/Spanish', { languages: ['english'] }], ['Chinese Translator', { languages: ['mandarin'] }], ['Mandarin Tutor', { languages: ['chinese'] }], ['Tagalog Interpreter', { languages: ['filipino'] }],
  ['Senior Support (Dutch)', { languages: ['english'], level: 'junior', urgency: 'choosy' }],
];
const suited = S.map(([title, p]) => {
  const profile = { languages: [], level: '', urgency: '', ...p } as Required<typeof p> as Partial<Profile>;
  // passes: the whole title filter, so a rule that is written but not applied shows too.
  return { title, ...profile, expect: unsuited(title, profile), passes: passesCodeFilter({ title, location: 'Remote', workplace: 'remote' }, profile) };
});
const startups = [{}, { founded: 2021, stage: 'Series B', team: '254 (LinkedIn); 230 (Built In)', detail: 'x' }, { team: '51-100' }, { founded: 2020, team: '' }].map((startup) => ({ startup, expect: startupText({ startup: startup as Startup }) }));
// The last ones are each category's own name, or a job title where its name is not one, so every pattern matches something (#367).
const titles: [string, string[]?][] = [
  ['Senior Software Engineer'], ['Sales Engineer'], ['Customer Support Specialist'], ['Technical Account Manager'], ['Account Manager'],
  ['Engineering Manager, Platform'], ['Help Desk Technician'], ['QA Engineer'], ['Technical Writer'], ['Product Manager'],
  ['Data Annotator'], ['Barista'], ['Specialist', ['Customer Support']], ['Developer Advocate'], ['DevOps Engineer'],
  ...CATEGORIES.map((c): [string] => [c.label]),
  ['IT Manager'], ['Cloud Administrator'], ['Technical Consultant'], ['Corporate Trainer'], ['Prompt Engineer'], ['Website Administrator'], ['Technical Project Coordinator'],
];
const categories = titles.map(([title, departments = []]) => ({ title, departments, expect: categoriesOf(title, departments).map((i) => CATEGORIES[i].key) }));
const regions = ['Germany', 'Philippines', 'India', 'United States', 'Mexico', 'Brazil', 'Nigeria', 'Atlantis', ''].map((country) => ({ country, expect: regionsFor(country) }));
// Where a role is done from (#372): the board's flag against the words in the location line.
const workplaces = ([['Remote / London', 'hybrid'], ['Remote', 'onsite'], ['Hybrid - Berlin', 'remote'], ['London (in-office)', 'remote'], ['London, in person', 'remote'], ['In-person, Lagos', null],
  ['On-site, Austin', null], ['Onsite', null], ['Remote', null], ['Worldwide', null], ['Global', null], ['Globally distributed', null], ['Globalization Hub', null], ['Berlin', null], ['Berlin', 'remote'], ['', null], [null, null],
  [null, 'hybrid'], ['Remote', 'Hybrid'], ['Anywhere', 'unknown']] as [string | null, string | null][])
  .map(([location, workplace]) => ({ location, workplace, expect: workplaceOf({ location, workplace } as Parameters<typeof workplaceOf>[0]), remote: isRemoteRole({ location, workplace } as Parameters<typeof isRemoteRole>[0]) }));
const labels = ['united states', 'united kingdom', 'germany', 'timor-leste', 'guinea-bissau', 'bosnia and herzegovina', 'trinidad and tobago', 'saint vincent and the grenadines', 'côte d’ivoire', 'åland', 'philippines'].map((country) => ({ country, expect: countryLabel(country) }));
// What a company says about where it hires (#388).
const E: { c: Record<string, unknown>; asOf: string; detail?: Record<string, unknown> }[] = [
  { c: { status: 'source_verified_worldwide', conf: 'high', updated: '2026-11-02' }, asOf: '2026-12-20', detail: { checkedOn: '2026-12-01', verifiedOn: '2026-12-01' } },
  { c: { status: 'source_verified_worldwide', conf: 'medium', updated: '2025-06' }, asOf: '2026-12-20' },
  { c: { status: 'source_verified_worldwide', conf: 'low', updated: '2022-03-14', flags: ['worldwide_region_but_source_policy_is_hybrid_review_needed', 'website_uses_http'] }, asOf: '2026-12-20', detail: { restrictions: ['Not in Crimea'], checkedOn: '2026-11-30' } },
  { c: { status: 'requires_verification', conf: 'unverified' }, asOf: '2026-12-20' },
  { c: { status: 'likely_region_restricted', updated: '2023-10-05', ownerCheck: { on: '2026-12-10', note: 'EU only' } }, asOf: '2026-12-20' },
  { c: { status: 'likely_region_restricted', updated: '2026-01-05', ownerCheck: { on: '2026-12-10' }, flags: ['large_enterprise_remote_roles_often_country_specific'] }, asOf: '2026-12-20' },
  { c: { status: '' }, asOf: '2026-12-20' },
];
const evidence = E.map(({ c, asOf, detail }) => {
  const ev = companyEvidence(c, asOf, detail ?? null);
  return { c, asOf, detail, expect: { label: ev.label, short: evidenceShort(ev), age: ev.age, notes: ev.notes } };
});
// Which employers "Hiring now" leaves in.
const hiring = ([[0, true, '', false], [3, true, '', false], [null, true, '', false], [0, false, '', false], [null, true, 'acme', false], [0, true, '  ', false], [0, true, '', true]] as [number | null, boolean, string, boolean][])
  .map(([open, on, q, watch]) => ({ open, on, q, watch, expect: hiringShows({ open }, { fHiring: on, q, fWatch: watch }) }));
// A place limit (#373): every place word on its own, then the sentences that set one.
const words = PLACE_WORDS.slice('\\b(?:'.length, -')\\b'.length).split('|').map((w) => w.replace('time ?zones?', 'time zones').replace('[- ]', ' ').replaceAll('\\', ''));
const L: [string, string][] = [
  ...words.map((w): [string, string] => [`Remote - ${w}`, '']),
  ...['Paris, Texas', 'London, Ontario', 'London, New York', 'Remote, Dublin, OH', 'Tbilisi, Georgia', 'Atlanta, Georgia', 'Remote US', 'join us', 'US or Canada', 'Germany / France; Spain', 'Remote, excluding US', 'Europe, excluding UK', 'Latin America', 'America', 'Remote', '', 'Distributed', 'Australia', 'Austin', 'Indianapolis, Indiana']
    .map((l): [string, string] => [l, '']),
  ...['This is a remote position within Canada.', 'You must be based in the United States to apply.', 'You must live in Germany.', 'Applicants residing in Brazil are welcome.', 'We are only hiring candidates in the UK.', 'You are authorized to work in the US.',
    'You are legally eligible to work in Australia without sponsorship.', 'A US-based role.', 'Remote, India only.', 'This role is only open to candidates in Mexico.', 'Come and join us in Spain!', 'Work from anywhere. Candidates located in France get lunch.',
    'We hire worldwide, but you must be located in Poland.', 'This is not open worldwide. This is remote, Kenya only.', 'We like the United States.', 'You must be located in EMEA.', 'Remote from Latin America']
    .flatMap((d): [string, string][] => [['Remote', d], ['Worldwide', d], ['Remote - Ireland', d]]),
];
const limits = L.map(([location, description]) => { const l = remoteLimit({ location, description }); return [location, description, l?.where ?? null, l?.scope ?? null]; });
// Research results (#373, #353).
const job = (o: Partial<FoundPosting>): FoundPosting => ({ title: 'Engineer', company: 'Acme', company_website: 'https://acme.test', url: 'https://acme.test/jobs/1', requisition_id: '', location: 'Remote', posted: '2026-12-17',
  workplace: 'remote', worldwide: false, countries: [], paid: true, expired: false, description: '', ...o } as FoundPosting);
const who = { nobody: {}, ph: { livesIn: 'Philippines' }, us: { citizenship: 'US' }, abroad: { livesIn: 'Philippines', where: { us: true } }, au: { livesIn: 'Australia' } } as Record<string, { livesIn?: string; citizenship?: string; where?: Partial<Where> }>;
const verdict = (j: FoundPosting, p: Partial<Profile>) => classify(j, jobFacts({ title: j.title, location: j.location, workplace: j.workplace === 'unknown' ? null : j.workplace as 'remote', description: j.description }), p);
const classified = ([{ expired: true }, { paid: false }, { workplace: 'hybrid' }, { workplace: 'onsite' }, {}, { worldwide: true }, { countries: ['Germany'] }, { countries: ['Philippines', 'Vietnam'] }, { countries: ['USA'] }, { countries: ['United States'], worldwide: true },
  { countries: ['Worldwide', ' '], worldwide: true }, { countries: ['Australia'] }, { location: 'Remote - US' }, { location: 'Remote', description: 'You must be based in the United States.', worldwide: true },
  { location: 'Worldwide', worldwide: true, description: 'You must be located in Germany.' }, { countries: ['Philippines'], description: 'You must be based in Germany.' }, { location: 'Canada', countries: ['United States'] }] as Partial<FoundPosting>[])
  .flatMap((o) => Object.entries(who).map(([, p]) => { const j = job(o), v = verdict(j, p as Partial<Profile>); return { job: j, citizenship: p.citizenship ?? '', livesIn: p.livesIn ?? '', us: !!p.where?.us, expect: v.mode ?? v.drop }; }));
const openings = ([['https://boards.greenhouse.io/acme/jobs/123?gh_src=x', 'Acme', ''], ['https://acme.test/careers?gh_jid=123', 'Acme', ''], ['https://jobs.lever.co/acme/0A1B2C3D-0000-1111-2222-333344445555/apply', 'Acme', ''],
  ['https://jobs.ashbyhq.com/acme/0a1b2c3d-0000-1111-2222-333344445555?utm_source=x', 'Acme', ''], ['https://apply.workable.com/Acme/j/ab12cd34ef/', 'Acme', ''], ['https://jobs.smartrecruiters.com/Acme/743999999-engineer', 'Acme', ''],
  ['https://acme.wd1.myworkdayjobs.com/en-US/x/job/Remote/Engineer_JR-10023-1', 'Acme', ''], ['https://acme.recruitee.com/o/Engineer', 'Acme', ''], ['https://acme.teamtailor.com/jobs/5512-engineer', 'Acme', ''], ['https://acme.breezy.hr/p/0123456789ab-engineer', 'Acme', ''],
  ['https://acme.bamboohr.com/careers/77', 'Acme', ''], ['https://acme.bamboohr.com/jobs/view.php?id=78', 'Acme', ''], ['https://www.Acme.test/Jobs/1/?utm_source=a&b=2&a=1#top', 'Acmé, Inc.', 'REQ-0042'], ['https://acme.test/jobs/1/apply', 'Acme', 'R1'],
  ['mailto:jobs@acme.test', 'Acme', 'REQ-9'], ['not a link', '', 'REQ-9'], ['http://acme.test', 'Acme', '']] as [string, string, string][])
  .map(([url, company, requisition]) => ({ url, company, requisition, expect: dedupeKeys({ url, companyName: company, requisitionId: requisition }) }));
const searches = [{}, { stack: ['swift', 'go', 'rust'] }, { categories: ['swe', 'data', 'pm', 'qa'], stack: ['swift'] }, { categories: CATEGORIES.slice(0, 3).map((c) => c.key) }, { categories: ['gone'] }]
  .map((p) => ({ categories: [] as string[], stack: [] as string[], ...p })).map((p) => ({ ...p, expect: defaultSearches(p) }));
// One run's results from three providers: which are the same opening, which show, and what each provider added.
const found: [string, FoundPosting][] = [
  ['a', job({ url: 'https://boards.greenhouse.io/acme/jobs/1', worldwide: true })],
  ['b', job({ url: 'https://linkedin.com/jobs/view/9', requisition_id: 'REQ-1', company: 'Beta', worldwide: true })],
  ['a', job({ url: 'https://beta.test/jobs/9', requisition_id: 'req1', company: 'Beta', worldwide: true })],
  ['b', job({ url: 'https://acme.test/x?gh_jid=1', worldwide: true })],
  ['c', job({ url: 'https://gamma.test/1', company: 'Gamma', worldwide: true })],
  ['c', job({ url: 'https://gamma.test/1?utm_source=c', company: 'Gamma' })],
  ['c', job({ url: 'https://delta.test/1', company: 'Delta', worldwide: true })],
  ['b', job({ url: 'https://delta.test/1/apply', company: 'Delta', expired: true })],
  ['a', job({ url: 'https://eps.test/1', company: 'Eps', countries: ['United States'] })],
  ['a', job({ url: 'https://old.test/1', company: 'Old', worldwide: true })],
  ['c', job({ url: 'https://zeta.test/1', company: 'Zeta', workplace: 'hybrid' })],
];
const seenBefore = ['link:https://old.test/1'];
const runs = [false, true].map((us) => {
  const rows: ResultRow[] = found.map(([provider, j]) => ({ provider, keys: dedupeKeys({ url: j.url, companyName: j.company, requisitionId: j.requisition_id }), c: verdict(j, { livesIn: 'Philippines' }),
    item: { url: j.url, title: j.title, companyName: j.company, source: `research:${provider}`, sourceName: provider } as unknown as ResultRow['item'] }));
  const out = combine(rows, { isSeen: (ks) => ks.some((k) => seenBefore.includes(k)), modes: { worldwide: true, us } });
  return { us, livesIn: 'Philippines', seen: seenBefore, found: found.map(([provider, j]) => ({ provider, job: j })),
    shown: out.items.map((i) => ({ url: i.item.url, mode: i.item.mode })).sort((a, b) => (a.url! < b.url! ? -1 : 1)), fresh: out.items.filter((i) => !i.seen).length,
    per: Object.fromEntries([...out.per].map(([k, { results, ...v }]) => [k, v])) };
});
const model = { id: HAIKU, price: claudePrice(HAIKU) };
const cases = JSON.stringify({ note: 'Cases with the answers of the web app, written by ios/scripts/gen-parity.ts. scanner/test/web-rules.test.ts holds the web app to its copy, BorderlessPulseTests/ParityTests.swift the iOS app to its own.', reach, shows, citizens, suited, startups, categories, regions, workplaces, labels, evidence, hiring, limits, classified, openings, searches, runs, model }, null, 1) + '\n';
fs.writeFileSync(new URL('../../scanner/test/fixtures/web-rules.json', import.meta.url), cases);
if (process.argv.includes('--ios')) {
  fs.writeFileSync(new URL('../BorderlessPulseTests/Fixtures/parity.json', import.meta.url), cases);
  const swift = fs.readFileSync(new URL('../BorderlessPulse/Rules.swift', import.meta.url), 'utf8');
  if (!swift.includes(`pattern: #"${PLACE_WORDS}"#`)) { console.error('Rules.swift placeWords is behind: copy PLACE_WORDS from web/facts.ts'); process.exitCode = 1; }
}
