// The Hiring systems view (#330), in Intelligence: every employer with the system it takes
// applications through, how sure that is and where it was seen; which of your applications went
// through each; and what is known about the vendors. Loaded when it is first opened (intel.ts).

import { h, ext, fmtDay, num } from './dom.ts';
import { PLATFORM } from './jobui.ts';
import { identify, systemOf } from './platforms.ts';
import { FINDING, RESEARCH, VENDORS } from './platforms-data.ts';
import type { Identified } from './platforms.ts';
import type { Source } from './platforms-data.ts';
import type { Company, JobRecord } from './types.ts';

interface PlatformsContext {
  companies(): Company[];
  tracker?: { data: { jobs: Record<string, JobRecord> } } | null;
  select(id: string): void;
  rerender(): void;
}
type Row = { c: Company; id: Identified };
/** One system: its employers, and the ones you applied to through it. */
export interface SystemRow { key: string; name: string; rows: Row[]; confirmed: number; applied: string[] }

/** Every system with an employer or an application of yours, yours first and then the most used. Pure. */
export function systems(companies: Company[], jobs: Record<string, JobRecord> = {}): { list: SystemRow[]; unknown: number } {
  const by = new Map<string, SystemRow>(), ids = new Map(companies.map((c) => [c.id, c]));
  const of = (key: string) => { let s = by.get(key); if (!s) by.set(key, s = { key, name: PLATFORM[key] ?? key, rows: [], confirmed: 0, applied: [] }); return s; };
  let unknown = 0;
  for (const c of companies) {
    const found = identify(c);
    if (!found.length) unknown++;
    for (const id of found) { const s = of(id.key); s.rows.push({ c, id }); if (id.confidence === 'confirmed') s.confirmed++; }
  }
  for (const r of Object.values(jobs)) {
    if (!r.appliedAt) continue;
    const c = r.company ? ids.get(r.company) : null, k = systemOf(r, c), name = c?.name ?? r.companyName;
    if (k && name && !of(k).applied.includes(name)) of(k).applied.push(name);
  }
  return { list: [...by.values()].sort((a, b) => b.applied.length - a.applied.length || b.rows.length - a.rows.length || a.name.localeCompare(b.name)), unknown };
}

const SHOW = 40;
const sources = (list: Source[]) => { const [first] = list; return first ? h('p', { class: 'hs-src' }, 'Source: ', list.map((s, i) => [i ? ' · ' : null, ext(s.url, s.label)]), h('span', { class: 'mut' }, `, read ${fmtDay(first.checked)} ${first.checked.slice(0, 4)}`)) : null; };

