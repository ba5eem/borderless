// The browser's Claude run (PROJECT.md §15.4): find what is new since last time, filter it for
// free, check where each job can be done from (Haiku), score fit (Sonnet), read changed
// careers pages (Haiku). Results are kept in IndexedDB, so nothing is paid for twice.

import { usd } from './dom.ts';
import * as store from './store.ts';
import { sure } from './sure.ts';
import { unpackAsks } from './asks.ts';
import { redact } from './redact.ts';
import { modelFor } from './llm/providers.ts';
import { worthScoring, locationExcerpt, fitExcerpt } from './filters.ts';
import { TOP } from './semantic/closeness.ts';
import { HAIKU, SONNET, WW_VERSION, estimate, priceKnown } from './llm/price.ts';
import type { AiClient, PaidError } from './claude.ts';
import type { AiLabel, CareersPage, CareersPageText, Fit, IsoTime, LabelList, OpenList, OpenRole, OpenRoles, PageRead, PostingText, Profile, Settings } from './types.ts';

export interface LastRun { at: IsoTime; usd: number; counts: { labels: number; fits: number; pages: number }; skipped: number; stopped: string | null; /** Requests that got no answer and may still be charged for (#598). */ unsure?: number }
declare module './store.ts' {
  interface KvSchema {
    spend: Record<string, number>;
    lastRun: LastRun;
  }
}

/** What this browser has already paid for, by labelKey, fitKey and company:pageHash. */
export interface Paid { labels: Map<string, AiLabel>; fits: Map<string, Fit>; pages: Map<string, PageRead> }
type Version = Pick<OpenRole, 'id' | 'hash'>;

const LABEL_BATCH = 10, FIT_BATCH = 5, LABEL_PARALLEL = 3, FIT_PARALLEL = 2, PAGE_PARALLEL = 2;
// Never started without asking: a run estimated above this, or of more postings than this.
export const CONFIRM_USD = 0.25, CONFIRM_JOBS = 300;

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch(url, signal ? { signal } : undefined);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json();
}

/** Where each of these names is in the rows of a list from the server; -1, where no row has anything, when it does not send one. */
const placesOf = <K extends string>(fields: string[], names: K[]) => Object.fromEntries(names.map((n) => [n, fields.indexOf(n)])) as Record<K, number>;

/**
 * Open postings from the server, as objects with their companies and job system. The roles
 * read off careers pages (company → [title, link]) ride along as the list's `pages` (#150).
 */
export async function loadOpen(): Promise<OpenRoles> { // rows are read by the names in `fields`, not by place
  const d = await getJson<OpenList>('/api/open');
  const at = placesOf(d.fields, ['id', 'title', 'location', 'workplace', 'firstSeen', 'hash', 'limit', 'board', 'asks', 'posted']);
  const out = d.rows.map((r: any[]) => ({
    id: r[at.id], title: r[at.title], location: r[at.location], workplace: r[at.workplace],
    firstSeen: r[at.firstSeen], hash: r[at.hash], limit: !r[at.limit] ? null : { where: r[at.limit] }, companies: d.boards[r[at.board]] ?? [], platform: d.platforms?.[r[at.board]] ?? null,
    asks: at.asks < 0 ? null : unpackAsks(r[at.asks], d.skills ?? []),
    ...(r[at.posted] && { posted: String(r[at.posted]).replace('~', ''), postedApprox: String(r[at.posted]).startsWith('~') }),
  })) as OpenRoles;
  out.pages = d.pages ?? {};
  return out;
}

export const labelKey = (p: Version) => `${p.id}:${p.hash}`;

/**
 * Worldwide labels saved on the server (milestone 6): checks the owner's browser made with
 * Claude under the current prompt, and the owner's own corrections. Map of labelKey → label.
 */
export async function loadServerLabels(): Promise<Map<string, AiLabel>> {
  const d = await getJson<LabelList>('/api/labels');
  const at = placesOf(d.fields, ['id', 'hash', 'source', 'promptVersion', 'result', 'model']);
  const out = new Map<string, AiLabel>();
  for (const r of d.rows as any[][]) {
    const source = r[at.source];
    if (source !== 'owner' && r[at.promptVersion] !== WW_VERSION) continue;
    const res = r[at.result];
    out.set(`${r[at.id]}:${r[at.hash]}`, {
      scope: res.scope, regions: res.regions ?? [], timezone: res.timezone ?? '', evidence: res.evidence ?? '', confidence: res.confidence ?? 'high',
      note: res.note, model: source === 'owner' ? 'the owner' : r[at.model], source, server: true, v: r[at.promptVersion],
    });
  }
  return out;
}

