// The browser's Claude run (PROJECT.md §15.4): find what is new since last time, filter it for
// free, check where each job can be done from (Haiku), score fit (Sonnet), read changed
// careers pages (Haiku). Results are kept in IndexedDB, so nothing is paid for twice.

import * as store from './store.js';
import { modelFor } from './llm/providers.js';
import { passesCodeFilter, worthScoring, locationExcerpt, fitExcerpt } from './filters.js';
import { TOP } from './semantic/closeness.js';
import { HAIKU, SONNET, WW_VERSION, checkWorldwide, scoreFit, readCareersPage, estimate, describeError, Refused, TooLong } from './claude.js';

const LABEL_BATCH = 10, FIT_BATCH = 5, LABEL_PARALLEL = 3, FIT_PARALLEL = 2, PAGE_PARALLEL = 2;
// Ask before a run estimated above this, or above this many postings.
export const CONFIRM_USD = 0.25, CONFIRM_JOBS = 300;

async function getJson(url, signal) {
  const r = await fetch(url, signal ? { signal } : undefined);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json();
}

/**
 * Open postings from the server, as objects with their companies and job system. The roles
 * read off careers pages (company → [title, link]) ride along as the list's `pages` (#150).
 */
export async function loadOpen() {
  const d = await getJson('/api/open');
  const at = Object.fromEntries(d.fields.map((f, i) => [f, i]));
  const out = d.rows.map((r) => ({
    id: r[at.id], title: r[at.title], location: r[at.location], workplace: r[at.workplace],
    firstSeen: r[at.firstSeen], hash: r[at.hash], limit: at.limit === undefined || !r[at.limit] ? null : { where: r[at.limit] }, companies: d.boards[r[at.board]] ?? [], platform: d.platforms?.[r[at.board]] ?? null,
  }));
  out.pages = d.pages ?? {};
  return out;
}

export const labelKey = (p) => `${p.id}:${p.hash}`;

/**
 * Worldwide labels saved on the server (milestone 6): checks the owner's browser made with
 * Claude under the current prompt, and the owner's own corrections. Map of labelKey → label.
 */
