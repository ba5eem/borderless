// The Claude layer of Pulse (milestone 5): the run bar, the settings dialog, the Matches view
// and the worldwide/fit badges on roles. Everything personal stays in this browser.

import { h, ext, fmtDay, usd, num } from './dom.js';
import * as store from './store.js';
import * as vault from './vault.js';
import { DEFAULT_PROFILE, eligibility, profileHash, passesCodeFilter, upgradeProfile } from './filters.js';
import { loadOpen, plan as makePlan, run as runPlan, labelKey, fitKey, loadServerLabels, uploadLabels as sendLabels } from './run.js';
import { makeClient, testKey, describeError } from './claude.js';
import { CATEGORIES } from './categories.js';
import { jobActions, appliedBefore, freshClass, ageText } from './jobui.js';

const SESSION_KEY = 'borderless.apiKey';

/** A Claude key from a backup file (#124): kept for this tab only, or sealed before it is stored. */
async function restoreKey(key, keyMode) {
  if (keyMode === 'session') { sessionStorage.setItem(SESSION_KEY, key); return {}; }
  sessionStorage.removeItem(SESSION_KEY);
  const sealed = await vault.seal(key).catch(() => undefined);
  return sealed ? { apiKeySealed: sealed } : { apiKey: key }; // no WebCrypto here: as init() keeps it
}

