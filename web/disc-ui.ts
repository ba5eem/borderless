// The DISC reading on screen (#398): the card shown beside a résumé (Customize résumé, the job workspace,
// Résumés & letters) and the part of the Career page with every source, all of them together, two side by
// side, and what came before. The counting is in disc.ts, what is kept in disc-store.ts. Nothing is sent
// anywhere unless you press ✦ and then Send.

import { ext, h, usd, fmtDay } from './dom.ts';
import { confirmAction } from './ask.ts';
import { DIMS, DIM_ABOUT, DIM_KEYS, TRAITS, TRAIT_KEYS, analyze, besidePosting, besideWords, combine, compare, inputOf, numbersLine, readingOf, styleName, tipsFor, wishFor } from './disc.ts';
import { LINKEDIN, newest } from './disc-store.ts';
import { localDay } from './tracker.ts';
import { aiName, activeProvider, modelFor, sentTo } from './llm/providers.ts';
import { redact } from './redact.ts';
import type { Confidence, Dim, DiscResult, EvidenceKind, Trait } from './disc.ts';
import type { By, DiscStore, Scan } from './disc-store.ts';
import type { NumberedLine, PaidError } from './claude.ts';
import type { Documents } from './documents.ts';
import type { Kid } from './dom.ts';

const SURE: Record<Confidence, string> = { high: 'well supported', medium: 'some support', low: 'little support', none: 'not enough evidence' };
const KIND: Record<EvidenceKind, string> = { shown: 'You did it', said: 'You claim it', others: 'Someone else says it' };
const lines = (n: number) => `${n} line${n === 1 ? '' : 's'}`;
const quote = (s: string) => `“${s.length > 260 ? `${s.slice(0, 257)}…` : s}”`;
const letter = (d: Dim) => h('b', { class: `dx-l ${d}`, 'aria-hidden': 'true' }, d);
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
const stack = (r: DiscResult) => { const of = r.shares; return of
  ? h('span', { class: 'dx-stack', role: 'img', tabindex: '0', 'data-tip-ask': '', 'aria-label': DIM_KEYS.map((d) => `${DIMS[d]} ${of[d]}%`).join(', '), title: DIM_KEYS.map((d) => dimTip(r, d).split('\n').slice(0, 2).join('\n')).join('\n\n') },
    DIM_KEYS.filter((d) => of[d]).map((d) => h('i', { class: d, title: dimTip(r, d), 'data-tip-ask': '', style: { width: `${of[d]}%` } }, of[d] >= 14 ? `${d} ${of[d]}` : '')))
  : h('span', { class: 'mut' }, 'Not enough evidence for percentages'); };
/** The four, each with its share and what is behind it. */
const bars = (r: DiscResult) => h('ul', { class: 'dx-bars' }, DIM_KEYS.map((d) => h('li', { title: dimTip(r, d), 'data-tip-ask': '' }, letter(d), h('div', null,
  h('div', { class: 'dx-n' }, h('strong', null, DIMS[d]), h('span', { class: 'm' }, r.shares ? `${r.shares[d]}%` : '–')),
  h('span', { class: 'dx-bar' }, h('i', { class: d, style: { width: `${r.shares?.[d] ?? 0}%` } })),
  h('p', { class: 'mut' }, `${DIM_ABOUT[d]} · ${r.dims[d].lines ? `${lines(r.dims[d].lines)}, ${SURE[r.dims[d].confidence]}` : 'nothing found'}`)))));