/**
 * Sends this browser's Claude worldwide checks for open roles to the server, skipping those it
 * has. Only works while the owner is signed in. Returns { received, saved }.
 */
export async function uploadLabels(local: Map<string, AiLabel>, open: Version[], onServer: Map<string, AiLabel>): Promise<{ received: number; saved: number }> {
  const ids = new Map(open.map((p) => [p.id, p.hash]));
  const todo: object[] = [];
  for (const [key, l] of local) {
    const [id, hash] = key.split(':');
    if (!/^claude-/.test(l.model ?? 'claude-') || ids.get(Number(id)) !== hash || onServer.has(key) || (l.v && l.v !== WW_VERSION)) continue;
    todo.push({ id: Number(id), hash, promptVersion: WW_VERSION, model: l.model ?? '', result: { scope: l.scope, regions: (l.regions ?? []).slice(0, 30).map((x) => String(x).slice(0, 80)), timezone: (l.timezone ?? '').slice(0, 200), evidence: (l.evidence ?? '').slice(0, 400), confidence: l.confidence ?? 'medium' } });
  }
  const total = { received: 0, saved: 0 };
  for (let i = 0; i < todo.length; i += 1000) {
    const r = await fetch('/api/admin/labels', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ labels: todo.slice(i, i + 1000) }), credentials: 'same-origin' });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error ?? `Saving labels: HTTP ${r.status}`);
    total.received += d.received; total.saved += d.saved;
  }
  return total;
}
export const fitKey = (p: Version, profHash: string) => `${p.id}:${p.hash}:${profHash}`;

export interface PlanOptions extends Paid {
  /** The open roles that pass the free filters (passesCodeFilter). */
  candidates: OpenRole[];
  profile: Profile;
  profHash: string;
  order?: Map<number, { place: number }> | null;
}
/**
 * What a run would do and roughly cost. Nothing is sent to Claude here. order: Map(id → { place })
 * when "closest to you first" is on (#299): then only the closest roles that need work are looked at.
 */
export async function plan({ candidates, profile, profHash, labels, fits, pages, order = null }: PlanOptions): Promise<RunPlan> {
  let left = 0;
  const unlabelled = (p: OpenRole) => !labels.has(labelKey(p)), unscored = (p: OpenRole) => { const l = labels.get(labelKey(p)); return l && worthScoring(l, profile, p) && !fits.has(fitKey(p, profHash)); };
  if (order) {
    const todo = candidates.filter((p) => unlabelled(p) || unscored(p)).sort((a, b) => (order.get(a.id)?.place ?? Infinity) - (order.get(b.id)?.place ?? Infinity));
    candidates = todo.slice(0, TOP);
    left = todo.length - candidates.length;
  }
  const needLabel = candidates.filter(unlabelled), needFit = candidates.filter(unscored);
  const { pages: pageList } = await getJson<{ pages: CareersPage[] }>('/api/careers-pages');
  const needPage = pageList.filter((pg) => pg.status === 'ok' && pg.hash && (pg.chars ?? 0) > 200 && !pages.has(`${pg.company}:${pg.hash}`));

  return costed({ candidates, needLabel, needFit, needPage, left });
}

/** Adds to this month's AI spend in one step, so two features (or tabs) paying at once both count (#317). → every month */
export async function recordSpend(usd: number, now = new Date()): Promise<Record<string, number>> {
  const month = now.toISOString().slice(0, 7);
  const made: { all?: Record<string, number> } = {};
  await store.update('kv', 'spend', (was) => (made.all = { ...was, [month]: (was?.[month] ?? 0) + usd }));
  return sure(made.all, 'what was spent');
}

