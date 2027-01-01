// Writes ios/BorderlessPulse/DemoData: a small, fixed copy of the public API for the app's
// -demoData launch argument, so the UI tests (ios/BorderlessPulseUITests) and the App Store
// screenshots (ios/AppStore) see the same companies and roles on every run, offline.
//   node ios/scripts/gen-demo-data.ts [https://borderless.cyclebyte.dev]
//   node ios/scripts/gen-demo-data.ts --rename   (rename the files already there, no network)
// The numbers, roles and charts are a slice of the live data; every employer is renamed to a
// made-up company (FAKE) with an .example site, so no real company or trademark appears in a
// screenshot. Ids stay as they are: the watchlist on demo data (Launch.swift demoWatch) and the UI tests use them.
import fs from 'node:fs';
import type { Startup } from '../../web/types.ts';

/** Made-up names, one per kept company. The UI tests search for "Kestrel". */
export const FAKE: Record<string, string> = {
  gitlab: 'Northwind Code', automattic: 'Inkwell', zapier: 'Relaywork', canonical: 'Basalt OS', stripe: 'Meridian Pay',
  toptal: 'Talentgrid', doist: 'Tasklane', supabase: 'Kestrel DB', railway: 'Trackyard', vrchat: 'Holoroom',
  'trust-wallet': 'Vaultkey', coinmarketcap: 'Ledgerview', alpaca: 'Quarry Markets', superside: 'Studio Cove',
  '20four7va': 'Roundclock Assist', nibiru: 'Starfold', abstractops: 'Plainops',
};
/** Made-up startup facts for two of the made-up companies, so the Startups filter has something to find (#384). */
const STARTUP: Record<string, Startup> = {
  railway: { founded: 2021, team: '11-50', stage: 'Series A', detail: null, source: null, on: '2026-12-18' },
  nibiru: { founded: 2022, team: null, stage: 'Seed', detail: null, source: null, on: '2026-12-18' },
};
const BASE = process.argv[2] ?? 'https://borderless.cyclebyte.dev';
const OUT = new URL('../BorderlessPulse/DemoData/', import.meta.url);
// The watchlist on demo data (gitlab, automattic, zapier), a large employer, a region-restricted
// one, careers-page and untracked ones, and boards with worldwide roles, some with ATS warnings.
const KEEP = Object.keys(FAKE);
// Companies whose profile (/api/companies/:id) is kept: the watchlist and the ones the tests open.
const DETAIL = ['gitlab', 'automattic', 'zapier', 'canonical', 'stripe', 'supabase'];
const ROWS_PER_COMPANY = 30;

// Only what the renaming touches is named here; everything else in the API's answers passes through.
interface Board { token?: string | null }
interface Company { id: string; name: string; aliases?: string[]; site?: string | null; careers?: string | null; boards?: Board[] }
interface Pulse { companies: Company[]; catalog?: unknown }
/** Postings as rows: id, board, title, location, … */
type Row = [number, number, string, string | null, ...unknown[]];
interface Open { fields?: string[]; boards: Record<string, string[]>; rows: Row[] }
interface Detail { company: Company; boards?: Board[]; open?: unknown[]; closed?: unknown[] }
type Details = Record<string, Detail>;

/**
 * Every trace of the real employers, replaced: names in any text (titles, quotes, news), their
 * sites and job links (made-up .example ones), board tokens and logos. Pure: data in, data out.
 */
export function rename(pulse: Pulse, open: Open, details: Details) {
  const cos = pulse.companies;
  const words = new Map<string, string>();   // a real name or token, lower case → the made-up name
  const slug = (fake: string) => fake.toLowerCase().replace(/[^a-z0-9]+/g, '');
  for (const c of cos) {
    const fake = FAKE[c.id];
    const d = details[c.id]?.company;
    const host = (u: string | null | undefined) => { try { return new URL(u!).hostname.replace(/^(www|about|jobs|careers)\./, '').split('.')[0]; } catch { return null; } };
    for (const w of [c.name, ...(c.aliases ?? []), c.id, c.id.replace(/-/g, ' '), host(c.site), host(c.careers), ...(c.boards ?? []).map((b) => b.token), ...(details[c.id]?.boards ?? []).map((b) => b.token), d?.name])
      if (w && w.length >= 4 && !/^(jobs|careers|apply|boards)$/i.test(w)) words.set(w.toLowerCase(), fake);
  }
  const names = [...words.keys()].sort((a, b) => b.length - a.length).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(names.join('|'), 'gi');
  // The whole word a name is part of, so "GitLabbers" goes too, not only its "GitLab".
  const wordRe = new RegExp(`[A-Za-z0-9]*(?:${names.join('|')})[A-Za-z0-9]*`, 'gi');
  const URL_RE = /https?:\/\/[^\s"')]+/g;
  const text = (s: string) => s.replace(URL_RE, (u) => { const m = u.match(re); return m ? `https://${slug(words.get(m[0].toLowerCase())!)}.example/` : u; })
    .replace(wordRe, (w) => words.get(w.match(re)![0].toLowerCase())!);
  const tokenOf = (t: string) => (t && words.has(t.toLowerCase()) ? slug(words.get(t.toLowerCase())!) : t);
  const walk = (v: any, key?: string): any => { // any JSON
    if (typeof v === 'string') return key === 'id' ? v : key === 'token' ? tokenOf(v) : text(v);
    if (Array.isArray(v)) return v.map((x) => walk(x, key));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'wikidata' && k !== 'logo').map(([k, x]) => [k, walk(x, k)]));
    return v;
  };
  const company = (c: Company) => ({ ...walk(c), id: c.id, name: FAKE[c.id], aliases: [], site: c.site ? `https://${slug(FAKE[c.id])}.example` : null, ...(STARTUP[c.id] ? { startup: STARTUP[c.id] } : {}) });
  return {
    pulse: { ...walk({ ...pulse, companies: [] }), companies: cos.map(company) },
    // Board ids map to company ids: left alone. Titles and locations: renamed.
    open: { ...open, rows: open.rows.map((r) => r.map((x) => (typeof x === 'string' ? text(x) : x))) },
    details: Object.fromEntries(Object.entries(details).map(([id, d]) => [id, { ...walk(d), company: company(d.company) }])),
  };
}