export async function loadServerLabels() {
  const d = await getJson('/api/labels');
  const at = Object.fromEntries(d.fields.map((f, i) => [f, i]));
  const out = new Map();
  for (const r of d.rows) {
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
export async function uploadLabels(local, open, onServer) {
  const ids = new Map(open.map((p) => [p.id, p.hash]));
  const todo = [];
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
export const fitKey = (p, profHash) => `${p.id}:${p.hash}:${profHash}`;

/**
 * What a run would do and roughly cost. Nothing is sent to Claude here. order: Map(id → { place })
 * when "closest to you first" is on (#299): then only the closest roles that need work are looked at.
 */
export async function plan({ open, profile, profHash, labels, fits, pages, order = null }) {
  let candidates = open.filter((p) => passesCodeFilter(p, profile)), left = 0;
  const unlabelled = (p) => !labels.has(labelKey(p)), unscored = (p) => { const l = labels.get(labelKey(p)); return l && worthScoring(l, profile) && !fits.has(fitKey(p, profHash)); };
  if (order) {
    const todo = candidates.filter((p) => unlabelled(p) || unscored(p)).sort((a, b) => (order.get(a.id)?.place ?? Infinity) - (order.get(b.id)?.place ?? Infinity));
    candidates = todo.slice(0, TOP);
    left = todo.length - candidates.length;
  }
  const needLabel = candidates.filter(unlabelled), needFit = candidates.filter(unscored);
  const { pages: pageList } = await getJson('/api/careers-pages');
  const needPage = pageList.filter((pg) => pg.status === 'ok' && pg.hash && pg.chars > 200 && !pages.has(`${pg.company}:${pg.hash}`));

  return costed({ candidates, needLabel, needFit, needPage, left });
}

/** Adds to this month's AI spend in one step, so two features (or tabs) paying at once both count (#317). → every month */
export async function recordSpend(usd, now = new Date()) {
  const month = now.toISOString().slice(0, 7);
  let all;
  await store.update('kv', 'spend', (was) => (all = { ...was, [month]: (was?.[month] ?? 0) + usd }));
  return all;
}

// Guesses for the estimate: a trimmed posting is ~3,000 characters for the location check and
// ~5,000 for fit; about half of newly checked roles go on to fit scoring.
function costed({ candidates, needLabel, needFit, needPage, ...rest }) {
  const fitGuess = needFit.length + Math.round(needLabel.length * 0.5);
  const est = {
    labels: estimate(HAIKU, needLabel.length * 3200, needLabel.length * 250),
    fits: estimate(SONNET, fitGuess * 5200 + Math.ceil(fitGuess / FIT_BATCH) * 2000, fitGuess * 450),
    pages: estimate(HAIKU, needPage.reduce((a, pg) => a + Math.min(pg.chars, 60000), 0), needPage.length * 1500),
  };
  est.total = est.labels + est.fits + est.pages;
  return {
    ...rest, candidates, needLabel, needFit, needPage, fitGuess, est,
    models: { labels: modelFor(HAIKU), fits: modelFor(SONNET) }, // the ones of the service in use (#316)
    needsConfirm: est.total > CONFIRM_USD || needLabel.length + fitGuess > CONFIRM_JOBS,
  };
}

/**
 * A plan for only the roles you picked (issue #168: scoring is optional, per shortlist): their
 * location checks and fit scores that are missing or out of date, and no careers pages. Its
 * cost is shown before anything is sent, and it always asks first.
 */
export function shortlistPlan({ list, profile, profHash, labels, fits }) {
  const needLabel = list.filter((p) => !labels.has(labelKey(p)));
  const needFit = list.filter((p) => { const l = labels.get(labelKey(p)); return l && worthScoring(l, profile) && !fits.has(fitKey(p, profHash)); });
  const p = costed({ candidates: list, needLabel, needFit, needPage: [], shortlist: true });
  return { ...p, needsConfirm: true };
}

const chunks = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

/** Runs `fn` over items with at most `n` at a time; stops starting new ones once aborted. */
async function parallel(items, n, fn, signal) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      if (signal?.aborted) return;
      const i = next++;
      await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
}

class Stop extends Error {}

/**
 * Sends a batch; on a cut-short reply or a decline, splits it and tries the halves, so one odd
 * posting does not sink the others. Returns how many postings were given up on.
 */
async function resilient(batch, call, state, { signal, spend } = {}) {
  if (signal?.aborted) throw new Stop('Stopped.');
  try {
    await call(batch);
    return 0;
  } catch (err) {
    if (err?.usd > 0 && spend) await spend(err.usd);
    if (signal?.aborted || err?.name === 'AbortError' || err?.name === 'APIUserAbortError') throw new Stop('Stopped.');
    if ((err instanceof TooLong || err instanceof Refused || err instanceof SyntaxError) && batch.length > 1) {
      const mid = Math.ceil(batch.length / 2);
      return (await resilient(batch.slice(0, mid), call, state, { signal, spend }))
        + (await resilient(batch.slice(mid), call, state, { signal, spend }));
    }
    if (err instanceof TooLong || err instanceof Refused || err instanceof SyntaxError) {
      state.notes.push(`Skipped “${batch[0].title}”: ${err instanceof Refused ? 'the AI declined it' : 'no usable answer'}.`);
      return batch.length;
    }
    const d = await describeError(err);
    if (d.stop) throw new Stop(d.text);
    state.notes.push(d.text);
    return batch.length;
  }
}

/**
 * Runs a plan. `onProgress(state)` is called as work completes.
 * Returns the final state: { stage, done, total, usd, notes, skipped, stopped }.
 */
export async function run(p, { client, profile, profHash, labels, fits, pages, companyName, signal, onProgress }) {
  const state = { stage: 'labels', done: 0, total: p.needLabel.length, usd: 0, notes: [], skipped: 0, stopped: null, counts: { labels: 0, fits: 0, pages: 0 } };
  const tick = () => onProgress?.({ ...state });
  const text = new Map(); // posting id → description, fetched once per run
  const fetchTexts = async (list) => {
    const want = list.filter((x) => !text.has(x.id)).map((x) => x.id);
    for (const ids of chunks(want, 100)) {
      const { postings } = await getJson(`/api/postings?ids=${ids.join(',')}`, signal);
      for (const q of postings) text.set(q.id, q.description ?? '');
    }
  };
  const spend = (usd) => { state.usd += usd; return recordSpend(usd); };
  const company = (q) => q.companies.map(companyName).join(' / ');

  try {
    // 1. Where can each new role be done from? (Haiku)
    tick();
    await parallel(chunks(p.needLabel, LABEL_BATCH), LABEL_PARALLEL, async (batch) => {
      await fetchTexts(batch);
      state.skipped += await resilient(batch, async (b) => {
        const { labels: got, usd } = await checkWorldwide(client, b.map((q) => ({
          id: q.id, title: q.title, company: company(q), location: q.location ?? '', workplace: q.workplace ?? '', text: locationExcerpt(text.get(q.id)),
        })), { signal });
        await spend(usd);
        const entries = b.filter((q) => got.has(q.id)).map((q) => [labelKey(q), got.get(q.id)]);
        await store.putMany('labels', entries);
        for (const [k, v] of entries) labels.set(k, v);
        state.counts.labels += entries.length;
      }, state, { signal, spend });
      state.done += batch.length;
      tick();
    }, signal);
    if (signal?.aborted) throw new Stop('Stopped.');

    // 2. How well does each eligible role fit? (Sonnet)
    const toFit = p.candidates.filter((q) => { const l = labels.get(labelKey(q)); return l && worthScoring(l, profile) && !fits.has(fitKey(q, profHash)); });
    Object.assign(state, { stage: 'fits', done: 0, total: toFit.length });
    tick();
    await parallel(chunks(toFit, FIT_BATCH), FIT_PARALLEL, async (batch) => {
      await fetchTexts(batch);
      state.skipped += await resilient(batch, async (b) => {
        const { fits: got, usd } = await scoreFit(client, profile, b.map((q) => {
          const l = labels.get(labelKey(q));
          return { id: q.id, title: q.title, company: company(q), location: q.location ?? '', worldwide: `${l.scope}${l.regions.length ? ': ' + l.regions.join(', ') : ''}${l.timezone ? ' (' + l.timezone + ')' : ''}`, text: fitExcerpt(text.get(q.id)) };
        }), { signal });
        await spend(usd);
        const entries = b.filter((q) => got.has(q.id)).map((q) => [fitKey(q, profHash), got.get(q.id)]);
        await store.putMany('fits', entries);
        for (const [k, v] of entries) fits.set(k, v);
        state.counts.fits += entries.length;
      }, state, { signal, spend });
      state.done += batch.length;
      tick();
    }, signal);
    if (signal?.aborted) throw new Stop('Stopped.');

    // 3. Careers pages that changed (Haiku)
    Object.assign(state, { stage: 'pages', done: 0, total: p.needPage.length });
    tick();
    await parallel(p.needPage, PAGE_PARALLEL, async (pg) => {
      const fake = { title: companyName(pg.company) + ' careers page' };
      state.skipped += await resilient([fake], async () => {
        const page = await getJson(`/api/careers-pages/${encodeURIComponent(pg.company)}`, signal);
        const r = await readCareersPage(client, { company: companyName(pg.company), url: page.finalUrl ?? page.url, text: page.text }, { signal });
        await spend(r.usd);
        const v = { roles: r.roles, note: r.note, url: page.finalUrl ?? page.url, day: page.day, model: r.model, at: new Date().toISOString() };
        await store.put('pages', `${pg.company}:${pg.hash}`, v);
        pages.set(`${pg.company}:${pg.hash}`, v);
        state.counts.pages++;
      }, state, { signal, spend });
      state.done++;
      tick();
    }, signal);
    if (signal?.aborted) throw new Stop('Stopped.');
    state.stage = 'done';
  } catch (err) {
    state.stage = 'done';
    state.stopped = err instanceof Stop ? err.message : (signal?.aborted ? 'Stopped.' : String(err?.message ?? err));
  }
  await spendChain.catch(() => {});
  await store.put('kv', 'lastRun', { at: new Date().toISOString(), usd: state.usd, counts: state.counts, skipped: state.skipped, stopped: state.stopped });
  tick();
  return state;
}