interface PlanParts {
  candidates: OpenRole[];
  needLabel: OpenRole[];
  needFit: OpenRole[];
  needPage: CareersPage[];
  /** Roles further away that "closest to you first" leaves out. */
  left?: number;
  shortlist?: boolean;
}
export type RunPlan = ReturnType<typeof costed>;
// Guesses for the estimate: a trimmed posting is ~3,000 characters for the location check and
// ~5,000 for fit; about half of newly checked roles go on to fit scoring.
function costed({ candidates, needLabel, needFit, needPage, ...rest }: PlanParts) {
  const fitGuess = needFit.length + Math.round(needLabel.length * 0.5);
  const est = {
    labels: estimate(HAIKU, needLabel.length * 3200, needLabel.length * 250),
    fits: estimate(SONNET, fitGuess * 5200 + Math.ceil(fitGuess / FIT_BATCH) * 2000, fitGuess * 450),
    pages: estimate(HAIKU, needPage.reduce((a, pg) => a + Math.min(pg.chars ?? 0, 60000), 0), needPage.length * 1500),
  } as { labels: number; fits: number; pages: number; total: number };
  est.total = est.labels + est.fits + est.pages;
  // A price nobody knows is not a price of $0 (#376).
  const unpriced = [...new Set([needLabel.length + needPage.length ? HAIKU : '', fitGuess ? SONNET : ''])].filter((m) => m && !priceKnown(m)).map((m) => modelFor(m));
  return {
    ...rest, candidates, needLabel, needFit, needPage, fitGuess, est,
    models: { labels: modelFor(HAIKU), fits: modelFor(SONNET) }, // the ones of the service in use (#316)
    unpriced, // the models whose price is not known, so the estimate leaves them out
    needsConfirm: unpriced.length > 0 || est.total > CONFIRM_USD || needLabel.length + fitGuess > CONFIRM_JOBS,
  };
}

/** What a plan will cost, in words. */
export const costText = (p: Pick<RunPlan, 'est' | 'unpriced'>): string => (p.unpriced.length ? `cost not known: Borderless has no price for ${p.unpriced.join(' or ')}` : `about ${usd(p.est.total)}`);

/** Whether a run may start as the page opens: only when you turned that on, and never one that has to ask (#376). */
export const mayAutoRun = (s: Settings, p: Pick<RunPlan, 'needsConfirm'>): boolean => s.autoRun === true && !p.needsConfirm;

/**
 * A plan for only the roles you picked (issue #168: scoring is optional, per shortlist): their
 * location checks and fit scores that are missing or out of date, and no careers pages. Its
 * cost is shown before anything is sent, and it always asks first.
 */
export function shortlistPlan({ list, profile, profHash, labels, fits }: { list: OpenRole[]; profile: Profile; profHash: string } & Pick<Paid, 'labels' | 'fits'>): RunPlan {
  const needLabel = list.filter((p) => !labels.has(labelKey(p)));
  const needFit = list.filter((p) => { const l = labels.get(labelKey(p)); return l && worthScoring(l, profile, p) && !fits.has(fitKey(p, profHash)); });
  const p = costed({ candidates: list, needLabel, needFit, needPage: [], shortlist: true });
  return { ...p, needsConfirm: true };
}

const chunks = <T>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

/**
 * Runs `fn` over items with at most `n` at a time; stops starting new ones once aborted or once one failed. It ends when
 * all that were begun have ended, so that an answer on its way is kept and counted in the run that paid for it (#598).
 */
async function parallel<T>(items: T[], n: number, fn: (item: T, i: number) => Promise<unknown>, signal?: AbortSignal) {
  const todo = items.entries(); // one for all of them: each takes the next
  let failed = false;
  const worker = async () => {
    for (const [i, item] of todo) {
      if (signal?.aborted || failed) return;
      try { await fn(item, i); } catch (err) { failed = true; throw err; }
    }
  };
  for (const r of await Promise.allSettled(Array.from({ length: Math.min(n, items.length) }, worker))) if (r.status === 'rejected') throw r.reason;
}

class Stop extends Error {}

/** Where a run is. stopped: why it ended early. */
export interface RunState {
  stage: 'labels' | 'fits' | 'pages' | 'done';
  done: number;
  total: number;
  usd: number;
  notes: string[];
  skipped: number;
  /** Requests that got no answer and may still be charged for. */
  unsure: number;
  stopped: string | null;
  counts: { labels: number; fits: number; pages: number };
}
export interface RunOptions extends Paid {
  client: AiClient;
  profile: Profile;
  profHash: string;
  companyName(id: string): string;
  signal?: AbortSignal;
  onProgress?(state: RunState): void;
}