/** Remembers which folds are open while the page around them is drawn again. */
export type Folds = Set<string>;
const fold = (F: Folds, key: string, title: Kid, body: () => Kid) => {
  const el = h('details', { class: 'dx-fold', open: F.has(key), ontoggle: () => { if (el.open) { F.add(key); if (!el.children[1]) el.append(...wrap(body())); } else F.delete(key); } }, h('summary', null, title));
  if (F.has(key)) el.append(...wrap(body()));
  return el;
};
const wrap = (k: Kid) => [h('div', null, k)];
const proof = (r: DiscResult, t: Trait) => h('ul', { class: 'dx-proof' }, r.evidence.filter((e) => e.trait === t).map((e) => h('li', null, h('span', { class: 'dx-kind' }, KIND[e.kind]), ' ', quote(e.quote))));
/** Every trait with its score; each opens to the lines behind it. */
const traits = (r: DiscResult, F: Folds, id: string) => h('ul', { class: 'dx-traits' }, TRAIT_KEYS.map((t) => {
  const [d, name] = TRAITS[t], x = r.traits[t], head = [letter(d), h('span', { class: 'dx-t' }, name), h('span', { class: 'dx-bar' }, h('i', { class: d, style: { width: `${x.score}%` } })), h('span', { class: 'm' }, x.lines ? String(x.score) : '–'), h('span', { class: 'mut' }, x.lines ? `${lines(x.lines)}, ${SURE[x.confidence]}` : 'not enough evidence')];
  return h('li', null, x.lines ? fold(F, `${id}:${t}`, head, () => proof(r, t)) : h('div', { class: 'dx-none' }, head));
}));
const tips = (r: DiscResult): Kid => { const T = tipsFor(r); return T.length ? h('ul', { class: 'dx-tips' }, T.map((t) => h('li', null, t.quote ? h('p', { class: 'dx-q' }, quote(t.quote)) : null, h('p', null, t.text)))) : h('p', { class: 'mut' }, 'Nothing to suggest: what is there is shown by what you did.'); };
const limits = (r: DiscResult): Kid => (r.limits.length ? h('ul', { class: 'dx-limits' }, r.limits.map((x) => h('li', null, x))) : null);
const title = (r: DiscResult) => h('p', { class: 'dx-style' }, h('strong', null, styleName(r.style)), ' ', h('span', { class: 'mut' }, r.shares ? `${SURE[r.confidence]}: ${r.observed.texts ? lines(r.observed.signals) : `${r.observed.signals} of ${lines(r.observed.lines)}`} say something about how you work` : ''));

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
    fold(F, 'traits', 'Traits, and the lines behind them', () => traits(r, F, 'card')), fold(F, 'tips', 'Show more clearly what is true', () => tips(r)),
    h('p', { class: 'mut hint' }, `${NOTE} It has nothing to do with the ATS score. Every version is kept under Career.`));
}

