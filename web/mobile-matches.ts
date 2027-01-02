// The phone's ✦ Matches: the same roles, states and order as on the desktop (matches.ts works them out, #538), as cards
// for touch. Scoring a shortlist and the reasons behind each state stay on the wide screen.

import { h, ext, fmtDay, num } from './dom.ts';
import { ageSelect, applyControl, customizeResume, customizeTip, jobFrom, quickApplyBtn } from './jobui.ts';
import { CATEGORIES, categoriesOf } from './categories.ts';
import { STALE_WHY, STATES } from './explain.ts';
import { icon } from './mobile-parts.ts';
import { openReport, reportsAllowed } from './report-button.ts';
import { itemAt } from './sure.ts';
import { durText } from './tracker.ts';
import { whereControl, whereNote } from './where.ts';
import type { AI } from './ai-ui.ts';
import type { Kid } from './dom.ts';
import type { Matches, MatchesPick, Row, Tier } from './matches.ts';
import type { Candidate, Elig } from './mobile-parts.ts';
import type { Tracker } from './tracker.ts';
import type { Company, Job, Profile } from './types.ts';

export interface PhoneMatchesContext {
  ai: AI;
  matches: Matches;
  tracker: Tracker;
  companyOf: (id: string) => Company | null;
  openCompany: (id: string) => void;
  openSettings: () => void;
  update: () => void;
  glyph: (c: Company) => HTMLElement;
  /** Said while the roles are on their way, or did not come. */
  loadingNote: () => HTMLElement;
  eligOf: (p: Candidate) => Elig;
  eligBadges: (e: Elig) => HTMLElement;
}
type View = HTMLElement & { cleanup?: () => void };
const PAGE = 40;

