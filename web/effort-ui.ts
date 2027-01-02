// Is it worth applying? (#501) The matrix column, the section of a company's panel and the line under each role, for
// the desktop and the phone. What the numbers are is worked out in effort.ts; what you weigh is kept in this browser.

import { h, fmtDay } from './dom.ts';
import * as store from './store.ts';
import { keep } from './keeper.ts';
import { toast } from './toast.ts';
import { cleanWeights, confidenceOf, createIndex, EFFORT_SORTS, goodness, METRICS, timeText, WEIGHT_NAMES, WEIGHTS, wordOf } from './effort.ts';
import type { Kid } from './dom.ts';
import type { AI } from './ai-ui.ts';
import type { CompanyScore, EffortRole, Factor, From, Metric, RoleScore, Score, Summary, Weights } from './effort.ts';
import type { Company, CompanyDetail, Day, PostingAsks, PostingForm } from './types.ts';

declare module './store.ts' {
  interface KvSchema {
    /** What counts how much in Overall opportunity (effort.ts, #501). */
    effortWeights: Weights;
  }
}

export interface EffortUIContext {
  ai: () => AI | null;
  today: () => Day;
  /** The employers as they are now: another list means other sizes and counts. */
  companies: () => Company[];
  cat: () => string;
  detail: (company: string) => CompanyDetail | null | undefined;
  openPrefs: () => void;
  redraw: () => void;
}
export type EffortUI = ReturnType<typeof createEffortUI>;

const ORDER: Metric[] = ['worth', 'difficulty', 'time', 'match', 'competition', 'review'];
const FROM: Record<From, string> = { posting: 'the posting', title: 'the job title', company: 'the company list', location: 'the posting’s location', dates: 'the job board’s dates', form: 'its application form', you: 'your Preferences', ai: 'your AI service', estimate: 'an estimate' };
/** The systems whose forms the server can read (scanner/src/forms). */
const READS_FORMS = new Set(['greenhouse', 'lever']);