type Claude = typeof import('./claude.ts');
/** After this many requests in a row that a service failed, a run stops: the rest would fail too. */
const FAILS = 3;
interface Resilience { signal?: AbortSignal; spend(usd: number): Promise<unknown>; /** How many requests failed since the last that did not. */ fails: { n: number }; /** This one was lost once and sent again. */ again?: boolean }
/**
 * Sends a batch; on a cut-short reply or a decline, splits it and tries the halves, so one odd
 * posting does not sink the others. `call` says how many postings got no answer. Returns how many were given up on.
 */
async function resilient<T extends { title: string }>(ai: Claude, batch: T[], call: (batch: T[]) => Promise<number>, state: RunState, o: Resilience): Promise<number> {
  const { describeError, Refused, TooLong, LostAnswer } = ai, { signal, spend, fails } = o;
  if (signal?.aborted) throw new Stop('Stopped.');
  try {
    const missing = await call(batch);
    fails.n = 0;
    if (missing) state.notes.push(`No answer about ${missing} of ${batch.length}, such as ${batch.map((x) => `“${x.title}”`)[0]}. The next run asks again.`);
    return missing;
  } catch (err) {
    const paid = (err as PaidError | undefined)?.usd ?? 0;
    if (paid > 0) await spend(paid);
    if ((err as { unsure?: boolean } | undefined)?.unsure) state.unsure++;
    if (signal?.aborted || (err as Error | undefined)?.name === 'AbortError' || (err as Error | undefined)?.name === 'APIUserAbortError') throw new Stop('Stopped.');
    // One lost connection should not end a long run, so it is asked again, once; the run says that it may be paid twice.
    if (err instanceof LostAnswer && err.why === 'gone' && err.unsure && !o.again) {
      await new Promise<void>((ok) => { const t = setTimeout(ok, 2000); signal?.addEventListener('abort', () => { clearTimeout(t); ok(); }, { once: true }); });
      return resilient(ai, batch, call, state, { ...o, again: true });
    }
    if ((err instanceof TooLong || err instanceof Refused || err instanceof SyntaxError) && batch.length > 1) {
      const mid = Math.ceil(batch.length / 2);
      return (await resilient(ai, batch.slice(0, mid), call, state, o)) + (await resilient(ai, batch.slice(mid), call, state, o));
    }
    if (err instanceof TooLong || err instanceof Refused || err instanceof SyntaxError) {
      for (const { title } of batch) state.notes.push(`Skipped “${title}”: ${err instanceof Refused ? 'the AI declined it' : 'no usable answer'}.`);
      return batch.length;
    }
    const d = await describeError(err);
    if (d.stop) throw new Stop(d.text);
    if (++fails.n >= FAILS) throw new Stop(`${d.text} That was ${FAILS} times in a row, so the run stopped. What was finished is kept.`);
    state.notes.push(d.text);
    return batch.length;
  }
}

/**
 * Runs a plan. `onProgress(state)` is called as work completes.
 * Returns the final state: { stage, done, total, usd, notes, skipped, stopped }.
 */
