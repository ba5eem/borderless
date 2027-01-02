// The Matches view (issue #168): every role that passes your free title filters, not only the
// ones Claude scored, each in one visible state (strong fit, worth a look, low fit, score out of
// date, not scored, location unchecked, not open to you) and with its reasons kept apart:
// where you can work from, what the posting says, what you asked for, and Claude's opinion.
// Scoring is optional and per shortlist: the roles on screen, with the model and the cost shown
// before anything is sent. Everything here stays in this browser.

import { h, ext, fmtDay, usd, num } from './dom.ts';
import type { Kid } from './dom.ts';
import { labelKey, fitKey, costText } from './run.ts';
import { ageShows } from './age.ts';
import { ageSelect, jobActions, jobFrom, appliedBefore, freshClass, ageText, factChips } from './jobui.ts';
import { whereReason, staleFits, STALE_WHY, postingFacts, preferenceReasons, contradictions, matchState, STATES } from './explain.ts';
import { eligibility, textLabel } from './filters.ts';
import { loadBriefs, briefOf, onBriefs } from './links.ts';
import { whereTally, whereControl, whereNote } from './where.ts';
import { sentTo } from './llm/providers.ts';
import type { AiLabel, Day, Fit, Mine, OpenRole, OpenRoles, PageRead, PlacedJob, Profile } from './types.ts';
import type { Tracker } from './tracker.ts';
import type { Closeness, Order, Place } from './semantic/closeness.ts';
import type { MatchState, StaleFit } from './explain.ts';
import type { RunPlan } from './run.ts';

type Tier = keyof typeof TIER;
/** What Matches reads of the AI layer's state (ai-ui.ts). */
export interface MatchesState {
  open: OpenRoles | null;
  candidates: OpenRole[];
  labels: Map<string, AiLabel>;
  fits: Map<string, Fit>;
  profile: Profile;
  profHash: string;
  byId: Map<number, OpenRole>;
  pages: Map<string, PageRead>;
  lastVisit: Day | null;
  apiKey: string;
  status: string;
  currentPageHash?: (company: string) => string | null | undefined;
}
export interface MatchesContext {
  state: () => MatchesState;
  whereBadge: (label: AiLabel, job?: PlacedJob | null) => HTMLElement | null;
  companyName: (id: string) => string;
  selectCompany: (id: string) => void;
  openPosting: (id: number) => void;
  openSettings: (focus?: string) => void;
  openPrefs?: () => void;
  updateProfile: (patch: Partial<Profile>) => Promise<void>;
  closeness?: Closeness | null;
  tracker: Tracker;
  mine: () => Mine;
  saveMine: () => void;
  onChange: () => void;
  onTracked: () => void;
  preview: (list: OpenRole[]) => RunPlan;
  runPlan: (plan: RunPlan) => void;
  summary: () => string;
}
interface Row { p: OpenRole; label: AiLabel | null; fit: Fit | null; old: StaleFit | null; state: MatchState }

const RANK: Record<MatchState, number> = { good: 0, ok: 1, unscored: 2, stale: 3, unknown: 4, low: 5, ineligible: 6 };
const TIER: Record<'all' | 'scored' | 'ok' | 'good', MatchState[] | null> = { all: null, scored: ['good', 'ok', 'low'], ok: ['good', 'ok'], good: ['good'] };

/**
 * ctx: { state() → { open, candidates, labels, fits, profile, profHash, byId, pages, lastVisit, apiKey, status, currentPageHash },
 *        whereBadge, companyName, selectCompany, openPosting, openSettings, tracker, mine(), saveMine, onChange, onTracked,
 *        preview(list) → plan, runPlan(plan), summary() }
 */
