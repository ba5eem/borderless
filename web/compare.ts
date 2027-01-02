// Compare two or three employers side by side (issue #159): where each says it hires and the
// dated source for it, where its open roles can be done from, hiring activity, role mix, the
// skills its postings ask for, job system, news, culture link, and your own note.
//
// Unknown is never shown as zero: a company without a readable job board has unknown activity,
// not none. Headquarters is context, shown apart from where the company hires.
//
// The selection is kept for this tab (sessionStorage), so it survives switching views. A
// shareable link carries only public company ids (?compare=a,b,c); notes, applications and
// your location stay in this browser.

import { h, ext, host, fmtDay } from './dom.ts';
import { promptInput } from './ask.ts';
import { flagEl } from './flags.ts';
import { startupEl } from './startup.ts';
import { companyEvidence, evidenceBlock, roleReach, REACH } from './evidence.ts';
import { CATEGORIES } from './categories.ts';
import { PLATFORM, coverageText } from './jobui.ts';
import { consistency, consistencySentence } from './trends.ts';
import { aggregate } from './skills.ts';
import type { Kid } from './dom.ts';
import type { ReachKey } from './evidence.ts';
import type { Company } from './types.ts';
import type { IntelContext } from './intel.ts';
import type { HistoryCache } from './history.ts';

export const MAX_COMPARE = 3;
const KEY = 'borderless.compare';
const ID = /^[a-z0-9][a-z0-9-]{0,80}$/;
const CAT_LABEL: Record<string, string> = Object.fromEntries(CATEGORIES.map((c) => [c.key, c.label]));
const UNKNOWN = (why: string) => h('span', { class: 'unkv', title: why }, 'Unknown', h('span', { class: 'mut' }, ` · ${why}`));

/** Company ids for a share link: only ids that look like public ids and exist, at most three. */
export function linkIds(raw: string | null | undefined, known: (id: string) => boolean): string[] {
  return [...new Set(String(raw ?? '').split(',').map((s) => s.trim().toLowerCase()))].filter((s) => ID.test(s) && known(s)).slice(0, MAX_COMPARE);
}
/** The share link for a selection: the page address with ?compare= and nothing else. */
export const shareUrl = (base: string, ids: string[]) => `${base}?compare=${ids.map(encodeURIComponent).join(',')}`;

