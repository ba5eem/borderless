// Parts of the research panel (web/research/research.ts): the spending line, the cost preview
// (#165), recent runs with their usage (#165) and what each provider adds (#167).

import { h, usd, num } from '../dom.ts';
import { budget } from './budget.ts';
import { report, rank, MIN_RUNS, MIN_ELIGIBLE } from './evaluate.ts';
import type { IsoTime } from '../types.ts';
import type { RunPlan } from './budget.ts';
import type { EmptyReport, ProviderReport } from './evaluate.ts';
import type { Provider, ResearchRun, RunState } from './local.ts';

export interface PreviewOptions {
  pl: RunPlan;
  /** Not the owner: everything about a run stays in this browser. */
  visitor?: boolean;
  model: string;
  modelName?: string;
  base: number;
  cap: number;
  next: number | null;
  searchesFor: (p: Provider) => string[];
  livesIn: string;
  onRun: () => void;
  onClose: () => void;
}
/** A manual run waiting for "Run anyway": which providers (null: all) and what it may cost. */
export interface OverrideAsk { only: string[] | null; low: number; high: number; spent: number; reason: string }

const pctOf = (x: number | null | undefined) => (x === null || x === undefined ? '–' : `${Math.round(x * 100)}%`);
const when = (iso: IsoTime | null | undefined) => (iso ? new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–');
// Small amounts to the hundredth of a cent: a single run often costs less than one cent.
export const fine = (n: number) => (n > 0 && n < 0.01 ? `$${n.toFixed(4)}` : usd(n ?? 0));
const range = (lo: number, hi: number) => (hi - lo < 0.00005 ? `about ${fine(hi)}` : `${fine(lo)}–${fine(hi)}`);

/** Today's spending against your daily limit, and what kind of limit it is. */
export function budgetLine(cap: number, spent: number) {
  const b = budget(cap, spent);
  return h('p', { class: 'mut' },
    h('span', { class: `hl ${b.level === 'over' ? 'bad' : b.level === 'warn' ? 'warn' : 'ok'}` }, b.level === 'over' ? '● limit reached' : b.level === 'warn' ? '● near the limit' : '● within the limit'),
    ` ${fine(spent)} of ${usd(cap)} today · ${fine(b.remaining)} left. `,
    h('span', { class: 'hint' }, 'This is your own spending stop: automatic runs stop at it, and a manual run that could pass it asks first. A provider’s “runs a day” is a separate run quota. Your Anthropic account’s credit and limits are the hard billing limit, enforced by Anthropic.'));
}

/**
 * What a run would do, before anything is sent: no Claude request and no run ticket.
 * pl: budget.plan(); base: spent today; next: next automatic run (ms) or null.
 */
export function previewSection({ pl, model, modelName, base, cap, next, searchesFor, livesIn, visitor, onRun, onClose }: PreviewOptions) {
  const left = Math.max(0, cap - base);
  return h('section', { class: 'rpreview', 'aria-label': 'Cost preview' },
    h('h3', { class: 'h' }, 'Before you run'),
    h('p', { class: 'mut' }, `Model: ${modelName ?? model}. Nothing has been sent; this is an estimate.`),
    pl.run.length ? h('div', { class: 'tw' }, h('table', { class: 'rtab' },
      h('thead', null, h('tr', null, ['Provider', 'Searches sent', 'Runs left today', 'Estimate'].map((t) => h('th', null, t)))),
      h('tbody', null, pl.run.map(({ p, est, left: l }) => h('tr', null,
        h('td', null, p.name),
        h('td', { title: searchesFor(p).join('\n') }, searchesFor(p).join('; ').slice(0, 60)),
        h('td', { class: 'm' }, String(l)),
        h('td', { class: 'm', title: est.basis === 'history' ? `From your last ${est.runs} runs with this provider` : 'From typical token counts for this provider' }, `${range(est.low, est.high)}${est.basis === 'history' ? '' : ' *'}`)))))) : h('p', { class: 'mut' }, 'No provider would run now.'),
    pl.skip.length ? h('p', { class: 'mut hint' }, 'Left out: ', pl.skip.map((s) => `${s.p.name} (${s.reason})`).join(', '), '.') : null,
    h('p', null, `Estimated total: ${pl.run.length ? range(pl.low, pl.high) : usd(0)}. Today’s allowance left: ${usd(left)}.`,
      pl.high > left && pl.run.length ? h('span', { class: 'hl warn' }, ' The high end is over what is left: a manual run will ask before it passes the limit, and automatic runs stop at it.') : null),
    h('p', { class: 'mut hint' }, pl.run.some((x) => x.est.basis === 'typical') ? '* No history yet with this model, so the range comes from typical token counts. ' : 'Ranges come from your recent runs with each provider. ',
      'Tool replies vary a lot by search, and the real cost is known only once Anthropic answers; Borderless never promises an exact bill before that.'),
    h('p', { class: 'mut hint' }, `What leaves this browser: your searches, ${livesIn ? `your country (${livesIn})` : 'no country (none set in your ✦ profile)'}, the allowed tool names, and each provider’s token if it has one, sent to api.anthropic.com only. Anthropic calls each provider with the searches. ${visitor ? 'The Borderless server gets none of it, and does not learn that you ran a search: run counts, tokens used and cost stay in this browser.' : 'The Borderless server gets run counts, tokens used and cost, never your key, tokens, searches or results.'}`),
    h('p', { class: 'mut' }, next === null ? 'Automatic runs are off.' : `Next automatic run: ${when(new Date(next).toISOString())}${next <= Date.now() + 60_000 ? ' (due now, while a tab is open)' : ''}.`),
    h('div', { class: 'row' }, h('button', { class: 'sg on', type: 'button', disabled: !pl.run.length, onclick: onRun }, 'Run these now'), h('button', { class: 'sg', type: 'button', onclick: onClose }, 'Close preview')));
}

/** A manual run that could pass the daily limit: run it anyway, this once, or not. */
export function overrideBox(ask: OverrideAsk, cap: number, { onRun, onCancel }: { onRun: () => void; onCancel: () => void }) {
  return h('section', { class: 'rpreview', role: 'alertdialog', 'aria-label': 'Over the daily limit' },
    h('p', null, h('span', { class: 'hl warn' }, '● '), `${ask.reason}. This run is estimated at ${range(ask.low, ask.high)}, with ${fine(Math.max(0, cap - ask.spent))} of today’s ${usd(cap)} left.`),
    h('p', { class: 'mut hint' }, 'Running anyway applies to this run only; automatic runs still stop at the limit. Anthropic bills what the run actually uses.'),
    h('div', { class: 'row' }, h('button', { class: 'sg on', type: 'button', onclick: onRun }, 'Run anyway, this once'), h('button', { class: 'sg', type: 'button', onclick: onCancel }, 'Don’t run')));
}

const STATE: Record<RunState, string | null> = { reserved: 'waiting', started: 'running', finished: null, released: 'skipped', expired: 'freed', abandoned: 'unknown' };

/** Recent runs with their actual usage; `only` limits it to one provider. */
export function runsTable(runs: ResearchRun[], providers: Pick<Provider, 'id' | 'name'>[], { only = null, limit = 20 }: { only?: string | null; limit?: number } = {}) {
  const list = runs.filter((r) => !only || r.provider_id === only).slice(0, limit);
  if (!list.length) return h('p', { class: 'mut' }, 'No runs in the last 14 days.');
  const name = (id: string) => providers.find((p) => p.id === id)?.name ?? id;
  return h('div', { class: 'tw' }, h('table', { class: 'rtab' },
    h('thead', null, h('tr', null, ['When', only ? null : 'Provider', 'Outcome', 'Input', 'Output', 'Cache', 'Cost', 'Kept · unique'].filter(Boolean).map((t) => h('th', null, t)))),
    h('tbody', null, list.map((r) => {
      const st = STATE[r.state];
      const outcome = st ? h('span', { class: 'hl', title: r.skip_reason ?? (r.state === 'abandoned' ? 'Started but never reported back: it may have been billed' : '') }, `${st}${r.skip_reason ? `: ${r.skip_reason}` : ''}`)
        : r.ok ? h('span', { class: 'hl ok' }, `ok · ${num(r.results ?? 0)} found`) : h('span', { class: 'hl bad', title: r.error ?? '' }, 'failed');
      const tok = (n: number | null | undefined) => (n === null || n === undefined ? '–' : num(n));
      return h('tr', null,
        h('td', null, when(r.dispatched_at ?? r.started_at)),
        only ? null : h('td', null, name(r.provider_id)),
        h('td', null, outcome),
        h('td', { class: 'm' }, tok(r.input_tokens)), h('td', { class: 'm' }, tok(r.output_tokens)), h('td', { class: 'm' }, tok(r.cache_tokens)),
        h('td', { class: 'm' }, r.usd === null || r.usd === undefined ? '–' : fine(r.usd)),
        h('td', { class: 'm' }, r.kept === null || r.kept === undefined ? '–' : `${r.kept} · ${r.unique_new ?? '–'}`));
    }))));
}

/** What each provider adds, over 14 days, with denominators; ranked only with enough history. */
export function evalSection(providers: Provider[], { local = false } = {}) {
  const list = providers.map((p) => ({ id: p.id, p, report: report(p.stats) }));
  const order = rank(list);
  const sorted = [...list].sort((a, b) => {
    const ia = order.indexOf(a.id), ib = order.indexOf(b.id);
    return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib) || a.p.name.localeCompare(b.p.name);
  });
  const since = list.map((x) => x.report.since).filter(Boolean).sort()[0];
  const row = ({ p, report: r }: { p: Provider; report: ProviderReport | EmptyReport }) => {
    const rankNo = order.indexOf(p.id);
    if (r.state === 'none') return h('tr', null, h('td', null, p.name), h('td', { colspan: '7', class: 'mut' }, r.skipped ? `Not contacted · ${r.skipped} skipped (not errors)` : 'No runs yet'));
    return h('tr', null,
      h('td', null, rankNo >= 0 ? `${rankNo + 1}. ` : '', p.name),
      h('td', { class: 'm', title: `${r.runs} contacted, ${r.skipped} skipped, ${r.unknown} never reported back` }, `${r.runs}${r.skipped ? ` (+${r.skipped} skipped)` : ''}`),
      h('td', { class: 'm', title: `${r.errors} of ${r.finished} finished runs failed` }, `${pctOf(r.failureRate)} of ${r.finished}`),
      h('td', { class: 'm' }, r.medianMs ? `${(r.medianMs / 1000).toFixed(1)} s` : '–'),
      h('td', { class: 'm', title: `${r.unique} unique of ${r.eligible} eligible, over ${r.evaluated} compared runs` }, r.state === 'empty' ? 'no eligible results' : `${r.unique} of ${r.eligible}`),
      h('td', { class: 'm', title: `Duplicates ${pctOf(r.dupeShare)} · unclear location ${pctOf(r.unresolvedShare)} of eligible; closed ${pctOf(r.staleShare)} of ${r.results} returned` }, `${pctOf(r.dupeShare)} · ${pctOf(r.unresolvedShare)} · ${pctOf(r.staleShare)}`),
      h('td', { class: 'm' }, r.costPerUnique === null ? '–' : fine(r.costPerUnique)),
      h('td', null, r.state === 'ok' ? h('span', { class: 'hl ok' }, 'compared') : h('span', { class: 'hl', title: `Needs ${MIN_RUNS} compared runs and ${MIN_ELIGIBLE} eligible results` }, 'too little history')));
  };
  return h('section', null,
    h('h3', { class: 'h' }, 'What each provider adds'),
    h('p', { class: 'mut hint' }, `${since ? `Since ${new Date(since).toLocaleDateString()}` : 'Last 14 days'}. Unique: eligible roles only this provider found, that no other provider, earlier run or Borderless already had, whatever order providers ran in. Skipped providers are not errors. Providers are ranked only with ${MIN_RUNS}+ compared runs and ${MIN_ELIGIBLE}+ eligible results.`),
    h('div', { class: 'tw' }, h('table', { class: 'rtab' },
      h('thead', null, h('tr', null, ['Provider', 'Runs', 'Failed', 'Median', 'Unique of eligible', 'Dupes · unclear · closed', 'Per unique role', ''].map((t) => h('th', null, t)))),
      h('tbody', null, sorted.map(row)))),
    h('p', { class: 'mut hint' }, local ? 'These counts are kept in this browser only.' : 'Only counts are kept on the server, never the roles. A new provider is proposed only with documented terms, coverage these do not have, and someone to maintain it.'));
}