const write = (name: string, data: unknown) => fs.writeFileSync(new URL(name, OUT), JSON.stringify(data) + '\n');
const read = (name: string) => JSON.parse(fs.readFileSync(new URL(name, OUT), 'utf8'));
let src: { pulse: Pulse; open: Open; details: Details };
if (process.argv[2] === '--rename') {
  // The files already there, kept to the companies in FAKE.
  const p: Pulse = read('pulse.json'), o: Open = read('open.json');
  const keep = new Set(KEEP);
  const boards = Object.fromEntries(Object.entries(o.boards).map(([b, cs]) => [b, cs.filter((c) => keep.has(c))]).filter(([, cs]) => cs.length));
  src = {
    pulse: { ...p, companies: p.companies.filter((c) => keep.has(c.id)) },
    open: { ...o, boards, rows: o.rows.filter((r) => boards[String(r[1])]) },
    details: Object.fromEntries(DETAIL.map((id) => [id, read(`company-${id}.json`)])),
  };
} else {
  const get = async (path: string) => {
    const r = await fetch(BASE + path);
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    return r.json();
  };

  const pulse: Pulse = await get('/api/pulse');
  const open: Open = await get('/api/open');
  const keep = new Set(KEEP);
  const missing = KEEP.filter((id) => !pulse.companies.some((c) => c.id === id));
  if (missing.length) throw new Error(`not in /api/pulse any more: ${missing.join(', ')}`);

  const { catalog, ...rest } = pulse;
  const demoPulse = { ...rest, companies: pulse.companies.filter((c) => keep.has(c.id)) };

  // Postings: each kept company's, at most ROWS_PER_COMPANY, worldwide-sounding ones first so the
  // Where filter has roles to show and roles to hide.
  const boards = Object.fromEntries(Object.entries(open.boards).map(([b, cs]) => [b, cs.filter((c) => keep.has(c))]).filter(([, cs]) => cs.length));
  const counted = new Map<string, number>(), kept = new Map<string, Row[]>();
  const ww = (r: Row) => (/worldwide|anywhere|global/i.test(r[3] ?? '') ? 0 : 1);
  for (const r of [...open.rows].sort((a, b) => ww(a) - ww(b) || a[0] - b[0])) {
    const cs = boards[String(r[1])];
    if (!cs) continue;
    const c = cs[0];
    const n = counted.get(c) ?? 0;
    if (n >= ROWS_PER_COMPANY) continue;
    counted.set(c, n + 1);
    kept.set(c, [...(kept.get(c) ?? []), r]);
  }
  const rows = KEEP.flatMap((c) => kept.get(c) ?? []).sort((a, b) => a[0] - b[0]);
  const demoOpen = { fields: open.fields, boards, rows };

  const details: Details = {};
  for (const id of DETAIL) {
    const d: Detail = await get(`/api/companies/${encodeURIComponent(id)}`);
    details[id] = { ...d, open: (d.open ?? []).slice(0, ROWS_PER_COMPANY), closed: (d.closed ?? []).slice(0, 10) };
  }
  src = { pulse: demoPulse, open: demoOpen, details };
}
const out = rename(src.pulse, src.open, src.details);
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
write('pulse.json', out.pulse);
write('open.json', out.open);
for (const [id, d] of Object.entries(out.details)) write(`company-${id}.json`, d);
console.log(`${out.pulse.companies.length} companies, ${out.open.rows.length} roles, ${DETAIL.length} profiles in ios/BorderlessPulse/DemoData`);