export type CompareContext = Omit<IntelContext, 'save'> & { history: HistoryCache };
export type Compare = ReturnType<typeof createCompare>;
export function createCompare({ companies, pulse, mine, details, loadDetail, history, tracker, profile, select, rerender }: CompareContext) {
  let ids: string[] = [];
  try { ids = JSON.parse(sessionStorage.getItem(KEY) ?? '[]'); } catch { ids = []; }
  if (!Array.isArray(ids)) ids = [];
  const keep = () => { try { sessionStorage.setItem(KEY, JSON.stringify(ids)); } catch { /* private mode */ } };
  const byId = (id: string) => companies().find((c) => c.id === id);
  let copied = false;

  function add(id: string) { if (!ids.includes(id) && ids.length < MAX_COMPARE && byId(id)) { ids = [...ids, id]; keep(); copied = false; } rerender(); }
  function remove(id: string) { ids = ids.filter((x) => x !== id); keep(); copied = false; rerender(); }
  const has = (id: string) => ids.includes(id);
  /** From a shared link: replaces the selection. Returns whether anything was taken. */
  function fromLink(raw: string | null | undefined) {
    const got = linkIds(raw, (id) => !!byId(id));
    if (got.length) { ids = got; keep(); }
    return got.length > 0;
  }

  /** "＋ Compare" for a company panel or list row. */
  function toggleButton(id: string) {
    const on = has(id), full = !on && ids.length >= MAX_COMPARE;
    return h('button', { class: 'jb cmp', type: 'button', 'aria-pressed': String(on), disabled: full || null,
      title: on ? 'Remove from the comparison' : full ? `You can compare up to ${MAX_COMPARE} employers` : `Add to the comparison (${ids.length}/${MAX_COMPARE})`,
      onclick: () => (on ? remove(id) : add(id)) }, on ? `✓ Comparing (${ids.length})` : '＋ Compare');
  }

  function facts(c: Company): [name: string, value: Kid, tip: string | null][] {
    const P = pulse(), d = details.get(c.id) ?? null, ev = companyEvidence(c, P.asOf, d?.company);
    const hist = c.tracked === 'board' ? history.get(c.id, 90) : null;
    const loading = !d && details.get(c.id) === null;
    // Where the open roles can be done from, from each role.
    let reach: Kid;
    if (c.tracked === 'board') {
      if (!d) reach = loading ? h('span', { class: 'mut' }, 'Loading…') : UNKNOWN('details not loaded');
      else if (!d.open.length) reach = h('span', null, '0 open roles');
      else {
        const n = Object.fromEntries((Object.keys(REACH) as ReachKey[]).map((k) => [k, 0])) as Record<ReachKey, number>;
        for (const j of d.open) n[roleReach(j, profile(), ev.policy).key]++;
        reach = h('ul', { class: 'cl' }, (Object.entries(n) as [ReachKey, number][]).filter(([, v]) => v).map(([k, v]) => h('li', null, h('span', { class: `fx reach ${REACH[k].cls}` }, REACH[k].label), ` ${v}`)));
      }
    } else if (c.tracked === 'page') reach = c.open === null ? UNKNOWN('careers page not readable without AI') : h('span', null, `${c.open} on the careers page; where each can be done from is not read`);
    else reach = UNKNOWN('no job board or careers page reached');
    const activity = c.tracked === 'board' && c.new30 !== null
      ? h('span', null, `${c.new30} new, ${c.closed30} closed in 30 days`, c.coverage && c.coverage.state !== 'ok' ? h('span', { class: 'mut' }, ` · ${coverageText(c.coverage)}`) : null)
      : UNKNOWN(c.tracked === 'page' ? 'careers page only, no history' : c.tracked === 'board' ? coverageText(c.coverage) : 'no job board');
    const cons = c.tracked !== 'board' ? UNKNOWN('no job board history') : hist ? h('span', null, consistencySentence(consistency(hist))) : h('span', { class: 'mut' }, history.state(c.id, 90) === 'failed' ? 'Could not load' : 'Loading…');
    const cats = Object.entries(c.cats ?? {}).sort((a, b) => b[1] - a[1]);
    const mix = cats.length ? h('span', null, cats.slice(0, 4).map(([k, n]) => `${CAT_LABEL[k] ?? k} ${n}`).join(' · '))
      : c.open === 0 ? h('span', null, 'No open roles now') : UNKNOWN('no role list');
    let skills: Kid;
    if (c.tracked !== 'board') skills = UNKNOWN('no postings to read');
    else if (!hist) skills = h('span', { class: 'mut' }, 'Loading…');
    else {
      const a = aggregate([{ company: c, hist }], { cat: 'all', stack: profile()?.stack });
      skills = a.reqs < 3 ? h('span', { class: 'mut' }, `Too few postings in 90 days (${a.reqs}) to say`)
        : h('span', null, a.skills.slice(0, 6).map((s) => `${s.label} ${s.reqs}`).join(' · ') || 'None of the listed skills named', h('span', { class: 'mut' }, ` · of ${a.reqs} postings, 90 days`));
    }
    const news = d?.news?.[0];
    const apps = tracker.forCompany(c.id);
    const note = mine.notes[c.id];
    return [
      ['Hiring policy', evidenceBlock(ev, { compact: true }), 'Where the company says it hires, the source and its date'],
      ['Headquarters', c.hq ? h('span', null, startupEl(c), flagEl(c.hq), ' ', [c.hq.city, c.hq.country].filter(Boolean).join(', '), h('span', { class: 'mut' }, ' · context only')) : UNKNOWN('not known'), 'Where the company is registered. Not where it hires.'],
      ['Open roles now', c.open === null || c.open === undefined ? UNKNOWN(c.coverage ? coverageText(c.coverage) : 'no role list') : h('span', { class: 'm' }, String(c.open)), null],
      ['Where roles can be done from', reach, 'Read from each open role, against your location in ⚙ Preferences'],
      ['Hiring activity', activity, null],
      ['Consistency', cons, 'Months with openings of the months observed'],
      ['Role mix', mix, 'Open roles by role type, from job titles'],
      ['Skills asked for', skills, 'Named in postings in the last 90 days, each posting once'],
      ['Applies via', c.ats.length ? h('span', null, c.ats.map((k) => (PLATFORM as Record<string, string>)[k] ?? k).join(', ')) : h('span', null, 'Its own careers page'), null],
      ['Latest news', news ? h('span', null, ext(news.url, news.title), h('span', { class: 'm mut' }, ` ${fmtDay(news.day)}`)) : d ? h('span', { class: 'mut' }, d.feeds?.length ? 'Nothing in six months' : 'No news feed found') : h('span', { class: 'mut' }, loading ? 'Loading…' : 'Not loaded'), null],
      ['Links', h('span', null, [ext(c.site, host(c.site)), ext(c.careers, 'Careers'), ext(c.culture, 'Culture')].filter(Boolean).flatMap((x, i) => (i ? [' · ', x] : [x]))), null],
      ['Your applications', apps.length ? h('span', null, `${apps.length} (latest: ${apps[0].title ?? 'a role'})`) : h('span', { class: 'mut' }, 'None'), 'From your application tracker, this browser only'],
      ['Your note', note ? h('span', { class: 'wnote' }, note) : h('span', { class: 'mut' }, 'None'), 'Private: stays in this browser and never goes into a link'],
    ];
  }

  function picker() {
    const all = companies();
    const input = h('input', { class: 'search', type: 'search', list: 'cmp-list', 'aria-label': 'Add an employer to compare', placeholder: 'Add an employer…', disabled: ids.length >= MAX_COMPARE || null,
      onkeydown: (e: KeyboardEvent & { target: HTMLInputElement }) => { if (e.key === 'Enter') pick(e.target.value); }, onchange: (e: Event & { target: HTMLInputElement }) => pick(e.target.value) });
    function pick(v: string) {
      const c = all.find((x) => x.name.toLowerCase() === String(v).trim().toLowerCase() || x.id === String(v).trim());
      if (c) add(c.id);
    }
    return h('span', { class: 'cpick' }, input, h('datalist', { id: 'cmp-list' }, all.filter((c) => !has(c.id)).map((c) => h('option', { value: c.name }))),
      h('button', { class: 'sg sm', type: 'button', disabled: ids.length >= MAX_COMPARE || null, onclick: () => pick(input.value) }, 'Add'));
  }

  function view({ stacked = false }: { stacked?: boolean } = {}) {
    ids = ids.filter((id) => byId(id));
    const cs = ids.map(byId) as Company[]; // the unknown ones are gone
    cs.forEach((c) => { loadDetail(c.id); if (c.tracked === 'board') history.get(c.id, 90); });
    const watched = companies().filter((c) => mine.watch[c.id] && !has(c.id));
    const head = h('div', { class: 'vhead' }, h('strong', null, `Compare · ${cs.length} of ${MAX_COMPARE}`),
      h('span', { class: 'mut' }, ' · every claim with its source and date; “Unknown” is never zero'),
      h('span', { class: 'r' }, picker(),
        cs.length ? h('button', { class: 'lk sm', type: 'button', title: 'Copy a link with these company ids only. Your notes and location are not in it.',
          onclick: async () => { const url = shareUrl(location.origin + location.pathname, ids); try { await navigator.clipboard.writeText(url); copied = true; } catch { await promptInput('Copy this link', { value: url, readOnly: true, yes: 'Done', no: 'Close' }); } rerender(); } }, copied ? 'Link copied' : 'Copy link') : null));
    const suggest = watched.length && cs.length < MAX_COMPARE ? h('p', { class: 'mut note' }, 'From your watchlist: ', watched.slice(0, 12).map((c, i) => [i ? ' · ' : '', h('button', { class: 'lk', type: 'button', onclick: () => add(c.id) }, c.name)])) : null;
    if (!cs.length) {
      return h('div', { class: 'intel compare' }, head, h('div', { class: 'wempty' },
        h('p', null, h('strong', null, 'Pick two or three employers.')),
        h('p', { class: 'mut' }, 'Add them here, with ＋ Compare on a company, or from your watchlist. Companies with no open roles can be compared too: their policy evidence, news and history still count.')), suggest);
    }
    const rows = cs.map(facts);
    const colHead = (c: Company) => h('div', { class: 'cch' }, h('button', { class: 'lk', type: 'button', onclick: () => select(c.id), title: 'Open the company' }, c.name, startupEl(c), flagEl(c.hq)),
      h('button', { class: 'lk sm', type: 'button', 'aria-label': `Remove ${c.name} from the comparison`, onclick: () => remove(c.id) }, 'Remove'));
    const body = stacked
      ? cs.map((c, i) => h('section', { class: 'ccard' }, colHead(c), h('dl', null, rows[i].map(([k, v]) => [h('dt', null, k), h('dd', null, v)]))))
      : h('div', { class: 'ctab-wrap' }, h('table', { class: 'ctab' },
        h('thead', null, h('tr', null, h('th', { scope: 'col' }, ''), cs.map((c) => h('th', { scope: 'col' }, colHead(c))))),
        h('tbody', null, rows[0].map(([k, , tip], r) => h('tr', null, h('th', { scope: 'row', title: tip ?? null }, k), cs.map((c, i) => h('td', null, rows[i][r][1])))))));
    return h('div', { class: 'intel compare' }, head, body, suggest,
      cs.length < 2 ? h('p', { class: 'mut note' }, 'Add one or two more to compare.') : null,
      h('p', { class: 'mut note' }, 'Sources and dates come from the company detail; activity from each company’s own job board. A shared link holds only the company ids.'));
  }

  return { view, add, remove, has, toggleButton, fromLink, ids: () => [...ids] };
}