export function createAI({ companyName, selectCompany, onChange, owner = null, tracker, onTracked = () => {} }) {
  const A = {
    settings: { keyMode: 'device' }, apiKey: '', profile: { ...DEFAULT_PROFILE }, profHash: '',
    labels: new Map(), fits: new Map(), pages: new Map(), open: null, byId: new Map(), candidates: [], serverLabels: new Map(),
    lastVisit: null, spend: {}, lastRun: null,
    status: 'idle', plan: null, progress: null, message: '', abort: null,
  };
  const M = { tier: 'good', hideApplied: true, showHidden: false, newOnly: false, lim: 60 };
  let mine = null, saveMine = () => {};
  const bar = h('div', { class: 'runbar', role: 'status', 'aria-live': 'polite' });
  const dialog = h('dialog', { class: 'settings', 'aria-label': 'Claude settings' });
  // Reset everything ran in another tab (#118): drop what this tab holds and start again empty.
  store.onReset(() => { try { sessionStorage.clear(); } catch { /* blocked */ } location.reload(); });

  // ---------- lookups ----------
  const labelOf = (id) => { const p = A.byId.get(id); return p ? A.labels.get(labelKey(p)) : null; };
  const fitOf = (id) => { const p = A.byId.get(id); return p ? A.fits.get(fitKey(p, A.profHash)) : null; };
  const thisMonth = () => A.spend[new Date().toISOString().slice(0, 7)] ?? 0;

  function whereBadge(label, extra = '') {
    if (!label) return null;
    const e = eligibility(label, A.profile);
    const text = label.scope === 'worldwide' ? 'Worldwide'
      : label.scope === 'unclear' ? 'Location not stated'
        : label.scope === 'onsite_or_hybrid' ? 'Office' + (label.regions.length ? ` · ${label.regions.join(', ')}` : '')
          : label.regions.join(', ') || label.scope.replace('_', ' ');
    const tip = [label.evidence ? `“${label.evidence}”` : 'The posting does not say.', label.timezone ? `Hours: ${label.timezone}` : '', label.note ? `Note: ${label.note}` : '',
      label.source === 'owner' ? 'Checked by the owner' : `Checked by ${label.model}, ${label.confidence} confidence${label.server ? ' (saved on the server)' : ''}`].filter(Boolean).join('\n');
    return h('span', { class: `where e-${e} ${extra}`, title: tip }, text.length > 48 ? text.slice(0, 46) + '…' : text);
  }
  const scoreChip = (fit) => (fit ? h('span', { class: `score s${fit.score >= 80 ? 'hi' : fit.score >= 60 ? 'mid' : 'lo'}`, title: fit.summary }, fit.score) : null);

  // ---------- public helpers for app.js ----------
  /** Badges for a role in the company panel. */
  function jobBadges(postingId) {
    const l = labelOf(postingId), f = fitOf(postingId);
    if (!l && !f) return null;
    return h('span', { class: 'badges' }, whereBadge(l), scoreChip(f));
  }
  /** Roles Claude read from a company's careers page, if it has. */
  function pageRoles(company) {
    if (!company.page?.hash) return null;
    return A.pages.get(`${company.id}:${company.page.hash}`) ?? null;
  }

  // ---------- startup ----------
  async function init(m, save) {
    mine = m; saveMine = save;
    const [settings, profile, spend, lastVisit, lastRun] = await Promise.all(['settings', 'profile', 'spend', 'lastVisit', 'lastRun'].map((k) => store.get('kv', k)));
    A.settings = { keyMode: 'device', ...settings };
    if (A.settings.keyMode === 'session') {
      A.apiKey = sessionStorage.getItem(SESSION_KEY) ?? '';
      if (A.settings.apiKey) {
        // Restored from a backup before #124, in plain text: move it into this tab only.
        if (!A.apiKey) { A.apiKey = A.settings.apiKey; sessionStorage.setItem(SESSION_KEY, A.apiKey); }
        A.settings = { ...A.settings, apiKey: undefined };
        await store.put('kv', 'settings', A.settings).catch(() => {});
      }
    } else if (A.settings.apiKey) {
      // A key saved before keys were encrypted, or restored from a backup: seal it now.
      A.apiKey = A.settings.apiKey;
      A.settings = { ...A.settings, apiKey: undefined, apiKeySealed: await vault.seal(A.apiKey).catch(() => undefined) };
      if (A.settings.apiKeySealed) await store.put('kv', 'settings', A.settings);
      else A.settings.apiKey = A.apiKey; // no WebCrypto here: keep it as it was
    } else A.apiKey = await vault.unseal(A.settings.apiKeySealed);
    A.profile = upgradeProfile(profile);
    A.spend = spend ?? {};
    A.lastRun = lastRun ?? null;
    A.lastVisit = lastVisit ?? null;
    await store.put('kv', 'lastVisit', new Date().toISOString().slice(0, 10));
    A.profHash = await profileHash(A.profile);
    [A.labels, A.fits, A.pages] = await Promise.all([store.all('labels'), store.all('fits'), store.all('pages')]);
    renderBar();
    await refresh({ auto: true });
  }

  /** Loads open roles, works out what is new, and runs it if it is small. */
  async function refresh({ auto = false } = {}) {
    if (A.status === 'running') return;
    A.status = 'planning'; A.message = ''; renderBar();
    try {
      A.open = await loadOpen();
      A.byId = new Map(A.open.map((p) => [p.id, p]));
      await mergeServerLabels();
      A.candidates = A.open.filter((p) => passesCodeFilter(p, A.profile));
      A.ready = true;
      A.plan = await makePlan({ open: A.open, profile: A.profile, profHash: A.profHash, labels: A.labels, fits: A.fits, pages: A.pages });
    } catch (err) {
      A.status = 'error'; A.message = `Could not load roles: ${err.message}`; renderBar(); onChange(); return;
    }
    const work = A.plan.needLabel.length + A.plan.needFit.length + A.plan.needPage.length;
    A.status = !A.apiKey ? 'nokey' : work === 0 ? 'idle' : A.plan.needsConfirm ? 'confirm' : 'ready';
    renderBar(); onChange();
    if (owner?.signedIn) uploadLabels().catch((err) => console.warn('Saving labels to the server:', err.message));
    if (auto && A.status === 'ready') start();
  }

  /**
   * Worldwide checks saved on the server are used instead of paying for them again. The owner's
   * corrections replace this browser's own check; Claude checks only fill gaps. Kept in memory.
   */
  async function mergeServerLabels() {
    let fresh;
    try { fresh = await loadServerLabels(); } catch { return; }
    // Put back this browser's own check where a server label (say, a removed correction) was shown.
    const shown = [...A.labels].filter(([, l]) => l.server).map(([k]) => k);
    if (shown.length) {
      const local = await store.all('labels');
      for (const k of shown) { if (local.has(k)) A.labels.set(k, local.get(k)); else A.labels.delete(k); }
    }
    A.serverLabels = fresh;
    for (const [k, l] of A.serverLabels) {
      if (l.source === 'owner' || !A.labels.has(k)) A.labels.set(k, l);
    }
  }

  /** Owner only: saves this browser's Claude checks of open roles that the server lacks. */
  async function uploadLabels() {
    if (!owner?.signedIn || !A.open) return { received: 0, saved: 0 };
    const local = await store.all('labels');
    const r = await sendLabels(local, A.open, A.serverLabels);
    if (r.received) await mergeServerLabels();
    return r;
  }

  async function start() {
    if (A.status === 'running' || !A.apiKey || !A.plan) return;
    let client;
    try {
      client = await makeClient(A.apiKey);
    } catch (err) {
      A.status = 'error'; A.message = `Could not load Claude SDK: ${err?.message ?? err}`; renderBar(); return;
    }
    A.abort = new AbortController();
    A.status = 'running'; A.progress = { stage: 'labels', done: 0, total: A.plan.needLabel.length, usd: 0 }; renderBar();
    let lastPaint = 0;
    const final = await runPlan(A.plan, {
      client, profile: A.profile, profHash: A.profHash, labels: A.labels, fits: A.fits, pages: A.pages,
      companyName, signal: A.abort.signal,
      onProgress: (s) => {
        A.progress = s; renderBar();
        // Repaint matches and badges now and then, not on every batch.
        if (Date.now() - lastPaint > 1500) { lastPaint = Date.now(); onChange(); }
      },
    });
    A.spend = (await store.get('kv', 'spend')) ?? A.spend;
    A.lastRun = await store.get('kv', 'lastRun');
    A.status = final.stopped ? 'stopped' : 'done';
    A.message = final.stopped ?? '';
    A.abort = null;
    A.plan = await makePlan({ open: A.open, profile: A.profile, profHash: A.profHash, labels: A.labels, fits: A.fits, pages: A.pages }).catch(() => null);
    renderBar(); onChange();
    if (owner?.signedIn) uploadLabels().catch((err) => console.warn('Saving labels to the server:', err.message));
  }

  // ---------- run bar ----------
  const beat = () => h('span', { class: 'beat', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i'), h('i'));
  const btn = (label, onclick, cls = '') => h('button', { class: 'sg sm ' + cls, onclick }, label);
  function summary() {
    const scored = A.candidates.filter((p) => A.fits.has(fitKey(p, A.profHash)));
    const good = scored.filter((p) => A.fits.get(fitKey(p, A.profHash)).score >= 80 && eligibility(A.labels.get(labelKey(p)), A.profile) !== 'no');
    return `${num(scored.length)} scored · ${num(good.length)} worth applying`;
  }
  function renderBar() {
    const s = A.status, p = A.plan, pr = A.progress;
    const stageText = { labels: 'Checking where roles can be done from', fits: 'Scoring fit against your profile', pages: 'Reading changed careers pages', done: 'Finishing' };
    let body;
    if (s === 'planning') body = [beat(), h('span', null, 'Looking for roles that are new since your last visit…')];
    else if (s === 'nokey') body = [h('span', { class: 'spark' }, '✦'), h('span', null, `${p ? num(p.candidates.length) + ' roles match your title filters. ' : ''}Add your Claude API key to check which are truly worldwide and score them against your profile.`), btn('Add key', () => openSettings('key'), 'on')];
    else if (s === 'confirm' || s === 'ready') {
      body = [h('span', { class: 'spark' }, '✦'), h('span', null,
        `${num(p.needLabel.length)} new roles to check, about ${num(p.fitGuess)} to score`, p.needPage.length ? `, ${num(p.needPage.length)} careers pages to read` : '',
        ' · about ', h('strong', null, usd(p.est.total)), h('span', { class: 'mut' }, ` (Haiku ${usd(p.est.labels + p.est.pages)}, Sonnet ${usd(p.est.fits)})`)),
      btn('Run', start, 'on'), btn('Not now', () => { A.status = 'idle'; renderBar(); })];
    } else if (s === 'running') {
      const pct = pr.total ? Math.round(pr.done / pr.total * 100) : 0;
      body = [beat(), h('span', null, `${stageText[pr.stage] ?? ''} · `, h('span', { class: 'm' }, `${num(pr.done)} / ${num(pr.total)}`), h('span', { class: 'mut m' }, ` · ${usd(pr.usd)}`)),
        h('span', { class: 'prog' }, h('span', { style: { width: pct + '%' } })), btn('Stop', () => A.abort?.abort())];
    } else if (s === 'error') body = [h('span', { class: 'err' }, A.message), btn('Retry', () => refresh())];
    else {
      const lr = A.lastRun;
      const pending = p ? p.needLabel.length + p.needFit.length + p.needPage.length : 0;
      body = [h('span', { class: 'spark' }, '✦'),
        h('span', null, A.status === 'stopped' ? h('span', { class: 'err' }, A.message + ' ') : null, pending ? `${num(pending)} roles waiting · ` : 'Up to date · ', summary(),
          lr ? h('span', { class: 'mut' }, ` · last run ${usd(lr.usd)}`) : null, h('span', { class: 'mut' }, ` · ${usd(thisMonth())} this month`)),
        lr?.skipped ? h('span', { class: 'mut', title: 'Declined by Claude or no usable answer; they are tried again next run' }, `${lr.skipped} skipped`) : null,
        pending ? btn('Run', () => refresh().then(() => A.status === 'ready' && start()), 'on') : null];
    }
    bar.replaceChildren(h('div', { class: 'rb' }, ...body.flat().filter(Boolean)), btn('✦ Settings', () => openSettings()));
  }

  // ---------- settings dialog ----------
  function openSettings(focus) {
    renderSettings();
    if (!dialog.open) dialog.showModal();
    if (focus === 'key') dialog.querySelector('#k-key')?.focus();
  }
  function renderSettings(note = '', draftProfile = null) {
    const pf = draftProfile ?? A.profile;
    const list = (v) => v.join(', ');
    const parse = (v) => v.split(',').map((x) => x.trim()).filter(Boolean);
    const field = (id, label, input, hint) => h('label', { class: 'fld', for: id }, h('span', { class: 'lbl' }, label), input, hint ? h('span', { class: 'mut hint' }, hint) : null);
    const keyStatus = h('span', { class: 'mut' }, A.apiKey ? `Saved ${A.settings.keyMode === 'session' ? 'for this tab' : A.settings.apiKeySealed ? 'on this device, encrypted' : 'on this device'}: ${A.apiKey.slice(0, 10)}…${A.apiKey.slice(-4)}` : 'No key saved.');
    const keyInput = h('input', { id: 'k-key', type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: 'sk-ant-…', class: 'inp' });
    const mode = h('select', { class: 'se', id: 'k-mode' }, h('option', { value: 'device', selected: A.settings.keyMode !== 'session' }, 'Remember on this device'), h('option', { value: 'session', selected: A.settings.keyMode === 'session' }, 'This tab only'));
    const f = {
      about: h('textarea', { id: 'p-about', rows: '7', class: 'inp', placeholder: 'Paste your résumé summary: years of experience, the stack you are strongest in, the kind of role you want, anything that rules a job out.', value: pf.about }),
      stack: h('input', { id: 'p-stack', class: 'inp', value: list(pf.stack) }),
      livesIn: h('input', { id: 'p-lives', class: 'inp', value: pf.livesIn, placeholder: 'e.g. Philippines' }),
      regions: h('input', { id: 'p-regions', class: 'inp', value: list(pf.regions) }),
      usAuthorized: h('input', { id: 'p-us', type: 'checkbox', checked: pf.usAuthorized }),
      scoreUnclear: h('input', { id: 'p-unclear', type: 'checkbox', checked: pf.scoreUnclear }),
      include: h('input', { id: 'p-inc', class: 'inp', value: list(pf.include) }),
      exclude: h('input', { id: 'p-exc', class: 'inp', value: list(pf.exclude) }),
      categories: h('div', { class: 'catpick', id: 'p-cats', role: 'group', 'aria-label': 'Role types you want' },
        CATEGORIES.map((c) => h('label', { class: 'chk' }, h('input', { type: 'checkbox', value: c.key, checked: (pf.categories ?? []).includes(c.key) }), ' ', c.label))),
    };
    const readDraft = () => ({ about: f.about.value, stack: parse(f.stack.value.toLowerCase()), livesIn: f.livesIn.value.trim(), regions: parse(f.regions.value.toLowerCase()), usAuthorized: f.usAuthorized.checked, scoreUnclear: f.scoreUnclear.checked, include: parse(f.include.value.toLowerCase()), exclude: parse(f.exclude.value.toLowerCase()), categories: [...f.categories.querySelectorAll('input:checked')].map((i) => i.value) });
    const saveKey = async () => {
      const draft = readDraft();
      const k = keyInput.value.trim() || A.apiKey;
      if (!k) return renderSettings('Paste a key first.', draft);
      A.settings = { ...A.settings, keyMode: mode.value };
      if (mode.value === 'session') { sessionStorage.setItem(SESSION_KEY, k); A.settings = { ...A.settings, apiKey: undefined, apiKeySealed: undefined }; }
      else { sessionStorage.removeItem(SESSION_KEY); A.settings = { ...A.settings, apiKey: undefined, apiKeySealed: await vault.seal(k) }; }
      await store.put('kv', 'settings', A.settings);
      A.apiKey = k;
      renderSettings('Saved. Checking it…', draft);
      try { await testKey(await makeClient(k)); renderSettings('Key works.', draft); } catch (err) { renderSettings((await describeError(err)).text, draft); }
      refresh({ auto: false });
    };
    const removeKey = async () => {
      const draft = readDraft();
      sessionStorage.removeItem(SESSION_KEY);
      A.settings = { ...A.settings, apiKey: undefined, apiKeySealed: undefined };
      await store.put('kv', 'settings', A.settings);
      A.apiKey = ''; renderSettings('Key removed from this browser.', draft); refresh();
    };
    const saveProfile = async () => {
      A.profile = readDraft();
      await store.put('kv', 'profile', A.profile);
      A.profHash = await profileHash(A.profile);
      mine.stack = A.profile.stack; saveMine();
      renderSettings('Profile saved. Scores made for an earlier version of it are kept but not shown.');
      refresh({ auto: false });
    };
    const includeKey = h('input', { type: 'checkbox', id: 'd-key' });
    const resetAll = async () => {
      if (!confirm('Delete everything Borderless keeps in this browser?\n\nWatchlist, applications, stats, notes, profile, layout, your Claude key and all Claude results will be gone. This cannot be undone.')) return;
      if (prompt('Type RESET to confirm.') !== 'RESET') return;
      await store.clearAll();
      location.reload();
    };
    const exportData = async () => {
      if (includeKey.checked && A.apiKey && !confirm('The backup file will hold your Claude API key in plain text. Anyone who gets the file can spend on your Anthropic account. Keep it private, or export without the key.\n\nExport with the key?')) return;
      const data = await store.exportAll({ apiKey: includeKey.checked ? A.apiKey : '' });
      data.kv.mine = { ...mine };
      const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' })), download: `borderless-backup-${new Date().toISOString().slice(0, 10)}.json` });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    const file = h('input', { type: 'file', accept: 'application/json,.json', class: 'vh', id: 'd-file', onchange: async (e) => {
      const fl = e.target.files[0]; e.target.value = ''; if (!fl) return;
      try {
        const n = await store.importAll(JSON.parse(await fl.text()), { restoreKey });
        renderSettings(`Restored ${num(n)} entries. Reloading…`);
        setTimeout(() => location.reload(), 800);
      } catch (err) { renderSettings(`Could not import: ${err.message}`, readDraft()); }
    } });
    const clearResults = async () => {
      if (!confirm('Delete every worldwide check, fit score and careers-page reading saved in this browser? They cost money to redo.')) return;
      for (const s of ['labels', 'fits', 'pages']) { for (const k of (await store.all(s)).keys()) await store.del(s, k); }
      A.labels.clear(); A.fits.clear(); A.pages.clear();
      renderSettings('Cleared.', readDraft()); refresh({ auto: false });
    };
    const months = Object.entries(A.spend).sort().reverse().slice(0, 6);

    dialog.replaceChildren(h('form', { method: 'dialog', class: 'sform', onsubmit: (e) => e.preventDefault() },
      h('div', { class: 'shead' }, h('h2', { class: 'h' }, '✦ Claude settings'), h('button', { class: 'jb', type: 'button', onclick: () => dialog.close() }, 'Close')),
      note ? h('p', { class: 'snote' }, note) : null,
      h('section', null,
        h('h3', { class: 'h' }, 'API key'),
        h('p', { class: 'mut hint' }, 'Your own key from console.anthropic.com. It stays in this browser and is sent only to api.anthropic.com; the page is not allowed to connect anywhere else.'),
        h('div', { class: 'row' }, keyInput, mode), h('div', { class: 'row' }, h('button', { class: 'sg on', type: 'button', onclick: saveKey }, 'Save and test'), A.apiKey ? h('button', { class: 'sg', type: 'button', onclick: removeKey }, 'Remove') : null, keyStatus)),
      h('section', null,
        h('h3', { class: 'h' }, 'Your profile'),
        h('p', { class: 'mut hint' }, 'Sent to Claude Sonnet with roles to score. Kept in this browser only.'),
        field('p-about', 'About you', f.about),
        field('p-stack', 'Your skills and tools', f.stack, 'Comma separated, e.g. zendesk, salesforce, react. Also used for the “Your stack” column.'),
        h('div', { class: 'fld' }, h('span', { class: 'lbl' }, 'Role types you want'), f.categories, h('span', { class: 'mut hint' }, 'Leave all unticked for every kind of role. Read from job titles, no AI.')),
        h('div', { class: 'two' }, field('p-lives', 'Country you work from', f.livesIn), field('p-regions', 'More regions you can be hired in', f.regions, 'A role limited to one of these counts as open to you. Your country’s own regions are added for you (Germany: Europe and EMEA). With no country set, no role is hidden for its place.')),
        h('label', { class: 'chk' }, f.usAuthorized, ' I can work for US employers (citizen or green card, living abroad): treat US-only remote roles as “maybe”'),
        h('label', { class: 'chk' }, f.scoreUnclear, ' Also score roles whose posting does not say where you can work from'),
        h('h3', { class: 'h', style: { marginTop: '12px' } }, 'Free title filters'),
        h('p', { class: 'mut hint' }, 'Run in the browser before anything goes to Claude. Office and hybrid roles are always left out.'),
        field('p-inc', 'Title must contain one of', f.include, 'Optional. Leave empty to rely on the role types above.'),
        field('p-exc', 'Title must not contain', f.exclude),
        h('button', { class: 'sg on', type: 'button', onclick: saveProfile }, 'Save profile')),
      h('section', null,
        h('h3', { class: 'h' }, 'Spend'),
        h('p', { class: 'mut hint' }, 'Worked out from token counts the API returns, at list prices. Your Anthropic Console has the exact bill.'),
        months.length ? h('div', { class: 'spend m' }, months.map(([m, v]) => h('div', null, h('span', null, m), h('span', null, usd(v))))) : h('p', { class: 'mut' }, 'Nothing spent yet.')),
      h('section', null,
        h('h3', { class: 'h' }, 'Your data'),
        h('p', { class: 'mut hint' }, 'Watchlist, applied marks, notes, hidden roles, profile and every Claude result. Back it up so clearing the browser loses nothing.'),
        h('div', { class: 'row' }, h('button', { class: 'sg', type: 'button', onclick: exportData }, 'Export backup'), h('label', { class: 'chk', for: 'd-key' }, includeKey, ' include API key'),
          h('label', { class: 'sg', for: 'd-file', role: 'button', tabindex: '0', onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } } }, 'Import backup'), file),
        h('button', { class: 'sg', type: 'button', onclick: clearResults }, 'Clear Claude results')),
      h('section', { class: 'danger' },
        h('h3', { class: 'h' }, 'Reset everything'),
        h('p', { class: 'mut hint' }, 'Deletes everything Borderless keeps in this browser: watchlist, applications, stats, notes, profile, layout, saved views, your Claude key and every Claude result. Export a backup first if you might want it back.'),
        h('button', { class: 'sg reset-btn', type: 'button', onclick: resetAll }, 'Reset everything…'))));
  }

  // ---------- Matches view ----------
  function matchesView() {
    if (!A.open) return [h('p', { class: 'empty' }, 'Loading roles…')];
    const seenSince = A.lastVisit;
    const rows = [];
    let hiddenN = 0;
    for (const p of A.candidates) {
      const fit = A.fits.get(fitKey(p, A.profHash));
      if (!fit) continue;
      const label = A.labels.get(labelKey(p));
      const e = eligibility(label, A.profile);
      if (e === 'no') continue;
      if (M.tier === 'good' && fit.score < 80) continue;
      if (M.tier === 'ok' && fit.score < 60) continue;
      if (M.hideApplied && mine.applied[p.id]) continue;
      if (!M.showHidden && (mine.hidden[p.id] || tracker.isHidden({ id: p.id }))) { hiddenN++; continue; }
      if (M.newOnly && seenSince && p.firstSeen < seenSince) continue;
      rows.push({ p, fit, label, e });
    }
    rows.sort((a, b) => b.fit.score - a.fit.score || b.p.firstSeen.localeCompare(a.p.firstSeen));
    const checked = A.candidates.filter((p) => A.labels.has(labelKey(p))).length;
    const seg = (key, opts) => h('span', { class: 'segs' }, opts.map(([v, t]) => h('button', { class: 'sg sm' + (M[key] === v ? ' on' : ''), 'aria-pressed': String(M[key] === v), onclick: () => { M[key] = v; M.lim = 60; onChange(); } }, t)));
    const tog = (key, t) => h('button', { class: 'sg sm' + (M[key] ? ' on' : ''), 'aria-pressed': String(M[key]), onclick: () => { M[key] = !M[key]; M.lim = 60; onChange(); } }, t);

    const item = ({ p, fit, label, e }) => {
      const ap = !!mine.applied[p.id], hid = !!mine.hidden[p.id];
      const isNew = seenSince && p.firstSeen >= seenSince;
      const fr = freshClass({ firstSeen: p.firstSeen });
      const job = { id: p.id, title: p.title, company: p.companies[0], companyName: p.companies.map(companyName).join(' / '), url: p.url ?? null, cats: p.cats ?? [] };
      return h('div', { class: `match ${fr.cls}` + (ap ? ' ap' : '') + (hid ? ' hid' : '') },
        h('span', { class: `score big s${fit.score >= 80 ? 'hi' : fit.score >= 60 ? 'mid' : 'lo'}`, title: `${fit.verdict} · scored by ${fit.model}` }, fit.score),
        h('div', { class: 'mb' },
          h('div', { class: 'mt', title: fr.tip }, h('a', { href: `/api/postings/${p.id}`, class: 'jl fresh-t', onclick: (ev) => { ev.preventDefault(); tracker.open(job, 'read'); openPosting(p.id); } }, p.title),
            ' ', h('button', { class: 'co', onclick: () => selectCompany(p.companies[0]) }, p.companies.map(companyName).join(' / ')),
            isNew ? h('span', { class: 'st new' }, 'new') : null),
          h('div', { class: 'meta mut' }, whereBadge(label), ' ', p.location ?? '', h('span', { class: 'm', title: fr.tip }, ` · seen ${fmtDay(p.firstSeen)} · ${ageText(fr.age)}`), ' ', appliedBefore(tracker, p.companies[0], { exceptKey: String(p.id) })),
          h('div', { class: 'sum' }, fit.summary),
          h('div', { class: 'pc' },
            fit.strengths.map((s) => h('span', { class: 'pro' }, '+ ', s)),
            fit.gaps.map((s) => h('span', { class: 'con' }, '− ', s)))),
        h('div', { class: 'ma' },
          jobActions(job, { tracker, openPosting, onChange: () => { onTracked(); onChange(); } }),
          h('button', { class: 'jb', 'aria-pressed': String(hid), title: hid ? 'Show again' : 'Hide this role', onclick: () => { if (hid) delete mine.hidden[p.id]; else mine.hidden[p.id] = true; saveMine(); onChange(); } }, hid ? 'Unhide' : 'Hide')));
    };

    // Roles Claude read from careers pages: no fit score (no description), shown if open to you.
    const pageItems = [];
    for (const [key, v] of A.pages) {
      const [company, hash] = key.split(':');
      if (A.currentPageHash?.(company) !== hash) continue;
      for (const r of v.roles) {
        const e = eligibility(r, A.profile);
        if (e === 'no') continue;
        pageItems.push(h('div', { class: 'match page' },
          h('span', { class: 'score big sna', title: 'Not scored: careers pages give no description' }, '–'),
          h('div', { class: 'mb' }, h('div', { class: 'mt' }, ext(v.url, r.title) ?? r.title, ' ', h('button', { class: 'co', onclick: () => selectCompany(company) }, companyName(company))),
            h('div', { class: 'meta mut' }, whereBadge({ ...r, timezone: '', confidence: 'read from careers page', model: v.model }), ' ', r.location, r.team ? ` · ${r.team}` : ''))));
      }
    }

    return [
      h('div', { class: 'mhead' },
        h('div', null, h('strong', null, `${num(rows.length)} roles`), h('span', { class: 'mut' }, ` · ${num(A.open.length)} open → ${num(A.candidates.length)} pass your title filters → ${num(checked)} location-checked → ${summary()}`)),
        h('div', { class: 'mctl' }, seg('tier', [['good', '80+'], ['ok', '60+'], ['all', 'All scored']]), tog('newOnly', 'New since last visit'), tog('hideApplied', 'Hide applied'), tog('showHidden', 'Show hidden'))),
      rows.length ? rows.slice(0, M.lim).map(item) : h('p', { class: 'empty' }, A.fits.size ? 'No roles match these filters.' : A.apiKey ? 'Nothing scored yet. Run Claude from the bar above.' : 'Add your Claude API key (✦ Settings) to score roles against your profile.'),
      rows.length > M.lim ? h('button', { class: 'sg more', onclick: () => { M.lim += 60; onChange(); } }, `Show 60 more of ${num(rows.length - M.lim)}`) : null,
      hiddenN ? h('p', { class: 'mut note', style: { margin: '10px 14px' } }, `${num(hiddenN)} role${hiddenN === 1 ? '' : 's'} you hid or reported, hidden. `,
        h('button', { class: 'lk', type: 'button', onclick: () => { M.showHidden = true; M.lim = 60; onChange(); } }, 'Show them')) : null,
      pageItems.length ? [h('h3', { class: 'h', style: { margin: '18px 14px 4px' } }, `From careers pages · ${pageItems.length}`), pageItems] : null,
    ];
  }

  // A posting's full text in a dialog, so you can read it before applying.
  const postingDialog = h('dialog', { class: 'settings posting' });
  let postingReq = 0; // only the latest request may fill the dialog, and not once it is closed (#102)
  async function openPosting(id) {
    const req = ++postingReq;
    const current = () => req === postingReq && postingDialog.open;
    postingDialog.replaceChildren(
      h('div', { class: 'shead' }, h('h2', null, 'Loading…'), h('button', { class: 'jb', type: 'button', onclick: () => postingDialog.close() }, 'Close')),
    );
    if (!postingDialog.open) postingDialog.showModal();
    try {
      const r = await fetch(`/api/postings/${id}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      if (!current()) return;
      const fit = fitOf(id), label = labelOf(id);
      // replaceChildren would print a null as the text "null", so leave them out.
      postingDialog.replaceChildren(...[
        h('div', { class: 'shead' }, h('h2', null, d.title), h('button', { class: 'jb', type: 'button', onclick: () => postingDialog.close() }, 'Close')),
        h('p', { class: 'mut' }, (d.companies ?? []).map(companyName).join(' / '), ' · ', d.location ?? '', ' ', whereBadge(label)),
        fit ? h('p', null, scoreChip(fit), ' ', fit.summary) : null,
        label?.evidence ? h('p', { class: 'mut' }, `“${label.evidence}”`) : null,
        h('p', null, ext(d.url, 'Open the posting to apply ↗')),
        owner?.postingTools(id, label, async () => { await mergeServerLabels(); onChange(); await openPosting(id); }),
        h('div', { class: 'desc' }, d.description || 'No description.')].filter(Boolean));
    } catch (err) {
      if (!current()) return;
      postingDialog.replaceChildren(
        h('div', { class: 'shead' }, h('h2', null, 'Could not load posting'), h('button', { class: 'jb', type: 'button', onclick: () => postingDialog.close() }, 'Close')),
        h('p', { class: 'mut' }, String(err?.message ?? err)),
      );
    }
  }

  /** Saves a change to the profile from elsewhere (the mobile settings sheet) and re-plans. */
  async function updateProfile(patch) {
    A.profile = { ...A.profile, ...patch };
    await store.put('kv', 'profile', A.profile);
    A.profHash = await profileHash(A.profile);
    if (mine && patch.stack) { mine.stack = A.profile.stack; saveMine(); }
    if (A.open && A.status !== 'running') {
      A.candidates = A.open.filter((p) => passesCodeFilter(p, A.profile));
      A.plan = await makePlan({ open: A.open, profile: A.profile, profHash: A.profHash, labels: A.labels, fits: A.fits, pages: A.pages }).catch(() => null);
      const work = A.plan ? A.plan.needLabel.length + A.plan.needFit.length + A.plan.needPage.length : 0;
      A.status = !A.apiKey ? 'nokey' : work === 0 ? 'idle' : A.plan.needsConfirm ? 'confirm' : 'ready';
      renderBar();
    }
    onChange();
  }

  return {
    hasKey: () => !!A.apiKey,
    get apiKey() { return A.apiKey; },
    updateProfile, labelOf, fitOf,
    /** Read-only view of the roles and Claude results, for the mobile layout. */
    get data() {
      return { open: A.ready ? A.open : null, candidates: A.candidates, error: A.status === 'error' ? A.message : '', lastVisit: A.lastVisit, status: A.status, hasKey: !!A.apiKey, summary: A.open ? summary() : '' };
    },
    bar, dialog, postingDialog, init, refresh, matchesView, jobBadges, pageRoles, whereBadge, openSettings, openPosting, uploadLabels,
    setPageHashLookup: (fn) => { A.currentPageHash = fn; },
    get profile() { return A.profile; },
  };
}