/** → a function that draws the view: `top` goes into its bar, `run` is the line about the AI's runs. */
export function phoneMatches({ ai, matches, tracker, companyOf, openCompany, update, glyph, loadingNote, eligOf, eligBadges }: PhoneMatchesContext) {
  const { picked: M, pick, results, isNew, isHid, isAway, toggleHidden } = matches;
  const coName = (p: { companies: string[] }) => p.companies.map((id) => companyOf(id)?.name ?? id).join(' / ');

  function view(top: Kid[], run: HTMLElement): View {
    const x = results();
    if (!x || !ai.data.open) return h('div', { class: 'view' }, h('header', { class: 'bar' }, top, run), h('div', { class: 'empty' }, loadingNote()));
    const { A, rows, tier, candidates, checked, scored, pages } = x;
    const chip = (on: boolean, label: string, onclick: () => void, title?: string) => h('button', { class: 'chip sm', type: 'button', title, 'aria-pressed': String(on), onclick }, label);
    const tog = (key: 'showInel' | 'newOnly' | 'hideApplied' | 'showHidden', label: string) => chip(M[key], label, () => pick({ [key]: !M[key] }));
    const note = whereNote(ai.profile, x.where);
    const bar = h('header', { class: 'bar' }, top,
      h('div', { class: 'big', style: { marginTop: '8px' } }, h('strong', { style: { fontSize: '36px' } }, num(rows.length)), h('span', null, 'matching roles')),
      h('div', { class: 'funnel' }, h('span', null, h('b', null, num(candidates.length)), ' title match'), h('span', null, h('b', null, num(candidates.length - rows.length)), ' hidden'),
        h('span', null, h('b', null, num(checked)), ' checked'), h('span', null, h('b', null, num(scored)), ' scored')),
      run,
      whereControl(ai.profile, (patch: Partial<Profile>) => ai.updateProfile(patch).then(() => update()), x.where, { chips: true }),
      note ? h('p', { class: 'hint', style: { margin: '4px 0 0' } }, note) : null,
      h('div', { class: 'chips' }, h('label', { style: { flex: 'none' } }, h('span', { class: 'vh' }, 'Sort'),
        h('select', { class: 'se', style: { height: '30px', fontSize: '13px', width: 'auto' }, onchange: (e: Event & { target: HTMLSelectElement }) => pick({ first: e.target.value as MatchesPick['first'] }) },
          ([['best', 'Best match'], ['new', 'Newest'], ['company', 'Company']] as const).map(([v, t]) => h('option', { value: v, selected: M.first === v }, t)))),
        scored ? ([['all', 'Everything', 'Every role that passes your title filters, scored or not'], ['scored', 'Scored', 'Only roles with a current score'], ['ok', '60+'], ['good', '80+']] as [Tier, string, string?][])
          .map(([v, t, tip]) => chip(!M.state && tier === v, t, () => pick({ tier: v, state: null }), tip)) : null,
        tog('newOnly', 'New'), tog('hideApplied', 'Hide applied'), tog('showInel', 'Not open to you'), tog('showHidden', 'Show hidden')),
      ageSelect(M.age, (v) => pick({ age: v }), 'se'));
    const body = h('div', { class: 'mlist' });
    let shown = 0;
    const moreBtn = h('button', { class: 'more', type: 'button', onclick: () => grow() });
    function grow() {
      const next = rows.slice(shown, shown + PAGE);
      body.append(...next.map((r) => jobCard(r, isNew(r.p, A)))); shown += next.length;
      moreBtn.hidden = shown >= rows.length; moreBtn.textContent = `Show more · ${num(rows.length - shown)} left`;
    }
    grow();
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting) && shown < rows.length) grow(); }, { rootMargin: '800px' });
    io.observe(moreBtn);
    const v: View = h('div', { class: 'view' }, bar, body,
      rows.length ? null : h('p', { class: 'empty' }, candidates.length ? 'No roles match these toggles.' : 'No roles pass your title filters at the companies shown.'),
      pages.length ? h('div', { class: 'mxfoot' }, h('h2', { class: 'lbl' }, `From careers pages · ${pages.length}`), pages.map(({ r, company, url }) => h('p', { class: 'hint', 'data-job': `${r.title} ${url}` },
        h('span', { 'data-job-title': r.title }, ext(url, r.title) ?? r.title), ' · ', h('button', { class: 'lk', type: 'button', onclick: () => openCompany(company) }, companyOf(company)?.name ?? company), r.location ? ` · ${r.location}` : ''))) : null,
      h('div', { class: 'mxfoot' }, moreBtn, h('p', { class: 'hint', style: { margin: 0 } }, 'Dashed badges come from the location text only. With your Claude API key (⚙ settings), Claude reads each posting to check where it can be done from and scores it against your profile.')));
    v.cleanup = () => io.disconnect();
    return v;
  }

  function score({ fit, old, state }: Row) {
    if (fit) return h('div', { class: `score s${fit.score >= 80 ? 'hi' : fit.score >= 60 ? 'mid' : 'lo'}`, title: `${fit.verdict ?? ''} · scored by ${fit.model ?? 'Claude'}` }, fit.score, h('small', null, 'FIT'));
    const [name, tip] = STATES[state];
    return h('div', { class: 'score sna', title: old ? `${name}: ${old.fit.score} was given before ${STALE_WHY[old.why]}. ${tip}.` : `${name}. ${tip}.` }, old ? h('s', null, old.fit.score) : state === 'ineligible' ? '✕' : '—');
  }
  function jobCard(row: Row, fresh: boolean) {
    const { fit } = row, p: Candidate = row.p;
    const ap = tracker.isApplied({ id: p.id }), hid = isHid(row.p), gone = p.companies.some(isAway);
    const cats = (p._cats ??= categoriesOf(p.title)).slice(0, 2).map((i) => itemAt(CATEGORIES, i).label);
    const type = /\bcontract(or)?\b/i.test(p.title) ? 'Contract' : /\bpart[- ]time\b/i.test(p.title) ? 'Part-time' : /\bfreelanc/i.test(p.title) ? 'Freelance' : null;
    const [employer = ''] = p.companies, c = companyOf(employer), job = jobFrom(p, { companyName: coName(p) });
    return h('article', { class: 'job' + (ap ? ' ap' : '') + (hid ? ' hid' : ''), 'data-job': String(p.id) },
      h('button', { class: 'co', type: 'button', onclick: () => openCompany(employer) }, c ? glyph(c) : null, h('span', { class: 't' }, coName(p))),
      score(row),
      h('button', { class: 'jt', 'data-job-title': p.title, type: 'button', onclick: () => ai.openPosting(p.id) }, p.title),
      h('div', { class: 'meta' }, fresh ? h('span', { class: 'new' }, 'new') : null, cats.map((t) => h('span', { class: 'pill' }, t)), h('span', { class: 'pill', title: type ? 'From the job title' : 'Employment type not stated on the board' }, type ?? 'Type n/s'),
        h('span', null, p.location || 'Location not given'), h('span', { class: 'dot m' }, fmtDay(p.firstSeen))),
      eligBadges(eligOf(p)),
      fit?.summary ? h('p', { class: 'why' }, fit.summary) : null,
      fit && (fit.strengths?.length || fit.gaps?.length) ? h('div', { class: 'pc' }, (fit.strengths ?? []).map((s) => h('span', { class: 'pro' }, '+ ', s)), (fit.gaps ?? []).map((s) => h('span', { class: 'con' }, '− ', s))) : null,
      h('div', { class: 'acts' },
        h('button', { class: 'ab', type: 'button', onclick: () => ai.openPosting(p.id) }, icon('doc'), 'Read'),
        applyControl(job, { tracker, onChange: () => update(), cls: 'ab apply' }),
        ap ? null : quickApplyBtn(job, 'ab'),
        h('button', { class: 'ab', type: 'button', title: customizeTip(), onclick: () => customizeResume(job) }, 'Customize résumé'),
        h('span', { class: 'sp' }),
        h('button', { class: 'ab', 'data-act': 'applied', type: 'button', 'aria-pressed': String(ap), 'aria-label': ap ? 'Applied' : 'Mark applied', onclick: () => { tracker.setApplied({ id: p.id, title: p.title, company: p.companies[0], companyName: coName(p), url: p.url ?? null, cats: p.cats ?? [] }, !ap); update(); } }, icon('check'), ap ? 'Applied' : h('span', { class: 'wide' }, 'Mark applied')),
        h('button', { class: 'ab', 'data-act': 'hide', type: 'button', 'aria-label': gone ? 'Unhide employer' : hid ? 'Unhide' : 'Hide', 'aria-pressed': String(hid), onclick: () => toggleHidden(row.p) }, icon(hid ? 'eye' : 'hide'))),
      trackRow(job, ap));
  }

  /** ☆ Save, ⏱ Prep and ⚑ Report, as on the desktop's job rows (jobui.ts), sized for touch (#149). */
  function trackRow(job: Job, applied: boolean) {
    const r = tracker.get(job);
    const saved = !!r?.savedAt, running = !!r?.prepAt, ms = tracker.prepMs(r);
    const rep = r?.reported;
    return h('div', { class: 'acts acts2' },
      applied ? null : h('button', { class: 'ab', 'data-act': 'save', type: 'button', 'aria-pressed': String(saved), title: saved ? 'Saved in Applications. Tap to unsave.' : 'Save it to Applications without applying (this browser only)',
        onclick: () => { tracker.setSaved(job, !saved); update(); } }, icon('star', saved), saved ? 'Saved' : 'Save'),
      applied ? null : h('button', { class: 'ab', 'data-act': 'prep', type: 'button', 'aria-pressed': String(running), title: running ? 'Prep timer running: tap to pause' : 'Time your application. Stats show how long each one takes.',
        onclick: () => { tracker.prep(job); update(); } }, '⏱ ', running ? durText(ms) : ms ? `Prep ${durText(ms)}` : 'Prep'),
      h('span', { class: 'sp' }),
      !reportsAllowed() ? null : h('button', { class: 'ab', type: 'button', 'aria-pressed': String(!!rep), title: 'Should this role not be here? Report it (hybrid, office, dead link…)',
        onclick: () => openReport(job, { tracker, onChange: () => update() }) }, '⚑ ', rep ? 'Reported' : 'Report'));
  }
  return view;
}
