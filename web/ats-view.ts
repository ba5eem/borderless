// How a full ATS scan looks (ats-report.ts says what is in it): on the free scanner (/ats-scanner) and, in the app, beside
// every résumé. At a glance the score, three fixes and the missing skills; the rest opens when asked for.

import { h, ext, num, fmtDay } from './dom.ts';
import { scanner } from './ats-scan.ts';
import { localDay } from './browser-safe.ts';
import { tipsFor } from './ats-tips.ts';
import { LEAST_ROLES, kindOf, wantedIn } from './demand.ts';
import type { AtsAsk } from './ats-worker.ts';
import type { AtsCheck, AtsFix, AtsView, CheckState } from './ats-report.ts';
import type { Demand } from './demand.ts';
import type { Kid } from './dom.ts';

/** What everyone should know before they read a score. */
export const ATS_NOTE = 'An estimate by this scanner’s own fixed rules. Every employer sets up its system differently and none publishes a score, so nobody can tell you the number theirs would give.';

const fold = (title: Kid, body: () => Kid, open = false) => {
  const el = h('details', { class: 'at-fold', open, ontoggle: () => { if (el.open && !el.children[1]) el.append(h('div', { class: 'at-in' }, body())); } }, h('summary', null, title));
  if (open) el.append(h('div', { class: 'at-in' }, body()));
  return el;
};
const level = (n: number | null) => (n === null ? '' : n >= 80 ? 'good' : n >= 60 ? 'fair' : 'poor');
const bar = (n: number | null) => h('span', { class: 'at-bar', 'aria-hidden': 'true' }, h('i', { class: level(n), style: { width: `${n ?? 0}%` } }));
const fixes = (list: AtsFix[]) => h('ol', { class: 'at-fixes' }, list.map((f) => h('li', null, h('strong', null, f.what), f.how ? h('p', null, f.how) : null,
  f.lines.length ? h('ul', { class: 'at-lines', 'aria-label': 'Where' }, f.lines.map((l) => h('li', null, l.length > 160 ? `${l.slice(0, 157)}…` : l))) : null)));
const chips = (names: Kid[]) => h('ul', { class: 'at-chips' }, names);

function head(v: AtsView): Kid {
  const parts = h('ul', { class: 'at-parts' }, v.parts.map((p) => h('li', null, h('div', { class: 'at-n' }, h('strong', null, p.label), h('span', { class: 'm' }, p.score === null ? '–' : p.score)), bar(p.score), h('p', null, p.about))));
  return h('div', { class: 'at-head' }, v.score !== null
    ? h('p', { class: 'at-score' }, h('b', { class: level(v.score) }, v.score), h('span', null, h('strong', null, 'out of 100 for this job'), ' ', 'An estimate, not any employer’s score.'))
    : h('p', { class: 'at-noscore' }, v.posting ? 'There was not enough in the job description to score the match. This is how the résumé itself reads, out of 100.' : 'How your résumé reads, out of 100. Scan it with a job description to see how well it matches that job.'), parts);
}
function skills(v: AtsView): Kid {
  const s = v.skills;
  if (!s) return null;
  const must = s.missing.filter((g) => g.must), nice = s.missing.filter((g) => !g.must), group = (title: string, names: Kid[]) => (names.length ? [h('h4', null, title), chips(names)] : null);
  const gap = (g: (typeof s.missing)[number]) => h('li', { class: g.must ? 'no' : '' }, g.name, g.near ? h('span', { class: 'mut' }, ' · something close to it is there') : null);
  return h('div', { class: 'at-s' }, h('h3', null, s.missing.length ? 'Skills this job names that your résumé doesn’t' : 'Skills this job names'),
    !s.missing.length && !s.listed.length && !s.shown.length ? h('p', null, 'No skills this scanner knows are named in the job description.') : null,
    s.missing.length ? h('p', { class: 'mut' }, 'Not found in the text, which doesn’t mean you lack them. Add one only if it’s true, and show where you used it.') : null,
    group('Required', must.map(gap)), group(must.length ? 'Also named' : 'Named in the job description', nice.map(gap)),
    group('Only listed: show where you used them', s.listed.map((n) => h('li', null, n))), group('Found', s.shown.map((n) => h('li', { class: 'yes' }, n))));
}
const HIT = { yes: 'Finds you', close: 'Only if it knows similar words', no: 'Misses you' } as const;
const STATE: Record<CheckState, string> = { fail: 'Fix', warning: 'Look at', pass: 'Fine', skipped: 'Not checked' };
const ORDER: CheckState[] = ['fail', 'warning', 'pass', 'skipped'];
const checkRow = (c: AtsCheck) => h('li', { class: c.state }, h('span', { class: 'at-st' }, STATE[c.state]), h('span', null, c.name, c.say ? h('span', { class: 'mut' }, ` · ${c.say}`) : null));

