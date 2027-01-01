// Stats (issues #72, #77): your job hunt from the tracker in this browser. Applications and
// links opened per week, time spent on Borderless, the role types you open and apply to,
// prep time per application, what came back, and a response score per company.

import { h, safeUrl, num } from './dom.ts';
import { CATEGORIES } from './categories.ts';
import { REJECT_WHY, agoText, appliedTime, durText, eventLabel, localDay, milestones, outcomePick, rejectWhy, sameRoles, currentOutcome, eventsOf } from './tracker.ts';
import { sourceInfo } from './sources.ts';
import { outcomeOptions, PLATFORM } from './jobui.ts';
import { analytics, decisions } from './analytics.ts';
import type { Kid } from './dom.ts';
import type { StatCompany, StatRow } from './analytics.ts';
import type { Tracker } from './tracker.ts';
import type { Day, JobRecord, OutcomePick, TrackerData } from './types.ts';

/** An application, what it reached, and the keys of its records. */
export interface StatApplication { r: JobRecord; m: ReturnType<typeof milestones>; prepMs: number; keys: string[] }
interface CompanyScore { id?: string | null; name: string | null; applied: number; replied: number; rejected: number; interviews: number; offers: number; noReply: number; waiting: number; last: string; prepMs: number }
export interface StatsOptions {
  tracker: Tracker;
  companyName: (id: string) => string;
  selectCompany: (id: string) => void;
  companyOf?: (id: string) => StatCompany | null;
}
export type Stats = ReturnType<typeof createStats>;
type Tab = 'overview' | 'activity' | 'top40' | 'companies' | 'history';
type HistoryFilter = 'applied' | 'prepping' | 'all';

const CAT_LABEL: Record<string, string> = Object.fromEntries(CATEGORIES.map((c) => [c.key, c.label]));
const DAY = 86400000;
const dayOf = (iso: string | null | undefined) => (iso && iso !== 'unknown' ? localDay(iso) : null);
const weekStart = (d: Day) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7)); return t.toISOString().slice(0, 10); };
const fmt = (d: Day) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const PREP_BUCKETS: [from: number, to: number, label: string][] = [[0, 5 * 60e3, 'Under 5 min'], [5 * 60e3, 30 * 60e3, '5–30 min'], [30 * 60e3, 2 * 3600e3, '30 min–2 h'], [2 * 3600e3, Infinity, 'Over 2 h']];

/**
 * One entry per application (#154, #155): records of the same role are one, and what they
 * reached is counted once, however often it was edited. Exported for tests.
 */
export function applications(T: Partial<TrackerData>): StatApplication[] {
  const out: StatApplication[] = [];
  for (const g of sameRoles(Object.values(T.jobs ?? {}).filter((r) => r.appliedAt))) {
    const r = g[0], m = milestones(r);
    for (const o of g.slice(1)) { const x = milestones(o); for (const k of ['interview', 'offer', 'rejected', 'replied'] as const) m[k] ||= x[k]; }
    if (m.replied) m.noReply = false;
    if (m.interview) m.outside = false;
    m.withdrawn = g.some((x) => milestones(x).withdrawn) && !m.offer;
    m.waiting = !m.replied && !m.noReply && !m.withdrawn;
    out.push({ r, m, prepMs: Math.max(...g.map((x) => x.prepMs ?? 0)), keys: g.map((x) => x.key) });
  }
  return out;
}

