// "Describe it" in Opportunities (#588): say in your own words what you are after, and go on from there. What was
// understood shows as conditions you can take off, and what cannot be checked is said. Everything runs in this browser.

import { h, num } from '../dom.ts';
import { next as read, isEmpty, notChecked, said, MAX_QUERY } from './understand.ts';
import { skillLabel } from './conditions.ts';
import { forget, measured, spread, TARGETS } from './metrics.ts';
import type { Kid } from '../dom.ts';
import type { OpenRole } from '../types.ts';
import type { Hit } from './retrieve.ts';
import type { Result, Search } from './client.ts';
import type { Why } from './conditions.ts';
import type { Perf } from './metrics.ts';
import type { Wants } from './understand.ts';

export interface DescribeContext {
  search: Search;
  /** The page's filters for a role. `w`: what the search itself says about place, level and age comes first. */
  keep(w: Wants): (r: OpenRole) => boolean;
  /** The role's row as Opportunities draws it, with the employer above it. */
  row(r: OpenRole, w: Wants): Kid;
  onChange(): unknown;
  openPrefs?: () => unknown;
}
const STEP = 15;
const EXAMPLES = ['Senior Node.js work I can do from the Philippines as a US citizen', 'Customer support, no degree needed, posted this week', 'Explaining software to programmers, not in crypto'];
const WHY: Record<Why, string> = { place: 'closed to where you are', passport: 'limited to a country you are a citizen of', level: 'of another level', years: 'asking for more years', days: 'older, or of no known date', must: 'without the skill you need', not: 'about what you left out', noAsk: 'asking for what you ruled out' };
const ms = (x: number) => (x < 1000 ? `${Math.round(x)} ms` : `${(x / 1000).toFixed(1)} s`);