export async function run(p: RunPlan, { client, profile, profHash, labels, fits, pages, companyName, signal, onProgress }: RunOptions): Promise<RunState> {
  const ai = await import('./claude.ts'), { checkWorldwide, scoreFit, readCareersPage } = ai; // whoever made the client has loaded it
  const state: RunState = { stage: 'labels', done: 0, total: p.needLabel.length, usd: 0, notes: [], skipped: 0, unsure: 0, stopped: null, counts: { labels: 0, fits: 0, pages: 0 } };
  const tick = () => onProgress?.({ ...state });
  const text = new Map<number, string>(); // posting id → description, fetched once per run
  const fetchTexts = async (list: OpenRole[]) => {
    const want = list.filter((x) => !text.has(x.id)).map((x) => x.id);
    for (const ids of chunks(want, 100)) {
      const { postings } = await getJson<{ postings: PostingText[] }>(`/api/postings?ids=${ids.join(',')}`, signal);
      for (const q of postings) text.set(q.id, q.description ?? '');
    }
  };
  const spend = (usd: number) => { state.usd += usd; return recordSpend(usd); };
  const how = { signal, spend, fails: { n: 0 } };
  const company = (q: OpenRole) => q.companies.map(companyName).join(' / ');

  try {
    // 1. Where can each new role be done from? (Haiku)
    tick();
    await parallel(chunks(p.needLabel, LABEL_BATCH), LABEL_PARALLEL, async (batch) => {
      await fetchTexts(batch);
      const skipped = await resilient(ai, batch, async (b) => {
        const { labels: got, usd } = await checkWorldwide(client, b.map((q) => ({
          id: q.id, title: q.title, company: company(q), location: q.location ?? '', workplace: q.workplace ?? '', text: locationExcerpt(text.get(q.id)),
        })), { signal });
        await spend(usd);
        const entries = b.flatMap((q): [string, AiLabel][] => { const l = got.get(q.id); return l ? [[labelKey(q), l]] : []; });
        await store.putMany('labels', entries);
        for (const [k, v] of entries) labels.set(k, v);
        state.counts.labels += entries.length;
        return b.length - entries.length;
      }, state, how);
      state.skipped += skipped; // after the wait: other batches add to it meanwhile
      state.done += batch.length;
      tick();
    }, signal);
    if (signal?.aborted) throw new Stop('Stopped.');

    // 2. How well does each eligible role fit? (Sonnet)
    const toFit = p.candidates.filter((q) => { const l = labels.get(labelKey(q)); return l && worthScoring(l, profile, q) && !fits.has(fitKey(q, profHash)); });
    Object.assign(state, { stage: 'fits', done: 0, total: toFit.length });
    tick();
    await parallel(chunks(toFit, FIT_BATCH), FIT_PARALLEL, async (batch) => {
      await fetchTexts(batch);
      const skipped = await resilient(ai, batch, async (b) => {
        const { fits: got, usd } = await scoreFit(client, profile, b.map((q) => {
          const l = sure(labels.get(labelKey(q)), 'the location check of a role to score');
          return { id: q.id, title: q.title, company: company(q), location: q.location ?? '', worldwide: `${l.scope}${l.regions.length ? ': ' + l.regions.join(', ') : ''}${l.timezone ? ' (' + l.timezone + ')' : ''}`, text: fitExcerpt(text.get(q.id)) };
        }), { signal });
        await spend(usd);
        const entries = b.flatMap((q): [string, Fit][] => { const f = got.get(q.id); return f ? [[fitKey(q, profHash), f]] : []; });
        await store.putMany('fits', entries);
        for (const [k, v] of entries) fits.set(k, v);
        state.counts.fits += entries.length;
        return b.length - entries.length;
      }, state, how);
      state.skipped += skipped;
      state.done += batch.length;
      tick();
    }, signal);
    if (signal?.aborted) throw new Stop('Stopped.');

    // 3. Careers pages that changed (Haiku)
    Object.assign(state, { stage: 'pages', done: 0, total: p.needPage.length });
    tick();
    await parallel(p.needPage, PAGE_PARALLEL, async (pg) => {
      const fake = { title: companyName(pg.company) + ' careers page' };
      const skipped = await resilient(ai, [fake], async () => {
        const page = await getJson<CareersPageText>(`/api/careers-pages/${encodeURIComponent(pg.company)}`, signal);
        const r = await readCareersPage(client, { company: companyName(pg.company), url: page.finalUrl ?? page.url, text: page.text }, { signal });
        await spend(r.usd);
        const v = { roles: r.roles, note: r.note, url: page.finalUrl ?? page.url, day: page.day, model: r.model, at: new Date().toISOString() };
        await store.put('pages', `${pg.company}:${pg.hash}`, v);
        pages.set(`${pg.company}:${pg.hash}`, v);
        state.counts.pages++;
        return 0;
      }, state, how);
      state.skipped += skipped;
      state.done++;
      tick();
    }, signal);
    if (signal?.aborted) throw new Stop('Stopped.');
    state.stage = 'done';
  } catch (err) {
    state.stage = 'done';
    state.stopped = err instanceof Stop ? err.message : (signal?.aborted ? 'Stopped.' : redact((err as Error | undefined)?.message ?? err));
  }
  await store.put('kv', 'lastRun', { at: new Date().toISOString(), usd: state.usd, counts: state.counts, skipped: state.skipped, stopped: state.stopped, unsure: state.unsure });
  tick();
  return state;
}
