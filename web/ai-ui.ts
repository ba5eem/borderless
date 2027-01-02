// The Claude layer of Pulse (milestone 5): the run bar, the settings dialog, the Matches view
// and the worldwide/fit badges on roles. Everything personal stays in this browser.

import { h, ext, usd, num } from './dom.ts';
import { confirmAction } from './ask.ts';
import { putChildren } from './keepfocus.ts';
import { hold } from './modes.ts';
import type { Kid } from './dom.ts';
import * as store from './store.ts';
import { createKeeper, edited } from './keeper.ts';
import * as vault from './vault.ts';
import { tab, canSeal } from './browser-safe.ts';
import { redact } from './redact.ts';
import { DEFAULT_PROFILE, eligibility, profileHash, passesCodeFilter, upgradeProfile } from './filters.ts';
import { notOpen } from './links.ts';
import { createMatches } from './matches.ts';
import { loadOpen, shortlistPlan, plan as makePlan, run as runPlan, costText, mayAutoRun, CONFIRM_USD, CONFIRM_JOBS, recordSpend, labelKey, fitKey, loadServerLabels, uploadLabels as sendLabels } from './run.ts';
import { makeClient, testKey, describeError, useProvider } from './claude.ts';
import { PROVIDERS, ANTHROPIC, NO_KEY, aiName, sentTo, isClaude } from './llm/providers.ts';
import { providerPicker } from './llm/settings.ts';
import { onDemand } from './ondemand.ts';
import type { createOwner } from './admin.ts';
import type { ProviderId } from './llm/providers.ts';
import type { ServicePatch } from './llm/settings.ts';
import type { RunPlan } from './run.ts';
import type { Closeness } from './semantic/closeness.ts';
import type { LastRun } from './run.ts';
import type { LlmChoice, LlmService } from './llm/settings.ts';
import type { AiLabel, Company, Day, Fit, Job, Mine, OpenRole, OpenRoles, PageRead, PlacedJob, PostingDetail, Profile, Settings, StatusError } from './types.ts';
import type { Tracker } from './tracker.ts';

declare module './store.ts' {
  interface KvSchema {
    settings: Settings;
    profile: Partial<Profile>;
    lastVisit: Day;
  }
}

/** Where a dialog returns to when it is left. */
export interface BackTo { label: string; go: () => void }
export interface AIContext {
  companyName: (id: string) => string;
  selectCompany: (id: string) => void;
  onChange: () => void;
  owner?: Pick<ReturnType<typeof createOwner>, 'signedIn' | 'postingTools'> | null;
  tracker: Tracker;
  onTracked?: () => void;
  openPrefs?: ((opts?: { back?: BackTo }) => void) | null;
  openWork?: ((job: Job) => void) | null;
  closeness?: Closeness | null;
  /** The companies the filters show, and when Borderless began to look: for Matches. */
  shown?: () => Company[];
  trackingSince?: () => Day | null;
  /** The note that you met this hiring system at another employer before (#330). */
  sharedHiring?: ((company: string, platform?: string | null) => HTMLElement | null) | null;
}
type Status = 'idle' | 'planning' | 'nokey' | 'confirm' | 'ready' | 'running' | 'error' | 'stopped' | 'done';
/** Everything this layer knows: the key, the profile, the open roles and what an AI said about them. */
export interface AIState {
  settings: Settings;
  /** The key of the service in use. */
  apiKey: string;
  claudeKey: string;
  llm: LlmChoice;
  keys: Partial<Record<ProviderId, string>>;
  profile: Profile;
  profHash: string;
  labels: Map<string, AiLabel>;
  fits: Map<string, Fit>;
  pages: Map<string, PageRead>;
  open: OpenRoles | null;
  byId: Map<number, OpenRole>;
  candidates: OpenRole[];
  serverLabels: Map<string, AiLabel>;
  lastVisit: Day | null;
  spend: Record<string, number>;
  lastRun: LastRun | null;
  status: Status;
  plan: RunPlan | null;
  progress: { stage: string; done: number; total: number; usd: number } | null;
  message: string;
  abort: AbortController | null;
  ready?: boolean;
  currentPageHash?: (company: string) => string | null | undefined;
}
export type AI = ReturnType<typeof createAI>;

const SESSION_KEY = 'borderless.apiKey';

/** A Claude key from a backup file (#124): kept for this tab only, or sealed before it is stored. Where it cannot be sealed, for this tab (#355). */
async function restoreKey(key: string, keyMode?: Settings['keyMode']): Promise<Partial<Settings>> {
  const { sealed } = await vault.keepSecret(SESSION_KEY, key, keyMode !== 'session');
  return sealed ? { apiKeySealed: sealed } : { keyMode: 'session' };
}

