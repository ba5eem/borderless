// Recurring roles and skills across watched employers (issue #161), for preparing before the
// next opening. Built from the postings themselves, never from employer tags: each skill,
// tool, language or certification counts the distinct requisitions that named it, with the
// sentence it came from and a link to the posting.
//
// One requisition counts once: a posting on a board two employers share is one posting, and a
// role closed and posted again with the same title and location is one requisition. Below
// MIN_SAMPLE requisitions the page says the evidence is insufficient rather than draw a
// pattern. Nothing here says what successful candidates had or what will be hired next.

import { h, ext, fmtDay } from './dom.ts';
import { CATEGORIES } from './categories.ts';
import { SKILL_BY_KEY, KIND_LABEL, titleKey } from './skillwords.ts';
import type { SkillKind } from './skillwords.ts';
import type { HistoryCache } from './history.ts';
import type { Company, CompanyHistory, Day, HistoryRole, Mine, Seniority, SomeProfile } from './types.ts';

export type Repeat = 'recurring' | 'one-employer' | 'isolated';
export interface HistoryEntry { company: Pick<Company, 'id' | 'name'>; hist: CompanyHistory | null | undefined }
export interface SkillExample { title: string; url: string | null; quote: string; company: string; day: Day }
/** One skill with the postings that named it. */
export interface SkillRow { key: string; label: string; kind: SkillKind; reqs: number; employers: string[]; examples: SkillExample[]; repeat: Repeat; yours: boolean }
/** One requisition, however many times it was posted. */
interface Requisition {
  key: string;
  title: string;
  cos: Map<string, string>;
  posts: HistoryRole[];
  skills: Map<string, { quote: string; r: HistoryRole }>;
  years: number | null;
  seniority: Seniority | null;
  day: Day;
}
export interface SkillsContext {
  companies(): Company[];
  watched(id: string): boolean;
  history: Pick<HistoryCache, 'get' | 'loadMany'>;
  profile(): SomeProfile | null | undefined;
  mine: Pick<Mine, 'stack'>;
  select(id: string): void;
  rerender(): void;
}

export const MIN_SAMPLE = 8;          // requisitions before any pattern is shown
export const BOILERPLATE = 3;         // one sentence in this many requisitions of an employer is its template
export const RECURRING = { reqs: 3, employers: 2 };
export const WINDOWS: [days: number, name: string][] = [[30, '30 days'], [90, '90 days'], [180, '6 months'], [365, '12 months']];
const CAT_LABEL: Record<string, string> = Object.fromEntries(CATEGORIES.map((c) => [c.key, c.label]));
const norm = (s: unknown) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
const lastDay = (r: HistoryRole): Day => r.events.map(([d]) => d).sort().at(-1) ?? r.firstSeen;

/** How often a skill came up: 'recurring', 'one-employer' or 'isolated'. */
export function repeatClass(reqs: number, employers: number): Repeat {
  if (reqs >= RECURRING.reqs && employers >= RECURRING.employers) return 'recurring';
  if (reqs >= 2) return 'one-employer';
  return 'isolated';
}
export const REPEAT_TEXT: Record<Repeat, string> = {
  recurring: `Repeated: named in ${RECURRING.reqs}+ distinct postings at ${RECURRING.employers}+ employers`,
  'one-employer': 'Repeated at one employer only',
  isolated: 'Isolated: a single posting',
};

/**
 * Deduplicated requirements across employers. entries: [{ company: { id, name }, hist }]
 * (hist from /api/companies/:id/history). Returns counts with their evidence.
 */