export type Describe = ReturnType<typeof createDescribe>;
export function createDescribe(ctx: DescribeContext) {
  let wants: Wants | null = null, typed: string[] = [], result: Result | null = null, error = '', busy = false, unsure = false, shown = STEP, turn = 0, asked = '', perf: Perf | null = null, perfOpen = false;
  const input = h('input', { type: 'text', class: 'search ds-q', maxlength: String(MAX_QUERY), 'aria-label': 'Describe the work you want', placeholder: 'e.g. senior Node.js work I can do from Cebu', enterkeyhint: 'search', autocomplete: 'off' });
  const go = h('button', { class: 'sg on', type: 'submit' }, 'Search');
  const form = h('form', { class: 'ds-form', role: 'search', onsubmit: (e: Event) => { e.preventDefault(); say(input.value); } }, input, go);

  function say(text: string) {
    const t = text.trim();
    if (!t) { input.focus(); return; }
    if (!ctx.search.on) { asked = t; ctx.onChange(); return; }
    const now = read(wants, t);
    input.value = ''; unsure = false;
    if (!now) { restart(); return; }
    typed = now.goesOn ? [...typed, t] : [t];
    change(now.wants);
  }
  function restart() { wants = null; typed = []; result = null; error = ''; unsure = false; turn++; busy = false; ctx.onChange(); input.focus(); }
  function change(w: Wants) { if (isEmpty(w) && !w.unchecked.length) { restart(); return; } wants = w; shown = STEP; toTop(); void run(); }
  /** The new answer is read from its start. */
  function toTop() { for (let el = form.parentElement; el; el = el.parentElement) if (el.scrollTop) el.scrollTop = 0; window.scrollTo(0, 0); }
  async function run() {
    const w = wants, mine = ++turn;
    if (!w) return;
    busy = true; error = ''; ctx.onChange();
    try { const r = await ctx.search.find(w, { unsure, keep: ctx.keep(w) }); if (mine === turn) result = r; } catch (err) { if (mine === turn) { result = null; error = (err as Error).message; } }
    if (mine !== turn) return;
    busy = false; ctx.onChange();
  }
  async function turnOn() {
    const q = asked || input.value.trim();
    asked = '';
    await ctx.search.set(true);
    if (q) say(q); else ctx.search.ready().catch(() => {});
  }
  const link = (text: string, onclick: () => unknown) => h('button', { class: 'lk', type: 'button', onclick }, text);

  const intro = () => h('div', { class: 'ds-intro' },
    h('p', null, 'Say what you are after in your own words: the work, your level, where you live, what to leave out. It compares what the postings are about, not only their titles.'),
    h('p', { class: 'mut' }, 'It runs in this browser: what you type goes nowhere. To do that it downloads about 6 MB once, and a list of about 1.5 MB when the roles change. No account and no AI key.'),
    asked ? h('p', { role: 'status' }, 'Download it to search for ', h('span', { 'data-private': '' }, `“${asked}”`), '?') : null,
    h('button', { class: 'sg on', type: 'button', 'data-act': 'search-on', onclick: () => { void turnOn(); } }, asked ? 'Download and search' : 'Download and turn on'));
  const examples = (): Kid => [h('p', { class: 'mut' }, 'Try:'), h('ul', { class: 'mut ds-ex' }, EXAMPLES.map((x) => h('li', null, link(x, () => say(x)))))];

  function chips(w: Wants): Kid {
    return h('div', { class: 'ds-chips', role: 'group', 'aria-label': 'What was understood' },
      w.text ? h('span', { class: 'ds-work', 'data-private': '' }, 'Work: ', h('strong', null, w.text)) : null,
      said(w).map((x) => h('button', { class: 'sg sm on', type: 'button', 'data-private': '', title: 'Take this condition off', 'aria-label': `${x.text}: take off`, onclick: () => change(x.without) }, x.text, h('span', { 'aria-hidden': 'true' }, ' ✕'))),
      link('Start over', restart));
  }
  /** What to take off when little is left, the condition that hides the most first. */
  function looser(w: Wants, r: Result): Kid {
    const [most] = Object.entries(r.sifted.out).sort((a, b) => b[1] - a[1]) as [Why, number][];
    const key: Partial<Record<Why, string>> = { level: 'level:', years: 'years', days: 'days', must: 'must:', not: 'not:', noAsk: 'no:', place: w.worldwide ? 'worldwide' : 'lives' };
    const chip = most && said(w).find((x) => x.key.startsWith(key[most[0]] ?? '?'));
    return most ? h('p', { class: 'note' }, `${num(most[1])} roles are left out for being ${WHY[most[0]]}. `, chip ? link(`Search without “${chip.text}”`, () => change(chip.without)) : null) : null;
  }
  function places(r: Result): Kid {
    const { unstated, passport } = r.sifted.unsure, n = unstated + passport;
    if (!n && !unsure) return null;
    return h('p', { class: 'mut note' }, unsure ? 'Also showing roles that do not say where they can be done from, or are limited to a country you are a citizen of. ' : [unstated ? `${num(unstated)} roles do not say where they can be done from. ` : '', passport ? `${num(passport)} are limited to a country you are a citizen of; such a role may still ask you to live there. ` : ''],
      link(unsure ? 'Leave them out' : 'Search them too', () => { unsure = !unsure; toTop(); void run(); }));
  }
  function why(x: Hit, r: OpenRole): Kid {
    const labels = x.skills.map(skillLabel), near = [...labels, ...x.words.filter((w) => !labels.some((l) => l.toLowerCase().includes(w)))];
    const has = r.asks?.skills ?? [], other = has.filter((k) => !x.skills.includes(k)).slice(0, 5).map(skillLabel);
    return h('div', { class: 'ds-why mut' }, near.length ? `Has: ${near.join(', ')}` : 'Close in meaning, in other words', other.length ? ` · also asks for ${other.join(', ')}` : '', r.asks?.years ? ` · ${r.asks.years}+ years` : '', r.asks?.unread ? ' · no description to read, title only' : '');
  }
  function list(w: Wants, r: Result): Kid {
    const at = new Map(r.roles.map((x) => [x.id, x])), { hits, close } = r.found, n = r.sifted.kept;
    const note = notChecked(w), few = hits.length < 5;
    return [
      note ? h('p', { class: 'warnt note' }, note) : null,
      r.noProfile ? h('p', { class: 'note' }, 'Your profile says nothing yet, so there is nothing to compare with. ', ctx.openPrefs ? link('Say something about yourself', ctx.openPrefs) : null) : null,
      h('p', { class: 'note', role: 'status' }, !hits.length ? (n ? 'None of the roles that fit your conditions could be compared with that.' : 'No open role fits all of these conditions.')
        : close ? [`Closest first, of ${num(n)} roles that fit your conditions. `, h('span', { class: 'mut' }, `${ms(r.ms)}, in this browser.`)]
          : 'Nothing here is clearly about that. These are only the nearest: try other words, or fewer conditions.'),
      few || !close ? looser(w, r) : null,
      hits.slice(0, shown).map((x) => { const role = at.get(x.id); return role ? h('div', { class: 'ds-hit' }, ctx.row(role, w), why(x, role)) : null; }),
      hits.length > shown ? h('button', { class: 'sg more', type: 'button', onclick: () => { shown += STEP; ctx.onChange(); } }, 'Show more') : null,
      places(r),
    ];
  }
  const next = (w: Wants): Kid => h('p', { class: 'mut ds-ex' }, 'Go on: ', [w.days === null ? 'only this week' : '', !w.worldwide ? 'only worldwide' : '', !w.noAsk.includes('degree') ? 'no degree' : '', w.levels.length ? 'any level' : 'only senior'].filter(Boolean).map((x, i) => [i ? ' · ' : '', link(x, () => say(x))]), ', or type a change such as “not in sales” or “what about data?”');

  function numbers(): Kid {
    const el = h('details', { class: 'ds-perf', open: perfOpen, ontoggle: (e: Event & { target: HTMLDetailsElement }) => { if (e.target.open === perfOpen) return; perfOpen = e.target.open; if (perfOpen) measured().then((p) => { perf = p; ctx.onChange(); }, () => {}); } }, h('summary', null, 'How long it takes here'));
    if (!perfOpen || !perf) return el;
    const { s, a } = perf, l = ctx.search.loaded, row = (name: string, xs: number[], target?: number, show = ms) => { const x = spread(xs); return x.n ? h('tr', null, h('th', { scope: 'row' }, name), h('td', null, String(x.n)), h('td', null, show(x.p50)), h('td', null, show(x.p95)), h('td', null, target === undefined ? '' : `${x.p95 <= target ? '✓' : '✕'} under ${show(target)}`)) : null; };
    const KINDS = { work: 'The work only', conditions: 'With conditions', place: 'With a place', profile: 'Like your profile' };
    const usd = (x: number) => `$${x.toFixed(3)}`, count = (x: number) => num(Math.round(x));
    el.append(h('p', { class: 'mut' }, 'The last 200 searches in this browser. Kept here only, without what you typed.', l ? ` Getting ready took ${ms(l.model)} for the word model, ${ms(l.meanings)} for the list and ${ms(l.index)} to sort ${num(l.roles)} roles; ${num(l.withMeaning)} have a text to compare.` : ''),
      h('div', { class: 'ds-scroll' }, h('table', null, h('thead', null, h('tr', null, ['', 'Times', 'Half under', '95 of 100 under', 'Target'].map((x) => h('th', { scope: 'col' }, x)))),
        h('tbody', null, row('Whole search', s.map((x) => x.total), TARGETS.search), Object.entries(KINDS).map(([k, name]) => row(`· ${name}`, s.filter((x) => x.kind === k).map((x) => x.total))),
          row('Checking conditions', s.map((x) => x.sift), TARGETS.sift), row('Turning words into numbers', s.map((x) => x.embed)), row('Finding', s.map((x) => x.retrieve)), row('Putting in order', s.map((x) => x.rerank)),
          row('Question to your AI', a.map((x) => x.ms), TARGETS.ask), row('· tokens in', a.map((x) => x.in), undefined, count), row('· tokens out', a.map((x) => x.out), undefined, count), row('· cost', a.map((x) => x.usd), TARGETS.askUsd, usd)))),
      link('Forget these numbers', () => { void forget().then(() => { perf = { s: [], a: [] }; ctx.onChange(); }); }));
    return el;
  }

  return {
    form, input,
    /** Searches again when the page's filters or the roles changed. */
    again() { if (wants && ctx.search.on && !busy) void run(); },
    get words() { return typed; },
    body(): Kid {
      const { search } = ctx;
      if (!search.on) return h('div', { class: 'ds' }, intro(), examples());
      return h('div', { class: 'ds' },
        wants ? chips(wants) : examples(),
        typed.length > 1 ? h('p', { class: 'mut ds-said', 'data-private': '' }, 'You said: ', typed.join(' → ')) : null,
        error ? h('p', { class: 'warnt note', role: 'alert' }, error, ' ', link('Try again', () => { void run(); })) : null,
        search.state === 'loading' ? h('p', { class: 'mut note', role: 'status' }, 'Getting ready: downloading the word model and the list. Only the first search waits for this.') : busy && !result ? h('p', { class: 'mut note', role: 'status' }, 'Searching…') : null,
        wants && result && !error ? h('div', { class: 'ds-list', 'aria-busy': String(busy) }, list(wants, result), next(wants)) : null,
        h('p', { class: 'mut note' }, 'Made to help you find, not to judge: it reads words, not employers. ', h('a', { href: '/ai-infrastructure#job-search' }, 'How it works'), ' · ', link('Turn off', () => { restart(); void search.set(false); })),
        numbers());
    },
  };
}
