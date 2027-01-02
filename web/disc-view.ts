// How a DISC reading looks (#398), wherever it is shown: beside a résumé in the app, on the Career page (disc-ui.ts) and on
// the free scanner (/disc). Draws what disc.ts counted; nothing is kept or sent from here.

import { h } from './dom.ts';
import { DIMS, DIM_ABOUT, DIM_KEYS, TRAITS, TRAIT_KEYS, analyze, besidePosting, besideWords, inputOf, readingOf, styleName, tipsFor, wishFor } from './disc.ts';
import type { Confidence, Dim, DiscResult, EvidenceKind, Trait } from './disc.ts';
import type { Kid } from './dom.ts';

/** Says whether a line is counted or only inferred. */
export const tag = (kind: 'fact' | 'idea', text: string, tip: string) => h('span', { class: `cp-k ${kind}`, title: tip }, text);
export const SURE: Record<Confidence, string> = { high: 'well supported', medium: 'some support', low: 'little support', none: 'not enough evidence' };
const KIND: Record<EvidenceKind, string> = { shown: 'You did it', said: 'You claim it', others: 'Someone else says it' };
export const lines = (n: number) => `${n} line${n === 1 ? '' : 's'}`;
export const quote = (s: string) => `“${s.length > 260 ? `${s.slice(0, 257)}…` : s}”`;
export const letter = (d: Dim) => h('b', { class: `dx-l ${d}`, 'aria-hidden': 'true' }, d);
/** What everyone should know before they read a percentage. */
export const NOTE = 'An estimate from the words alone, not a psychological test. It says nothing about how well you would do a job, and no mix is better than another.';

/** What is behind one of the four, for its tip: what it is, its score, the lines it rests on and each of its traits (#401). Pure. */
export const dimTip = (r: DiscResult, d: Dim): string => [
  `${d} · ${DIMS[d]}${r.shares ? `: ${r.shares[d]}% of the four` : ''}`,
  `${DIM_ABOUT[d].charAt(0).toUpperCase()}${DIM_ABOUT[d].slice(1)}.`,
  r.dims[d].lines ? `From ${lines(r.dims[d].lines)}, ${SURE[r.dims[d].confidence]}. Its traits, from 0 to 100:` : 'No line speaks of it.',
  ...(r.dims[d].lines ? TRAIT_KEYS.filter((t) => TRAITS[t][0] === d).map((t) => `${TRAITS[t][1]}: ${r.traits[t].lines ? `${r.traits[t].score}, ${lines(r.traits[t].lines)}` : 'not enough evidence'}`) : []),
].join('\n');
/** One bar for the four, for a list. Each part says more when pointed at or clicked; the keyboard gets all four at once. */
export const stack = (r: DiscResult) => { const of = r.shares; return of
  ? h('span', { class: 'dx-stack', role: 'img', tabindex: '0', 'data-tip-ask': '', 'aria-label': DIM_KEYS.map((d) => `${DIMS[d]} ${of[d]}%`).join(', '), title: DIM_KEYS.map((d) => dimTip(r, d).split('\n').slice(0, 2).join('\n')).join('\n\n') },
    DIM_KEYS.filter((d) => of[d]).map((d) => h('i', { class: d, title: dimTip(r, d), 'data-tip-ask': '', style: { width: `${of[d]}%` } }, of[d] >= 14 ? `${d} ${of[d]}` : '')))
  : h('span', { class: 'mut' }, 'Not enough evidence for percentages'); };
/** The four, each with its share and what is behind it. */
export const bars = (r: DiscResult) => h('ul', { class: 'dx-bars' }, DIM_KEYS.map((d) => h('li', { title: dimTip(r, d), 'data-tip-ask': '' }, letter(d), h('div', null,
  h('div', { class: 'dx-n' }, h('strong', null, DIMS[d]), h('span', { class: 'm' }, r.shares ? `${r.shares[d]}%` : '–')),
  h('span', { class: 'dx-bar' }, h('i', { class: d, style: { width: `${r.shares?.[d] ?? 0}%` } })),
  h('p', { class: 'mut' }, `${DIM_ABOUT[d]} · ${r.dims[d].lines ? `${lines(r.dims[d].lines)}, ${SURE[r.dims[d].confidence]}` : 'nothing found'}`)))));