/** The whole report. `demand`: what jobs ask for, put in where it belongs (demandPart). */
export function atsReport(v: AtsView, demand: Kid = null): HTMLElement {
  if (v.blocked) return h('div', { class: 'at' }, h('div', { class: 'at-stop', role: 'alert' }, h('strong', null, 'This file could not be read. '), v.blocked, h('p', null, 'A hiring system may have the same trouble with it. Save it again as a PDF or Word file from your word processor, or paste its text.')));
  const ran = v.checks.flatMap((g) => g.items).filter((c) => c.state !== 'skipped').length, r = v.read;
  return h('div', { class: 'at' }, head(v),
    v.english ? null : h('p', { class: 'at-warn' }, 'This résumé doesn’t seem to be in English. The checks of wording and skills work best in English, so take them lightly.'),
    h('div', { class: 'at-s' }, h('h3', null, v.fixes.length ? v.fixes.length === 1 ? 'Fix this first' : 'Fix these first' : 'Nothing to fix first'),
      v.fixes.length ? [fixes(v.fixes.slice(0, 3)), v.fixes.length > 3 ? fold(`${v.fixes.length - 3} more to look at`, () => fixes(v.fixes.slice(3))) : null] : h('p', null, 'None of the checks found a problem.')),
    skills(v), demand,
    h('div', { class: 'at-folds' },
      v.searches.length ? fold('Would a recruiter’s search find you?', () => [h('p', { class: 'mut' }, 'Searches someone could write from this job description. Recruiters write their own, and systems match words differently.'),
        h('ul', { class: 'at-search' }, v.searches.map((s) => h('li', { class: s.hit }, h('span', { class: 'at-st' }, HIT[s.hit]), h('span', null, h('code', null, s.query), s.gone.length && s.hit !== 'yes' ? h('span', { class: 'mut' }, ` · not found: ${s.gone.join(', ')}`) : null))))]) : null,
      fold('What a hiring system would read', () => [h('dl', { class: 'at-read' }, ([['Name', r.name], ['Email', r.emails.join(', ')], ['Phone', r.phones.join(', ')], ['Sections', r.sections.join(', ')], ['Jobs', r.jobs.length ? h('ul', null, r.jobs.map((j) => h('li', null, j))) : ''], ['Pages', r.pages]] as [string, Kid][])
        .map(([k, x]) => h('div', null, h('dt', null, k), h('dd', null, x || h('span', { class: 'mut' }, k === 'Pages' ? 'not known for this kind of file' : 'not found'))))), h('p', { class: 'mut' }, 'The text, in the order it comes out of the file:'), h('pre', { tabindex: '0', 'aria-label': 'The text as read' }, r.text)]),
      fold('What the hiring systems themselves advise', () => [['greenhouse', 'Greenhouse'], ['workable', 'Workable'], ['ashby', 'Ashby'], ['workday', 'Workday']].map(([key = '', name = '']) => { const t = tipsFor({ key, name });
        return [h('h4', null, name), h('ul', { class: 'at-tips' }, t.tips.map((x) => h('li', null, x.text, ' ', ext(x.source.url, `${x.source.label} ↗`))))]; })),
      fold(`Every check (${ran})`, () => [r.pasted ? h('p', { class: 'mut' }, 'Pasted text has no layout, so what depends on it was not checked. Upload the file to check that too.') : null,
        v.checks.map((g) => [h('h4', null, g.group), h('ul', { class: 'at-checks' }, [...g.items].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state)).map(checkRow))])])),
    h('p', { class: 'mut at-note' }, ATS_NOTE));
}

let loading: Promise<Demand> | null = null;
/** The summary of what jobs ask for: the same for everyone, so asking for it says nothing about you. */
export const loadDemand = () => (loading ??= fetch('/api/demand').then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json() as Promise<Demand>; }).catch((err) => { loading = null; throw err; }));