/** Everything the page shows, worked out from the tracker data. Exported for tests. */
export function summarize(T: Partial<TrackerData>, now = Date.now()) {
  const jobs = Object.values(T.jobs ?? {});
  const apps = applications(T);
  const dated = apps.filter((a) => dayOf(a.r.appliedAt));
  const todayD = localDay(now);
  const weeks = Array.from({ length: 12 }, (_, i) => weekStart(localDay(now - (11 - i) * 7 * DAY)));
  const perWeek = <X,>(items: X[], dayFn: (x: X) => Day | null) => weeks.map((w) => items.filter((x) => { const d = dayFn(x); return d && weekStart(d) === w; }).length);
  const days14 = Array.from({ length: 14 }, (_, i) => localDay(now - (13 - i) * DAY));

  const byCat: Record<string, { opened: number; applied: number }> = {};
  const add = (k: string, f: 'opened' | 'applied') => { byCat[k] ??= { opened: 0, applied: 0 }; byCat[k][f]++; };
  for (const r of jobs) if (r.opened) for (const k of (r.cats?.length ? r.cats : ['_none'])) add(k, 'opened');
  for (const { r } of apps) for (const k of (r.cats?.length ? r.cats : ['_none'])) add(k, 'applied');

  const withPrep = apps.filter((a) => a.prepMs > 0);
  const prepRows = PREP_BUCKETS.map(([lo, hi, label]) => {
    const rs = withPrep.filter((a) => a.prepMs >= lo && a.prepMs < hi);
    return { label, n: rs.length, replied: rs.filter((a) => a.m.replied).length, interviews: rs.filter((a) => a.m.interview).length, decided: rs.filter((a) => !a.m.waiting).length };
  });

  const cos = new Map<string, CompanyScore>();
  for (const { r, m, prepMs } of apps) {
    const k = r.company ?? r.companyName ?? '?';
    const c = cos.get(k) ?? { id: r.company, name: r.companyName ?? (k === '?' ? 'Marked before Stats existed' : null), applied: 0, replied: 0, rejected: 0, interviews: 0, offers: 0, noReply: 0, waiting: 0, last: '', prepMs: 0 };
    c.applied++;
    if (m.replied) c.replied++;
    if (m.rejected) c.rejected++;
    if (m.interview) c.interviews++;
    if (m.offer) c.offers++;
    if (m.noReply) c.noReply++;
    if (m.waiting) c.waiting++;
    c.prepMs += prepMs;
    if (appliedTime(r) > c.last) c.last = appliedTime(r);
    cos.set(k, c);
  }
  const days = dated.map((a) => dayOf(a.r.appliedAt)).sort();
  const opens7 = (T.opens ?? []).filter((o) => now - Date.parse(o.at) < 7 * DAY).length;
  const browse7 = days14.slice(-7).reduce((s, d) => s + (T.browse?.[d] ?? 0), 0);
  const count = (k: 'replied' | 'interview' | 'offer' | 'rejected' | 'noReply' | 'waiting') => apps.filter((a) => a.m[k]).length;
  return {
    weeks, appliedPerWeek: perWeek(dated, (a) => dayOf(a.r.appliedAt)), opensPerWeek: perWeek(T.opens ?? [], (o) => dayOf(o.at)),
    days14, browse: days14.map((d) => T.browse?.[d] ?? 0),
    byCat, prepRows,
    companies: [...cos.values()].sort((a, b) => b.applied - a.applied || String(b.last).localeCompare(String(a.last))),
    totals: {
      applied: apps.length,
      undated: apps.length - dated.length,
      first: days[0] ?? null, last: days.at(-1) ?? null,
      inWeeks: perWeek(dated, (a) => dayOf(a.r.appliedAt)).reduce((x, y) => x + y, 0),
      appliedWeek: dated.filter((a) => now - Date.parse(a.r.appliedAt!) < 7 * DAY).length,
      opened: jobs.filter((r) => r.opened).length,
      opens7, browse7, browseToday: T.browse?.[todayD] ?? 0,
      replied: count('replied'), interviews: count('interview'), offers: count('offer'), rejected: count('rejected'),
      noReply: count('noReply'), waiting: count('waiting'),
      decided: apps.length - count('waiting'),
      avgPrep: withPrep.length ? withPrep.reduce((s, a) => s + a.prepMs, 0) / withPrep.length : 0,
      prepped: withPrep.length,
      prepping: jobs.filter((r) => r.prepMs! > 0 || r.prepAt).length,
    },
  };
}

/** Below this many applications a rate says little; the page says so. */
export const SMALL_SAMPLE = 10;

const pct = (a: number, b: number) => (b ? `${Math.round(a / b * 100)}%` : '–');