export function createPlatforms(ctx: PlatformsContext) {
  const U = { q: '', open: new Set<string>(), all: new Set<string>() };

  const employer = ({ c, id }: Row) => h('li', null,
    h('button', { class: 'lk', type: 'button', onclick: () => ctx.select(c.id) }, c.name),
    h('span', { class: 'hs-c ' + id.confidence }, id.confidence === 'confirmed' ? 'Confirmed' : 'Likely'),
    h('span', { class: 'mut' }, id.source, id.checkedAt ? ` · checked ${fmtDay(id.checkedAt)}` : ''));

  const system = (s: SystemRow) => {
    const all = U.all.has(s.key), rows = [...s.rows].sort((a, b) => a.c.name.localeCompare(b.c.name));
    return h('details', { class: 'hs-s', open: U.open.has(s.key), ontoggle: (e: Event) => { const open = (e.currentTarget as HTMLDetailsElement).open; if (open === U.open.has(s.key)) return; U.open[open ? 'add' : 'delete'](s.key); ctx.rerender(); } },
      h('summary', null, h('strong', null, s.name), h('span', { class: 'm' }, `${num(s.rows.length)} employer${s.rows.length === 1 ? '' : 's'}`),
        h('span', { class: 'mut' }, s.rows.length ? `${num(s.confirmed)} confirmed` : ''), s.applied.length ? h('span', { class: 'hs-you' }, `You applied to ${s.applied.slice(0, 3).join(', ')}${s.applied.length > 3 ? ` and ${s.applied.length - 3} more` : ''}`) : null),
      U.open.has(s.key) ? [h('ul', { class: 'hs-e' }, rows.slice(0, all ? undefined : SHOW).map(employer)),
        rows.length > SHOW && !all ? h('button', { class: 'jb', type: 'button', onclick: () => { U.all.add(s.key); ctx.rerender(); } }, `Show all ${num(rows.length)}`) : null] : null);
  };

  const vendors = (type: 'ats' | 'screening') => VENDORS.filter((v) => v.type === type && v.finding !== 'not-checked').map((v) =>
    h('li', null, h('div', null, h('strong', null, v.name), h('span', { class: 'hs-f ' + v.finding }, FINDING[v.finding])), h('p', null, v.says), sources(v.sources)));

  const results = h('div', { class: 'hs-r', 'aria-live': 'polite' });
  function find() {
    const q = U.q.trim().toLowerCase();
    if (!q) { results.replaceChildren(); return; }
    const hits = ctx.companies().filter((c) => c.name.toLowerCase().includes(q)).slice(0, 12);
    results.replaceChildren(hits.length ? h('ul', { class: 'hs-e' }, hits.flatMap((c) => { const ids = identify(c); return ids.length ? ids.map((id) => h('li', null, h('button', { class: 'lk', type: 'button', onclick: () => ctx.select(c.id) }, c.name), h('span', { class: 'hs-c ' + id.confidence }, id.name, id.confidence === 'likely' ? ', likely' : ''), h('span', { class: 'mut' }, id.source)))
      : [h('li', null, h('button', { class: 'lk', type: 'button', onclick: () => ctx.select(c.id) }, c.name), h('span', { class: 'hs-c' }, 'Not known'), h('span', { class: 'mut' }, 'It takes applications on its own careers page'))]; })) : h('p', { class: 'mut' }, 'No employer by that name in the list.'));
  }
  // One box for the life of the view, so a redraw does not take the focus out of it.
  const box = h('input', { class: 'search', type: 'search', 'aria-label': 'Find an employer', placeholder: 'Find an employer', oninput: () => { U.q = box.value; find(); } });

  return {
    view() {
      const { list, unknown } = systems(ctx.companies(), ctx.tracker?.data.jobs);
      const unread = VENDORS.filter((v) => v.type === 'ats' && v.finding === 'not-checked').map((v) => v.name);
      find();
      return h('section', { class: 'intel hs' },
        h('div', { class: 'vhead' }, h('h2', { class: 'h' }, 'Hiring systems'), h('span', { class: 'r' }, box)),
        h('p', { class: 'tsum' }, 'The product each employer takes applications through. Two employers on the same one does not mean that they share anything about you.'),
        results,
        h('div', { class: 'hs-l' }, list.map(system)),
        h('p', { class: 'note mut' }, `${num(unknown)} employer${unknown === 1 ? ' uses' : 's use'} a system Borderless does not recognise, or only a careers page. The list grows as employers are added and their job boards are found. Confirmed: Borderless reads the employer’s own board there. Likely: only a link points there, or the board stopped answering.`),
        h('h3', { class: 'h' }, 'Do they share your data?'),
        RESEARCH.map((r) => h('div', { class: 'hs-q' }, h('strong', null, r.title), h('p', null, r.text), sources(r.sources))),
        h('h3', { class: 'h' }, 'What each hiring system says'),
        h('ul', { class: 'hs-v' }, vendors('ats')),
        h('p', { class: 'note mut' }, `Not read for this page yet: ${unread.slice(0, -1).join(', ')} and ${unread.at(-1)}. Nothing is said about them either way.`),
        h('h3', { class: 'h' }, 'Test and screening companies'),
        h('p', { class: 'note' }, 'An employer can add one of these to any hiring system. Borderless cannot see which employers do; the invitation you get names it.'),
        h('ul', { class: 'hs-v' }, vendors('screening')));
    },
  };
}