export function createMatches(ctx: MatchesContext) {
  const M: { age: string; tier: Tier | null; state: MatchState | null; showInel: boolean; hideApplied: boolean; showHidden: boolean; newOnly: boolean; lim: number; why: Set<number>; preview: RunPlan | null } = { age: 'all', tier: null, state: null, showInel: false, hideApplied: true, showHidden: false, newOnly: false, lim: 60, why: new Set(), preview: null };
  let stale: { key: string | null; open?: OpenRoles | null; map: Map<number, StaleFit> } = { key: null, map: new Map() };
  // Links and facts that came in matter only while this view is on the page, not once you went elsewhere (#552).
  let head: HTMLElement | null = null;
  onBriefs(() => { if (head?.isConnected) ctx.onChange(); });

  function staleMap(A: MatchesState) {
    const key = `${A.fits.size}|${A.profHash}|${A.open?.length}`;
    if (stale.key !== key || stale.open !== A.open) stale = { key, open: A.open, map: staleFits(A.fits, A.byId, A.profHash) };
    return stale.map;
  }

  function rowsOf(A: MatchesState, counts: Partial<Record<MatchState, number>>, seen: { hidden: number }, where: ReturnType<typeof whereTally>, order: Order | null) {
    const st = staleMap(A), mine = ctx.mine();
    const tier = M.tier ?? (A.candidates.some((p) => A.fits.has(fitKey(p, A.profHash))) ? 'good' : 'all');
    const rows: Row[] = [];
    for (const p of A.candidates) {
      const label = A.labels.get(labelKey(p)) ?? null;
      // Worldwide first (where.ts): roles the Where filter hides are not counted in any state.
      if (!where.keep({ label, location: p.location, workplace: p.workplace, limit: p.limit })) continue;
      const fit = A.fits.get(fitKey(p, A.profHash)) ?? null;
      const old = fit ? null : st.get(p.id) ?? null;
      const state = matchState({ label, fit, stale: old, profile: A.profile, p });
      counts[state] = (counts[state] ?? 0) + 1;
      if (M.state ? state !== M.state : (state === 'ineligible' ? !M.showInel : TIER[tier] && !TIER[tier]!.includes(state))) continue;
      if (M.hideApplied && ctx.tracker.isApplied({ id: p.id })) continue;
      if (!M.showHidden && (mine.hidden[p.id] || ctx.tracker.isHidden({ id: p.id, companies: p.companies }))) { seen.hidden++; continue; }
      if (M.newOnly && A.lastVisit && p.firstSeen < A.lastVisit) continue;
      if (!ageShows(p, M.age)) continue;
      rows.push({ p, label, fit, old, state });
    }
    const place = (r: Row) => order?.get(r.p.id)?.place ?? Infinity;
    // A score says more than closeness; among roles without one, the closest come first (#299).
    rows.sort((a, b) => RANK[a.state] - RANK[b.state] || (b.fit?.score ?? b.old?.fit.score ?? -1) - (a.fit?.score ?? a.old?.fit.score ?? -1) || (order ? place(a) - place(b) || 0 : 0) || b.p.firstSeen.localeCompare(a.p.firstSeen));
    return { rows, tier };
  }

  function stateChip({ state, fit, old }: Row) {
    const [name, tip] = STATES[state];
    if (fit) return h('span', { class: `score big s${state === 'good' ? 'hi' : state === 'ok' ? 'mid' : 'lo'}`, title: `${name}: ${fit.verdict} · scored by ${fit.model}${fit.at ? ' on ' + fmtDay(fit.at) : ''}` }, fit.score);
    if (state === 'stale') return h('span', { class: 'score big st-stale', title: `${name}: ${old!.fit.score} was given before ${STALE_WHY[old!.why]}. ${tip}.` }, old!.fit.score);
    return h('span', { class: `score big st-${state}`, title: `${name}. ${tip}.` }, state === 'ineligible' ? '✕' : state === 'unknown' ? '?' : '–');
  }

  function closeLine(x: Place | undefined) {
    if (!x) return 'Not close to anything you have said about yourself.';
    return [`Number ${num(x.place)} of the roles that pass your filters. `, x.words.length ? `Its title shares ${x.words.join(', ')} with you. ` : '',
      x.line ? h('span', { class: 'mut' }, `Closest to: “${x.line.text}” (${x.line.what}).`) : null];
  }
  function explain({ p, label, fit, old, state }: Row, A: MatchesState) {
    const order = ctx.closeness?.order(A.candidates);
    const why = whereReason(label, A.profile, p);
    const b = briefOf(p.id);
    const facts = postingFacts(p, b);
    const prefs = preferenceReasons(p, A.profile);
    const line = (k: string, tip: string, ...kids: Kid[]) => h('div', { class: 'wl' }, h('span', { class: 'wk', title: tip }, k), h('span', { class: 'wv' }, ...kids));
    const model = fit ? [h('strong', null, `${fit.score} · ${fit.verdict}`), ` ${fit.summary} `, h('span', { class: 'mut' }, `Scored by ${fit.model}${fit.at ? ' on ' + fmtDay(fit.at) : ''} for your current profile and this version of the posting.`)]
      : old ? [h('s', null, String(old.fit.score)), ` Out of date: scored before ${STALE_WHY[old.why]}, so it is not used. `, h('span', { class: 'mut' }, `Earlier summary: ${old.fit.summary}`)]
        : state === 'ineligible' ? 'Not scored: the place it is limited to rules it out.'
          : [`Not scored. `, h('span', { class: 'mut' }, A.apiKey ? 'Use “Score these” above to have it scored.' : 'Scoring needs your own AI key; everything else here works without it.')];
    return h('div', { class: 'why4' },
      line('Where', 'Eligibility: whether you can be hired from where you are. Checked by Claude or the owner, or read from the location line.', why.text, ' ', h('span', { class: 'mut' }, why.evidence, ' · ', why.srcText)),
      line('Posting', 'Facts read from the posting itself, no AI', facts.known.length ? facts.known.join(' · ') : 'Nothing read yet.',
        facts.missing.length ? h('span', { class: 'mut' }, ` · Not stated: ${facts.missing.join(', ')}`) : null, !facts.loaded ? h('span', { class: 'mut' }, ' · loading…') : null),
      line('You asked', 'From your ⚙ Preferences: role types, title words, skills and stack', prefs.join(' · '), ' ',
        ctx.openPrefs ? h('button', { class: 'lk sm', type: 'button', onclick: () => ctx.openPrefs!() }, 'Edit in Preferences') : null),
      order ? line('Close to you', 'Worked out in this browser from the title, your profile and your main résumé. No key, nothing sent.', ...[closeLine(order.get(p.id))].flat()) : null,
      line('AI', 'Model judgment: the AI’s reading of the posting against your profile. An opinion, not a fact.', ...[model].flat()));
  }

  function item(r: Row, A: MatchesState) {
    const { p, label, fit, state } = r;
    const mine = ctx.mine();
    const hid = !!mine.hidden[p.id];
    const gone = p.companies.filter((id) => ctx.tracker.data.away[id]); // employers you hid (#362)
    const isNew = A.lastVisit && p.firstSeen >= A.lastVisit;
    const fr = freshClass({ firstSeen: p.firstSeen });
    const job = jobFrom(p, { companyName: p.companies.map(ctx.companyName).join(' / ') });
    const ap = ctx.tracker.isApplied(job);
    const b = briefOf(p.id);
    const conflicts = contradictions(label, p, b);
    const open = M.why.has(p.id);
    return h('div', { class: `match ${fr.cls} m-${state}` + (ap ? ' ap' : '') + (hid ? ' hid' : ''), 'data-job': String(p.id) },
      stateChip(r),
      h('div', { class: 'mb' },
        h('div', { class: 'mt', 'data-job-title': p.title, title: fr.tip }, h('a', { href: `/api/postings/${p.id}`, class: 'jl fresh-t', onclick: (ev: MouseEvent) => { ev.preventDefault(); ctx.tracker.open(job, 'read'); ctx.openPosting(p.id); } }, p.title),
          ' ', h('button', { class: 'co', onclick: () => ctx.selectCompany(p.companies[0]) }, p.companies.map(ctx.companyName).join(' / ')),
          ' ', h('span', { class: `stk k-${state}`, title: STATES[state][1] }, STATES[state][0]),
          isNew ? h('span', { class: 'st new' }, 'new') : null),
        h('div', { class: 'meta mut' }, label ? ctx.whereBadge(label, p) : textBadge(p, A.profile), ' ', p.location ?? '',
          h('span', { class: 'm', title: fr.tip }, ` · seen ${fmtDay(p.firstSeen)} · ${ageText(fr.age)}`), ' ', appliedBefore(ctx.tracker, p.companies[0], { exceptKey: String(p.id) })),
        b ? factChips(b.facts, { profile: A.profile, platform: b.platform }) : null,
        fit ? [h('div', { class: 'sum' }, fit.summary), h('div', { class: 'pc' }, fit.strengths.map((s) => h('span', { class: 'pro' }, '+ ', s)), fit.gaps.map((s) => h('span', { class: 'con' }, '− ', s)))] : null,
        conflicts.map((c) => h('div', { class: 'conflict', role: 'note' }, '⚠ ', c.text, ' ', h('span', { class: 'mut' }, c.source), ' ',
          h('span', { class: 'mut' }, 'Eligibility is left as checked; report it to have it corrected.'))),
        h('button', { class: 'lk sm whyb', type: 'button', 'aria-expanded': String(open), onclick: () => { if (open) M.why.delete(p.id); else M.why.add(p.id); ctx.onChange(); } }, open ? 'Why ▾' : 'Why ▸'),
        open ? explain(r, A) : null),
      h('div', { class: 'ma' },
        jobActions(job, { tracker: ctx.tracker, openPosting: ctx.openPosting, onChange: () => { ctx.onTracked(); ctx.onChange(); }, reportReason: conflicts[0]?.reason }),
        gone.length ? h('button', { class: 'jb', type: 'button', title: 'You hid this employer. Show its roles again.', onclick: () => { for (const id of gone) ctx.tracker.setAway(id, false); ctx.onChange(); } }, 'Unhide employer')
          : h('button', { class: 'jb', 'aria-pressed': String(hid), title: hid ? 'Show again' : 'Hide this role', onclick: () => { if (hid) delete mine.hidden[p.id]; else mine.hidden[p.id] = true; ctx.saveMine(); ctx.onChange(); } }, hid ? 'Unhide' : 'Hide')));
  }
  // The badge of a role no one has checked: read from the location line, drawn dashed.
  function textBadge(p: OpenRole, profile: Profile) {
    const l = textLabel(p), w = whereReason(null, profile, p);
    const t = l.scope === 'worldwide' ? 'Worldwide' : l.scope === 'unclear' ? 'Location not stated' : l.scope === 'onsite_or_hybrid' ? 'Office' : l.regions!.join(', '); // textLabel names them for every other scope
    return h('span', { class: `where e-${w.e} txt`, title: `${w.text}\n${w.evidence}\n${w.srcText}` }, t.length > 48 ? t.slice(0, 46) + '…' : t);
  }

  /** The scoring offer for the roles on screen: model, count and cost first; nothing is sent until you say so. */
  function scorePanel(rows: Row[], A: MatchesState) {
    const todo = rows.slice(0, M.lim).filter((r) => r.state === 'unscored' || r.state === 'stale' || r.state === 'unknown').map((r) => r.p);
    if (!todo.length) return null;
    if (!A.apiKey) return h('div', { class: 'mscore mut' }, `${num(todo.length)} role${todo.length === 1 ? '' : 's'} on screen not scored. Scoring is optional and needs your own AI key (Claude or another); filters, reasons, Read, Open posting and saving work without it. `, h('button', { class: 'lk', type: 'button', onclick: () => ctx.openSettings('key') }, 'Add a key'));
    if (A.status === 'running') return null;
    if (!M.preview) return h('div', { class: 'mscore' }, h('button', { class: 'sg sm on', type: 'button', title: 'See the model and the cost first', onclick: () => { M.preview = ctx.preview(todo); ctx.onChange(); } }, `✦ Score these ${num(todo.length)}…`),
      h('span', { class: 'mut' }, ' Only the roles on screen that are unscored, out of date or not location-checked.'));
    const pl = M.preview;
    return h('div', { class: 'mscore pv', role: 'group', 'aria-label': 'Scoring preview' },
      h('span', null, h('strong', null, `Score ${num(pl.candidates.length)} roles`), ': ',
        pl.needLabel.length ? `${num(pl.needLabel.length)} location checks with ${pl.models.labels}, ` : '',
        `about ${num(pl.fitGuess)} fit scores with ${pl.models.fits} · `, h('strong', null, costText(pl)),
        h('span', { class: 'mut' }, `. Sent to ${sentTo()} with your key: each posting’s text and your profile. Nothing goes to Borderless.`)),
      h('button', { class: 'sg sm on', type: 'button', onclick: () => { const p = M.preview; M.preview = null; ctx.runPlan(p!); } }, 'Score them'),
      h('button', { class: 'sg sm', type: 'button', onclick: () => { M.preview = null; ctx.onChange(); } }, 'Cancel'));
  }

  function view() {
    const A = ctx.state();
    if (!A.open) return [h('p', { class: 'empty' }, 'Loading roles…')];
    const counts: Partial<Record<MatchState, number>> = {}, seen = { hidden: 0 };
    const where = whereTally(A.profile);
    const order = ctx.closeness?.order(A.candidates) ?? null;
    const { rows, tier } = rowsOf(A, counts, seen, where, order);
    const checked = A.candidates.filter((p) => A.labels.has(labelKey(p))).length;
    const seg = (opts: [tier: Tier, text: string, tip?: string][]) => h('span', { class: 'segs' }, opts.map(([v, t, tip]) => h('button', { class: 'sg sm' + (!M.state && tier === v ? ' on' : ''), title: tip, 'aria-pressed': String(!M.state && tier === v), onclick: () => { M.tier = v; M.state = null; M.lim = 60; M.preview = null; ctx.onChange(); } }, t)));
    const tog = (key: 'showInel' | 'newOnly' | 'hideApplied' | 'showHidden', t: string) => h('button', { class: 'sg sm' + (M[key] ? ' on' : ''), 'aria-pressed': String(M[key]), onclick: () => { M[key] = !M[key]; M.lim = 60; M.preview = null; ctx.onChange(); } }, t);
    const legend = h('div', { class: 'mstates', role: 'group', 'aria-label': 'Show one state' }, (Object.entries(STATES) as [MatchState, string[]][]).map(([k, [name, tip]]) => counts[k]
      ? h('button', { class: `stk k-${k}` + (M.state === k ? ' on' : ''), type: 'button', 'aria-pressed': String(M.state === k), title: `${tip}. Click to show only these.`, onclick: () => { M.state = M.state === k ? null : k; M.lim = 60; M.preview = null; ctx.onChange(); } }, `${name} · ${num(counts[k]!)}`) : null));
    // Links and facts for the rows on screen (links.ts).
    const ids = rows.slice(0, M.lim).map((r) => r.p.id).filter((id) => !briefOf(id));
    if (ids.length) loadBriefs(ids).catch(() => {});

    // Roles Claude read from careers pages: no fit score (no description), shown if open to you.
    const pageItems: HTMLElement[] = [];
    for (const [key, v] of A.pages) {
      const [company, hash] = key.split(':');
      if (A.currentPageHash?.(company) !== hash) continue;
      for (const r of v.roles) {
        if (eligibility(r, A.profile) === 'no' || !where.keep({ label: r, location: r.location ?? '', workplace: null })) continue;
        // One you hid, or of an employer you hid, here too (#362).
        if (!M.showHidden && ctx.tracker.isHidden(jobFrom(r, { company, page: v.url }))) { seen.hidden++; continue; }
        pageItems.push(h('div', { class: 'match page', 'data-job': `${r.title} ${v.url ?? ''}` },
          h('span', { class: 'score big sna', title: 'Not scored: careers pages give no description' }, '–'),
          h('div', { class: 'mb' }, h('div', { class: 'mt', 'data-job-title': r.title }, ext(v.url, r.title) ?? r.title, ' ', h('button', { class: 'co', onclick: () => ctx.selectCompany(company) }, ctx.companyName(company))),
            h('div', { class: 'meta mut' }, ctx.whereBadge({ ...r, timezone: '', confidence: 'read from careers page', model: v.model }), ' ', r.location, r.team ? ` · ${r.team}` : ''))));
      }
    }

    return [
      head = h('div', { class: 'mhead' },
        h('div', null, h('strong', null, `${num(rows.length)} roles`), h('span', { class: 'mut' }, ` · ${num(A.open.length)} open → ${num(A.candidates.length)} pass your title filters → ${num(checked)} location-checked → ${ctx.summary()}`)),
        h('div', { class: 'mctl' }, seg([['all', 'Everything', 'Every role that passes your title filters, scored or not'], ['scored', 'Scored', 'Only roles with a current score'], ['ok', '60+'], ['good', '80+']]),
          tog('showInel', 'Not open to you'), tog('newOnly', 'New since last visit'), tog('hideApplied', 'Hide applied'), tog('showHidden', 'Show hidden'), ageSelect(M.age, (v) => { M.age = v; M.lim = 60; M.preview = null; ctx.onChange(); }))),
      h('div', { class: 'mhead2 opp-where' }, whereControl(A.profile, (patch: Partial<Profile>) => ctx.updateProfile(patch), where.hidden), whereNote(A.profile, where.hidden) ? h('span', { class: 'mut' }, ' ', whereNote(A.profile, where.hidden)) : null),
      ctx.closeness ? h('div', { class: 'mhead2 mclose' }, h('button', { class: 'sg sm' + (ctx.closeness.on ? ' on' : ''), type: 'button', 'aria-pressed': String(ctx.closeness.on), title: 'Compares each title with your profile and main résumé, by its words and by what it means. In this browser, no key. Downloads 4 MB the first time.', onclick: () => ctx.closeness!.set(!ctx.closeness!.on).then(() => ctx.updateProfile({})) }, '≈ Closest to you first'),
        h('span', { class: 'mut', role: 'status' }, !ctx.closeness.on ? ' Orders roles by what they are about, not only their words. Runs in this browser.' : order ? ' By your profile and main résumé. A score, where there is one, still comes first.' : ctx.closeness.error ? ` ${ctx.closeness.error}` : ' Comparing…')) : null,
      h('div', { class: 'mhead2' }, legend, scorePanel(rows, A)),
      rows.length ? rows.slice(0, M.lim).map((r) => item(r, A)) : h('p', { class: 'empty' }, A.candidates.length ? 'No roles match these filters. Try “Everything”.' : 'No open roles pass your title filters. Change them in ✦ Settings, or search every role in Opportunities.'),
      rows.length > M.lim ? h('button', { class: 'sg more', onclick: () => { M.lim += 60; ctx.onChange(); } }, `Show 60 more of ${num(rows.length - M.lim)}`) : null,
      seen.hidden ? h('p', { class: 'mut note', style: { margin: '10px 14px' } }, `${num(seen.hidden)} role${seen.hidden === 1 ? '' : 's'} you hid or reported, hidden. `,
        h('button', { class: 'lk', type: 'button', onclick: () => { M.showHidden = true; M.lim = 60; ctx.onChange(); } }, 'Show them')) : null,
      pageItems.length ? [h('h3', { class: 'h', style: { margin: '18px 14px 4px' } }, `From careers pages · ${pageItems.length}`), pageItems] : null,
    ];
  }
  return { view };
}
