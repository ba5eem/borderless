// HiringCafe search with your Claude key (issue #88). Borderless's own boards are scanned every
// hour on the server; HiringCafe is searched from this browser, with your key, on the same kind
// of schedule while a tab is open (your key never leaves the browser, so the server can't).
// New finds go into the New jobs popup, tagged HiringCafe. Off until you turn it on.

import { h, usd, fmtDay } from './dom.js';
import * as store from './store.js';
import { makeClient, searchHiringCafe, describeError } from './claude.js';
import { jobFacts } from './facts.js';
import { CATEGORIES } from './categories.js';
import { limitFits } from './jobui.js';

const KEY = 'hiringcafe';
const SEEN_KEY = 'hiringcafeSeen';
const SEEN_MAX = 3000;
const LOCK = 'borderless.hcLock';
const LOCK_MS = 10 * 60_000;
const EVERY = { '1h': 3600e3, '6h': 6 * 3600e3, '24h': 24 * 3600e3 };
const DEFAULTS = { on: false, every: '1h', dailyCap: 0.2, searches: [], last: null, lastResult: null, spent: {} };
const CAT_LABEL = Object.fromEntries(CATEGORIES.map((c) => [c.key, c.label]));

/** Searches from your ✦ profile when you have not written your own. */
export function defaultSearches(profile) {
  const cats = (profile?.categories ?? []).slice(0, 3).map((k) => `remote ${CAT_LABEL[k] ?? k}`.toLowerCase());
  if (cats.length) return cats;
  const stack = (profile?.stack ?? []).slice(0, 2);
  return stack.length ? [`remote ${stack.join(' ')} developer`] : ['remote worldwide'];
}