/** What the roles of one kind ask for now, beside a résumé. The kind is guessed from the titles, and can be changed. Empty when the summary cannot be had. */
export function demandPart({ titles, text }: { titles: (string | null | undefined)[]; text: string }): HTMLElement {
  const el = h('div', { class: 'at-s at-demand' }), list = h('div', null);
  const show = (d: Demand, key: string) => {
    const k = d.kinds.find((x) => x.key === key), want = k ? wantedIn(k, text) : [], gone = want.filter((w) => !w.have);
    list.replaceChildren(...(!k ? [h('p', { class: 'mut' }, 'Choose the kind of role you want.')] : !want.length ? [h('p', null, `No skill stands out in the ${num(k.roles)} roles of this kind.`)] : [
      h('p', null, `Named in ${num(k.roles)} open remote ${k.label} roles. `, gone.length ? h('strong', null, `${gone.length} of these ${want.length} ${gone.length === 1 ? 'is' : 'are'} not in your résumé.`) : h('strong', null, 'Your résumé names all of them.')),
      h('ul', { class: 'at-want' }, want.map((w) => h('li', { class: w.have ? 'yes' : 'no' }, h('span', null, w.label), h('span', { class: 'at-bar', 'aria-hidden': 'true' }, h('i', { style: { width: `${w.pct}%` } })), h('span', { class: 'm' }, `${w.pct}%`), h('span', { class: 'at-has' }, w.have ? 'In your résumé' : 'Not found')))),
      h('p', { class: 'mut' }, `Of the roles Borderless tracks on employers’ own job boards and whose text it could read, as of ${fmtDay(d.day)}. Not the whole job market.`)]));
  };
  loadDemand().then((d) => {
    if (!d.kinds.length) return;
    const own = kindOf(d, titles);
    const pick: HTMLSelectElement = h('select', { class: 'at-pick', 'aria-label': 'Kind of role', onchange: () => { show(d, pick.value); } }, own ? null : h('option', { value: '' }, 'Choose…'), d.kinds.filter((k) => k.roles >= LEAST_ROLES).sort((a, b) => a.label.localeCompare(b.label)).map((k) => h('option', { value: k.key, selected: k === own }, k.label)));
    el.append(h('div', { class: 'at-dh' }, h('h3', null, 'What jobs ask for right now'), pick), list);
    show(d, own?.key ?? '');
  }, () => { el.remove(); });
  return el;
}

let scan: ReturnType<typeof scanner> | null = null;
/** A full scan, for whoever shows a report. */
export async function fullScan(ask: Omit<AtsAsk, 'id' | 'day' | 'full'>): Promise<AtsView> {
  const { view } = await (scan ??= scanner())({ ...ask, day: localDay(), full: true });
  if (!view) throw new Error('The scan gave no answer.');
  return view;
}
/** In the app: a button that scans this résumé and shows the whole report under it. `ask` is read when pressed; null when there is nothing to scan. */
export function atsPanel(ask: () => Promise<Omit<AtsAsk, 'id' | 'day' | 'full'> | null> | Omit<AtsAsk, 'id' | 'day' | 'full'> | null, { start = false } = {}): HTMLElement {
  const out = h('div', { 'aria-live': 'polite' });
  const go = h('button', { class: 'sg sm', type: 'button', onclick: async () => {
    go.disabled = true; out.replaceChildren(h('p', { class: 'mut', role: 'status' }, 'Scanning…'));
    try {
      const a = await ask();
      if (!a) out.replaceChildren(h('p', { class: 'mut' }, 'There is no text to scan yet.'));
      else { const v = await fullScan(a); out.replaceChildren(atsReport(v, v.blocked ? null : demandPart({ titles: [v.title, ...v.titles], text: v.read.text }))); go.textContent = 'Scan again'; }
    } catch (err) { out.replaceChildren(h('p', { class: 'err', role: 'alert' }, (err as Error).message)); }
    go.disabled = false;
  } }, 'Full ATS report');
  if (start) go.click();
  return h('div', { class: 'at-panel', role: 'region', 'aria-label': 'Full ATS report' }, h('div', { class: 'row' }, go, h('span', { class: 'mut hint' }, 'Read in this browser by fixed rules. No AI, no cost.')), out);
}

/**
 * A report kept while what is around it is drawn again. Taken straight out of the page to go into the new drawing, it
 * would leave a gap for a moment, and the browser would move the page to make up for it: what you are reading jumps.
 * So an empty box as high stands in for it until the new drawing is in the page. The keyboard stays where it was too.
 */
export function kept(panel: HTMLElement): HTMLElement {
  if (!panel.isConnected) return panel;
  const at = document.activeElement, inside = at instanceof HTMLElement && panel.contains(at) ? at : null, stand = h('div', { class: panel.className });
  stand.style.height = `${panel.offsetHeight}px`;
  queueMicrotask(() => { if (stand.isConnected) { stand.replaceWith(panel); inside?.focus({ preventScroll: true }); } });
  return stand;
}