/** Remembers which folds are open while the page around them is drawn again. */
export type Folds = Set<string>;
export const fold = (F: Folds, key: string, title: Kid, body: () => Kid) => {
  const el = h('details', { class: 'dx-fold', open: F.has(key), ontoggle: () => { if (el.open) { F.add(key); if (!el.children[1]) el.append(...wrap(body())); } else F.delete(key); } }, h('summary', null, title));
  if (F.has(key)) el.append(...wrap(body()));
  return el;
};
const wrap = (k: Kid) => [h('div', null, k)];
const proof = (r: DiscResult, t: Trait) => h('ul', { class: 'dx-proof' }, r.evidence.filter((e) => e.trait === t).map((e) => h('li', null, h('span', { class: 'dx-kind' }, KIND[e.kind]), ' ', quote(e.quote))));
/** Every trait with its score; each opens to the lines behind it. */
export const traits = (r: DiscResult, F: Folds, id: string) => h('ul', { class: 'dx-traits' }, TRAIT_KEYS.map((t) => {
  const [d, name] = TRAITS[t], x = r.traits[t], head = [letter(d), h('span', { class: 'dx-t' }, name), h('span', { class: 'dx-bar' }, h('i', { class: d, style: { width: `${x.score}%` } })), h('span', { class: 'm' }, x.lines ? String(x.score) : '–'), h('span', { class: 'mut' }, x.lines ? `${lines(x.lines)}, ${SURE[x.confidence]}` : 'not enough evidence')];
  return h('li', null, x.lines ? fold(F, `${id}:${t}`, head, () => proof(r, t)) : h('div', { class: 'dx-none' }, head));
}));
export const tips = (r: DiscResult): Kid => { const T = tipsFor(r); return T.length ? h('ul', { class: 'dx-tips' }, T.map((t) => h('li', null, t.quote ? h('p', { class: 'dx-q' }, quote(t.quote)) : null, h('p', null, t.text)))) : h('p', { class: 'mut' }, 'Nothing to suggest: what is there is shown by what you did.'); };
export const limits = (r: DiscResult): Kid => (r.limits.length ? h('ul', { class: 'dx-limits' }, r.limits.map((x) => h('li', null, x))) : null);
export const title = (r: DiscResult) => h('p', { class: 'dx-style' }, h('strong', null, styleName(r.style)), ' ', h('span', { class: 'mut' }, r.shares ? `${SURE[r.confidence]}: ${r.observed.texts ? lines(r.observed.signals) : `${r.observed.signals} of ${lines(r.observed.lines)}`} say something about how you work` : ''));

/** What the words may suggest about how you work, in short sentences. Null when there is too little to go on. */
export function suggests(r: DiscResult): Kid {
  const x = readingOf(r);
  if (!x) return null;
  const row = (t: string, ...k: Kid[]) => h('div', null, h('dt', null, t), h('dd', null, ...k));
  return h('div', { class: 'dx-read' }, h('h4', null, tag('idea', 'Estimate', 'Inferred from the words. Another reader may see it differently.'), ' What it may suggest'),
    h('dl', null, row('Strengths shown', x.strengths.length ? x.strengths.map((t) => TRAITS[t][1]).join(', ') : 'None with enough lines behind it yet.'), row('Communication', x.talk), row('Leading and working together', x.lead), row('Thinking and deciding', x.think),
      row('Possible blind spots', x.blind.length ? h('ul', null, x.blind.map((b) => h('li', null, b))) : 'All four show in the text.')));
}
/** A résumé for one role beside its posting (#568): what the posting's words ask more of, and the words that say so. `onWish`: takes the wish to where a new one is asked for. */
export interface Beside { posting: string; onWish?(wish: string): unknown }
function beside(r: DiscResult, { posting, onWish }: Beside): Kid {
  const x = besidePosting(r, posting), { asks, own } = besideWords(x), m = x.more;
  return h('div', { class: 'dx-beside', role: 'group', 'aria-label': 'Beside the posting' }, h('p', null, m ? h('strong', null, asks) : asks),
    m ? [h('ul', { class: 'dx-proof' }, m.traits.flatMap((t) => t.quotes.map((q) => h('li', null, h('span', { class: 'dx-kind' }, `The posting, ${TRAITS[t.t][1].toLowerCase()}`), ' ', quote(q))))),
      h('p', { class: 'mut' }, `${own}. Show more of it only where it is true of you: this compares words, and no mix is the right one for a job.`),
      onWish ? h('button', { class: 'sg sm', type: 'button', onclick: () => onWish(wishFor(m)) }, 'Ask for a new one with this') : null] : null);
}
/** Beside a résumé: the reading of the text as it is now. Kept apart from any ATS score. */
export function discCard(text: string, F: Folds = new Set(), posting: Beside | null = null): HTMLElement {
  const r = analyze(inputOf('resume', text));
  return h('section', { class: 'dx dx-card', 'aria-label': 'How it may come across' }, h('h3', { class: 'h' }, 'How it may come across (DISC)'), title(r), r.shares ? bars(r) : null, limits(r), posting ? beside(r, posting) : null,
    fold(F, 'traits', 'Traits, and the lines behind them', () => traits(r, F, 'card')), r.shares ? fold(F, 'reading', 'What it may suggest', () => suggests(r)) : null, fold(F, 'tips', 'Show more clearly what is true', () => tips(r)),
    h('p', { class: 'mut hint' }, `${NOTE} It has nothing to do with the ATS score. Every version is kept under Career.`));
}
/** The reading as a page of its own (/disc): the same parts as the card, with the short reading in sight. */
export function discReport(r: DiscResult, posting = ''): HTMLElement {
  const F: Folds = new Set();
  return h('div', { class: 'dx dx-page' }, title(r), r.shares ? bars(r) : null, limits(r), suggests(r), posting.trim() ? beside(r, { posting }) : null,
    fold(F, 'traits', 'Traits, and the lines behind them', () => traits(r, F, 'page')), fold(F, 'tips', 'Show more clearly what is true', () => tips(r)), h('p', { class: 'mut hint' }, NOTE));
}