export function createHiringCafe({ getKey, profile, newJobs, onSpend = () => {} }) {
  let H = { ...DEFAULTS }, seen = new Set(), timer = null, running = false, note = '';
  const dialog = h('dialog', { class: 'settings hcafe', 'aria-label': 'HiringCafe search' });
  const button = h('button', { class: 'sg sm', type: 'button', title: 'Search HiringCafe for new remote roles every hour with your Claude key', onclick: () => open() }, '☕ HiringCafe');
  const today = () => new Date().toISOString().slice(0, 10);
  const save = () => store.put('kv', KEY, H).catch(() => {});

  function holdLock() {
    // One tab searches at a time.
    const now = Date.now();
    const cur = Number(localStorage.getItem(LOCK) || 0);
    if (cur && now - cur < LOCK_MS) return false;
    localStorage.setItem(LOCK, String(now));
    return true;
  }
  const releaseLock = () => localStorage.removeItem(LOCK);

  async function run({ manual = false } = {}) {
    if (running) return;
    const key = getKey();
    if (!key) { note = 'Add your Claude API key in ✦ Settings first.'; render(); return; }
    if ((H.spent[today()] ?? 0) >= H.dailyCap && !manual) { note = `Daily limit of ${usd(H.dailyCap)} reached; it starts again tomorrow.`; render(); return; }
    if (!holdLock() && !manual) return;
    running = true; note = 'Searching HiringCafe…'; render(); button.classList.add('busy');
    try {
      const client = await makeClient(key);
      const searches = H.searches.length ? H.searches : defaultSearches(profile());
      const { jobs, usd: spent } = await searchHiringCafe(client, { searches, livesIn: profile()?.livesIn ?? '' });
      H.spent[today()] = (H.spent[today()] ?? 0) + spent;
      onSpend(spent);
      const fresh = jobs.filter((j) => !seen.has(j.url));
      for (const j of jobs) seen.add(j.url);
      const items = fresh.map((j) => ({
        source: 'hiringcafe', id: null, url: j.url, title: j.title, companyName: j.company, companies: [], location: j.location,
        posted: j.posted || null, first_seen: today(), jd: j.description, platform: 'hiringcafe',
        facts: jobFacts({ title: j.title, location: j.location, description: j.description }),
      }));
      const added = newJobs.addExtra(items, { popup: true });
      const limited = items.filter((p) => limitFits(p.facts.limit, profile()) === 'no').length;
      H.last = new Date().toISOString();
      H.lastResult = { found: jobs.length, fresh: fresh.length, added, limited, usd: spent };
      note = `Found ${jobs.length}, ${fresh.length} new to you${limited ? ` (${limited} limited to other countries)` : ''} · ${usd(spent)}.`;
      await Promise.all([save(), store.put('kv', SEEN_KEY, [...seen].slice(-SEEN_MAX))]);
    } catch (err) {
      note = (await describeError(err)).text;
      H.last = new Date().toISOString();
      H.lastResult = { error: note };
      await save();
    } finally {
      running = false; releaseLock(); button.classList.remove('busy'); render();
    }
  }

  function due() {
    if (!H.on || !getKey()) return false;
    return !H.last || Date.now() - Date.parse(H.last) >= EVERY[H.every];
  }
  function schedule() {
    clearInterval(timer);
    // Check once a minute; runs when it's due and the tab is in front.
    timer = setInterval(() => { if (document.visibilityState === 'visible' && due()) run(); }, 60_000);
    if (due()) setTimeout(() => run(), 5000); // catch up on load
  }

  function render() {
    if (!dialog.open) return;
    const searches = H.searches.length ? H.searches : defaultSearches(profile());
    const area = h('textarea', { class: 'inp', rows: '4', 'aria-label': 'Searches, one per line', value: searches.join('\n') });
    const lr = H.lastResult;
    dialog.replaceChildren(...[
      h('div', { class: 'shead' }, h('h2', { class: 'h' }, '☕ HiringCafe search'), h('button', { class: 'jb', type: 'button', onclick: () => dialog.close() }, 'Close')),
      note ? h('p', { class: 'snote' }, note) : null,
      h('section', null,
        h('p', { class: 'mut hint' }, 'Borderless scans its 569 companies every hour. With your Claude key, this also searches HiringCafe (job boards of many more companies) on a schedule while a Borderless tab is open, and puts new remote roles in the New jobs popup, tagged HiringCafe.'),
        h('p', { class: 'mut hint' }, 'How: your browser asks Claude Haiku (api.anthropic.com) to use HiringCafe’s public job-search connector. Anthropic calls HiringCafe; your browser and the Borderless server never do. HiringCafe sees only the searches below. Costs a few tenths of a cent per search, billed to your key.'),
        getKey() ? null : h('p', { class: 'err' }, 'Needs your Claude API key: add it in ✦ Settings.'),
        h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: H.on, onchange: async (e) => { H.on = e.target.checked; await save(); schedule(); render(); } }), ' Search HiringCafe automatically'),
        h('div', { class: 'row' },
          h('label', null, 'Every ', h('select', { class: 'se', onchange: async (e) => { H.every = e.target.value; await save(); schedule(); } }, [['1h', 'hour'], ['6h', '6 hours'], ['24h', 'day']].map(([k, t]) => h('option', { value: k, selected: H.every === k }, t)))),
          h('label', null, ' · stop after ', h('input', { class: 'inp sm', type: 'number', min: '0.01', step: '0.05', value: H.dailyCap, style: { width: '70px' }, onchange: async (e) => { H.dailyCap = Math.max(0.01, +e.target.value || DEFAULTS.dailyCap); await save(); } }), ' USD a day')),
        h('label', { class: 'fld' }, h('span', { class: 'lbl' }, 'Searches, one per line'), area, h('span', { class: 'mut hint' }, 'Empty uses the role types in your ✦ profile.')),
        h('div', { class: 'row' },
          h('button', { class: 'sg', type: 'button', onclick: async () => { H.searches = area.value.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 6); await save(); note = 'Searches saved.'; render(); } }, 'Save searches'),
          h('button', { class: 'sg on', type: 'button', disabled: running || !getKey(), onclick: () => run({ manual: true }) }, running ? 'Searching…' : 'Search now')),
        h('p', { class: 'mut' }, H.last ? `Last search ${fmtDay(H.last.slice(0, 10))} ${H.last.slice(11, 16)} UTC` : 'Not run yet.',
          lr && !lr.error ? ` · ${lr.found} found, ${lr.fresh} new` : '', ` · ${usd(H.spent[today()] ?? 0)} today`))].filter(Boolean));
  }
  function open() { if (!dialog.open) dialog.showModal(); render(); }

  async function init() {
    const [saved, s] = await Promise.all([store.get('kv', KEY).catch(() => null), store.get('kv', SEEN_KEY).catch(() => null)]);
    H = { ...DEFAULTS, ...(saved ?? {}), spent: Object.fromEntries(Object.entries(saved?.spent ?? {}).filter(([d]) => d >= new Date(Date.now() - 30 * 86400e3).toISOString().slice(0, 10))) };
    seen = new Set(Array.isArray(s) ? s : []);
    schedule();
  }

  return { button, dialog, init, run, open };
}