export function createEffortUI(ctx: EffortUIContext) {
  let weights: Weights = { ...WEIGHTS };
  const index = createIndex({
    open: () => ctx.ai()?.data.open ?? null, profile: () => ctx.ai()?.profile, today: ctx.today, weights: () => weights, cat: ctx.cat,
    labelOf: (id) => ctx.ai()?.labelOf(id), fitOf: (id) => ctx.ai()?.fitOf(id), marks: () => [ctx.companies(), ctx.ai()?.data.revision],
  });
  // Open or folded, kept while the panel is drawn again.
  const opened = new Set<string>();
  /** A part that opens with a click; its inside is made only then. */
  function fold(id: string, cls: string, summary: Kid, body: () => Kid, tip?: string) {
    const box = h('div', { class: 'ef-in' }), fill = () => { if (!box.childNodes.length) box.append(...([body()] as unknown[]).flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false) as (Node | string)[]); };
    if (opened.has(id)) fill();
    return h('details', { class: cls, open: opened.has(id) }, h('summary', { title: tip, onclick: (e: MouseEvent & { currentTarget: HTMLElement }) => {
      // Noted at the click: a redraw may come before `toggle` does.
      if ((e.currentTarget.parentElement as HTMLDetailsElement).open) opened.delete(id); else { opened.add(id); fill(); }
    } }, summary), box);
  }

  async function load() {
    const kept = cleanWeights(await store.get('kv', 'effortWeights').catch(() => null));
    // Most people have the usual ones: nothing to draw again for.
    if (JSON.stringify(kept) === JSON.stringify(weights)) return;
    weights = kept;
    ctx.redraw();
  }
  function setWeights(next: Weights) {
    weights = cleanWeights(next);
    void keep('effortWeights', () => store.put('kv', 'effortWeights', weights), { whole: true });
    ctx.redraw();
  }

  // ---------- the column ----------
  /** What the column shows: the score you sort by, or else the difficulty. */
  const shown = (sort: string): Metric => EFFORT_SORTS[sort]?.by ?? 'difficulty';
  const state = (): 'ready' | 'reading' | 'failed' => (index.ready() ? 'ready' : ctx.ai()?.data.error ? 'failed' : 'reading');
  const WAIT = { reading: 'Reading the open roles…', failed: 'The open roles could not be loaded, so there are no scores.' };
  function unknownWhy(c: Company, m: Metric, x: CompanyScore | null): string {
    const s = state();
    if (s !== 'ready') return WAIT[s];
    if (!x?.of) return c.open ? 'Not known: no remote role of it could be read.' : 'Not known: no open roles.';
    if (m === 'worth' && !x.listed) return 'None of its open roles is open to you with your Preferences.';
    if (m === 'match') return 'Not known: add your skills, level and role types in ⚙ Preferences.';
    return 'Not known: its postings could not be read.';
  }
  const figure = (m: Metric, v: number, atLeast = true) => (m === 'time' ? `${v}${atLeast ? '+' : ''}` : String(v));
  /** One company's figure: what to write, a word for it, and why. */
  function cell(c: Company, sort: string) {
    const m = shown(sort), x = index.of(c), s = x?.[m], name = METRICS[m].name;
    if (!x || !s || s.value === null) return { metric: m, value: null, text: state() === 'reading' ? '…' : '?', word: '', good: null, tip: `${name}: ${unknownWhy(c, m, x)}` };
    return { metric: m, value: s.value, text: figure(m, s.value), word: wordOf(m, s.value), good: goodness(m, s.value), tip: `${name}: ${line(m, s)}. ${spread(m, s, x)} ${confidenceText(s.known)}. An estimate: open the company to see why.` };
  }
  const line = (m: Metric, s: { value: number | null }) => (s.value === null ? 'Not known' : m === 'time' ? timeText(s.value, true) : `${s.value} of 100, ${wordOf(m, s.value).toLowerCase()}`);
  const confidenceText = (known: number) => ({ high: 'High', medium: 'Medium', low: 'Low' })[confidenceOf(known)] + ' confidence';
  function spread(m: Metric, s: Summary, x: CompanyScore): string {
    const from = s.n === x.of ? `${s.n} role${s.n === 1 ? '' : 's'}` : `${s.n} of ${x.of} remote roles`;
    if (m === 'worth' || m === 'match') return `Its best role, from ${from}.`;
    return s.n === 1 ? `From ${from}.` : `The middle of ${from}${s.lo === s.hi ? '' : `, which go from ${s.lo} to ${s.hi}`}.`;
  }

  // ---------- one score and why ----------
  const meter = (m: Metric, v: number | null) => h('span', { class: 'ef-bar', 'aria-hidden': 'true' }, v === null ? null : h('i', { class: `g${goodness(m, v)}`, style: { width: `${m === 'time' ? Math.min(100, v / 0.9) : Math.max(2, v)}%` } }));
  const asksOf = (r: EffortRole, c: Company): PostingAsks | null => ctx.detail(c.id)?.open?.find((j) => j.id === r.id)?.facts?.asks ?? null;
  /** The employer's own words for a factor, when the company's details are here. */
  function quoteOf(f: Factor, a: PostingAsks | null): string | null {
    if (!a || f.from !== 'posting') return null;
    const q = { degree: a.degree, cover: a.cover, test: a.test, stages: a.stages, steps: a.test ?? a.stages, reader: a.reader, extra: a.extra[0], video: a.extra.find((e) => e.kind === 'video'), questions: a.extra.find((e) => e.kind === 'questions'), portfolio: a.extra.find((e) => e.kind === 'portfolio') }[f.key];
    return q?.quote ?? null;
  }
  function why(m: Metric, s: Score, a: PostingAsks | null): Kid {
    const top = [...s.factors].sort((x, y) => y.weight - x.weight);
    return [
      top.length ? h('ul', { class: 'ef-why' }, top.map((f) => { const q = quoteOf(f, a); return h('li', null, h('span', { class: 'ef-f' }, f.label), h('span', { class: 'm ef-v', title: m === 'time' ? 'Minutes' : `${f.value} of 100, counts ${f.weight}×` }, m === 'time' ? `${f.value} min` : f.value),
        h('span', { class: 'ef-says' }, f.says, h('span', { class: 'mut' }, ` · from ${FROM[f.from]}`), q ? h('q', null, q) : null)); })) : null,
      s.missing.length ? h('p', { class: 'mut ef-miss' }, `Not known, so not counted: ${s.missing.map((x, i) => (i ? x.slice(0, 1).toLowerCase() + x.slice(1) : x)).join(', ')}.`) : null];
  }
  const head = (m: Metric, v: number | null, atLeast: boolean, known: number): Kid => [h('span', { class: 'ef-n' }, METRICS[m].name), meter(m, v),
    h('span', { class: 'ef-s' }, v === null ? h('span', { class: 'mut' }, 'Not known') : [h('b', { class: 'm' }, figure(m, v, atLeast)), ` ${wordOf(m, v)}`]),
    h('span', { class: 'mut ef-c', title: 'How much of what could count is known' }, v === null ? '' : confidenceText(known).replace(' confidence', ''))];
  const tipOf = (m: Metric) => METRICS[m].tip;

  function roleParts(id: string, role: EffortRole, c: Company, score: RoleScore): Kid {
    const a = asksOf(role, c), platform = ctx.ai()?.data.open?.find((p) => p.id === role.id)?.platform, rid = role.id;
    return [
      score.blocked ? h('p', { class: 'warn ef-block' }, `${score.blocked}, so it has no overall score.`) : null,
      ORDER.filter((m) => !(m === 'worth' && score.blocked)).map((m) => fold(`${id}:${m}`, 'ef-m', head(m, score[m].value, score.atLeast, score[m].known), () => [h('p', { class: 'mut' }, tipOf(m)), why(m, score[m], a)], tipOf(m))),
      rid !== null && READS_FORMS.has(platform ?? '') && !index.hasForm(rid) ? h('button', { class: 'lk', type: 'button', title: 'Borderless reads the public application form and counts its questions. Nothing is filled in or sent.', onclick: (e: MouseEvent & { currentTarget: HTMLButtonElement }) => readForm(rid, e.currentTarget) }, 'Read its form for a closer estimate') : null];
  }
  async function readForm(id: number, btn: HTMLButtonElement) {
    btn.disabled = true; btn.textContent = 'Reading the form…';
    try {
      const r = await fetch(`/api/postings/${id}/form`), d = r.ok ? await r.json() as PostingForm : null;
      if (!d?.form?.fields.length) throw new Error('no form');
      index.setForm(id, d.form.fields);
      ctx.redraw();
    } catch {
      btn.disabled = false; btn.textContent = 'Read its form for a closer estimate';
      toast('This application form could not be read. The estimate stays as it was.', { ms: 6000 });
    }
  }

  /** The line under an open role: its difficulty, time and match, and everything behind them. */
  function roleLine(id: number, c: Company): HTMLElement | null {
    const x = index.role(id, c);
    if (!x) return null;
    const s = x.score, bits = [s.difficulty.value === null ? 'Difficulty not known' : `${wordOf('difficulty', s.difficulty.value)} to apply · ${s.difficulty.value}`,
      s.time.value === null ? null : timeText(s.time.value, s.atLeast), s.match.value === null ? null : `match ${s.match.value}`, s.worth.value === null ? null : `overall ${s.worth.value}`];
    return fold(`r${id}`, 'ef-role', bits.filter(Boolean).join(' · '), () => roleParts(`r${id}`, x.role, c, x.score), 'Estimates by fixed rules. Open to see what they are made of.');
  }

  // ---------- the section of a company ----------
  /** The one line of the folded section. */
  function keyLine(c: Company): string {
    const x = index.of(c);
    if (!x) return WAIT[state() === 'failed' ? 'failed' : 'reading'];
    const d = x.difficulty.value, w = x.worth.value;
    return [d === null ? 'Difficulty not known' : `${wordOf('difficulty', d)} to apply · ${d}`, w === null ? null : `best role ${w} of 100`].filter(Boolean).join(' · ');
  }
  /** The role a company's figure is explained with: the best one, or the one nearest the middle. */
  function example(m: Metric, x: CompanyScore): EffortRole | null {
    const v = x[m].value;
    if (v === null) return null;
    const off = (s: RoleScore) => { const own = s[m].value; return own === null ? Infinity : Math.abs(own - v); };
    return x.roles.reduce((a, b) => (off(b.score) < off(a.score) ? b : a)).role;
  }
  const openRole = ({ id, title }: EffortRole) => (id === null ? h('strong', null, title) : h('button', { class: 'lk', type: 'button', onclick: () => ctx.ai()?.openPosting(id) }, title));
  function section(c: Company): Kid {
    const x = index.of(c);
    if (!x) return h('p', { class: 'mut', role: 'status' }, WAIT[state() === 'failed' ? 'failed' : 'reading']);
    if (!x.of) return h('p', { class: 'mut' }, unknownWhy(c, 'difficulty', x));
    const cat = ctx.cat() === 'all' ? '' : ' of the role type you filter by', noProfile = x.match.value === null;
    return [
      h('p', { class: 'mut ef-from' }, x.listed ? (x.roles.length === x.of ? `From its ${x.of} remote role${x.of === 1 ? '' : 's'}${cat}.` : `From the ${x.roles.length} of ${x.of} remote roles${cat} listed for you.`) : `From all ${x.of} remote role${x.of === 1 ? '' : 's'}${cat}: none is listed for you.`),
      h('p', { class: 'mut ef-hd' }, h('span', null, 'Estimate, 0 to 100'), h('span', null, 'Confidence')),
      ORDER.map((m) => fold(`c:${m}`, 'ef-m', head(m, x[m].value, true, x[m].known), () => {
        const r = example(m, x);
        if (!r) return [h('p', { class: 'mut' }, tipOf(m)), h('p', null, unknownWhy(c, m, x))];
        const own = index.explain(r, c), v = own[m].value;
        return [h('p', { class: 'mut' }, tipOf(m)), h('p', null, `${spread(m, x[m], x)} ${confidenceText(x[m].known)}.`),
          h('p', null, m === 'worth' || m === 'match' ? 'Best role: ' : x[m].n > 1 ? 'For example, the role nearest the middle: ' : 'The role: ', openRole(r), m === 'worth' || m === 'match' || v === null ? '' : ` (${figure(m, v, own.atLeast)}${m === 'time' ? ' min' : ''})`), why(m, own[m], asksOf(r, c))];
      }, tipOf(m))),
      noProfile ? h('p', { class: 'note' }, h('button', { class: 'lk', type: 'button', onclick: ctx.openPrefs }, 'Add your skills, level and role types'), ' to see how well it matches you.') : null,
      fold('weights', 'ef-w', 'What counts in Overall opportunity', weightsForm),
      h('p', { class: 'mut note' }, `Estimates by fixed rules, worked out in this browser, not measured chances. Company size counts only a little. Roles as of ${fmtDay(ctx.today())} ${ctx.today().slice(0, 4)}.`)];
  }
  function weightsForm(): Kid {
    return [h('p', { class: 'mut' }, 'From 0 (ignore it) to 5 (matters most). A role you cannot be hired for never gets a score. All at 0 puts back the usual weights. Kept in this browser.'),
      (Object.keys(WEIGHT_NAMES) as (keyof Weights)[]).map((k) => h('label', { class: 'ef-rng' }, h('span', null, WEIGHT_NAMES[k]),
        h('input', { type: 'range', min: '0', max: '5', step: '1', value: String(weights[k]), 'data-w': k, onchange: (e: Event & { target: HTMLInputElement }) => setWeights({ ...weights, [k]: +e.target.value }) }), h('span', { class: 'm' }, weights[k]))),
      h('button', { class: 'lk', type: 'button', onclick: () => setWeights({ ...WEIGHTS }) }, 'Put back the usual weights')];
  }

  return { index, load, cell, shown, state, roleLine, keyLine, section, version: () => index.version(), waitText: () => WAIT[state() === 'failed' ? 'failed' : 'reading'] };
}
