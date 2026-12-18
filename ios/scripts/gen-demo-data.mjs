// Writes ios/BorderlessPulse/DemoData: a small, fixed copy of the public API for the app's
// -demoData launch argument, so the UI tests (ios/BorderlessPulseUITests) see the same
// companies and roles on every run, offline. A slice of the live data, not made up:
//   node ios/scripts/gen-demo-data.mjs [https://borderless.cyclebyte.dev]
// Rerun it when the API's shapes change; the UI tests name only companies listed in KEEP.
import fs from 'node:fs';

const BASE = process.argv[2] ?? 'https://borderless.cyclebyte.dev';
const OUT = new URL('../BorderlessPulse/DemoData/', import.meta.url);
// The default watchlist (gitlab, automattic, zapier), a large employer, a region-restricted
// one, careers-page and untracked ones, and boards with worldwide roles, some with ATS warnings.
const KEEP = ['gitlab', 'automattic', 'zapier', 'canonical', 'stripe', 'toptal', 'doist', 'supabase', 'railway',
  'vrchat', 'trust-wallet', 'coinmarketcap', 'alpaca', 'superside', '20four7va', 'welo-global-welo-data', 'nibiru', 'abstractops'];
// Companies whose profile (/api/companies/:id) is kept: the watchlist and the ones the tests open.
const DETAIL = ['gitlab', 'automattic', 'zapier', 'canonical', 'stripe', 'supabase'];
const ROWS_PER_COMPANY = 30;

const get = async (path) => {
  const r = await fetch(BASE + path);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
};

const pulse = await get('/api/pulse');
const open = await get('/api/open');
const keep = new Set(KEEP);
const missing = KEEP.filter((id) => !pulse.companies.some((c) => c.id === id));
if (missing.length) throw new Error(`not in /api/pulse any more: ${missing.join(', ')}`);

const { catalog, ...rest } = pulse;
const demoPulse = { ...rest, companies: pulse.companies.filter((c) => keep.has(c.id)) };

// Postings: each kept company's, at most ROWS_PER_COMPANY, worldwide-sounding ones first so the
// Where filter has roles to show and roles to hide.
const boards = Object.fromEntries(Object.entries(open.boards).map(([b, cs]) => [b, cs.filter((c) => keep.has(c))]).filter(([, cs]) => cs.length));
const perCompany = new Map();
const ww = (r) => (/worldwide|anywhere|global/i.test(r[3] ?? '') ? 0 : 1);
for (const r of [...open.rows].sort((a, b) => ww(a) - ww(b) || a[0] - b[0])) {
  const cs = boards[String(r[1])];
  if (!cs) continue;
  const c = cs[0];
  const n = perCompany.get(c) ?? 0;
  if (n >= ROWS_PER_COMPANY) continue;
  perCompany.set(c, n + 1);
  perCompany.set(`rows:${c}`, [...(perCompany.get(`rows:${c}`) ?? []), r]);
}
const rows = KEEP.flatMap((c) => perCompany.get(`rows:${c}`) ?? []).sort((a, b) => a[0] - b[0]);
const demoOpen = { fields: open.fields, boards, rows };

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const write = (name, data) => fs.writeFileSync(new URL(name, OUT), JSON.stringify(data) + '\n');
write('pulse.json', demoPulse);
write('open.json', demoOpen);
for (const id of DETAIL) {
  const d = await get(`/api/companies/${encodeURIComponent(id)}`);
  write(`company-${id}.json`, { ...d, open: (d.open ?? []).slice(0, ROWS_PER_COMPANY), closed: (d.closed ?? []).slice(0, 10) });
}
console.log(`${demoPulse.companies.length} companies, ${rows.length} roles, ${DETAIL.length} profiles in ios/BorderlessPulse/DemoData`);