export interface DiscContext {
  disc: DiscStore;
  docs: Pick<Documents, 'list' | 'get' | 'open'>;
  getKey(): string;
  addSpend(usd: number): unknown;
  openKey(): unknown;
  /** Draws the page again. */
  redraw(): void;
}
const HISTORY = 10;
/** The part of the Career page. */
export function createDiscPart(ctx: DiscContext) {
  const U: { by: By; a: string; b: string; linkedin: string | null; from: string; ask: string; busy: string; note: string; error: string; all: boolean; est: Map<string, string> } = { by: 'rules', a: '', b: '', linkedin: null, from: '', ask: '', busy: '', note: '', error: '', all: false, est: new Map() };
  const F: Folds = new Set();
  const set = (p: Partial<typeof U>) => { Object.assign(U, p); ctx.redraw(); };
  const button = (text: Kid, onclick: () => unknown, cls = 'sg sm', more = {}) => h('button', { class: cls, type: 'button', onclick, ...more }, text);
  /** Your own résumés, not ones made for a role or turned off: these and LinkedIn are “you”. */
  const mine = () => ctx.docs.list('resume').filter((d) => d.text && !d.forJob && !d.off);
  const last = (ref: string, by: By) => newest(ctx.disc.data, (s) => s.ref === ref && s.by === by)[0];
  const when = (s: Scan) => fmtDay(localDay(s.at));
  /** All of them together, by one way of reading: the two are not mixed. */
  const together = (by = U.by) => combine([...mine().map((d) => d.id), ...(ctx.disc.data.linkedin ? [LINKEDIN] : [])].flatMap((ref) => last(ref, by)?.result ?? []));

  async function scanAll() {
    const before = Object.keys(ctx.disc.data.scans).length;
    try {
      for (const d of mine()) await ctx.disc.scanDoc(d);
      if (ctx.disc.data.linkedin) await ctx.disc.setLinkedIn(ctx.disc.data.linkedin.text, ctx.disc.data.linkedin.name);
      const n = Object.keys(ctx.disc.data.scans).length - before;
      set({ by: 'rules', error: '', note: n ? `${n} new reading${n === 1 ? '' : 's'}.` : 'Read again. Nothing changed since the last time, so the results are the same.' });
    } catch (err) { set({ error: `Could not be saved: ${(err as Error).message}` }); }
  }
  // ---------- with an AI ----------
  const numbered = (ref: string): NumberedLine[] => (ctx.disc.textOf(ref, ctx.docs)?.x.statements ?? []).map((s, i) => ({ n: i + 1, section: s.section, text: s.text })).slice(0, 400);
  async function askAi(ref: string) {
    set({ ask: ref, error: '', note: '' });
    const ai = await import('./claude.ts').catch(() => null);
    if (ai && U.ask === ref) { U.est.set(ref, activeProvider().local ? 'It costs nothing: the model runs on your computer.' : ai.priceKnown(ai.SONNET) ? `About ${usd(ai.behaviorCost(numbered(ref)))}.` : 'What it costs is not known: this model has no price in ✦ AI settings.'); ctx.redraw(); }
  }
  async function readAi(ref: string) {
    const key = ctx.getKey(), t = ctx.disc.textOf(ref, ctx.docs);
    if (!key || !t || U.busy) return;
    set({ busy: ref, ask: '', error: '', note: '' });
    const ai = await import('./claude.ts').catch(() => null);
    try {
      if (!ai) throw new Error('This part could not be loaded. Check your connection and try again.');
      const version = `${ai.BEHAVIOR_VERSION} ${modelFor(ai.SONNET)}`, had = await ctx.disc.known(t.x, version);
      let note = 'This text was read by this AI before, so nothing was sent.';
      if (had) await ctx.disc.keepAi(ref, t, version, had);
      else {
        const r = await ai.readBehavior(await ai.makeClient(key), numbered(ref));
        ctx.addSpend(r.usd);
        const s = await ctx.disc.keepAi(ref, t, version, r.evidence), lost = r.evidence.length - s.result.evidence.length;
        note = `Read by ${aiName()} for ${usd(r.usd)}.${lost ? ` ${lost} of its ${r.evidence.length} quotes ${lost === 1 ? 'was' : 'were'} not in the text or said twice, and left out.` : ''}`;
      }
      Object.assign(U, { by: 'ai', note });
    } catch (err) {
      const paid = (err as PaidError | undefined)?.usd; if (paid) ctx.addSpend(paid);
      U.error = redact(ai ? (await ai.describeError(err)).text : (err as Error).message, [key]);
    }
    set({ busy: '' });
  }

  // ---------- LinkedIn ----------
  /** To the text a file gave, once the page is drawn again: the button that was pressed is gone by then (#406). */
  let liText: HTMLTextAreaElement | null = null;
  const toText = () => requestAnimationFrame(() => requestAnimationFrame(() => { liText?.focus(); liText?.setSelectionRange(0, 0); }));
  async function pickLinkedIn(file: File) {
    try { const { readLinkedIn } = await import('./linkedin.ts'); set({ linkedin: await readLinkedIn(file), from: file.name, error: '', note: 'Look it over, then save it. Take out anything you do not want kept.' }); toText(); }
    catch (err) { set({ error: (err as Error).message }); }
  }
  function linkedInBox(): Kid {
    if (U.linkedin === null) return null;
    const have = ctx.disc.data.linkedin;
    const area = h('textarea', { class: 'inp', id: 'dx-li', rows: '12', placeholder: 'Headline\n…\n\nAbout\n…\n\nExperience\n…', oninput: () => { U.linkedin = area.value; save.disabled = !area.value.trim(); } });
    area.value = U.linkedin; liText = area;
    const pick = h('input', { type: 'file', class: 'vh', id: 'dx-file', accept: '.zip,.csv,.pdf,.txt,.md', onchange: () => { const f = pick.files?.[0]; if (f) pickLinkedIn(f); } });
    const save = button('Save and read it', async () => {
      try { await ctx.disc.setLinkedIn(area.value.trim().slice(0, 200_000), U.from || 'typed'); set({ linkedin: null, error: '', note: 'Your LinkedIn text is saved in this browser and read.' }); }
      catch (err) { set({ error: `Could not be saved: ${(err as Error).message}` }); }
    }, 'sg sm on', { disabled: !U.linkedin.trim() });
    return h('div', { class: 'dx-li', role: 'group', 'aria-label': 'Your LinkedIn profile' }, h('h4', null, 'Your LinkedIn profile'),
      h('p', null, 'LinkedIn shows a whole profile only to someone signed in to LinkedIn, and its rules do not let other sites read it. So Borderless does not go there: you bring the text. The quickest way first:'),
      h('ol', null, h('li', null, h('strong', null, 'The PDF, about a minute: '), ext('https://www.linkedin.com/in/me/', 'open your profile ↗'), ', then Resources (or More) → Save to PDF, and pick that file here.'),
        h('li', null, h('strong', null, 'By hand: '), 'copy the parts you want and paste them below, each under its heading.'),
        h('li', null, h('strong', null, 'The data export, which can take LinkedIn a day: '), ext('https://www.linkedin.com/mypreferences/d/download-my-data', 'get a copy of your data ↗'), ', then pick the .zip it sends you. Only the files of your profile in it are read, not messages or contacts.')),
      h('div', { class: 'row' }, pick, h('label', { class: 'sg sm', for: 'dx-file' }, 'Pick a file')),
      h('label', { class: 'fld', for: 'dx-li' }, h('span', { class: 'lbl' }, 'The text that is kept and read'), area),
      h('div', { class: 'row' }, save, button('Cancel', () => set({ linkedin: null, note: '', error: '' })),
        have ? button('Remove it and its readings', async () => { if (await confirmAction('Remove your LinkedIn text and every reading of it from this browser?', { yes: 'Remove', danger: true })) { await ctx.disc.removeLinkedIn(); set({ linkedin: null, note: 'Your LinkedIn text and its readings are gone from this browser.' }); } }, 'lk') : null,
        h('span', { class: 'mut' }, 'Kept in this browser only.')));
  }

  // ---------- the parts ----------
  function sources(): Kid {
    const key = ctx.getKey(), rows = [...mine().map((d) => ({ ref: d.id, name: d.name })), ...(ctx.disc.data.linkedin ? [{ ref: LINKEDIN, name: 'LinkedIn profile' }] : [])];
    return [h('ul', { class: 'dx-src' }, rows.map(({ ref, name }) => {
      const s = last(ref, U.by);
      return h('li', null, h('span', { class: 'dx-name' }, name), s ? stack(s.result) : h('span', { class: 'mut' }, U.by === 'ai' ? 'Not read by an AI yet' : 'Not read yet'), h('span', { class: 'mut' }, s ? when(s) : ''),
        U.busy === ref ? h('span', { class: 'mut', role: 'status' }, `${aiName()} is reading…`) : key ? button('✦ Read with AI', () => askAi(ref), 'lk', { disabled: !!U.busy, 'aria-label': `Read ${name} with AI` }) : h('span'),
        U.ask === ref ? h('div', { class: 'dx-ask', role: 'group', 'aria-label': 'What is sent' },
          h('p', null, activeProvider().local ? `${aiName()} reads it on your own computer.` : `Sends the ${numbered(ref).length} lines of ${name} to ${sentTo()} with your own key, without the name on top and the lines with contact details.`, ` ${U.est.get(ref) ?? ''} It looks for evidence, also in other languages; the counting stays here.`),
          h('div', { class: 'row' }, button(activeProvider().local ? 'Read it' : 'Send', () => readAi(ref), 'sg sm on'), button('Cancel', () => set({ ask: '' })))) : null);
    })),
    h('div', { class: 'row' }, mine().length ? button(rows.some((r) => !last(r.ref, 'rules')) ? 'Read them' : 'Read again', scanAll, rows.some((r) => !last(r.ref, 'rules')) ? 'sg on' : 'sg') : button('Add a résumé', () => ctx.docs.open(), 'sg on'),
      button(ctx.disc.data.linkedin ? 'Change LinkedIn text' : 'Add your LinkedIn profile', () => set({ linkedin: U.linkedin ?? ctx.disc.data.linkedin?.text ?? '', from: ctx.disc.data.linkedin?.name ?? '', note: '', error: '' }), 'sg'),
      newest(ctx.disc.data, (s) => s.by === 'ai').length ? h('span', { class: 'segs', role: 'group', 'aria-label': 'Who looked for the evidence' }, ([['rules', 'Fixed rules'], ['ai', '✦ AI']] as [By, string][]).map(([k, t]) => button(t, () => set({ by: k }), `sg sm${U.by === k ? ' on' : ''}`, { 'aria-pressed': String(U.by === k) }))) : null,
      h('span', { class: 'mut' }, key ? 'Reading is free and stays in this browser. A changed résumé is read by itself.' : ['Reading is free and stays in this browser. ', h('button', { class: 'lk', type: 'button', onclick: () => ctx.openKey() }, 'An AI key'), ' adds a closer reading, if you want one.'])),
    U.error ? h('p', { class: 'err', role: 'alert' }, U.error) : U.note ? h('p', { class: 'mut', role: 'status' }, U.note) : null];
  }
  const tag = (kind: 'fact' | 'idea', text: string, tip: string) => h('span', { class: `cp-k ${kind}`, title: tip }, text);
  function suggests(r: DiscResult): Kid {
    const x = readingOf(r);
    if (!x) return null;
    const row = (t: string, ...k: Kid[]) => h('div', null, h('dt', null, t), h('dd', null, ...k));
    return h('div', { class: 'dx-read' }, h('h4', null, tag('idea', 'Estimate', 'Inferred from the words. Another reader may see it differently.'), ' What it may suggest'),
      h('dl', null, row('Strengths shown', x.strengths.length ? x.strengths.map((t) => TRAITS[t][1]).join(', ') : 'None with enough lines behind it yet.'), row('Communication', x.talk), row('Leading and working together', x.lead), row('Thinking and deciding', x.think),
        row('Possible blind spots', x.blind.length ? h('ul', null, x.blind.map((b) => h('li', null, b))) : 'All four show in the text.')));
  }
  function facts(r: DiscResult): Kid {
    const o = r.observed, out = [`${lines(o.signals)} of the texts say something about how you work.`, o.work ? numbersLine(o) : '', o.titles.length > 1 ? `Your titles, as LinkedIn has them: ${[...o.titles].reverse().join(' → ')}.` : '', o.skills.length ? `${o.skills.length} known skills named: ${o.skills.slice(0, 10).join(', ')}${o.skills.length > 10 ? ' and more' : ''}.` : ''];
    return h('div', null, h('h4', null, tag('fact', 'Fact', 'Counted or read from your own texts'), ' What the texts say'), h('ul', { class: 'dx-facts' }, out.filter(Boolean).map((t) => h('li', null, t))));
  }
  const label = (s: Scan) => `${when(s)} · ${s.name}${s.by === 'ai' ? ' · AI' : ''} · text ${s.input.slice(0, 4)}`;
  /** Two to start with: a résumé beside LinkedIn, else the last two of one text, else the last two. */
  function pairOf(all: Scan[]): [Scan, Scan] | null {
    const at = (id: string) => all.find((s) => s.id === id), r = all.filter((s) => s.by === U.by);
    const res = mine().map((d) => last(d.id, U.by)).find(Boolean), li = last(LINKEDIN, U.by), again = r.find((s, i) => r.slice(i + 1).some((x) => x.ref === s.ref));
    const auto = res && li ? [res, li] : again ? [r.filter((x) => x.ref === again.ref)[1], again] : all.length > 1 ? [all[1], all[0]] : null;
    const a = at(U.a) ?? auto?.[0], b = at(U.b) ?? auto?.[1];
    return a && b ? [a, b] : null;
  }
  const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
  function sideBySide(all: Scan[]): Kid {
    const p = pairOf(all);
    if (!p) return null;
    const [a, b] = p, d = compare(a.result, b.result), val = (s: Scan, n: number | undefined) => (s.result.shares && n !== undefined ? `${n}%` : '–');
    const pick = (k: 'a' | 'b', s: Scan, t: string) => h('label', { class: 'fld' }, h('span', { class: 'lbl' }, t), h('select', { class: 'se', id: `dx-${k}`, onchange: (e: Event & { target: HTMLSelectElement }) => set({ a: a.id, b: b.id, [k]: e.target.value }) }, all.map((x) => h('option', { value: x.id, selected: x.id === s.id }, label(x)))));
    const row = (l: Dim, name: string, x: string, y: string, diff: string, cls = '') => h('tr', { class: cls }, h('th', { scope: 'row' }, letter(l), ' ', name), h('td', null, x), h('td', null, y), h('td', null, diff));
    const moved = d.traits.filter((x) => Math.abs(x.diff) >= 10);
    return h('section', { class: 'dx-cmp' }, h('h3', null, 'Two side by side'), h('div', { class: 'dx-pick' }, pick('a', a, 'First'), pick('b', b, 'Second')),
      a.id === b.id ? h('p', { class: 'mut' }, 'Pick two different readings.') : [
        h('div', { class: 'dx-wrap' }, h('table', null, h('thead', null, h('tr', null, ['', 'First', 'Second', 'Change'].map((t) => h('th', { scope: 'col' }, t || h('span', { class: 'vh' }, 'Style or trait'))))),
          h('tbody', null, DIM_KEYS.map((k) => { const x = d.dims?.find((y) => y.d === k); return row(k, DIMS[k], val(a, a.result.shares?.[k]), val(b, b.result.shares?.[k]), x ? signed(x.diff) : '–', 'dx-dim'); }),
            moved.map((x) => row(TRAITS[x.t][0], TRAITS[x.t][1], a.result.traits[x.t].lines ? String(x.a) : '–', b.result.traits[x.t].lines ? String(x.b) : '–', signed(x.diff)))))),
        a.by !== b.by || a.version !== b.version ? h('p', null, 'These two were not read in the same way, so part of the difference may come from that.') : a.input === b.input ? h('p', { class: 'mut' }, 'The same text, read in the same way.') : null,
        d.notes.length ? h('ul', { class: 'dx-facts' }, d.notes.map((n) => h('li', null, n))) : h('p', { class: 'mut' }, 'No big difference between them.'),
        d.onlyA.length ? h('p', null, h('strong', null, 'Skills only the first names: '), d.onlyA.join(', ')) : null, d.onlyB.length ? h('p', null, h('strong', null, 'Skills only the second names: '), d.onlyB.join(', ')) : null,
        moved.length < TRAIT_KEYS.length ? h('p', { class: 'mut' }, 'Traits that moved by less than 10 points are not listed.') : null]);
  }
  function history(all: Scan[]): Kid {
    if (!all.length) return null;
    const show = U.all ? all : all.slice(0, HISTORY);
    return h('section', { class: 'dx-hist' }, h('h3', null, 'Every reading so far'), h('p', { class: 'mut' }, 'The newest first. There is no limit. A reading keeps the lines it quotes, also after you remove the file, until you delete it here.'),
      h('ul', null, show.map((s) => h('li', null, h('span', { class: 'dx-name' }, s.name), stack(s.result), h('span', { class: 'mut' }, `${when(s)} · ${s.by === 'ai' ? `AI (${s.version})` : `fixed rules (${s.version})`} · text ${s.input.slice(0, 4)}`),
        button('Delete', async () => { await ctx.disc.remove(s.id); set({ note: '' }); }, 'lk', { 'aria-label': `Delete the reading of ${s.name}, ${when(s)}` }),
        fold(F, `scan:${s.id}`, 'Look at it', () => [title(s.result), s.result.shares ? bars(s.result) : null, limits(s.result), traits(s.result, F, s.id), h('h4', null, 'Show more clearly what is true'), tips(s.result)])))),
      h('div', { class: 'row' }, all.length > HISTORY ? button(U.all ? 'Show fewer' : `Show all ${all.length}`, () => set({ all: !U.all })) : null, button('Delete all readings', async () => { if (await confirmAction(`Delete all ${all.length} readings from this browser?`, { detail: 'Your résumés and LinkedIn text stay.', yes: 'Delete them', danger: true })) { await ctx.disc.removeAll(); set({ note: '' }); } }, 'lk')));
  }
  return {
    /** The reading of everything together, for the page's head. */
    together: () => together() ?? together('rules'),
    view(): Kid {
      const r = together(), all = newest(ctx.disc.data);
      return h('section', { class: 'dx', id: 'cp-disc' }, h('h3', null, 'How your words come across'),
        h('p', { class: 'mut' }, `A DISC reading: which of four ways of working the words in your résumés and LinkedIn profile point to. ${NOTE}`),
        sources(), linkedInBox(),
        r ? [h('div', { class: 'dx-main' }, h('div', null, h('h4', null, 'All of it together'), title(r), r.shares ? bars(r) : limits(r)), h('div', null, suggests(r), facts(r))),
          h('h4', null, 'Traits'), h('p', { class: 'mut' }, 'How much the texts speak of each, from 0 to 100. Press one for the lines behind it.'), traits(r, F, 'all'),
          h('h4', null, 'Show more clearly what is true'), tips(r)] : null,
        sideBySide(all), history(all));
    },
  };
}