export function aggregate(entries: HistoryEntry[], { cat = 'all', stack = [] }: { cat?: string; stack?: string[] } = {}) {
  // 1. One posting, however many employers share its board.
  const posts = new Map<number, { r: HistoryRole; cos: Map<string, string> }>();
  for (const { company, hist } of entries) {
    for (const r of hist?.roles ?? []) {
      if (cat !== 'all' && !r.cats.includes(cat)) continue;
      const p = posts.get(r.id) ?? { r, cos: new Map<string, string>() };
      p.cos.set(company.id, company.name);
      posts.set(r.id, p);
    }
  }
  // 2. One requisition, however many times it was posted again.
  const reqs = new Map<string, Requisition>();
  for (const { r, cos } of posts.values()) {
    const key = `${[...cos.keys()].sort().join(',')}|${norm(r.title)}|${norm(r.location)}`;
    const q: Requisition = reqs.get(key) ?? { key, title: r.title, cos, posts: [], skills: new Map(), years: null, seniority: r.seniority, day: '' };
    q.posts.push(r);
    for (const [k, quote] of r.skills) if (!q.skills.has(k)) q.skills.set(k, { quote, r });
    if (r.years !== null && r.years !== undefined) q.years = q.years === null ? r.years : Math.min(q.years, r.years);
    if (lastDay(r) > q.day) q.day = lastDay(r);
    reqs.set(key, q);
  }
  const R = [...reqs.values()];
  const employersAll = new Set(R.flatMap((q) => [...q.cos.keys()]));
  // 3. Boilerplate: the same sentence in BOILERPLATE or more requisitions of one employer
  // ("We use machine learning in our products", "Our Talent Acquisition team…") is the
  // employer's template, not a requirement of each role. Left out, and said so.
  const same = new Map<string, number>();
  for (const q of R) for (const [k, { quote }] of q.skills) { const key = `${[...q.cos.keys()].join(',')}|${k}|${quote}`; same.set(key, (same.get(key) ?? 0) + 1); }
  let boilerplate = 0;
  for (const q of R) for (const [k, { quote }] of [...q.skills]) {
    if ((same.get(`${[...q.cos.keys()].join(',')}|${k}|${quote}`) ?? 0) >= BOILERPLATE) { q.skills.delete(k); boilerplate++; }
  }
  const mine = new Set(stack.map(norm));
  const skills = new Map<string, Omit<SkillRow, 'employers' | 'repeat' | 'yours'> & { employers: Map<string, string> }>();
  for (const q of R) {
    for (const [k, { quote, r }] of q.skills) {
      const s = skills.get(k) ?? { key: k, ...(SKILL_BY_KEY.get(k) as { label: string; kind: SkillKind }), reqs: 0, employers: new Map<string, string>(), examples: [] as SkillExample[] };
      s.reqs++;
      for (const [id, name] of q.cos) s.employers.set(id, name);
      if (s.examples.length < 5) s.examples.push({ title: r.title, url: r.url, quote, company: [...q.cos.values()].join(', '), day: q.day });
      skills.set(k, s);
    }
  }
  const out: SkillRow[] = [...skills.values()].map((s) => ({ ...s, employers: [...s.employers.values()], repeat: repeatClass(s.reqs, s.employers.size), yours: mine.has(norm(s.label)) || mine.has(s.key) }))
    .sort((a, b) => b.reqs - a.reqs || b.employers.length - a.employers.length || a.label.localeCompare(b.label));
  const titles = new Map<string, { key: string; sample: string; reqs: number; employers: Set<string> }>();
  for (const q of R) {
    const k = titleKey(q.title) || norm(q.title);
    const t = titles.get(k) ?? { key: k, sample: q.title, reqs: 0, employers: new Set<string>() };
    t.reqs++;
    for (const id of q.cos.keys()) t.employers.add(id);
    titles.set(k, t);
  }
  const years = R.map((q) => q.years).filter((y) => y !== null).sort((a, b) => a - b);
  const seniority: Record<string, number> = {};
  for (const q of R) if (q.seniority) seniority[q.seniority] = (seniority[q.seniority] ?? 0) + 1;
  return {
    postings: posts.size,
    reqs: R.length,
    reposts: [...posts.values()].length - R.length,
    boilerplate,
    employers: employersAll.size,
    skills: out,
    titles: [...titles.values()].map((t) => ({ ...t, employers: t.employers.size })).sort((a, b) => b.reqs - a.reqs || a.sample.localeCompare(b.sample)),
    years: years.length ? { n: years.length, min: years[0], median: years[Math.floor((years.length - 1) / 2)], max: years.at(-1)! } : null,
    seniority,
    insufficient: R.length < MIN_SAMPLE,
  };
}

