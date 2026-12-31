// Borderless Pulse, mobile: design mockup for approval (not wired into web/index.html yet).
// Runs on a snapshot of the live API (snapshot.sh) and reuses the production modules for the
// DOM helper, title filters, role categories and the eligibility rules, so every number on
// screen is computed the same way the desktop computes it.

import { h, safeUrl, host, fmtDay, num } from '../../dist/web/dom.js';
import { DEFAULT_PROFILE, passesCodeFilter, eligibility } from '../../dist/web/filters.js';
import { CATEGORIES, categoriesOf } from '../../dist/web/categories.js';

// In the app these are /api/pulse, /api/open, /api/labels and /api/companies/:id.
const API = { pulse: 'data/pulse.json', open: 'data/open.json', labels: 'data/labels.json', company: (id) => `data/co/${encodeURIComponent(id[0])}.json` };

// ---------- constants shared with web/app.ts ----------
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SIZES = ['1-10', '11-50', '51-250', '251-1000', '1001-5000', '5001-10000', '10000+', 'unknown'];
const STATUS = {
  source_verified_worldwide: { label: 'Source-verified worldwide', tiny: 'Sourced', sk: 'ok' },
  requires_verification: { label: 'Requires verification', tiny: 'Unproven', sk: 'req' },
  likely_region_restricted: { label: 'Likely region-restricted', tiny: 'Regional', sk: 'reg' },
};
const REMOTE = { fully_remote: 'Fully remote', remote_first: 'Remote-first', remote_friendly: 'Remote-friendly', hybrid: 'Hybrid' };
const REMOTE_FILTER = [['all', 'Any remote model'], ['remote', 'Fully remote or remote-first'], ['remote_friendly', 'Remote-friendly'], ['unknown', 'Model not stated']];
const SORTS = [['open', 'Open roles'], ['new', 'New, 30 days'], ['recent', 'Posted, 3 months'], ['fit', 'Stack fit'], ['updated', 'Evidence date'], ['size', 'Size'], ['name', 'Name']];
const FLAGS = {
  worldwide_evidence_older_than_2024: 'Worldwide evidence is older than 2024; policy may have changed',
  worldwide_region_but_source_policy_is_hybrid_review_needed: 'Source says “worldwide” but policy “hybrid”: contradictory',
  worldwide_region_but_source_policy_is_remote_friendly_review_needed: '“Worldwide” but only remote-friendly; worldwide roles may be the exception',
  large_enterprise_remote_roles_often_country_specific: 'Large enterprise; remote roles are usually tied to a country',
  company_size_unknown: 'Company size is unknown in the source list',
  jobs_url_is_homepage_no_careers_page_found: 'Jobs URL is the homepage; no careers page found',
  no_direct_careers_page_jobs_url_is_third_party_platform: 'No direct careers page; jobs URL is a third-party platform',
  merged_duplicate_rows: 'Merged from duplicate rows in the source list',
  website_uses_http: 'Website uses a legacy http:// URL',
};
const PLATFORM = { greenhouse: 'Greenhouse', lever: 'Lever', ashby: 'Ashby', workable: 'Workable', recruitee: 'Recruitee', smartrecruiters: 'SmartRecruiters', breezy: 'Breezy', teamtailor: 'Teamtailor', workday: 'Workday', rippling: 'Rippling', bamboohr: 'BambooHR', pinpoint: 'Pinpoint', gem: 'Gem', homerun: 'Homerun' };
const CAT_LABEL = Object.fromEntries(CATEGORIES.map((c) => [c.key, c.label]));
const DEFAULT_WATCH = ['gitlab', 'automattic', 'zapier'];
const FILTERS = { q: '', fStatus: 'all', fCat: 'all', fTech: 'all', fSize: 'all', fRemote: 'all', fWatch: false, fWarn: false, fHiring: false, sort: 'open' };
const bucket = (n) => (n <= 0 ? 0 : n === 1 ? 1 : n === 2 ? 2 : n <= 4 ? 3 : n <= 8 ? 4 : n <= 16 ? 5 : n <= 32 ? 6 : n <= 64 ? 7 : 8);
const put = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false));
const sum = (a) => a.reduce((x, y) => x + y, 0);
const monLabel = (ym) => `${MON[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;

// ---------- line icons (one 24px grid, 1.5 stroke) ----------
const ICON = {
  pulse: 'M3 12h4l2.5-6 4 12 2.5-6H21',
  matrix: 'M4 4h16v16H4zM4 9.33h16M4 14.66h16M9.33 4v16M14.66 4v16',
  matches: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 12h.01',
  star: 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 13.5l1.6 1.2-2 3.4-1.9-.8a7.5 7.5 0 0 1-2 1.2L14.8 21h-4l-.3-2.5a7.5 7.5 0 0 1-2-1.2l-1.9.8-2-3.4 1.6-1.2a7.6 7.6 0 0 1 0-2.4L4.6 9.9l2-3.4 1.9.8a7.5 7.5 0 0 1 2-1.2L10.8 3h4l.3 2.5a7.5 7.5 0 0 1 2 1.2l1.9-.8 2 3.4-1.6 1.2a7.6 7.6 0 0 1 0 2.4z',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5L20 20',
  filter: 'M4 6h16M7 12h10M10 18h4',
  back: 'M15 5l-7 7 7 7',
  chev: 'M9 5l7 7-7 7',
  ext: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  check: 'M5 12.5l4.5 4.5L19 7',
  eye: 'M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  hide: 'M4 4l16 16M10 5.6A9.7 9.7 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.6 3.4M6.6 6.6A17 17 0 0 0 2.5 12s3.5 6.5 9.5 6.5c1.6 0 3-.4 4.3-1.1',
  doc: 'M7 3h7l4 4v14H7zM14 3v4h4M9.5 12h6M9.5 15.5h6',
  warn: 'M12 4l9 16H3zM12 10v4M12 17h.01',
  close: 'M6 6l12 12M18 6L6 18',
};
const svgNS = 'http://www.w3.org/2000/svg';
function icon(name, filled = false) {
  const s = document.createElementNS(svgNS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'i'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(svgNS, 'path'); p.setAttribute('d', ICON[name]);
  if (filled) p.setAttribute('fill', 'currentColor');
  s.append(p);
  return s;
}

// ---------- personal state (the app keeps it in IndexedDB via web/store.ts) ----------
const KEY = 'borderless.mobile.mock';
const dict = (o = {}) => Object.assign(Object.create(null), o);
const mine = { watch: dict(Object.fromEntries(DEFAULT_WATCH.map((id) => [id, true]))), applied: dict(), hidden: dict(), notes: dict() };
// Sample profile for the mockup: the app reads it from ✦ Settings.
const profile = { ...DEFAULT_PROFILE, categories: ['swe'], stack: ['javascript', 'nodejs', 'react', 'typescript', 'sql'], livesIn: 'Philippines', usAuthorized: true };
const UI = { sampleAI: false };
try {
  const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
  if (s) {
    for (const k of ['watch', 'applied', 'hidden', 'notes']) if (s[k]) mine[k] = dict(s[k]);
    if (s.profile) Object.assign(profile, s.profile);
    if (s.ui) Object.assign(UI, s.ui);
  }
} catch { /* private mode: keep defaults */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ ...mine, profile, ui: UI })); } catch { /* ignore */ } };

// ---------- data ----------
let P, C = [], byId = new Map(), posts = [], labels = new Map();
const details = new Map();
const S = { ...FILTERS, tab: 'pulse', dem: 'shown', filtersOpen: false, lim: 80 };
const M = { elig: 'ok', sort: 'best', newOnly: false, hideApplied: false, showHidden: false, lim: 40 };
const activeFilters = () => Object.keys(FILTERS).filter((k) => k !== 'sort' && S[k] !== FILTERS[k]);

function derive(c) {
  const sizeIdx = SIZES.indexOf(c.size);
  const overlap = c.tech.filter((t) => profile.stack.includes(t));
  const fit = c.tech.length && profile.stack.length ? Math.min(100, 30 + overlap.length * 25 + (c.remote === 'fully_remote' || c.remote === 'remote_first' ? 15 : 0)) : null;
  const monthTotals = c.months ? c.months.map(sum) : null;
  return { ...c, sizeIdx: sizeIdx < 0 ? 7 : sizeIdx, overlap, fit, monthTotals, recent3: monthTotals ? sum(monthTotals.slice(-3)) : -1 };
}
function remoteMatches(c) {
  if (S.fRemote === 'all') return true;
  if (S.fRemote === 'remote') return c.remote === 'fully_remote' || c.remote === 'remote_first';
  if (S.fRemote === 'unknown') return !c.remote;
  return c.remote === S.fRemote;
}
// Same filter and sort as web/app.ts filtered(): one shared state for every tab.
function filtered() {
  const q = S.q.trim().toLowerCase();
  const L = C.filter((c) => (!q || c.name.toLowerCase().includes(q) || c.id.includes(q) || c.aliases.some((a) => a.toLowerCase().includes(q)))
    && (S.fStatus === 'all' || c.status === S.fStatus) && (S.fTech === 'all' || c.tech.includes(S.fTech))
    && (S.fSize === 'all' || c.size === S.fSize) && remoteMatches(c) && (S.fCat === 'all' || (c.cats?.[S.fCat] ?? 0) > 0)
    && (!S.fWatch || mine.watch[c.id]) && (!S.fWarn || c.atsWarning) && (!S.fHiring || c.open > 0));
  const n = (v) => (v === null || v === undefined ? -1 : v);
  const by = {
    open: (a, b) => n(b.open) - n(a.open), new: (a, b) => n(b.new30) - n(a.new30) || n(b.open) - n(a.open), recent: (a, b) => b.recent3 - a.recent3,
    fit: (a, b) => n(b.fit) - n(a.fit) || n(b.open) - n(a.open), updated: (a, b) => (b.updated || '').localeCompare(a.updated || ''),
    size: (a, b) => (b.sizeIdx === 7 ? -1 : b.sizeIdx) - (a.sizeIdx === 7 ? -1 : a.sizeIdx), name: () => 0,
  }[S.sort];
  return L.sort((a, b) => by(a, b) || a.name.localeCompare(b.name));
}
let memo = { key: '', list: [] };
function list() {
  const key = JSON.stringify([S.q, S.fStatus, S.fCat, S.fTech, S.fSize, S.fRemote, S.fWatch, S.fWarn, S.fHiring, S.sort, S.fWatch ? Object.keys(mine.watch) : 0]);
  if (memo.key !== key) memo = { key, list: filtered() };
  return memo.list;
}

// ---------- where a role can be done from ----------
// A Claude or owner label when there is one (/api/labels, or the browser's own Claude results);
// otherwise only what the location text says, shown dashed and never counted as checked.
function textLabel(p) {
  const loc = (p.location ?? '').trim();
  if (p.workplace === 'onsite' || p.workplace === 'hybrid' || /\b(on-?site|in[- ]office|hybrid)\b/i.test(loc)) return { scope: 'onsite_or_hybrid', regions: [], src: 'text' };
  if (/\b(worldwide|anywhere|global(ly)?|international|all countries)\b/i.test(loc)) return { scope: 'worldwide', regions: [], src: 'text' };
  const rest = loc.replace(/\b(remote|fully remote|remote[- ]first|work from home|wfh|distributed)\b/gi, ' ').replace(/[()\-–—:]+/g, ' ').trim();
  if (!rest) return { scope: 'unclear', regions: [], src: 'text' };
  return { scope: 'regions', regions: rest.split(/[,;/|]|\s+or\s+|\s+and\s+/i).map((r) => r.trim()).filter(Boolean), src: 'text' };
}
const labelFor = (p) => labels.get(p.id) ?? (p._tl ??= textLabel(p));
const PH_ONLY = () => ({ ...profile, usAuthorized: false });
/** Badges for one role: worldwide, the Philippines (or where you live), and you (with US work rights). */
function eligOf(p) {
  const l = labelFor(p);
  const ww = l.scope === 'worldwide' ? 'yes' : l.scope === 'unclear' ? 'maybe' : 'no';
  const here = eligibility(l, PH_ONLY());
  const you = eligibility(l, profile);
  return { l, ww, here, you };
}

// ---------- matches pipeline (ai-ui.js matchesView, before Claude) ----------
let pass = { key: '', ids: null };
function passing() {
  const key = JSON.stringify([profile.categories, profile.include, profile.exclude]);
  if (pass.key !== key) pass = { key, ids: new Set(posts.filter((p) => passesCodeFilter(p, profile)).map((p) => p.id)) };
  return pass.ids;
}
function candidates(companies) {
  const ok = new Set(companies.map((c) => c.id)), ids = passing();
  return posts.filter((p) => ids.has(p.id) && p.cos.some((id) => ok.has(id)));
}
// Clearly labelled sample of what a Claude fit score looks like; off unless switched on in Settings.
function sampleFit(p) {
  if (!UI.sampleAI) return null;
  let x = 0; for (const ch of String(p.id)) x = (x * 31 + ch.charCodeAt(0)) >>> 0;
  if (x % 3 === 0) return null;
  const score = 45 + (x % 51);
  return { score, sample: true, summary: 'Sample text: Claude writes two lines here on how your profile fits this role, with strengths and gaps.' };
}

// ---------- shared pieces ----------
const statusCls = (c) => `k-${c.conf} s-${STATUS[c.status]?.sk ?? 'req'}`;
const glyph = (c) => h('span', { class: 'cg ' + statusCls(c), title: STATUS[c.status]?.label });
const track = (pct, cls = '') => h('span', { class: 'track ' + cls }, h('span', { style: { width: pct + '%' } }));
const tagReal = () => h('span', { class: 'tag real', title: 'Counted from the companies’ own job boards every night' }, 'Real');
const tagSeed = () => h('span', { class: 'tag part', title: 'From the seed list; not yet checked by hand' }, 'Seed · unverified');
const tagUnk = (t = 'Unknown') => h('span', { class: 'tag unk' }, t);
const pips = (on, n) => h('span', { class: 'pips' }, Array.from({ length: n }, (_, i) => h('i', { class: i < on ? 'on' : '' })));
const sec = (label, right, ...kids) => h('section', { class: 'sec' }, h('div', { class: 'sh' }, h('h2', { class: 'lbl' }, label), right ? h('div', { class: 'r' }, right) : null), ...kids);
const trackMonth = () => (P.trackingSince ? P.trackingSince.slice(0, 7) : P.months.at(-1));

function toggleWatch(id) { if (mine.watch[id]) delete mine.watch[id]; else mine.watch[id] = true; save(); memo.key = ''; }

/** Search, collapsible filters and the status chips: the same state on every tab. */
function filterBlock({ chips = true } = {}) {
  const wrap = h('div');
  const input = h('input', { type: 'search', 'aria-label': 'Search companies', placeholder: `Search ${C.length} companies`, value: S.q, enterkeyhint: 'search',
    oninput: (e) => { S.q = e.target.value; S.lim = 80; update(); } });
  const fbtn = h('button', { class: 'fbtn', type: 'button', 'aria-expanded': String(S.filtersOpen), 'aria-controls': 'fp', onclick: () => { S.filtersOpen = !S.filtersOpen; draw(); } });
  const panel = h('div', { class: 'fpanel' + (S.filtersOpen ? ' open' : ''), id: 'fp' }, h('div'));
  const chipRow = h('div', { class: 'chips', role: 'group', 'aria-label': 'Worldwide evidence' });
  const sel = (label, key, opts) => h('label', null, h('span', null, label), h('select', { class: 'se', onchange: (e) => { S[key] = e.target.value; S.lim = 80; update(); } },
    opts.map(([v, t]) => h('option', { value: v, selected: S[key] === v }, t))));
  const techCount = {}; C.forEach((c) => c.tech.forEach((t) => { techCount[t] = (techCount[t] || 0) + 1; }));
  const catCount = {}; C.forEach((c) => Object.keys(c.cats ?? {}).forEach((k) => { catCount[k] = (catCount[k] || 0) + 1; }));
  const tog = (key, label) => h('button', { class: 'chip sm', type: 'button', 'aria-pressed': String(S[key]), onclick: () => { S[key] = !S[key]; S.lim = 80; update(); } }, label);
  function draw() {
    const act = activeFilters().filter((k) => k !== 'q' && k !== 'fStatus');
    fbtn.setAttribute('aria-expanded', String(S.filtersOpen));
    put(fbtn, icon('filter'), 'Filters', act.length ? h('span', { class: 'm' }, act.length) : null);
    panel.classList.toggle('open', S.filtersOpen);
    panel.firstChild.replaceChildren(
      h('div', { class: 'fgrid' },
        sel('Role type', 'fCat', [['all', 'Any role type'], ...CATEGORIES.filter((c) => catCount[c.key]).map((c) => [c.key, `${c.label} · ${catCount[c.key]}`])]),
        sel('Stack', 'fTech', [['all', 'Any stack'], ...Object.keys(techCount).sort((a, b) => techCount[b] - techCount[a]).slice(0, 16).map((t) => [t, t])]),
        sel('Company size', 'fSize', [['all', 'Any size'], ...SIZES.map((s) => [s, s])]),
        sel('Remote model', 'fRemote', REMOTE_FILTER)),
      h('div', { class: 'frow' }, tog('fHiring', 'Hiring now'), tog('fWatch', '★ Watchlist'), tog('fWarn', 'ATS warning'),
        h('button', { class: 'clear', type: 'button', disabled: !activeFilters().length, onclick: () => { Object.assign(S, FILTERS, { sort: S.sort, lim: 80 }); update(); } }, 'Clear all')));
    const n = (k) => C.filter((c) => c.status === k).length;
    chipRow.replaceChildren(...[['all', 'All', C.length], ...Object.entries(STATUS).map(([k, v]) => [k, v.tiny, n(k)])].map(([k, t, cnt]) =>
      h('button', { class: 'chip', type: 'button', 'aria-pressed': String(S.fStatus === k), title: STATUS[k]?.label ?? 'All companies', onclick: () => { S.fStatus = k; S.lim = 80; update(); } },
        k !== 'all' ? h('span', { class: 'cg ' + (k === 'source_verified_worldwide' ? 'k-low' : k === 'likely_region_restricted' ? 's-reg' : '') }) : null, t, h('span', { class: 'm' }, cnt))));
    if (input.value !== S.q) input.value = S.q;
  }
  draw();
  wrap.append(h('div', { class: 'srch' }, h('label', null, icon('search'), input), fbtn), panel, chips ? chipRow : null);
  wrap.draw = draw;
  return wrap;
}

/** "Showing 41 of 461 · Unproven · Hiring now" under a bar when filters narrow the list. */
function filterNote() {
  const act = activeFilters();
  if (!act.length) return null;
  const name = { q: `“${S.q.trim()}”`, fStatus: STATUS[S.fStatus]?.tiny, fCat: CAT_LABEL[S.fCat], fTech: S.fTech, fSize: `${S.fSize} staff`, fRemote: REMOTE_FILTER.find(([k]) => k === S.fRemote)?.[1], fWatch: 'Watchlist', fWarn: 'ATS warning', fHiring: 'Hiring now' };
  return h('div', { class: 'fnote', role: 'status' }, h('span', null, h('b', null, `${list().length} of ${C.length}`), ' · ', act.map((k) => name[k]).join(' · ')),
    h('button', { type: 'button', onclick: () => { Object.assign(S, FILTERS, { sort: S.sort, lim: 80 }); update(); } }, 'Clear'));
}

// ---------- PULSE ----------
function pulseView() {
  const L = list();
  const fb = filterBlock();
  const bar = h('header', { class: 'bar' },
    h('div', { class: 'row' }, h('h1', { class: 'brand' }, 'BORDERLESS ', h('span', null, 'PULSE')), h('span', { class: 'grow' }),
      h('button', { class: 'ib', type: 'button', 'aria-label': 'Settings and profile', onclick: () => openSettings() }, icon('gear'))),
    fb);
  const status = h('div', { class: 'fnote', style: { background: 'var(--bg)' } },
    h('span', { class: 'lbl sm', style: { color: 'var(--fg2)' } }, h('i', { class: 'live' }), 'Market overview'),
    h('span', { class: 'asof', title: P.lastScan ? `Last nightly scan finished ${new Date(P.lastScan.finishedAt).toLocaleString()}` : '' }, `${fmtDay(P.asOf).toUpperCase()} ${P.asOf.slice(0, 4)} · NIGHTLY`));

  // Radar: roles at the companies shown that pass your title filters.
  const cand = candidates(L);
  let yes = 0, maybe = 0, no = 0, checked = 0;
  for (const p of cand) { const e = eligOf(p).you; if (labels.has(p.id)) checked++; if (e === 'yes') yes++; else if (e === 'maybe') maybe++; else no++; }
  const openAt = sum(L.map((c) => c.open ?? 0));
  const radar = h('section', { class: 'sec' },
    h('div', { class: 'sh' }, h('h2', { class: 'lbl' }, 'Your opportunity radar'), h('button', { class: 'lk', type: 'button', onclick: () => openSettings() }, 'Title filters')),
    h('div', { class: 'big' }, h('strong', null, num(cand.length)), h('span', null, 'roles')),
    h('div', { class: 'sub' }, 'Pass your title filters · location not yet checked by Claude'),
    h('div', { class: 'funnel' }, h('span', null, h('b', null, num(openAt)), ' open'), h('span', null, h('b', null, num(cand.length)), ' title match'),
      h('span', null, h('b', null, num(checked)), ' checked')),
    h('div', { class: 'elig', style: { marginTop: '10px' } },
      h('span', { class: 'eb yes txt', title: 'Location text says worldwide or a region you are in' }, num(yes), h('small', null, 'open to you')),
      h('span', { class: 'eb maybe txt', title: 'Location not stated, or US-only (you have US work rights)' }, num(maybe), h('small', null, 'verify')),
      h('span', { class: 'eb no txt', title: 'Location text names somewhere else' }, num(no), h('small', null, 'elsewhere'))),
    h('div', { class: 'kpis' },
      h('button', { type: 'button', onclick: () => go('matrix') }, h('div', { class: 'k' }, 'Companies'), h('div', { class: 'v' }, L.length, L.length !== C.length ? h('small', null, `/${C.length}`) : null)),
      h('button', { type: 'button', onclick: () => { S.fStatus = 'source_verified_worldwide'; go('matrix'); } }, h('div', { class: 'k' }, 'Sourced'), h('div', { class: 'v blue' }, L.filter((c) => c.status === 'source_verified_worldwide').length)),
      h('button', { type: 'button', onclick: () => go('watchlist') }, h('div', { class: 'k' }, 'Watching'), h('div', { class: 'v' }, Object.keys(mine.watch).length))));

  return h('div', { class: 'view' }, bar, filterNote(), status, radar, demandSec(L), watchSec(), daysSec(L), keySec(), foot());
}

function demandSec(L) {
  const rows = S.dem === 'watch' ? C.filter((c) => mine.watch[c.id]) : L;
  const agg = P.months.map(() => P.depts.map(() => 0));
  let boards = 0;
  rows.forEach((c) => { if (!c.months) return; boards++; c.months.forEach((m, i) => m.forEach((n, k) => { agg[i][k] += n; })); });
  const tot = agg.map(sum), max = Math.max(1, ...tot), tm = trackMonth();
  const seg = h('span', { class: 'chips', style: { margin: 0, padding: 0 } }, [['shown', 'Shown'], ['watch', 'Watchlist']].map(([k, t]) =>
    h('button', { class: 'chip sm', type: 'button', 'aria-pressed': String(S.dem === k), onclick: () => { S.dem = k; update(); } }, t)));
  return sec('Hiring · 12 months', [seg, tagReal()],
    h('div', { class: 'dem', role: 'img', 'aria-label': `Roles posted per month: ${P.months.map((ym, i) => `${monLabel(ym)} ${tot[i]}`).join(', ')}` },
      P.months.map((ym, i) => h('div', { class: 'col' + (ym < tm ? ' partial' : '') + (ym === tm ? ' cur' : '') },
        h('span', { class: 't' }, tot[i] ? (tot[i] >= 1000 ? (tot[i] / 1000).toFixed(1) + 'k' : tot[i]) : ''),
        h('div', { class: 'stack', style: { height: Math.round(tot[i] / max * 86) + '%' } }, P.depts.map((d, k) => h('span', { class: d.key, style: { height: tot[i] ? (agg[i][k] / tot[i] * 100).toFixed(1) + '%' : '0' } })))))),
    h('div', { class: 'axis' }, P.months.map((ym) => h('span', { style: ym === tm ? { color: 'var(--gold)' } : null }, MON[+ym.slice(5, 7) - 1][0]))),
    h('div', { class: 'legend' }, P.depts.map((d) => h('span', null, h('span', { class: 'sw ' + d.key }), d.label))),
    h('p', { class: 'hint' }, `${boards} job boards. Faded months count only roles still open when tracking began (${P.trackingSince ? fmtDay(P.trackingSince) : 'first scan'}); gold marks tracking start.`));
}

function watchSec() {
  const rows = C.filter((c) => mine.watch[c.id]).sort((a, b) => (b.open ?? -1) - (a.open ?? -1) || a.name.localeCompare(b.name)).slice(0, 6);
  const max = Math.max(1, ...rows.map((c) => c.open ?? 0));
  return sec('Watchlist · open roles', h('button', { class: 'lk', type: 'button', onclick: () => go('watchlist') }, 'View all', icon('chev')),
    rows.length ? rows.map((c) => h('button', { class: 'hb', type: 'button', onclick: () => openCompany(c.id) },
      h('span', { class: 'nm' }, glyph(c), h('span', null, c.name)),
      track(c.open ? Math.max(2, c.open / max * 100) : 0, c.tracked === 'page' ? 'pg' : ''),
      h('span', { class: 'n m' + (c.open === null ? ' q' : '') }, c.open ?? '?'),
      h('span', { class: 'nw m' }, c.new7 ? '+' + c.new7 : ''))) : h('p', { class: 'hint' }, 'Star a company to follow it here.'));
}

function daysSec(L) {
  const D = P.days.map(() => [0, 0]);
  L.forEach((c) => c.daily && c.daily.forEach(([n, x], i) => { D[i][0] += n; D[i][1] += x; }));
  const max = Math.max(1, ...D.map(([n, x]) => Math.max(n, x)));
  const nw = sum(D.map((d) => d[0])), rm = sum(D.map((d) => d[1]));
  const fresh = P.trackingSince && P.trackingSince >= P.days.at(-2);
  return sec('Daily changes · 14 days', P.trackingSince > P.days[0] ? h('span', { class: 'tag unk' }, `Since ${fmtDay(P.trackingSince)}`) : tagReal(),
    h('div', { class: 'days', role: 'img', 'aria-label': `${nw} new and ${rm} closed in 14 days` }, P.days.map((d, i) => h('div', { class: 'd' + (P.trackingSince && d < P.trackingSince ? ' before' : '') },
      h('div', { class: 'up' }, h('i', { style: { height: Math.round(D[i][0] / max * 100) + '%' } })), h('div', { class: 'z' }),
      h('div', { class: 'dn' }, h('i', { style: { height: Math.round(D[i][1] / max * 100) + '%' } }))))),
    h('div', { class: 'ends' }, h('span', null, fmtDay(P.days[0])), h('span', null, 'today')),
    h('div', { class: 'dsum' }, h('span', { class: 'u' }, `▲ ${nw} new`), h('span', { class: 'x' }, `▼ ${rm} closed`)),
    fresh ? h('p', { class: 'callout' }, `Tracking began ${fmtDay(P.trackingSince)}. Roles open on the first scan are not counted as new, so changes appear from the next nightly scan.`) : null);
}

function keySec() {
  return sec('Reading the data', null, h('div', { class: 'key' },
    h('div', null, tagReal(), h('span', null, 'Counted nightly from each company’s own job board.')),
    h('div', null, tagSeed(), h('span', null, 'From the seed list of remote companies; not yet checked by hand.')),
    h('div', null, tagUnk(), h('span', null, 'No data. Shown as ? or a hatched cell, never guessed.')),
    h('div', null, h('span', { class: 'eb yes txt' }, 'text'), h('span', null, 'Dashed: read from the location text only. Solid: checked by Claude or the owner.'))));
}
const foot = () => h('footer', { class: 'foot' }, h('span', null, 'Free · No tracking · Open source'), h('a', { href: '/about' }, 'About'), h('a', { href: '/privacy' }, 'Privacy'));

// ---------- MATRIX ----------
function matrixView() {
  const L = list();
  const fb = filterBlock();
  const sort = h('label', null, h('span', { class: 'vh' }, 'Sort'), h('select', { class: 'se', 'aria-label': 'Sort companies', onchange: (e) => { S.sort = e.target.value; update(); } },
    SORTS.map(([v, t]) => h('option', { value: v, selected: S.sort === v }, 'Sort: ' + t))));
  const bar = h('header', { class: 'bar flow' }, h('div', { class: 'row' }, h('h1', { class: 'ttl' }, 'Matrix', h('span', { class: 'm' }, `${L.length} companies`)), h('span', { class: 'grow' }),
    h('span', { class: 'asof' }, `as of ${fmtDay(P.asOf)}`)), fb, h('div', { class: 'mxctl' }, sort));
  const tm = trackMonth();
  const head = h('div', { class: 'mxh', 'aria-hidden': 'true' }, h('span', { class: 'co' }, 'COMPANY'),
    P.months.map((ym) => h('span', { class: ym === tm ? 'cur' : '' }, MON[+ym.slice(5, 7) - 1][0])), h('span', { class: 'op' }, 'OPEN'));
  const body = h('div', { role: 'list', 'aria-label': 'Company hiring matrix' });
  const row = (c) => h('button', { class: 'mxr ' + statusCls(c), type: 'button', role: 'listitem', onclick: () => openCompany(c.id),
    'aria-label': `${c.name}, ${STATUS[c.status]?.label}, ${c.open === null ? 'open roles unknown' : c.open + ' open'}` },
    h('span', { class: 'nm' }, h('span', { class: 'cg' }), h('span', { class: 't' }, c.name), mine.watch[c.id] ? h('span', { class: 'st' }, '★') : null, c.atsWarning ? h('span', { class: 'warnmk', title: 'ATS warning' }, '▲') : null),
    P.months.map((ym, i) => (c.months ? h('span', { class: 'hc r' + bucket(c.monthTotals[i]) + (ym < tm ? ' partial' : '') }) : h('span', { class: 'hc unk' }))),
    h('span', { class: 'open' + (c.open === null ? ' q' : c.tracked === 'page' ? ' pg' : '') }, c.open ?? '?'));
  let shown = 0;
  const moreBtn = h('button', { class: 'more', type: 'button', onclick: () => grow() });
  function grow() {
    const next = L.slice(shown, shown + S.lim);
    body.append(...next.map(row)); shown += next.length;
    moreBtn.hidden = shown >= L.length; moreBtn.textContent = `Show ${Math.min(S.lim, L.length - shown)} more of ${L.length - shown}`;
  }
  grow();
  // Rows append as you near the end, so hundreds of companies never render at once.
  const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting) && shown < L.length) grow(); }, { rootMargin: '600px' });
  io.observe(moreBtn);
  const v = h('div', { class: 'view' }, bar, filterNote(), head, body, L.length ? null : h('p', { class: 'empty' }, 'No companies match these filters.'),
    h('div', { class: 'mxfoot' }, moreBtn,
      h('div', { class: 'ramp' }, 'Roles posted per month ', [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => h('i', { class: 'r' + i })), ' 0 → 65+'),
      h('div', { class: 'ramp' }, h('i', { class: 'hc unk' }), ' unknown: no readable job board'),
      h('div', { class: 'ramp' }, h('span', { class: 'cg k-medium' }), ' sourced · ', h('span', { class: 'cg' }), ' unproven · ', h('span', { class: 'cg s-reg' }), ' regional · ', h('span', { class: 'warnmk' }, '▲'), ' ATS warning'),
      h('p', { class: 'hint', style: { margin: 0 } }, `Open in grey: read off a careers page, no history. Months before ${monLabel(tm)} count only roles still open when tracking began.`)));
  v.cleanup = () => io.disconnect();
  return v;
}

// ---------- MATCHES ----------
function matchesView() {
  const L = list();
  const cand = candidates(L);
  const rows = [];
  let excluded = 0;
  const seen = P.trackingSince;
  for (const p of cand) {
    const e = eligOf(p);
    if (e.you === 'no') { excluded++; if (M.elig !== 'all') continue; }
    if (M.elig === 'yes' && e.you !== 'yes') continue;
    if (M.elig === 'maybe' && e.you !== 'maybe') continue;
    if (M.hideApplied && mine.applied[p.id]) continue;
    if (!M.showHidden && mine.hidden[p.id]) continue;
    if (M.newOnly && !(p.firstSeen > seen)) continue;
    rows.push({ p, e, fit: sampleFit(p) });
  }
  const rank = { yes: 0, maybe: 1, no: 2 };
  rows.sort(M.sort === 'best' ? (a, b) => (b.fit?.score ?? -1) - (a.fit?.score ?? -1) || rank[a.e.you] - rank[b.e.you] || b.p.firstSeen.localeCompare(a.p.firstSeen)
    : M.sort === 'new' ? (a, b) => b.p.firstSeen.localeCompare(a.p.firstSeen) || b.p.id - a.p.id
      : (a, b) => coName(a.p).localeCompare(coName(b.p)));
  const counts = { yes: 0, maybe: 0 };
  cand.forEach((p) => { const y = eligOf(p).you; if (y in counts) counts[y]++; });
  const chip = (key, val, label, n) => h('button', { class: 'chip sm', type: 'button', 'aria-pressed': String(M[key] === val), onclick: () => { M[key] = val; M.lim = 40; update(); } }, label, n !== undefined ? h('span', { class: 'm' }, num(n)) : null);
  const tog = (key, label) => h('button', { class: 'chip sm', type: 'button', 'aria-pressed': String(M[key]), onclick: () => { M[key] = !M[key]; M.lim = 40; update(); } }, label);
  const bar = h('header', { class: 'bar flow' },
    h('div', { class: 'row' }, h('h1', { class: 'ttl' }, 'Matches'), h('span', { class: 'grow' }),
      activeFilters().length ? h('button', { class: 'lk', type: 'button', onclick: () => go('pulse') }, `${activeFilters().length} company filter${activeFilters().length === 1 ? '' : 's'}`) : null,
      h('button', { class: 'ib', type: 'button', 'aria-label': 'Profile and title filters', onclick: () => openSettings() }, icon('gear'))),
    h('div', { class: 'big', style: { marginTop: '8px' } }, h('strong', { style: { fontSize: '36px' } }, num(rows.length)), h('span', null, 'matching roles')),
    h('div', { class: 'funnel' }, h('span', null, h('b', null, num(cand.length)), ' title match'), h('span', null, h('b', null, num(excluded)), ' elsewhere'),
      h('span', null, h('b', null, num(labels.size)), ' checked by Claude')),
    h('div', { class: 'chips', role: 'group', 'aria-label': 'Where you can work from' },
      chip('elig', 'ok', 'Open or uncertain', counts.yes + counts.maybe), chip('elig', 'yes', 'Open to you', counts.yes), chip('elig', 'maybe', 'Uncertain', counts.maybe), chip('elig', 'all', 'All', cand.length)),
    h('div', { class: 'chips' }, h('label', { style: { flex: 'none' } }, h('span', { class: 'vh' }, 'Sort'),
      h('select', { class: 'se', style: { height: '30px', fontSize: '13px', width: 'auto' }, onchange: (e) => { M.sort = e.target.value; update(); } },
        [['best', 'Best match'], ['new', 'Newest'], ['company', 'Company']].map(([v, t]) => h('option', { value: v, selected: M.sort === v }, t)))),
    tog('newOnly', 'New'), tog('hideApplied', 'Hide applied'), tog('showHidden', 'Show hidden')));
  const body = h('div', { class: 'mlist' });
  let shown = 0;
  const moreBtn = h('button', { class: 'more', type: 'button', onclick: () => grow() });
  function grow() {
    const next = rows.slice(shown, shown + M.lim);
    body.append(...next.map(jobCard)); shown += next.length;
    moreBtn.hidden = shown >= rows.length; moreBtn.textContent = `Show more · ${num(rows.length - shown)} left`;
  }
  grow();
  const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting) && shown < rows.length) grow(); }, { rootMargin: '800px' });
  io.observe(moreBtn);
  const v = h('div', { class: 'view' }, bar,
    UI.sampleAI ? h('div', { class: 'fnote' }, h('span', null, h('span', { class: 'tag smp' }, 'Sample'), ' Fit scores below are sample values to preview the layout.'), h('button', { type: 'button', onclick: () => { UI.sampleAI = false; save(); update(); } }, 'Turn off')) : null,
    body, rows.length ? null : h('p', { class: 'empty' }, cand.length ? 'No roles match these toggles.' : 'No roles pass your title filters at the companies shown.'),
    h('div', { class: 'mxfoot' }, moreBtn, h('p', { class: 'hint', style: { margin: 0 } }, 'Dashed badges come from the location text only. Claude checks each posting’s full text when you run it with your key (✦ Settings).')));
  v.cleanup = () => io.disconnect();
  return v;
}
const coName = (p) => p.cos.map((id) => byId.get(id)?.name ?? id).join(' / ');
const E_TXT = { yes: '✓', maybe: '?', no: '✕' };
function eligBadges(e, compact = false) {
  const src = e.l.src === 'text' ? ' txt' : '';
  const where = e.l.scope === 'worldwide' ? 'Worldwide' : e.l.scope === 'unclear' ? 'Location not stated' : e.l.scope === 'onsite_or_hybrid' ? 'Office or hybrid' : e.l.regions.join(', ');
  const tip = (e.l.src === 'text' ? 'Read from the location text only; not verified. ' : 'Checked by Claude. ') + `Location: ${where}`;
  return h('div', { class: 'elig' },
    h('span', { class: `eb ${e.ww}${src}`, title: tip }, E_TXT[e.ww], ' Worldwide'),
    h('span', { class: `eb ${e.here}${src}`, title: tip }, E_TXT[e.here], ` ${profile.livesIn ? (profile.livesIn.length > 11 ? profile.livesIn.slice(0, 2).toUpperCase() : profile.livesIn) : 'You'}`),
    e.you === 'maybe' && e.here === 'no' ? h('span', { class: 'eb maybe' + src, title: 'US-only remote role: counts for you because you have US work rights (Settings)' }, '? US work rights') : null,
    compact ? null : (e.l.scope === 'unclear' ? h('span', { class: 'eb maybe' + src }, 'Verify before applying') : null));
}
function jobCard({ p, e, fit }) {
  const ap = !!mine.applied[p.id], hid = !!mine.hidden[p.id];
  const cats = (p._cats ??= categoriesOf(p.title)).slice(0, 2).map((i) => CATEGORIES[i].label);
  const type = /\bcontract(or)?\b/i.test(p.title) ? 'Contract' : /\bpart[- ]time\b/i.test(p.title) ? 'Part-time' : /\bfreelanc/i.test(p.title) ? 'Freelance' : null;
  const c = byId.get(p.cos[0]);
  return h('article', { class: 'job' + (ap ? ' ap' : '') + (hid ? ' hid' : '') },
    h('button', { class: 'co', type: 'button', onclick: () => openCompany(p.cos[0]) }, c ? glyph(c) : null, h('span', { class: 't' }, coName(p))),
    fit ? h('div', { class: `score s${fit.score >= 80 ? 'hi' : fit.score >= 60 ? 'mid' : 'lo'}`, title: 'Sample fit score' }, fit.score, h('small', null, 'SAMPLE'))
      : h('div', { class: 'score sna', title: 'Not scored yet: Claude scores roles against your profile when you add your key' }, '—'),
    h('button', { class: 'jt', type: 'button', onclick: () => openPosting(p) }, p.title),
    h('div', { class: 'meta' }, cats.map((t) => h('span', { class: 'pill' }, t)), h('span', { class: 'pill', title: type ? 'From the job title' : 'Employment type not stated on the board' }, type ?? 'Type n/s'),
      h('span', null, p.location || 'Location not given'), h('span', { class: 'dot m' }, fmtDay(p.firstSeen))),
    eligBadges(e),
    fit ? h('p', { class: 'why' }, fit.summary) : null,
    h('div', { class: 'acts' },
      h('button', { class: 'ab', type: 'button', onclick: () => openPosting(p) }, icon('doc'), 'Read'),
      h('button', { class: 'ab', type: 'button', title: 'Check your résumé against this posting in Éleve' }, 'Éleve'),
      h('span', { class: 'sp' }),
      h('button', { class: 'ab', type: 'button', 'aria-pressed': String(ap), onclick: () => { if (ap) delete mine.applied[p.id]; else mine.applied[p.id] = true; save(); update(); } }, icon('check'), ap ? 'Applied' : 'Mark applied'),
      h('button', { class: 'ab', type: 'button', 'aria-label': hid ? 'Unhide' : 'Hide', onclick: () => { if (hid) delete mine.hidden[p.id]; else mine.hidden[p.id] = true; save(); update(); } }, icon(hid ? 'eye' : 'hide'))));
}

// ---------- WATCHLIST ----------
function watchView() {
  const W = C.filter((c) => mine.watch[c.id]).sort((a, b) => (b.open ?? -1) - (a.open ?? -1) || a.name.localeCompare(b.name));
  W.forEach((c) => loadDetail(c.id));
  const max = Math.max(1, ...W.map((c) => c.open ?? 0));
  const today = (c) => (c.daily ? c.daily.at(-1) : [0, 0]);
  const nToday = sum(W.map((c) => today(c)[0])), xToday = sum(W.map((c) => today(c)[1]));
  const n7 = sum(W.map((c) => c.new7 ?? 0)), open = sum(W.map((c) => c.open ?? 0));
  const bar = h('header', { class: 'bar' }, h('div', { class: 'row' }, h('h1', { class: 'ttl' }, 'Watchlist', h('span', { class: 'm' }, `${W.length} companies`)), h('span', { class: 'grow' }),
    h('span', { class: 'asof' }, `digest · ${fmtDay(P.asOf)}`)));
  const digest = sec(`Daily digest · ${fmtDay(P.asOf)}`, tagReal(),
    h('div', { class: 'digest' },
      h('div', null, h('div', { class: 'k' }, 'Open now'), h('div', { class: 'v' }, num(open))),
      h('div', null, h('div', { class: 'k' }, 'New today'), h('div', { class: 'v', style: { color: nToday ? 'var(--green2)' : 'var(--mut)' } }, '+' + nToday)),
      h('div', null, h('div', { class: 'k' }, 'Closed today'), h('div', { class: 'v', style: { color: xToday ? 'var(--red2)' : 'var(--mut)' } }, '−' + xToday))),
    h('p', { class: 'hint' }, `${n7} new in the last 7 days across your watchlist.` + (P.trackingSince >= P.days.at(-2) ? ` Tracking began ${fmtDay(P.trackingSince)}: changes show from the next scan.` : '')));
  const rows = h('section', { class: 'sec', style: { padding: '0' } },
    h('div', { class: 'sh', style: { padding: '16px var(--pad) 0' } }, h('h2', { class: 'lbl' }, 'Tracked companies'), h('span', { class: 'lbl sm' }, 'open · 7d · 30d closed')),
    W.length ? W.map((c) => h('div', { class: 'wrow' },
      h('button', { class: 'star', type: 'button', 'aria-pressed': 'true', 'aria-label': `Stop watching ${c.name}`, onclick: () => { toggleWatch(c.id); update(); } }, icon('star', true)),
      h('button', { class: 'body', type: 'button', onclick: () => openCompany(c.id) },
        h('span', { class: 'top' }, glyph(c), h('span', { class: 't' }, c.name), c.atsWarning ? h('span', { class: 'warnmk' }, '▲') : null, h('span', { class: 'chev' }, icon('chev'))),
        h('span', { class: 'bars' }, track(c.open ? Math.max(2, c.open / max * 100) : 0, c.tracked === 'page' ? 'pg' : ''),
          h('span', { class: 'nums' }, h('span', { class: 'o' }, c.open ?? '?'), h('span', { class: c.new7 ? 'u' : 'mut' }, c.new7 === null ? '–' : '+' + c.new7), h('span', { class: c.closed30 ? 'x' : 'mut' }, c.closed30 === null ? '–' : '−' + c.closed30))),
        c.tracked !== 'board' ? h('span', { class: 'mut', style: { fontSize: '12px' } }, c.tracked === 'page' ? 'Careers page only: no history' : 'No job board or careers page reached') : null))) :
      h('p', { class: 'empty' }, 'No companies yet. Open one from the Matrix and tap ★ Watch.'));
  // Recent hiring changes from each watched company's detail: new, reopened and closed roles.
  const feed = [];
  W.forEach((c) => { const d = details.get(c.id); if (!d) return;
    d.open.filter((j) => j.state === 'new' || j.state === 'reopened').forEach((j) => feed.push({ c, j, day: j.firstSeen, k: 'u' }));
    d.closed.forEach((j) => feed.push({ c, j, day: j.closedOn, k: 'x' })); });
  feed.sort((a, b) => b.day.localeCompare(a.day));
  const pending = W.some((c) => details.get(c.id) === null);
  const changes = sec('Recent hiring changes', tagReal(),
    feed.length ? h('ul', { class: 'feed' }, feed.slice(0, 25).map(({ c, j, day, k }) => h('li', null, h('span', { class: 'g ' + k }, k === 'u' ? '▲' : '▼'),
      h('span', null, j.title, h('div', { class: 'c' }, c.name, ' · ', j.location || 'location n/s')), h('span', { class: 'w' }, fmtDay(day)))))
      : h('p', { class: 'callout', style: { marginTop: 0 } }, pending ? 'Loading…' : `No roles opened or closed at your companies since tracking began ${fmtDay(P.trackingSince)}.`));
  return h('div', { class: 'view' }, bar, digest, rows, changes,
    h('div', { class: 'mxfoot' }, h('button', { class: 'more', type: 'button', onclick: () => { S.fWatch = false; go('matrix'); } }, 'Add companies from the Matrix')));
}

// ---------- COMPANY PROFILE ----------
const profEl = h('div', { class: 'prof', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Company profile' });
let profId = null;
function openCompany(id) { location.hash = 'co-' + id; }
async function loadDetail(id) {
  if (details.has(id)) return;
  details.set(id, null);
  // The snapshot groups companies by first character; the app fetches /api/companies/:id.
  try { const r = await fetch(API.company(id)); if (!r.ok) throw new Error(r.status); const g = await r.json(); if (!g[id]) throw new Error('missing'); details.set(id, g[id]); } catch { details.delete(id); return; }
  if (profId === id) renderProfile();
  if (S.tab === 'watchlist' && mine.watch[id]) update();
}
function eligScore(c) { return c.status === 'source_verified_worldwide' ? (c.conf === 'medium' ? 70 : 50) : c.status === 'requires_verification' ? 20 : 10; }
const PS = { remoteOnly: true, roleCat: 'all', lim: 25, showClosed: false };
function renderProfile() {
  const c = byId.get(profId);
  if (!c) { profEl.replaceChildren(h('p', { class: 'empty' }, 'Company not found.')); return; }
  const d = details.get(c.id);
  const watched = !!mine.watch[c.id], st = STATUS[c.status];
  const pbar = h('div', { class: 'pbar' },
    h('button', { class: 'back', type: 'button', onclick: closeCompany }, icon('back'), tabName()),
    h('span', { class: 'nm' }, c.name),
    h('button', { class: 'watch', type: 'button', 'aria-pressed': String(watched), onclick: () => { toggleWatch(c.id); renderProfile(); } }, icon('star', watched), watched ? 'Watching' : 'Watch'));
  const head = h('div', { class: 'phead' },
    h('h1', null, c.name),
    h('div', { class: 'links' }, safeUrl(c.site) ? h('a', { href: c.site, target: '_blank', rel: 'noopener noreferrer' }, host(c.site), icon('ext')) : null,
      safeUrl(c.careers) ? h('a', { href: c.careers, target: '_blank', rel: 'noopener noreferrer' }, 'Careers', icon('ext')) : null,
      safeUrl(c.culture) ? h('a', { href: c.culture, target: '_blank', rel: 'noopener noreferrer' }, 'Culture', icon('ext')) : null),
    h('div', { class: 'stat ' + statusCls(c) }, h('span', { class: 'cg' }), h('strong', null, st?.label ?? 'Unknown'), h('span', { class: 'mut' }, `· ${c.conf ?? 'unknown'} confidence`),
      h('span', { class: 'mut m', style: { fontSize: '11.5px' } }, c.updated ? `· ${c.updated.slice(0, 7)}` : '· undated')),
    c.hq ? h('div', { class: 'mut', style: { fontSize: '12.5px', marginTop: '4px' } }, 'HQ · ', [c.hq.city, c.hq.country].filter(Boolean).join(', ')) : null,
    c.atsWarning ? h('div', { class: 'warn' }, icon('warn'), h('span', null, h('b', null, 'ATS warning. '), 'Applications go through a third-party platform; your résumé is parsed by software before a person sees it.')) : null);
  const hasBoard = c.tracked === 'board';
  const kpi = h('div', { class: 'kpi4' },
    h('div', null, h('div', { class: 'k' }, 'Open'), h('div', { class: 'v' }, c.open ?? '?')),
    h('div', null, h('div', { class: 'k' }, 'New 30d'), h('div', { class: 'v', style: { color: hasBoard ? 'var(--green2)' : 'var(--mut)' } }, hasBoard ? c.new30 : '–')),
    h('div', null, h('div', { class: 'k' }, 'Closed 30d'), h('div', { class: 'v', style: { color: hasBoard ? 'var(--red2)' : 'var(--mut)' } }, hasBoard ? c.closed30 : '–')),
    h('div', null, h('div', { class: 'k' }, 'Source'), h('div', { class: 'v', style: { fontSize: '13px', marginTop: '10px' } }, hasBoard ? 'Job board' : c.tracked === 'page' ? 'Careers pg' : 'None')));

  // Roles: the detail endpoint when loaded, else the nightly open list.
  const roles = d ? d.open : posts.filter((p) => p.cos.includes(c.id)).map((p) => ({ ...p, state: 'open' }));
  const geo = { yes: 0, maybe: 0, no: 0 };
  roles.forEach((j) => { geo[eligOf(j).you]++; });
  const gTot = roles.length;
  const eligSec = sec('Worldwide hiring evidence', c.status === 'source_verified_worldwide' ? tagSeed() : tagUnk('Unverified'),
    h('div', { class: 'sig' }, h('span', null, 'Worldwide eligibility'), h('span', { class: 'ln' }, h('span', { style: { width: eligScore(c) + '%' } })), h('span', { class: 'v' }, eligScore(c) + '%')),
    h('div', { class: 'sig' }, h('span', null, 'Evidence age'), c.updated ? h('span', { class: 'ln' }, h('span', { style: { width: Math.max(5, 100 - (+P.asOf.slice(0, 4) - +c.updated.slice(0, 4)) * 12) + '%' } })) : h('span', { class: 'ln unk' }), h('span', { class: 'v' }, c.updated ? c.updated.slice(0, 4) : 'n/a')),
    h('div', { class: 'sh', style: { marginTop: '14px', marginBottom: '6px' } }, h('h3', { class: 'lbl sm' }, `Geographic eligibility · ${gTot} roles`), h('span', { class: 'tag unk', title: 'Read from each role’s location line; not verified' }, 'Text')),
    gTot ? [h('div', { class: 'geo', role: 'img', 'aria-label': `${geo.yes} open to you, ${geo.maybe} uncertain, ${geo.no} elsewhere` },
      ['yes', 'maybe', 'no'].map((k) => (geo[k] ? h('span', { class: 'g-' + k, style: { flex: String(geo[k]) } }) : null))),
    h('div', { class: 'geol' }, h('span', null, h('span', { class: 'sw g-yes' }), 'Open to you', h('span', { class: 'm' }, geo.yes)), h('span', null, h('span', { class: 'sw g-maybe' }), 'Uncertain', h('span', { class: 'm' }, geo.maybe)),
      h('span', null, h('span', { class: 'sw g-no' }), 'Elsewhere', h('span', { class: 'm' }, geo.no)))]
      : h('p', { class: 'hint' }, c.tracked === 'board' ? 'No open roles to read right now.' : 'No role list: eligibility per role is unknown.'));

  const prof = sec('Company profile', tagSeed(),
    h('div', { class: 'pgrid' },
      h('div', null, h('div', { class: 'lbl sm' }, 'Size'), h('div', { class: 'val m' }, c.size), pips(c.sizeIdx === 7 ? 0 : c.sizeIdx + 1, 7)),
      h('div', null, h('div', { class: 'lbl sm' }, 'Remote model'), h('div', { class: 'val' }, REMOTE[c.remote] ?? 'Not stated')),
      h('div', null, h('div', { class: 'lbl sm' }, 'Your overlap'), h('div', { class: 'val m' }, !profile.stack.length ? 'set stack' : c.tech.length ? `${c.overlap.length} of ${profile.stack.length}` : 'unknown'), pips(c.overlap.length, 4))),
    h('div', { class: 'lbl sm', style: { marginTop: '14px' } }, 'Technology'),
    c.tech.length ? h('div', { class: 'tech' }, c.tech.map((t) => h('span', { class: profile.stack.includes(t) ? 'mine' : '', title: profile.stack.includes(t) ? 'In your stack' : null }, t))) : h('p', { class: 'hint' }, 'Not collected for this company.'));

  const tm = trackMonth();
  const heat = sec('Hiring · 12 months', c.months ? tagReal() : tagUnk('No history'),
    h('div', { class: 'hm' }, P.months.map((ym, i) => h('div', null,
      c.months ? h('span', { class: 'hc r' + bucket(c.monthTotals[i]) + (ym < tm ? ' partial' : '') }) : h('span', { class: 'hc unk' }),
      h('div', { class: 'n' }, c.months ? c.monthTotals[i] : '·'), h('div', { class: 'l', style: ym === tm ? { color: 'var(--gold)' } : null }, MON[+ym.slice(5, 7) - 1][0])))),
    h('p', { class: 'hint' }, c.months ? `Roles posted each month. Before ${monLabel(tm)}: only roles still open when tracking began.` : 'No readable job board, so months are unknown.'));

  let activity;
  if (hasBoard) {
    const daily = d?.daily;
    const dm = daily ? Math.max(1, ...daily.map((x) => Math.max(x.opened, x.closed))) : 1;
    activity = sec('Recent activity · 30 days', tagReal(),
      daily ? [h('div', { class: 'd30' }, daily.map((x) => h('div', { class: 'd' + (P.trackingSince && x.day < P.trackingSince ? ' before' : ''), title: `${fmtDay(x.day)}: ${x.opened} new, ${x.closed} closed` },
        h('div', { class: 'up', style: { display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' } }, h('i', { style: { display: 'block', background: 'var(--green)', height: Math.round(x.opened / dm * 100) + '%' } })),
        h('div', { style: { background: 'var(--line2)' } }),
        h('div', null, h('i', { style: { display: 'block', background: 'var(--red)', height: Math.round(x.closed / dm * 100) + '%' } }))))),
      h('div', { class: 'ends' }, h('span', null, fmtDay(daily[0].day)), h('span', null, 'today')),
      daily.every((x) => !x.opened && !x.closed) ? h('p', { class: 'callout' }, `No roles opened or closed since tracking began ${fmtDay(P.trackingSince)}.`) : null] : h('div', { class: 'loading' }, 'Loading…'));
  } else {
    activity = sec('Recent activity', tagUnk('No history'), h('p', { class: 'src' }, c.tracked === 'page' ? ['No readable job board. The careers page is checked every night', c.page?.changedOn ? `; it last changed ${fmtDay(c.page.changedOn)}` : '', '.'] : 'Neither a job board nor a careers page could be reached.'));
  }
  const dept = c.depts ? P.depts.map((x, k) => ({ ...x, n: c.depts[k] })).filter((x) => x.n) : [];
  const dTot = sum(dept.map((x) => x.n));
  const depts = dTot ? sec('Open roles by department', tagReal(),
    h('div', { class: 'mix' }, dept.map((x) => h('span', { class: x.key, style: { flex: String(x.n) } }))),
    h('div', { class: 'mixl' }, dept.map((x) => h('span', null, h('span', { class: 'sw ' + x.key }), x.label, h('span', { class: 'm' }, x.n))))) : null;

  // Roles list
  let rolesSec = null;
  if (roles.length || hasBoard) {
    const cats = {};
    roles.forEach((j) => (j.cats ?? []).forEach((k) => { cats[k] = (cats[k] || 0) + 1; }));
    const isRemote = (j) => j.workplace === 'remote' || (!j.workplace && !/\b(on-?site|in[- ]office|hybrid)\b/i.test(j.location || '')) || /remote|anywhere|worldwide|global/i.test(j.location || '');
    const shownRoles = roles.filter((j) => (!PS.remoteOnly || isRemote(j)) && (PS.roleCat === 'all' || (j.cats ?? []).includes(PS.roleCat)));
    const hiddenOffice = roles.filter((j) => !isRemote(j)).length;
    rolesSec = sec(`Available jobs · ${shownRoles.length}`, h('button', { class: 'chip sm', type: 'button', 'aria-pressed': String(PS.remoteOnly), onclick: () => { PS.remoteOnly = !PS.remoteOnly; renderProfile(); } }, 'Remote only'),
      Object.keys(cats).length > 1 ? h('select', { class: 'se', style: { marginBottom: '6px' }, 'aria-label': 'Role type', onchange: (e) => { PS.roleCat = e.target.value; renderProfile(); } },
        h('option', { value: 'all' }, `Every role type · ${roles.length}`), CATEGORIES.filter((k) => cats[k.key]).map((k) => h('option', { value: k.key, selected: PS.roleCat === k.key }, `${k.label} · ${cats[k.key]}`))) : null,
      shownRoles.slice(0, PS.lim).map((j) => roleRow(j, c)),
      shownRoles.length > PS.lim ? h('button', { class: 'more', type: 'button', onclick: () => { PS.lim += 50; renderProfile(); } }, `Show more · ${shownRoles.length - PS.lim} left`) : null,
      PS.remoteOnly && hiddenOffice ? h('p', { class: 'hint' }, `${hiddenOffice} office or hybrid role${hiddenOffice === 1 ? '' : 's'} hidden.`) : null,
      d?.closed?.length ? h('button', { class: 'more', type: 'button', style: { marginTop: '8px' }, onclick: () => { PS.showClosed = !PS.showClosed; renderProfile(); } }, `${PS.showClosed ? 'Hide' : 'Show'} closed in 30 days (${d.closed.length})`) : null,
      PS.showClosed && d ? d.closed.map((j) => roleRow(j, c)) : null,
      !d ? h('div', { class: 'loading' }, 'Loading posted dates and links…') : null);
  } else if (c.tracked === 'page') {
    const pr = d?.page?.roles;
    rolesSec = sec('Available jobs', tagUnk('Careers page'), pr?.length ? pr.map((r) => h('div', { class: 'role' }, h('a', { class: 'rt', href: safeUrl(r.url) ?? safeUrl(c.page?.url) ?? '#', target: '_blank', rel: 'noopener noreferrer' }, r.title, icon('ext'))))
      : h('p', { class: 'src' }, d?.page?.none ? 'The careers page says there are no openings right now.' : 'The roles on this page could not be read without AI. Open the careers page to see them.'));
  }

  const evidence = sec('Research evidence', null,
    h('p', { class: 'src' }, c.basis ?? ''), safeUrl(c.ev) ? h('a', { href: c.ev, target: '_blank', rel: 'noopener noreferrer', class: 'lk', style: { marginTop: '4px' } }, 'Open source', icon('ext')) : null,
    c.quote ? h('p', { class: 'quote' }, `“${c.quote}”`) : null,
    c.flags.map((k) => h('div', { class: 'flag' }, h('span', null, '▲'), h('span', null, FLAGS[k] ?? k))),
    d?.boards?.length ? h('div', { class: 'boards', style: { marginTop: '12px' } }, h('div', { class: 'lbl sm', style: { marginBottom: '4px' } }, 'Read nightly from'),
      d.boards.map((b) => h('div', null, h('span', null, `${PLATFORM[b.platform] ?? b.platform} · `, h('span', { class: 'm' }, b.token)), h('span', { class: 'm mut' }, b.status === 'ok' ? `${b.jobCount} jobs` : b.status)))) : null,
    h('label', { class: 'lbl sm', for: 'pnote', style: { display: 'block', marginTop: '14px' } }, 'Private note'),
    h('textarea', { class: 'note', id: 'pnote', rows: '2', placeholder: 'Who you know there, when to check back', value: mine.notes[c.id] ?? '', oninput: (e) => { if (e.target.value) mine.notes[c.id] = e.target.value; else delete mine.notes[c.id]; save(); } }));
  const news = d?.news?.length ? sec('News and releases', h('span', { class: 'tag real' }, 'Feeds'),
    h('ul', { class: 'news' }, d.news.slice(0, 4).map((n) => h('li', null, safeUrl(n.url) ? h('a', { href: n.url, target: '_blank', rel: 'noopener noreferrer' }, n.title) : n.title, h('span', { class: 'm mut' }, fmtDay(n.day)))))) : null;

  put(profEl, pbar, head, kpi, h('div', { class: 'pcols' }, eligSec, prof, heat, activity, depts), rolesSec, evidence, news);
  if (!d) loadDetail(c.id);
}
function roleRow(j, c) {
  const ap = !!mine.applied[j.id];
  const e = eligOf(j);
  return h('div', { class: 'role' },
    safeUrl(j.url) ? h('a', { class: 'rt', href: j.url, target: '_blank', rel: 'noopener noreferrer' }, j.title, icon('ext')) : h('span', { class: 'rt' }, j.title),
    h('div', { class: 'rm' }, h('span', null, j.location || 'Location not given'),
      j.posted ? h('span', { class: 'm' }, '· ' + (j.postedApprox ? '~' : '') + fmtDay(j.posted)) : j.url ? h('span', { class: 'm' }, '· undated') : null,
      j.state && j.state !== 'open' ? h('span', { class: 'st ' + j.state }, j.state === 'closed' ? 'closed ' + fmtDay(j.closedOn) : j.state) : null),
    h('div', { class: 'rb' }, eligBadges(e, true),
      j.state === 'closed' ? null : h('span', { class: 'ra' }, h('button', { class: 'ab sm', type: 'button', title: 'Check your résumé against this posting in Éleve' }, 'Éleve'),
        h('button', { class: 'ab sm', type: 'button', 'aria-pressed': String(ap), 'aria-label': ap ? 'Applied' : 'Mark applied', onclick: () => { if (ap) delete mine.applied[j.id]; else mine.applied[j.id] = true; save(); renderProfile(); } }, icon('check'), ap ? 'Applied' : null))));
}
function closeCompany() {
  if (history.state?.fromApp) history.back();
  else location.hash = S.tab;
}
profEl.addEventListener('scroll', () => profEl.querySelector('.pbar')?.classList.toggle('scrolled', profEl.scrollTop > 60), { passive: true });

// ---------- sheets ----------
const scrim = h('div', { class: 'scrim', onclick: () => closeSheet() });
const sheet = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true' });
function openSheet(title, ...kids) {
  put(sheet, h('div', { class: 'shd' }, h('h2', { class: 'lbl' }, title), h('button', { class: 'ib', type: 'button', 'aria-label': 'Close', onclick: () => closeSheet() }, icon('close'))), ...kids);
  sheet.setAttribute('aria-label', title);
  scrim.classList.add('open'); sheet.classList.add('open'); sheet.scrollTop = 0;
}
function closeSheet() { scrim.classList.remove('open'); sheet.classList.remove('open'); }
function openSettings() {
  const tgl = (on, label, fn) => h('button', { class: 'tgl', type: 'button', role: 'switch', 'aria-checked': String(on), onclick: fn }, h('span', null, label), h('span', { class: 'sw2' }));
  const catCount = {}; posts.forEach((p) => (p._cats ??= categoriesOf(p.title)).forEach((i) => { catCount[i] = (catCount[i] || 0) + 1; }));
  const top = CATEGORIES.map((c, i) => ({ ...c, n: catCount[i] ?? 0 })).filter((c) => c.n).sort((a, b) => b.n - a.n).slice(0, 18);
  openSheet('Profile and settings',
    h('div', { class: 'fld' }, h('label', { class: 'lbl sm', for: 'livesIn' }, 'You work from'),
      h('input', { type: 'text', id: 'livesIn', value: profile.livesIn, onchange: (e) => { profile.livesIn = e.target.value.trim(); save(); update(); } })),
    tgl(profile.usAuthorized, 'US work rights (count US-only remote roles as uncertain)', () => { profile.usAuthorized = !profile.usAuthorized; save(); openSettings(); update(); }),
    h('div', { class: 'fld', style: { marginTop: '14px' } }, h('span', { class: 'lbl sm' }, 'Role types you want · none = every kind'),
      h('div', { class: 'frow', style: { marginTop: 0 } }, top.map((c) => h('button', { class: 'chip sm', type: 'button', 'aria-pressed': String(profile.categories.includes(c.key)),
        onclick: () => { profile.categories = profile.categories.includes(c.key) ? profile.categories.filter((k) => k !== c.key) : [...profile.categories, c.key]; save(); openSettings(); update(); } }, c.label, h('span', { class: 'm' }, num(c.n)))))),
    h('div', { class: 'fld' }, h('label', { class: 'lbl sm', for: 'stack' }, 'Your stack'),
      h('input', { type: 'text', id: 'stack', value: profile.stack.join(', '), onchange: (e) => { profile.stack = e.target.value.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean); save(); C = P.companies.map(derive); byId = new Map(C.map((c) => [c.id, c])); memo.key = ''; update(); } })),
    h('div', { class: 'fld' }, h('span', { class: 'lbl sm' }, 'Claude'),
      h('p', { class: 'src mut', style: { margin: 0 } }, 'With your API key, Claude checks where each role can be done from and scores it against your profile. The key stays in this browser.'),
      h('button', { class: 'more', type: 'button', disabled: true }, 'Add API key (in the app)')),
    tgl(UI.sampleAI, 'Mockup only: preview sample fit scores', () => { UI.sampleAI = !UI.sampleAI; save(); openSettings(); update(); }),
    h('p', { class: 'hint' }, 'Sample profile for this mockup: Software Engineering roles, works from the Philippines, US work rights. Saved in this browser.'));
}
async function openPosting(p) {
  const c = byId.get(p.cos[0]);
  await loadDetail(p.cos[0]);
  const j = details.get(p.cos[0])?.open.find((x) => x.id === p.id);
  const e = eligOf(p);
  openSheet('Posting',
    h('div', { class: 'job', style: { padding: 0, border: 0 } },
      h('span', { class: 'co' }, c ? glyph(c) : null, coName(p)),
      h('h3', { class: 'jt', style: { margin: '4px 0 0' } }, p.title),
      h('div', { class: 'meta' }, h('span', null, p.location || 'Location not given'), j?.posted ? h('span', { class: 'dot m' }, 'posted ' + fmtDay(j.posted)) : null, h('span', { class: 'dot m' }, 'seen ' + fmtDay(p.firstSeen))),
      eligBadges(e)),
    h('p', { class: 'src', style: { marginTop: '14px' } }, e.l.src === 'text'
      ? 'Where this role can be done from has not been checked. The badges come from the location line only; the full posting often narrows it (time zones, payroll countries). Claude reads the full text when you run it.'
      : 'Checked by Claude from the full posting.'),
    h('div', { class: 'acts', style: { marginTop: '14px', flexWrap: 'wrap' } },
      j && safeUrl(j.url) ? h('a', { class: 'ab', href: j.url, target: '_blank', rel: 'noopener noreferrer' }, 'Apply on job board', icon('ext')) : null,
      h('button', { class: 'ab', type: 'button' }, 'Open in Éleve'),
      h('button', { class: 'ab', type: 'button', onclick: () => { closeSheet(); openCompany(p.cos[0]); } }, 'Company profile')));
}

// ---------- shell + routing ----------
const TABS = [['pulse', 'Pulse'], ['matrix', 'Matrix'], ['matches', 'Matches'], ['watchlist', 'Watchlist']];
const tabName = () => TABS.find(([k]) => k === S.tab)[1];
const shell = h('div', { class: 'shell' });
const tabbar = h('nav', { class: 'tabbar', 'aria-label': 'Sections' });
const scrollY = {};
let cur = null;
function drawTabs() {
  tabbar.replaceChildren(...TABS.map(([k, t]) => h('button', { type: 'button', 'aria-current': S.tab === k ? 'page' : null, onclick: () => go(k) },
    icon(k === 'pulse' ? 'pulse' : k === 'matrix' ? 'matrix' : k === 'matches' ? 'matches' : 'star', false), t,
    k === 'watchlist' && Object.keys(mine.watch).length ? h('span', { class: 'badge' }, Object.keys(mine.watch).length) : null)));
}
function go(tab) {
  if (location.hash.slice(1) !== tab) location.hash = tab; else route();
}
/** Re-renders the open tab in place, keeping focus and scroll (search typing, toggles). */
function update() {
  const act = document.activeElement, isSearch = act?.type === 'search', sel = isSearch ? [act.selectionStart, act.selectionEnd] : null;
  const y = window.scrollY;
  const keepChips = [...shell.querySelectorAll('.chips')].map((x) => x.scrollLeft);
  render(false);
  window.scrollTo(0, y);
  shell.querySelectorAll('.chips').forEach((x, i) => { x.scrollLeft = keepChips[i] ?? 0; });
  if (isSearch) { const n = shell.querySelector('input[type=search]'); n?.focus({ preventScroll: true }); n?.setSelectionRange(...sel); }
  if (profId) renderProfile();
}
function render(animate = true) {
  cur?.cleanup?.();
  cur = { pulse: pulseView, matrix: matrixView, matches: matchesView, watchlist: watchView }[S.tab]();
  if (!animate) cur.style.animation = 'none';
  shell.replaceChildren(cur);
  drawTabs();
}
function route() {
  const hash = decodeURIComponent(location.hash.slice(1));
  if (hash.startsWith('co-') && byId.has(hash.slice(3))) {
    const id = hash.slice(3);
    if (!cur) render(false);
    if (profId !== id) { profId = id; Object.assign(PS, { remoteOnly: true, roleCat: 'all', lim: 25, showClosed: false }); renderProfile(); profEl.scrollTop = 0; }
    profEl.classList.add('open'); document.documentElement.style.overflow = 'hidden';
    return;
  }
  profEl.classList.remove('open'); document.documentElement.style.overflow = ''; profId = null;
  const tab = TABS.some(([k]) => k === hash) ? hash : 'pulse';
  if (tab !== S.tab || !cur) {
    scrollY[S.tab] = window.scrollY;
    S.tab = tab;
    render();
    window.scrollTo(0, scrollY[tab] ?? 0);
  }
}
window.addEventListener('hashchange', (e) => {
  // Remember that the profile was opened from inside the app, so Back can pop it.
  if (location.hash.startsWith('#co-') && !history.state?.fromApp) history.replaceState({ fromApp: true }, '');
  route();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (sheet.classList.contains('open')) closeSheet(); else if (profId) closeCompany(); } });

async function start() {
  const app = document.getElementById('app');
  try {
    const [p, o, l] = await Promise.all([API.pulse, API.open, API.labels].map((u) => fetch(u).then((r) => { if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`); return r.json(); })));
    P = p;
    C = P.companies.map(derive); byId = new Map(C.map((c) => [c.id, c]));
    const f = Object.fromEntries(o.fields.map((k, i) => [k, i]));
    posts = o.rows.map((r) => ({ id: r[f.id], title: r[f.title], location: r[f.location], workplace: r[f.workplace], firstSeen: r[f.firstSeen], cos: (o.boards[r[f.board]] ?? []).filter((id) => byId.has(id)) })).filter((p) => p.cos.length);
    const lf = Object.fromEntries(l.fields.map((k, i) => [k, i]));
    l.rows.forEach((r) => { const res = r[lf.result]; if (res) labels.set(r[lf.id], { ...res, src: r[lf.source] }); });
  } catch (e) {
    app.replaceChildren(h('div', { class: 'empty' }, 'Could not load hiring data. ', String(e.message || e)));
    return;
  }
  app.replaceChildren(shell, tabbar, profEl, scrim, sheet);
  route();
}
start();