export function createStats({ tracker, companyName, selectCompany, companyOf = () => null }: StatsOptions) {
  const dialog = h('dialog', { class: 'settings stats', 'aria-label': 'Analytics' });
  const button = h('button', { class: 'sg sm', type: 'button', title: 'Analytics: how you use Borderless, what you look at, your applications, prep time and what came back (this browser only)', onclick: () => open() }, '▤ Analytics');
  const Q: { tab: Tab; filter: HistoryFilter; lim: number } = { tab: 'overview', filter: 'applied', lim: 50 };

  const tile = (label: string, value: Kid, sub: string, tip: string) => h('div', { class: 'kpi', title: tip }, h('div', { class: 'lbl' }, label), h('div', { class: 'm kv' }, value), sub ? h('div', { class: 'mut ks' }, sub) : null);
  /** Vertical bars with a label under each and the value in a tooltip; one hue, magnitude only. */
  function bars(values: number[], labels: string[], { fmt: f = String, unit = '', cls = '' }: { fmt?: (n: number) => string; unit?: string; cls?: string } = {}) {
    const max = Math.max(1, ...values);
    return h('div', { class: 'sbars ' + cls, role: 'img', 'aria-label': labels.map((l, i) => `${l}: ${f(values[i])}${unit}`).join(', ') },
      values.map((v, i) => h('div', { class: 'sb', title: `${labels[i]}: ${f(v)}${unit}` },
        h('span', { class: 'm sv' }, v ? f(v) : ''), h('span', { class: 'sf' }, h('i', { style: { height: (v / max * 100) + '%' } })), h('span', { class: 'm sl' }, labels[i]))));
  }
  const hbar = (label: string, v: number, max: number, right: string, tip: string) => h('div', { class: 'hb', title: tip }, h('span', { class: 'nm' }, label), h('span', { class: 'bar' }, h('span', { class: 'old', style: { width: (v / Math.max(1, max) * 100) + '%' } })), h('span', { class: 'm n' }, right));

  /** What happened, in order: "Submitted Dec 2 → Interview Dec 9 → Not a fit". */
  const EV = { submitted: 'Submitted', follow_up: 'Followed up' };
  const trail = (r: JobRecord) => { const ev = eventsOf(r); return ev.length > 1 ? h('div', { class: 'mut trail' }, ev.map((e) => `${eventLabel(e, EV)}${e.at ? ` ${fmt(localDay(e.at))}` : ''}`).join(' → ')) : null; };

  /** The top 40 (#212), in four groups. A number with nothing to go on yet folds away (#229). */
  function top40(T: TrackerData) {
    let n = 0;
    const groups = analytics(T, { companyOf });
    const item = (r: StatRow & { n: number }) => h('li', { class: r.missing ? 'na' : null, title: r.tip ?? '', value: r.n },
      h('span', { class: 'al' }, r.label),
      h('span', { class: 'ar' }, r.missing ? h('span', { class: 'mut as' }, r.missing) : [h('span', { class: /^[\d–]/.test(r.value!) ? 'm av' : 'av' }, r.value), r.sub ? h('span', { class: 'mut as' }, r.sub) : null]));
    return h('section', { class: 'top40' },
      h('h3', { class: 'h' }, 'Top 40 job search analytics'),
      h('div', { class: 'a40' }, groups.map((g) => {
        const rows = g.rows.map((r) => ({ ...r, n: ++n }));
        const have = rows.filter((r) => !r.missing), missing = rows.filter((r) => r.missing);
        return h('div', { class: 'a40g', 'data-group': g.key },
          h('h4', null, g.title, h('span', { class: 'mut gc' }, `${have.length} of ${rows.length}`)),
          have.length ? h('ol', null, have.map(item)) : null,
          missing.length ? h('details', { class: 'a40na' }, h('summary', { class: 'mut' }, `${missing.length} not counted yet`), h('ol', null, missing.map(item))) : null);
      })),
      h('p', { class: 'mut note' }, 'Usage (sessions, hours, features, searches) is counted from when Analytics was added; what you type in a search is never kept. Response and interview numbers come only from outcomes you record.'));
  }

  function render() {
    const T = tracker.data;
    const S = summarize(T);
    const t = S.totals;
    const cats = Object.entries(S.byCat).filter(([k]) => k !== '_none').sort((a, b) => b[1].applied - a[1].applied || b[1].opened - a[1].opened);
    const catMax = Math.max(1, ...cats.map(([, v]) => v.opened));
    const top = cats[0];

    const history = Object.values(T.jobs).filter((r) => (Q.filter === 'applied' ? r.appliedAt : Q.filter === 'prepping' ? r.prepAt : true))
      .sort((a, b) => String(b.appliedAt && b.appliedAt !== 'unknown' ? b.appliedAt : b.opened ?? '').localeCompare(String(a.appliedAt && a.appliedAt !== 'unknown' ? a.appliedAt : a.opened ?? '')));
    const opensBy = new Map<string, number>();
    for (const o of T.opens) opensBy.set(o.key, (opensBy.get(o.key) ?? 0) + 1);

    const histRow = (r: JobRecord) => h('tr', null,
      h('td', null, safeUrl(r.url) ? h('a', { href: safeUrl(r.url), target: '_blank', rel: 'noopener noreferrer' }, r.title ?? 'Untitled role') : (r.title ?? `Posting ${r.id ?? ''} (marked before Stats existed)`),
        (() => { const si = sourceInfo(r); return si ? h('span', { class: 'src-tag', title: si.tip }, si.name) : null; })(),
        h('div', { class: 'mut' }, r.company ? h('button', { class: 'co', type: 'button', onclick: () => { dialog.close(); selectCompany(r.company!); } }, r.companyName ?? companyName(r.company)) : (r.companyName ?? ''),
          (r.cats ?? []).length ? ` · ${(r.cats ?? []).map((k) => CAT_LABEL[k] ?? k).join(', ')}` : '', r.platform && !r.source ? ` · ${PLATFORM[r.platform] ?? r.platform}` : '')),
      h('td', { class: 'm' }, r.opened ? agoText(r.opened) : '–', opensBy.get(r.key) ? h('div', { class: 'mut' }, `${opensBy.get(r.key)} opens`) : null),
      h('td', { class: 'm', title: r.prepAt ? 'Timer running' : '' }, r.prepMs || r.prepAt ? durText(tracker.prepMs(r)) + (r.prepAt ? ' ⏱' : '') : '–'),
      h('td', { class: 'm' }, r.appliedAt ? (r.appliedAt === 'unknown' ? 'yes, date unknown' : agoText(r.appliedAt)) : '–'),
      h('td', null, r.appliedAt ? [h('select', { class: 'se sm outcome o-' + (currentOutcome(eventsOf(r)) || 'wait'), 'aria-label': `Outcome of ${r.title ?? 'this application'}`, onchange: (e: Event & { target: HTMLSelectElement }) => { tracker.setOutcome(r.key, e.target.value as OutcomePick); render(); } },
        outcomeOptions(outcomePick(eventsOf(r)))), trail(r)] : null));

    const wkLabels = S.weeks.map((w) => fmt(w));
    // What the rates rest on (#155): how many applications, over which days, and how many undated.
    const base = t.applied ? `of ${t.applied} submitted application${t.applied === 1 ? '' : 's'}` : 'no applications yet';
    const range = t.first ? `${fmt(t.first)}${t.last !== t.first ? ` – ${fmt(t.last!)}` : ''}${t.undated ? `, plus ${t.undated} with no date` : ''}` : t.undated ? `${t.undated} with no date` : '';
    const small = t.applied && t.applied < SMALL_SAMPLE ? h('span', { class: 'small-n', title: 'Rates from so few applications can swing a lot with one more answer' }, ` Small sample (${t.applied}): read the rates loosely.`) : null;
    // The popup in tabs (#229): the pipeline and the few numbers that matter first, the rest a
    // click away, so it does not open on a wall of numbers.
    const stages: [label: string, n: number, tip: string][] = [
      ['Opened', t.opened, 'Roles whose posting you opened'],
      ['Prepared', t.prepping, 'Roles you timed with ⏱ Prep'],
      ['Applied', t.applied, 'Applications you confirmed'],
      ['Heard back', t.replied, 'Applications with a reply you recorded'],
      ['Interview', t.interviews, 'Applications that reached an interview or an offer'],
      ['Offer', t.offers, 'Applications that reached an offer'],
    ];
    // The reasons that came with a no (#407).
    const why = REJECT_WHY.map(([k, label]) => [label.toLowerCase(), applications(T).filter((a) => a.m.rejected && rejectWhy(eventsOf(a.r)) === k).length] as const).filter(([, n]) => n).map(([l, n]) => `${n} ${l}`).join(', ');
    const stageMax = Math.max(1, ...stages.map(([, n]) => n));
    const pipeline = h('section', { class: 'pipe' },
      h('h3', { class: 'h' }, 'Your pipeline'),
      h('ol', { class: 'pipeline' }, stages.map(([l, n, tip], i) => {
        const outcome = i >= 3, prev = stages[i - 1]?.[1];
        const sub = outcome && !t.decided ? 'record what came back' : i === 0 ? '' : i >= 3 ? `${pct(n, t.applied)} of applied` : prev ? `${pct(n, prev)} of ${stages[i - 1][0].toLowerCase()}` : '';
        return h('li', { class: 'stage' + (outcome && !t.decided ? ' na' : ''), title: `${tip}: ${n}`, },
          h('span', { class: 'sl' }, l), h('span', { class: 'sbar' }, h('i', { style: { width: `${Math.max(n ? 2 : 0, n / stageMax * 100)}%` } })), h('span', { class: 'm sn' }, num(n)), h('span', { class: 'mut sp' }, sub));
      })),
      t.applied || t.undated ? h('p', { class: 'mut note basis' }, `Rates are out of ${t.applied} submitted application${t.applied === 1 ? '' : 's'}${range ? ` (${range})` : ''}: ${t.waiting} waiting, ${t.noReply} marked no reply, ${t.replied} with a recorded reply (${t.rejected} turned down${why ? `: ${why}` : ''}). Browsing time, prep and opened links are counted apart from them.`, small) : null,
      t.undated ? h('p', { class: 'mut note' }, `${t.undated} application${t.undated === 1 ? ' has' : 's have'} no date (marked before dates were kept): counted in totals, not in the weeks.`) : null);
    const tabs: [Tab, string][] = [['overview', 'Overview'], ['activity', 'Activity'], ['top40', 'All 40 numbers'], ['companies', `Companies${S.companies.length ? ` · ${S.companies.length}` : ''}`], ['history', 'History']];
    if (!tabs.some(([k]) => k === Q.tab)) Q.tab = 'overview';
    const panel = {
      overview: () => [pipeline,
        h('div', { class: 'kpis' },
        tile('Applied', num(t.applied), `${t.appliedWeek} this week`, 'Applications you confirmed. Opening a posting or saving it does not count.'),
        tile('Interviews', t.decided ? num(t.interviews) : '–', !t.decided ? 'record what came back' : t.offers ? `${t.offers} offer${t.offers === 1 ? '' : 's'}` : `${pct(t.interviews, t.applied)} ${base}`, 'Applications that reached an interview or an offer, each counted once, even if a rejection came after'),
        tile('Response rate', t.decided ? pct(t.replied, t.applied) : '–', !t.decided ? (t.applied ? 'record what came back with the menu next to Applied ✓' : base) : `${t.replied} repl${t.replied === 1 ? 'y' : 'ies'} ${base}`, 'Applications with a reply you recorded (turned down, interview or offer), out of every application you submitted. Waiting and No reply are not replies.'),
        tile('Avg prep', t.prepped ? durText(t.avgPrep) : '–', t.prepped ? `over ${t.prepped} timed` : 'use ⏱ Prep on a role', 'From ⏱ Prep to Applied, pauses left out'),
        tile('Browsing', durText(t.browse7 * 1000), `last 7 days · ${durText(t.browseToday * 1000)} today`, 'Time this tab was in front and you were using it (idle over 5 minutes is not counted)'),
        tile('Links opened', num(t.opens7), 'last 7 days', 'Open posting, Read and Customize résumé clicks'),
        top ? tile('Mostly', CAT_LABEL[top[0]] ?? top[0], `${top[1].applied} applied · ${top[1].opened} opened`, 'The role type you apply to most') : null),
        h('div', { class: 'sgrid' },
          h('section', null, h('h3', { class: 'h' }, 'Applications per week'), bars(S.appliedPerWeek, wkLabels.map((l, i) => (i % 2 ? '' : l)), { unit: ' applied' })),
          (() => {
        // "Did you apply?" answers (#217), by category.
        const D = decisions(T), max = Math.max(1, ...D.rows.map((r) => r.n));
        return h('section', { class: 'decisions' }, h('h3', { class: 'h' }, 'Why you did or didn’t apply'),
          D.answered ? [h('div', { class: 'hbars' }, D.rows.map((r) => hbar(r.cat, r.n, max, num(r.n), r.reasons.map(([l, n]) => `${l}: ${n}`).join('\n')))),
            h('p', { class: 'mut note' }, `From your answers to “Did you apply?” after opening a posting: ${D.notApplied} passed on, with a reason. Positive counts roles you applied to (${D.applied}) and plan to apply to.`)]
            : h('p', { class: 'mut' }, 'When you come back from a posting, Borderless asks whether you applied. Say why not, and the reasons add up here.'));
      })())],
      activity: () => [h('div', { class: 'sgrid' },
        h('section', null, h('h3', { class: 'h' }, 'Links opened per week'), bars(S.opensPerWeek, wkLabels.map((l, i) => (i % 2 ? '' : l)), { unit: ' opened', cls: 'alt' })),
        h('section', null, h('h3', { class: 'h' }, 'Time on Borderless per day'), bars(S.browse.map((s) => Math.round(s / 60)), S.days14.map((d, i) => (i % 2 ? '' : fmt(d))), { fmt: (m) => durText(m * 60e3), cls: 'alt2' })),
        h('section', null, h('h3', { class: 'h' }, 'Role types you open and apply to'),
          cats.length ? h('div', { class: 'hbars' }, cats.slice(0, 10).map(([k, v]) => hbar(CAT_LABEL[k] ?? k, v.opened, catMax, `${v.applied}/${v.opened}`, `${CAT_LABEL[k] ?? k}: opened ${v.opened}, applied to ${v.applied}`)),
            h('p', { class: 'mut note' }, 'Bar: roles opened. Number: applied / opened.')) : h('p', { class: 'mut' }, 'Open or apply to a few roles to see this.')),
        h('section', null, h('h3', { class: 'h' }, 'Does prep time help?'),
          t.prepped && t.decided ? h('table', { class: 'stbl' }, h('thead', null, h('tr', null, ['Prep time', 'Applied', 'Replied', 'Interview'].map((x) => h('th', null, x)))),
            h('tbody', null, S.prepRows.map((r) => h('tr', null, h('td', null, r.label), h('td', { class: 'm' }, r.n), h('td', { class: 'm' }, r.n ? `${r.replied} · ${pct(r.replied, r.n)}` : '–'), h('td', { class: 'm' }, r.n ? `${r.interviews} · ${pct(r.interviews, r.n)}` : '–')))))
            : h('p', { class: 'mut' }, 'Time a few applications with ⏱ Prep, then mark what came back. This compares reply and interview rates by how long you prepared.')))],
      top40: () => [top40(T)],
      companies: () => [h('section', null, h('h3', { class: 'h' }, 'Response score by company'),
        S.companies.length ? h('table', { class: 'stbl' },
          h('thead', null, h('tr', null, ['Company', 'Applied', 'Response', 'Turned down', 'Interviews', 'Waiting', 'Prep', 'Last applied'].map((x) => h('th', null, x)))),
          h('tbody', null, S.companies.slice(0, 40).map((c) => h('tr', null,
            h('td', null, c.id ? h('button', { class: 'co', type: 'button', onclick: () => { dialog.close(); selectCompany(c.id!); } }, c.name ?? companyName(c.id)) : c.name ?? '?'),
            h('td', { class: 'm' }, c.applied), h('td', { class: 'm', title: `${c.replied} recorded repl${c.replied === 1 ? 'y' : 'ies'} out of ${c.applied} application${c.applied === 1 ? '' : 's'}` }, pct(c.replied, c.applied)), h('td', { class: 'm' }, c.rejected), h('td', { class: 'm' }, c.interviews), h('td', { class: 'm' }, c.waiting),
            h('td', { class: 'm' }, c.prepMs ? durText(c.prepMs) : '–'), h('td', { class: 'm' }, agoText(c.last))))))
          : h('p', { class: 'mut' }, 'No applications yet.'))],
      history: () => [h('section', null,
        h('div', { class: 'ph' }, h('h3', { class: 'h' }, 'History'),
          h('span', { class: 'segs' }, ([['applied', 'Applied'], ['prepping', 'Prepping'], ['all', 'Everything opened']] as [HistoryFilter, string][]).map(([k, l]) => h('button', { class: 'sg sm' + (Q.filter === k ? ' on' : ''), type: 'button', 'aria-pressed': String(Q.filter === k), onclick: () => { Q.filter = k; Q.lim = 50; render(); } }, l)))),
        history.length ? h('table', { class: 'stbl hist' }, h('thead', null, h('tr', null, ['Role', 'First opened', 'Prep', 'Applied', 'Outcome'].map((x) => h('th', null, x)))), h('tbody', null, history.slice(0, Q.lim).map(histRow)))
          : h('p', { class: 'mut' }, 'Nothing here yet.'),
        history.length > Q.lim ? h('button', { class: 'sg more', type: 'button', onclick: () => { Q.lim += 100; render(); } }, `Show more (${history.length - Q.lim})`) : null)],
    }[Q.tab]();
    dialog.replaceChildren(...[
      h('div', { class: 'shead' }, h('h2', null, 'Analytics'), h('button', { class: 'jb', type: 'button', onclick: () => dialog.close() }, 'Close')),
      T.applyFix && !T.applyFix.done && T.applyFix.keys!.length ? h('p', { class: 'snote fixnote' },
        `Fixed: clicking Apply ↗ (now Open posting) used to mark a role as applied by itself. ${T.applyFix.keys!.length} mark${T.applyFix.keys!.length === 1 ? '' : 's'} made that way ${T.applyFix.keys!.length === 1 ? 'was' : 'were'} removed, so the numbers below count only roles you marked yourself. `,
        h('button', { class: 'lk', type: 'button', onclick: () => { tracker.settleApplyFix(false); render(); } }, 'OK'), ' · ',
        h('button', { class: 'lk', type: 'button', title: 'If you did apply to them', onclick: () => { tracker.settleApplyFix(true); render(); } }, 'I did apply: put them back'),
        // Or one by one, for a mix of real applications and marks the click made (#133).
        h('ul', { class: 'fixlist' }, T.applyFix.keys!.map((k) => T.jobs[k]).filter(Boolean).map((r) => h('li', null,
          `${r.title ?? `Posting ${r.id ?? ''}`}${r.companyName ? ` · ${r.companyName}` : r.company ? ` · ${companyName(r.company)}` : ''}${r.autoAppliedAt ? ` · ${agoText(r.autoAppliedAt)}` : ''} `,
          h('button', { class: 'lk', type: 'button', onclick: () => { tracker.reviewApplyFix(r.key, true); render(); } }, 'I applied'), ' · ',
          h('button', { class: 'lk', type: 'button', onclick: () => { tracker.reviewApplyFix(r.key, false); render(); } }, 'I didn’t'))))) : null,
      h('div', { class: 'segs stabs', role: 'tablist', 'aria-label': 'Analytics' }, tabs.map(([k, l]) => h('button', { class: 'sg sm' + (Q.tab === k ? ' on' : ''), type: 'button', role: 'tab', 'aria-selected': String(Q.tab === k), onclick: () => { Q.tab = k; render(); dialog.scrollTop = 0; } }, l))),
      h('div', { class: 'an-panel', role: 'tabpanel', 'aria-label': tabs.find(([k]) => k === Q.tab)![1] }, panel),
      h('p', { class: 'mut snote sfoot' }, 'Kept in this browser only, like your watchlist. Use ⏱ Prep on a role to time an application; set what came back with the menu next to Applied ✓. Export it in ⇅ Your data.'),
    ].filter(Boolean) as HTMLElement[]);
  }
  function open() { render(); if (!dialog.open) dialog.showModal(); }
  tracker.onChange(() => { if (dialog.open) render(); });
  return { button, dialog, open, render };
}

export { OUTCOME_LABEL } from './tracker.ts';