export function createSkills({ companies, watched, history, profile, mine, select, rerender }: SkillsContext) {
  const V: { cat: string | null; days: number; open: string | null } = { cat: null, days: 180, open: null };

  function view() {
    const W = companies().filter((c) => watched(c.id));
    const boards = W.filter((c) => c.tracked === 'board');
    history.loadMany(boards.map((c) => c.id), V.days);
    const ready = boards.map((c) => ({ company: c, hist: history.get(c.id, V.days) })).filter((x) => x.hist);
    const loading = boards.length - ready.length;
    const cat = V.cat ?? profile()?.categories?.[0] ?? 'all';
    const a = aggregate(ready, { cat, stack: mine.stack });
    const fams = CATEGORIES.filter((k) => ready.some(({ hist }) => hist!.roles.some((r) => r.cats.includes(k.key))));
    const from = ready[0]?.hist!.window.from, to = ready[0]?.hist!.window.to;
    const controls = h('span', { class: 'r' },
      h('select', { class: 'se sm', 'aria-label': 'Role family', onchange: (e: Event & { target: HTMLSelectElement }) => { V.cat = e.target.value; rerender(); } },
        h('option', { value: 'all' }, 'Every role family'), fams.map((k) => h('option', { value: k.key, selected: cat === k.key }, k.label)),
        cat !== 'all' && !fams.some((k) => k.key === cat) ? h('option', { value: cat, selected: true }, CAT_LABEL[cat] ?? cat) : null),
      h('select', { class: 'se sm', 'aria-label': 'Time window', onchange: (e: Event & { target: HTMLSelectElement }) => { V.days = Number(e.target.value); rerender(); } },
        WINDOWS.map(([d, t]) => h('option', { value: String(d), selected: V.days === d }, t))));
    const head = h('div', { class: 'vhead' }, h('strong', null, 'Skills · what postings at your watched employers ask for'), controls);
    if (!W.length) return h('div', { class: 'intel skills' }, head, h('div', { class: 'wempty' }, h('p', null, h('strong', null, 'Watch a few employers first.')), h('p', { class: 'mut' }, 'This page reads the postings of the employers you watch and shows which titles, skills, experience and certifications keep coming up for the kind of role you want.')));
    if (!boards.length) return h('div', { class: 'intel skills' }, head, h('p', { class: 'wempty mut' }, 'None of your watched employers has a readable job board, so there are no postings to read. Their careers pages are still checked every hour.'));
    const sample = h('p', { class: 'tsum' },
      `${a.reqs} distinct requisition${a.reqs === 1 ? '' : 's'}`, cat !== 'all' ? ` for ${CAT_LABEL[cat] ?? cat}` : '', ` at ${a.employers} of ${boards.length} watched employer${boards.length === 1 ? '' : 's'} with a job board`,
      from ? `, ${fmtDay(from)} ${from.slice(0, 4)} to ${fmtDay(to)} ${to!.slice(0, 4)}` : '', '.',
      a.reposts ? ` ${a.reposts} repost${a.reposts === 1 ? '' : 's'} counted once.` : '',
      a.boilerplate ? ` ${a.boilerplate} mention${a.boilerplate === 1 ? '' : 's'} in an employer’s repeated template text left out.` : '', loading ? ` Loading ${loading} more…` : '');
    if (a.insufficient) {
      return h('div', { class: 'intel skills' }, head, sample,
        h('div', { class: 'wempty' }, h('p', null, h('strong', null, 'Not enough evidence yet.')),
          h('p', { class: 'mut' }, `Patterns need at least ${MIN_SAMPLE} distinct postings; there ${a.reqs === 1 ? 'is' : 'are'} ${a.reqs}. Try a longer window, every role family, or watch more employers hiring for this kind of role.`)),
        a.skills.length ? h('details', null, h('summary', null, `What the ${a.reqs} posting${a.reqs === 1 ? '' : 's'} named (${a.skills.length})`), skillTable(a.skills)) : null);
    }
    const byKind = (k: SkillKind) => a.skills.filter((s) => s.kind === k);
    return h('div', { class: 'intel skills' }, head, sample,
      h('h3', { class: 'h' }, 'Recurring titles'),
      a.titles.some((t) => t.reqs > 1) ? null : h('p', { class: 'mut' }, 'No title came up more than once.'),
      h('ul', { class: 'stitles' }, a.titles.filter((t) => t.reqs > 1).slice(0, 10).map((t) => h('li', null, h('span', null, t.sample), h('span', { class: 'm mut' }, ` ${t.reqs} posting${t.reqs === 1 ? '' : 's'} · ${t.employers} employer${t.employers === 1 ? '' : 's'}`)))),
      h('h3', { class: 'h' }, 'Experience asked for'),
      h('p', null, a.years ? `${a.years.n} of ${a.reqs} postings state a minimum: from ${a.years.min} to ${a.years.max} years, median ${a.years.median}.` : `None of the ${a.reqs} postings states a number of years.`,
        Object.keys(a.seniority).length ? ` Seniority in titles: ${Object.entries(a.seniority).sort((x, y) => y[1] - x[1]).map(([k, n]) => `${k} ${n}`).join(', ')}.` : ''),
      (['tool', 'skill', 'language', 'cert'] as const).map((k) => (byKind(k).length ? [h('h3', { class: 'h' }, KIND_LABEL[k]), skillTable(byKind(k))] : null)),
      h('p', { class: 'mut note' }, `Repeated: named in ${RECURRING.reqs} or more distinct postings at ${RECURRING.employers} or more employers. Isolated: one posting. “In your profile” compares with your stack in ✦ Settings, in this browser. Read from the postings with fixed word lists, no AI; employer tags are not used.`),
      h('p', { class: 'mut note' }, 'These are what postings asked for, not what the people hired had, and not a forecast of what will be posted next.'));
  }

  function skillTable(list: SkillRow[]) {
    return h('table', { class: 'stab' },
      h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Named'), h('th', { scope: 'col' }, 'Postings'), h('th', { scope: 'col' }, 'Employers'), h('th', { scope: 'col' }, 'Pattern'), h('th', { scope: 'col' }, 'You'))),
      h('tbody', null, list.map((s) => [
        h('tr', null,
          h('th', { scope: 'row' }, h('button', { class: 'lk', type: 'button', 'aria-expanded': String(V.open === s.key), onclick: () => { V.open = V.open === s.key ? null : s.key; rerender(); } }, s.label)),
          h('td', { class: 'm' }, s.reqs), h('td', { class: 'm', title: s.employers.join(', ') }, s.employers.length),
          h('td', null, h('span', { class: `rp rp-${s.repeat}`, title: REPEAT_TEXT[s.repeat] }, s.repeat === 'recurring' ? 'Repeated' : s.repeat === 'one-employer' ? 'One employer' : 'Isolated')),
          h('td', null, s.yours ? h('span', { class: 'mine' }, 'In your profile') : h('span', { class: 'mut' }, 'Not in your profile'))),
        V.open === s.key ? h('tr', { class: 'drill' }, h('td', { colspan: '5' }, h('ul', { class: 'sev' }, s.examples.map((x) => h('li', null,
          h('q', null, x.quote), ' ', h('span', { class: 'mut' }, '— '), ext(x.url, x.title) ?? x.title, h('span', { class: 'mut' }, ` · ${x.company}${x.day ? ` · ${fmtDay(x.day)}` : ''}`)))),
          s.reqs > s.examples.length ? h('p', { class: 'mut note' }, `${s.reqs - s.examples.length} more postings not shown.`) : null)) : null,
      ])));
  }

  return { view, select };
}