export function createAI({ companyName, selectCompany, onChange, owner = null, tracker, onTracked = () => {}, openPrefs = null, openWork = null, closeness = null, shown = () => [], trackingSince = () => null, sharedHiring = null }: AIContext) {
  const A: AIState = {
    settings: { keyMode: 'device' }, apiKey: '', claudeKey: '', llm: { provider: ANTHROPIC, services: {} }, keys: {}, profile: { ...DEFAULT_PROFILE }, profHash: '',
    labels: new Map(), fits: new Map(), pages: new Map(), open: null, byId: new Map(), candidates: [], serverLabels: new Map(),
    lastVisit: null, spend: {}, lastRun: null,
    status: 'idle', plan: null, progress: null, message: '', abort: null,
  };
  let mine: Mine | null = null, saveMine = () => {}, restack = () => {};
  /** Goes up when roles, checks or scores may be others than before. */
  let revision = 0;
  const bar = h('div', { class: 'runbar', role: 'status', 'aria-live': 'polite' });
  // With the merging of backups, chats included: loads when it is first opened (#554).
  const dataUI = onDemand(() => import('./data-ui.ts').then((m) => m.createDataUI({ apiKey: () => A.claudeKey, getMine: () => mine, restoreKey })));
  const dialog = h('dialog', { class: 'settings', 'aria-label': 'AI settings' });
  // Erase everything ran in another tab (#118): drop what this tab holds and start again empty.
  // A restore in another tab (#158) keeps this tab's own key; a reset does not.
  store.onReset((why) => { if (why !== 'restored') try { sessionStorage.clear(); } catch { /* blocked */ } location.reload(); });

  // ---------- lookups ----------
  const labelOf = (id: number) => { const p = A.byId.get(id); return p ? A.labels.get(labelKey(p)) : null; };
  /** Employers with an open role that a check, yours or the owner's, found open worldwide (#410). */
  function worldwideAt(): Set<string> {
    const out = new Set<string>();
    for (const [k, l] of A.labels) {
      const p = l.scope === 'worldwide' ? A.byId.get(Number(k.split(':')[0])) : null;
      if (p && labelKey(p) === k) for (const c of p.companies) out.add(c);
    }
    return out;
  }
  const fitOf = (id: number) => { const p = A.byId.get(id); return p ? A.fits.get(fitKey(p, A.profHash)) : null; };
  const thisMonth = () => A.spend[new Date().toISOString().slice(0, 7)] ?? 0;

  function whereBadge(label: AiLabel | null | undefined, job: PlacedJob | null = null) {
    if (!label) return null;
    const e = eligibility(label, A.profile, job);
    const text = label.scope === 'worldwide' ? 'Worldwide'
      : label.scope === 'unclear' ? 'Location not stated'
        : label.scope === 'onsite_or_hybrid' ? 'Office' + (label.regions.length ? ` · ${label.regions.join(', ')}` : '')
          : label.regions.join(', ') || label.scope.replace('_', ' ');
    const tip = [label.evidence ? `“${label.evidence}”` : 'The posting does not say.', label.timezone ? `Hours: ${label.timezone}` : '', label.note ? `Note: ${label.note}` : '', job?.limit && label.source !== 'owner' ? `The posting limits it to ${job.limit.where}` : '',
      label.source === 'owner' ? 'Checked by the owner' : `Checked by ${label.model}, ${label.confidence} confidence${label.server ? ' (saved on the server)' : ''}`].filter(Boolean).join('\n');
    return h('span', { class: `where e-${e}`, title: tip }, text.length > 48 ? text.slice(0, 46) + '…' : text);
  }
  const scoreChip = (fit: Fit | null | undefined) => (fit ? h('span', { class: `score s${fit.score >= 80 ? 'hi' : fit.score >= 60 ? 'mid' : 'lo'}`, title: fit.summary }, fit.score) : null);

  // ---------- public helpers for the rest of the page ----------
  /** Badges for a role in the company panel. */
  function jobBadges(postingId: number) {
    const l = labelOf(postingId), f = fitOf(postingId);
    if (!l && !f) return null;
    return h('span', { class: 'badges' }, whereBadge(l, A.byId.get(postingId)), scoreChip(f));
  }
  /** Roles Claude read from a company's careers page, if it has. */
  function pageRoles(company: Pick<Company, 'id' | 'page'>) {
    if (!company.page?.hash) return null;
    return A.pages.get(`${company.id}:${company.page.hash}`) ?? null;
  }

  // ---------- which service (#303) ----------
  /** Reads the other services' keys and makes the chosen one the service every feature uses. */
  async function loadService() {
    const l = await store.get('kv', 'llm').catch(() => null);
    A.llm = { provider: PROVIDERS[l?.provider!] ? l!.provider : ANTHROPIC, services: { ...l?.services } };
    for (const id of Object.keys(PROVIDERS) as ProviderId[]) {
      if (id === ANTHROPIC) continue;
      A.keys[id] = PROVIDERS[id].noKey ? NO_KEY : tab.get(`${SESSION_KEY}.${id}`) || await vault.unseal(A.llm.services[id]?.sealed);
    }
    applyService();
  }
  function applyService() {
    const { provider, services } = A.llm, { fast, strong, prices } = services[provider] ?? {} as LlmService;
    useProvider(provider === ANTHROPIC ? null : { provider, fast, strong, prices });
    A.apiKey = provider === ANTHROPIC ? A.claudeKey : A.keys[provider] ?? '';
  }
  /** patch: { provider } and, for a service other than Claude, { key?, fast, strong, prices, session }. → why its key is kept for less than asked, or '' */
  async function saveService({ provider, key, session = false, ...models }: ServicePatch): Promise<string> {
    let why = '';
    A.llm.provider = provider;
    if (provider !== ANTHROPIC) {
      const was: LlmService = A.llm.services[provider] ?? {}, slot = `${SESSION_KEY}.${provider}`;
      const next: LlmService = { ...was, ...models };
      if (key !== undefined && !PROVIDERS[provider].noKey) {
        A.keys[provider] = key;
        next.sealed = undefined;
        if (key) ({ sealed: next.sealed, why } = await vault.keepSecret(slot, key, !session));
        else tab.del(slot);
      }
      A.llm.services[provider] = next;
    }
    // Only this service: another tab may have saved a key for one of the others since (#535).
    const mine = A.llm.services[provider];
    await store.update('kv', 'llm', (was) => ({ provider, services: { ...was?.services, ...(mine ? { [provider]: mine } : {}) } }));
    applyService();
    return why;
  }

  // ---------- startup ----------
  // What you can do is chosen by hand, so it is not written over unread either (#460).
  let early: Partial<Profile> = {};
  const profileKeeper = createKeeper('profile', { take: (saved) => { A.profile = upgradeProfile({ ...saved, ...early }); early = {}; }, value: () => A.profile,
    // Preferences set in another tab count here too, and are not written over (#535).
    sync: { depth: 2, adopt: (now) => { A.profile = upgradeProfile(now); restack(); void rehash().then(rejudge); } } });
  /** The hash of the profile as it is now. Of two changes in a row, only the last one's counts (#536). */
  async function rehash() { const p = A.profile, hash = await profileHash(p); if (p === A.profile) A.profHash = hash; }
  async function setProfile(patch: Partial<Profile>) {
    A.profile = { ...A.profile, ...patch };
    if (!profileKeeper.ready) { Object.assign(early, patch); await profileKeeper.load(); }
    await profileKeeper.save();
    await rehash();
  }
  /** Changes only these settings, in what is stored now: a key another tab saved meanwhile stays (#535). */
  const saveSettings = (patch: Partial<Settings>) => { A.settings = { ...A.settings, ...patch }; return store.update('kv', 'settings', (was) => ({ ...was, ...patch })); };
  /** onStack: your skills may be others than before. */
  async function init(m: Mine, save: () => void, onStack: () => void = () => {}) {
    mine = m; saveMine = save; restack = onStack;
    if (!profileKeeper.ready) { await profileKeeper.load(); restack(); }
    const [settings, spend, lastVisit, lastRun] = await Promise.all((['settings', 'spend', 'lastVisit', 'lastRun'] as const).map((k) => store.get('kv', k)) as unknown as [Promise<Settings | undefined>, Promise<Record<string, number> | undefined>, Promise<Day | undefined>, Promise<LastRun | undefined>]);
    A.settings = { keyMode: 'device', ...settings };
    // Read to the end before anything may use it: a key that only some features see looks missing to the others.
    let key = '';
    if (A.settings.keyMode === 'session') {
      key = tab.get(SESSION_KEY) ?? '';
      if (A.settings.apiKey) {
        // Restored from a backup before #124, in plain text: move it into this tab only.
        if (!key) { key = A.settings.apiKey; tab.set(SESSION_KEY, key); }
        A.settings = { ...A.settings, apiKey: undefined };
        await store.put('kv', 'settings', A.settings).catch(() => {});
      }
    } else if (A.settings.apiKey) {
      // A key saved before keys were encrypted, or restored from a backup: seal it now, or where
      // that cannot be done move it into this tab. It does not stay on the device in plain text (#355).
      key = A.settings.apiKey;
      A.settings = { ...A.settings, apiKey: undefined, ...await restoreKey(key) };
      await store.put('kv', 'settings', A.settings);
    } else key = await vault.unseal(A.settings.apiKeySealed);
    A.claudeKey = key;
    await loadService();
    A.spend = spend ?? {};
    A.lastRun = lastRun ?? null;
    A.lastVisit = lastVisit ?? null;
    await store.put('kv', 'lastVisit', new Date().toISOString().slice(0, 10));
    await rehash();
    [A.labels, A.fits, A.pages] = await Promise.all([store.all('labels'), store.all('fits'), store.all('pages')]);
    renderBar();
    await refresh({ auto: true });
  }

  // A slow answer must not go over a newer one (#536): each load and each plan has a number, and only the last one counts.
  let loads = 0, plans = 0;
  /** What to check and score, for the profile, roles and key as they are now. → false when something newer took over. */
  async function replan(): Promise<boolean> {
    const n = ++plans;
    A.candidates = A.open!.filter((p) => passesCodeFilter(p, A.profile));
    const order = await closeness?.rank(A.candidates) ?? null;
    if (n !== plans) return false;
    const next = await makePlan({ candidates: A.candidates, profile: A.profile, profHash: A.profHash, labels: A.labels, fits: A.fits, pages: A.pages, order });
    if (n !== plans) return false;
    A.plan = next;
    return true;
  }
  function setStatus() {
    const work = A.plan ? A.plan.needLabel.length + A.plan.needFit.length + A.plan.needPage.length : 0;
    A.status = !A.apiKey ? 'nokey' : work === 0 ? 'idle' : A.plan!.needsConfirm ? 'confirm' : 'ready';
  }

  /** Loads open roles and works out what is new. auto: runs it when it is small and you turned that on (#376). */
  async function refresh({ auto = false } = {}) {
    if (A.status === 'running') return;
    const n = ++loads;
    A.status = 'planning'; A.message = ''; renderBar();
    try {
      const open = await loadOpen();
      if (n !== loads) return;
      A.open = open;
      A.byId = new Map(open.map((p) => [p.id, p]));
      await mergeServerLabels();
      if (n !== loads) return;
      revision++;
      A.ready = true;
      // Your profile may change meanwhile: the plan is for how it is at the end.
      while (!await replan()) if (n !== loads) return;
      if (n !== loads) return;
    } catch (err) {
      if (n !== loads) return;
      A.status = 'error'; A.message = `Could not load roles: ${(err as Error).message}`; renderBar(); onChange(); return;
    }
    setStatus();
    renderBar(); onChange();
    if (owner?.signedIn) uploadLabels().catch((err) => console.warn('Saving labels to the server:', err.message));
    if (auto && A.status as Status === 'ready' && mayAutoRun(A.settings, A.plan!)) start();
  }

  /**
   * Worldwide checks saved on the server are used instead of paying for them again. The owner's
   * corrections replace this browser's own check; Claude checks only fill gaps. Kept in memory.
   */
  let merging: Promise<void> | null = null;
  function mergeServerLabels(): Promise<void> {
    const now: Promise<void> = merging = mergeLabels(() => merging === now);
    // Overtaken by a newer one: done when that one is.
    return now.then(() => (merging === now ? undefined : merging!));
  }
  async function mergeLabels(current: () => boolean) {
    let fresh: Map<string, AiLabel>;
    try { fresh = await loadServerLabels(); } catch { return; }
    // Put back this browser's own check where a server label (say, a removed correction) was shown.
    const shown = [...A.labels].filter(([, l]) => l.server).map(([k]) => k);
    const local = shown.length ? await store.all('labels') : null;
    if (!current()) return;
    if (local) {
      for (const k of shown) { if (local.has(k)) A.labels.set(k, local.get(k)!); else A.labels.delete(k); }
    }
    A.serverLabels = fresh;
    for (const [k, l] of A.serverLabels) {
      if (l.source === 'owner' || !A.labels.has(k)) A.labels.set(k, l);
    }
  }

  /** Owner only: saves this browser's Claude checks of open roles that the server lacks. */
  async function uploadLabels() {
    if (!owner?.signedIn) return { received: 0, saved: 0 };
    if (!A.open) throw new Error('The open roles are not loaded yet. Try again in a moment.');
    const local = await store.all('labels');
    const r = await sendLabels(local, A.open, A.serverLabels);
    if (r.received) await mergeServerLabels();
    return r;
  }

  /** Counts what a feature outside this file cost (#317): in the store, in the bar and in ✦ Settings. */
  async function addSpend(usd: number) {
    try { A.spend = await recordSpend(usd); } catch (err) { console.warn('Saving the spend:', err); return; }
    renderBar();
  }

  async function start() {
    if (A.status === 'running' || !A.apiKey || !A.plan) return;
    let client;
    try {
      client = await makeClient(A.apiKey);
    } catch (err) {
      A.status = 'error'; A.message = redact(`Could not start ${aiName()}: ${(err as Error | null)?.message ?? err}`, [A.apiKey]); renderBar(); return;
    }
    if (A.status as Status === 'running') return; // pressed twice while it was made ready
    loads++; plans++; // what is still loading must not end a run
    A.abort = new AbortController();
    const release = hold();
    A.status = 'running'; A.progress = { stage: 'labels', done: 0, total: A.plan.needLabel.length, usd: 0 }; renderBar();
    let lastPaint = 0;
    const final = await runPlan(A.plan, {
      client, profile: A.profile, profHash: A.profHash, labels: A.labels, fits: A.fits, pages: A.pages,
      companyName, signal: A.abort.signal,
      onProgress: (s: NonNullable<AIState['progress']>) => {
        A.progress = s; renderBar();
        // Repaint matches and badges now and then, not on every batch.
        if (Date.now() - lastPaint > 1500) { lastPaint = Date.now(); revision++; onChange(); }
      },
    });
    A.spend = (await store.get('kv', 'spend')) ?? A.spend;
    A.lastRun = await store.get('kv', 'lastRun') as LastRun; // the run has just saved it
    A.status = final.stopped ? 'stopped' : 'done';
    A.message = final.stopped ?? '';
    A.abort = null; release();
    revision++;
    await replan().catch(() => { A.plan = null; });
    renderBar(); onChange();
    if (owner?.signedIn) uploadLabels().catch((err) => console.warn('Saving labels to the server:', err.message));
  }

  // ---------- run bar ----------
  const beat = () => h('span', { class: 'beat', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i'), h('i'));
  const btn = (label: string, onclick: (e: MouseEvent) => unknown, cls = '') => h('button', { class: 'sg sm ' + cls, onclick }, label);
  function summary() {
    const scored = A.candidates.filter((p) => A.fits.has(fitKey(p, A.profHash)));
    const good = scored.filter((p) => A.fits.get(fitKey(p, A.profHash))!.score >= 80 && eligibility(A.labels.get(labelKey(p)), A.profile, p) !== 'no');
    return `${num(scored.length)} scored · ${num(good.length)} worth applying`;
  }
  function renderBar() {
    const s = A.status, p = A.plan, pr = A.progress;
    const stageText: Record<string, string> = { labels: 'Checking where roles can be done from', fits: 'Scoring fit against your profile', pages: 'Reading changed careers pages', done: 'Finishing' };
    let body: Kid[];
    if (s === 'planning') body = [beat(), h('span', null, 'Looking for roles that are new since your last visit…')];
    else if (s === 'nokey') body = [h('span', { class: 'spark' }, '✦'), h('span', null, `${p ? num(A.candidates.length) + ' roles match your title filters. ' : ''}Add your own AI key (Claude or another) to check which are truly worldwide and score them against your profile.`), btn('Add key', () => openSettings('key'), 'on')];
    else if (s === 'confirm' || s === 'ready') {
      body = [h('span', { class: 'spark' }, '✦'), h('span', null,
        `${num(p!.needLabel.length)} new roles to check, about ${num(p!.fitGuess)} to score`, p!.left ? ` (the closest to you; ${num(p!.left)} further away are left out)` : '', p!.needPage.length ? `, ${num(p!.needPage.length)} careers pages to read` : '',
        ' · ', h('strong', null, costText(p!)), p!.unpriced.length ? null : h('span', { class: 'mut' }, ` (${isClaude() ? 'Haiku' : 'fast model'} ${usd(p!.est.labels + p!.est.pages)}, ${isClaude() ? 'Sonnet' : 'strong model'} ${usd(p!.est.fits)})`)),
      btn('Run', start, 'on'), btn('Not now', () => { A.status = 'idle'; renderBar(); })];
    } else if (s === 'running') {
      const pct = pr!.total ? Math.round(pr!.done / pr!.total * 100) : 0;
      body = [beat(), h('span', null, `${stageText[pr!.stage] ?? ''} · `, h('span', { class: 'm' }, `${num(pr!.done)} / ${num(pr!.total)}`), p?.unpriced.length && !pr!.usd ? null : h('span', { class: 'mut m' }, ` · ${usd(pr!.usd)}`)),
        h('span', { class: 'prog' }, h('span', { style: { width: pct + '%' } })), btn('Stop', () => A.abort?.abort())];
    } else if (s === 'error') body = [h('span', { class: 'err' }, A.message), btn('Retry', () => refresh())];
    else {
      const lr = A.lastRun;
      const pending = p ? p.needLabel.length + p.needFit.length + p.needPage.length : 0;
      body = [h('span', { class: 'spark' }, '✦'),
        h('span', null, A.status === 'stopped' ? h('span', { class: 'err' }, A.message + ' ') : null, pending ? `${num(pending)} roles waiting · ` : 'Up to date · ', summary(),
          lr && (lr.usd || !p?.unpriced.length) ? h('span', { class: 'mut' }, ` · last run ${usd(lr.usd)}`) : null, h('span', { class: 'mut' }, ` · ${usd(thisMonth())} this month`)),
        lr?.skipped ? h('span', { class: 'mut', title: 'Declined or no usable answer; they are tried again next run' }, `${lr.skipped} skipped`) : null,
        pending ? btn('Run…', () => refresh({ auto: true }), 'on') : null]; // the cost first, unless small runs may start by themselves
    }
    bar.replaceChildren(h('div', { class: 'rb' }, ...(body.flat() as Kid[]).filter(Boolean)), btn(`✦ ${aiName()}`, () => openSettings()));
  }

  // ---------- settings dialog ----------
  let picked: ProviderId | null = null; // the service whose settings are shown; saving is what switches to it
  function openSettings(focus?: string) {
    picked = focus === 'claude' ? ANTHROPIC : null; renderSettings();
    if (!dialog.open) dialog.showModal();
    if (focus) dialog.querySelector<HTMLElement>('#k-key, #k-other')?.focus();
  }
  function renderSettings(note = '', draftProfile: Partial<Profile> | null = null) {
    const pf = { ...A.profile, ...draftProfile };
    const field = (id: string, label: string, input: Kid, hint?: string) => h('label', { class: 'fld', for: id }, h('span', { class: 'lbl' }, label), input, hint ? h('span', { class: 'mut hint' }, hint) : null);
    const keyStatus = h('span', { class: 'mut' }, A.claudeKey ? `Saved ${A.settings.apiKeySealed ? 'on this device, encrypted' : tab.lasts(SESSION_KEY) ? 'for this tab' : 'until you reload this page'}: ${A.claudeKey.slice(0, 10)}…${A.claudeKey.slice(-4)}` : 'No key saved.');
    const keyInput = h('input', { id: 'k-key', type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: 'sk-ant-…', class: 'inp' });
    const mode = h('select', { class: 'se', id: 'k-mode' }, h('option', { value: 'device', disabled: !canSeal(), selected: canSeal() && A.settings.keyMode !== 'session' }, 'Remember on this device'), h('option', { value: 'session', selected: !canSeal() || A.settings.keyMode === 'session' }, 'This tab only'));
    const f = {
      about: h('textarea', { id: 'p-about', rows: '7', class: 'inp', placeholder: 'Paste your résumé summary: years of experience, the stack you are strongest in, the kind of role you want, anything that rules a job out.', value: pf.about }),
      scoreUnclear: h('input', { id: 'p-unclear', type: 'checkbox', checked: pf.scoreUnclear }),
    };
    // Where you work, roles, title words and skills are free preferences (prefs.ts, #148).
    const readDraft = () => ({ about: f.about.value, scoreUnclear: f.scoreUnclear.checked });
    const saved = { about: A.profile.about, scoreUnclear: A.profile.scoreUnclear };
    const saveKey = async () => {
      const draft = readDraft();
      const k = keyInput.value.trim() || A.claudeKey;
      if (!k) return renderSettings('Paste a key first.', draft);
      const { sealed, why } = await vault.keepSecret(SESSION_KEY, k, mode.value !== 'session');
      await saveSettings({ keyMode: sealed ? 'device' : 'session', apiKey: undefined, apiKeySealed: sealed });
      A.claudeKey = k;
      await saveService({ provider: ANTHROPIC });
      renderSettings(`Saved. ${why} Checking it…`, draft);
      try { await testKey(await makeClient(k)); renderSettings(`Key works. ${why}`, draft); } catch (err) { renderSettings((await describeError(err as StatusError)).text, draft); }
      refresh({ auto: false });
    };
    const removeKey = async () => {
      const draft = readDraft();
      tab.del(SESSION_KEY);
      await saveSettings({ apiKey: undefined, apiKeySealed: undefined });
      A.claudeKey = ''; applyService(); renderSettings('Key removed from this browser.', draft); refresh();
    };
    const saveProfile = async () => {
      await setProfile(edited(readDraft(), saved));
      renderSettings('Profile saved. Scores made for an earlier version of it are kept but not shown.');
      refresh({ auto: false });
    };
    const clearResults = async () => {
      if (!await confirmAction('Delete every AI result saved in this browser?', { detail: 'Every worldwide check, fit score and careers-page reading goes. They cost money to redo.', yes: 'Delete them', danger: true })) return;
      for (const s of ['labels', 'fits', 'pages'] as const) { for (const k of (await store.all(s)).keys()) await store.del(s, k); }
      A.labels.clear(); A.fits.clear(); A.pages.clear();
      renderSettings('Cleared.', readDraft()); refresh({ auto: false });
    };
    const months = Object.entries(A.spend).sort().reverse().slice(0, 6);

    dialog.replaceChildren(h('form', { method: 'dialog', class: 'sform', onsubmit: (e: SubmitEvent) => e.preventDefault() },
      h('div', { class: 'shead' }, h('h2', { class: 'h' }, '✦ Your AI (optional)'), h('button', { class: 'jb', type: 'button', onclick: () => dialog.close() }, 'Close')),
      note ? h('p', { class: 'snote' }, note) : null,
      // What this is for, said plainly (#197).
      h('section', { class: 'claude-intro' },
        h('p', null, h('strong', null, 'Optional. '), 'Borderless works fully without this. If you add your own API key, an AI (Claude, unless you choose another below) reads each job posting for you and:'),
        h('ul', null,
          h('li', null, 'checks where the role can really be done from (the full text often narrows “Remote” to a country or time zone), and'),
          h('li', null, 'scores how well it fits you, with a short reason, using your Preferences and the “About you” text below.')),
        h('p', { class: 'mut hint' }, 'You pay the AI service directly for what it reads; this page shows the spend. Your skills, role types and location live in ',
          openPrefs ? h('button', { class: 'lk', type: 'button', onclick: () => { dialog.close(); openPrefs({ back: { label: 'Back to AI settings', go: () => openSettings() } }); } }, '⚙ Preferences') : 'Preferences', ', not here.')),
      providerPicker({
        A, renderSettings, readDraft, saveService, refresh, saved: PROVIDERS[picked!]?.id ?? A.llm.provider, pick: (id: ProviderId) => { picked = id; renderSettings('', readDraft()); },
        claude: () => [
          h('p', { class: 'mut hint' }, 'Your own key from console.anthropic.com. It stays in this browser and is sent only to api.anthropic.com, never to Borderless.'),
          canSeal() ? null : h('p', { class: 'mut hint' }, vault.NO_HTTPS),
          h('div', { class: 'row' }, keyInput), h('div', { class: 'row' }, h('label', { for: 'k-mode' }, 'How your key is kept'), mode), h('div', { class: 'row' }, h('button', { class: 'sg on', type: 'button', onclick: saveKey }, 'Save and test'), A.claudeKey ? h('button', { class: 'sg', type: 'button', onclick: removeKey }, 'Remove') : null,
            A.claudeKey && A.llm.provider !== ANTHROPIC ? h('button', { class: 'sg', type: 'button', onclick: async () => { const d = readDraft(); await saveService({ provider: ANTHROPIC }); renderSettings('Claude is used from now on.', d); refresh({ auto: false }); } }, 'Use Claude') : null, keyStatus)],
      }),
      h('section', null,
        h('h3', { class: 'h' }, 'Your profile'),
        h('p', { class: 'mut hint' }, `Sent to ${sentTo()} with roles to score, with your preferences. Kept in this browser only.`),
        field('p-about', 'About you', f.about),
        h('label', { class: 'chk' }, f.scoreUnclear, ' Also score roles whose posting does not say where you can work from'),
        h('div', { class: 'row' }, h('button', { class: 'sg on', type: 'button', onclick: saveProfile }, 'Save profile'),
          openPrefs ? h('button', { class: 'lk', type: 'button', onclick: () => { dialog.close(); openPrefs({ back: { label: 'Back to AI settings', go: () => openSettings() } }); } }, 'Edit your skills, roles and location in ⚙ Preferences →') : null)),
      h('section', null,
        h('h3', { class: 'h' }, 'Before a run'),
        h('p', { class: 'mut hint' }, 'The bar shows how many roles and what it will cost, and waits for you to press Run.'),
        h('label', { class: 'chk' }, h('input', { type: 'checkbox', id: 'k-auto', checked: A.settings.autoRun === true, onchange: (e: Event & { target: HTMLInputElement }) => { saveSettings({ autoRun: e.target.checked }).catch((err) => console.warn('Saving the settings:', err)); } }),
          ` Start small runs by themselves when I open Borderless: up to ${usd(CONFIRM_USD)} and ${CONFIRM_JOBS} roles each, and never with a model whose price is not known`)),
      h('section', null,
        h('h3', { class: 'h' }, 'Spend'),
        h('p', { class: 'mut hint' }, 'Worked out from token counts the API returns, at list prices. Your AI service has the exact bill.'),
        months.length ? h('div', { class: 'spend m' }, months.map(([m, v]) => h('div', null, h('span', null, m), h('span', null, usd(v))))) : h('p', { class: 'mut' }, 'Nothing spent yet.')),
      h('section', null,
        h('h3', { class: 'h' }, 'What is kept'),
        h('p', { class: 'mut hint' }, 'Results are kept in this browser, so you do not pay for the same thing twice.'),
        h('div', { class: 'row' }, h('button', { class: 'sg', type: 'button', onclick: clearResults }, 'Clear AI results'),
          h('button', { class: 'lk', type: 'button', onclick: () => { dialog.close(); dataUI.open(); } }, 'Export, import or erase everything →')))));
  }

  // ---------- Matches view (matches.ts, issue #168) ----------
  const matches = createMatches({
    closeness, shown, trackingSince,
    openPrefs: () => openPrefs?.(),
    updateProfile: (patch) => updateProfile(patch),
    state: () => A, whereBadge, companyName, selectCompany, openPosting, openSettings, tracker, mine: () => mine!, saveMine: () => saveMine(), onChange, onTracked, summary,
    preview: (list) => shortlistPlan({ list, profile: A.profile, profHash: A.profHash, labels: A.labels, fits: A.fits }),
    runPlan: (p) => { if (!A.apiKey || A.status === 'running') return; A.plan = p; start(); },
  });

  // A posting's full text in a dialog, so you can read it before applying.
  const postingDialog = h('dialog', { class: 'settings posting', 'aria-label': 'Posting' });
  const postingTitle = h('h2', null), postingHead = h('div', { class: 'shead' }, postingTitle, h('button', { class: 'jb', type: 'button', onclick: () => postingDialog.close() }, 'Close'));
  /** The title and Close stay while the rest comes in, so the focus does too; from what is gone it goes to Close (#558). */
  function fillPosting(title: string, ...kids: (Node | null | undefined)[]) {
    const inside = postingDialog.contains(document.activeElement);
    postingTitle.textContent = title;
    putChildren(postingDialog, [postingHead, ...kids.filter((k): k is Node => !!k)]);
    if (inside && !postingDialog.contains(document.activeElement)) postingHead.querySelector('button')!.focus();
  }
  let postingReq = 0; // only the latest request may fill the dialog, and not once it is closed (#102)
  async function openPosting(id: number) {
    const req = ++postingReq;
    const current = () => req === postingReq && postingDialog.open;
    fillPosting('Posting', h('p', { class: 'mut', role: 'status' }, 'Loading…'));
    if (!postingDialog.open) postingDialog.showModal();
    try {
      const r = await fetch(`/api/postings/${id}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json() as PostingDetail;
      if (!current()) return;
      const fit = fitOf(id), label = labelOf(id);
      fillPosting(d.title,
        h('p', { class: 'mut' }, (d.companies ?? []).map(companyName).join(' / '), ' · ', d.location ?? '', ' ', whereBadge(label, { limit: d.facts?.limit })),
        notOpen(d.closed_on, d.tracked_until) ? h('p', { class: 'warn' }, `${notOpen(d.closed_on, d.tracked_until)}.`) : null,
        d.companies?.[0] ? sharedHiring?.(d.companies[0], d.platform) : null,
        fit ? h('p', null, scoreChip(fit), ' ', fit.summary) : null,
        label?.evidence ? h('p', { class: 'mut' }, `“${label.evidence}”`) : null,
        h('div', { class: 'row' }, ext(d.url, 'Open the posting to apply ↗'),
          openWork ? h('button', { class: 'sg on', type: 'button', title: 'The posting beside your résumé: compare the skills, edit, and save a version for this role', onclick: () => { postingDialog.close(); openWork({ id: d.id ?? id, title: d.title, company: d.companies?.[0] ?? null, companyName: (d.companies ?? []).map(companyName).join(' / '), url: d.url, location: d.location, workplace: d.workplace, platform: d.platform }); } }, '✎ Work on it with your résumé') : null),
        owner?.postingTools(id, label, async () => { await mergeServerLabels(); revision++; onChange(); await openPosting(id); }),
        h('div', { class: 'desc' }, d.description || 'No description.'));
    } catch (err) {
      if (!current()) return;
      fillPosting('Could not load posting', h('p', { class: 'mut', role: 'alert' }, String((err as Error | null)?.message ?? err)),
        h('div', { class: 'row' }, h('button', { class: 'sg', type: 'button', onclick: () => openPosting(id) }, 'Try again')));
    }
  }

  /** Saves a change to the profile from elsewhere (the mobile settings sheet) and re-plans. */
  async function updateProfile(patch: Partial<Profile>) {
    await setProfile(patch);
    if (patch.stack) restack();
    await rejudge();
  }
  /** Your profile changed: which roles pass, and what there is to check, are worked out again. */
  async function rejudge() {
    revision++;
    if (A.open && A.status !== 'running') {
      if (await replan().catch(() => { A.plan = null; return true; })) { setStatus(); renderBar(); }
    }
    onChange();
  }

  return {
    hasKey: () => !!A.apiKey,
    get apiKey() { return A.apiKey; },
    /** The Claude key even when another service is in use, for what only Claude can do (job-board search, article summaries). */
    get claudeKey() { return A.claudeKey; },
    updateProfile, labelOf, worldwideAt, fitOf, addSpend,
    /** Read-only view of the roles and Claude results, for the mobile layout. */
    get data() {
      return { revision, open: A.ready ? A.open : null, candidates: A.candidates, error: A.status === 'error' ? A.message : '', lastVisit: A.lastVisit, status: A.status, hasKey: !!A.apiKey,
        // Goes through every role, so only for who asks for it: sorting reads the rest of this thousands of times (#517).
        get summary() { return A.open ? summary() : ''; } };
    },
    bar, dialog, postingDialog, init, refresh, matches, jobBadges, pageRoles, whereBadge, openSettings, openPosting, uploadLabels,
    /** Export, import and erase everything (data-ui.ts). */
    openData: dataUI.open,
    setPageHashLookup: (fn: NonNullable<AIState['currentPageHash']>) => { A.currentPageHash = fn; },
    get profile() { return A.profile; },
    /** Your skills, or null until the profile is read. */
    get stack() { return profileKeeper.ready ? A.profile.stack : null; },
  };
}
