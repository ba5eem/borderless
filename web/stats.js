// Stats (issues #72, #77): your job hunt from the tracker in this browser. Applications and
// links opened per week, time spent on Borderless, the role types you open and apply to,
// prep time per application, what came back, and a response score per company.

import { h, safeUrl, num } from './dom.js';
import { CATEGORIES } from './categories.js';
import { OUTCOMES, OUTCOME_LABEL, agoText, appliedTime, durText, localDay } from './tracker.js';
import { PLATFORM } from './jobui.js';

const CAT_LABEL = Object.fromEntries(CATEGORIES.map((c) => [c.key, c.label]));
const DAY = 86400000;
const dayOf = (iso) => (iso && iso !== 'unknown' ? localDay(iso) : null);
const weekStart = (d) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7)); return t.toISOString().slice(0, 10); };
const fmt = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const REPLIED = new Set(['rejected', 'interview', 'offer']);
const PREP_BUCKETS = [[0, 5 * 60e3, 'Under 5 min'], [5 * 60e3, 30 * 60e3, '5–30 min'], [30 * 60e3, 2 * 3600e3, '30 min–2 h'], [2 * 3600e3, Infinity, 'Over 2 h']];

/** Everything the page shows, worked out from the tracker data. Exported for tests. */
export function summarize(T, now = Date.now()) {
  const jobs = Object.values(T.jobs ?? {});
  const applied = jobs.filter((r) => r.appliedAt);
  const dated = applied.filter((r) => dayOf(r.appliedAt));
  const todayD = localDay(now);
  const weeks = Array.from({ length: 12 }, (_, i) => weekStart(localDay(now - (11 - i) * 7 * DAY)));
  const perWeek = (items, dayFn) => weeks.map((w) => items.filter((x) => { const d = dayFn(x); return d && weekStart(d) === w; }).length);
  const days14 = Array.from({ length: 14 }, (_, i) => localDay(now - (13 - i) * DAY));

  const byCat = {};
  const add = (k, f) => { byCat[k] ??= { opened: 0, applied: 0 }; byCat[k][f]++; };
  for (const r of jobs) for (const k of (r.cats?.length ? r.cats : ['_none'])) { if (r.opened) add(k, 'opened'); if (r.appliedAt) add(k, 'applied'); }

  const withPrep = applied.filter((r) => r.prepMs > 0);
  const prepRows = PREP_BUCKETS.map(([lo, hi, label]) => {
    const rs = withPrep.filter((r) => r.prepMs >= lo && r.prepMs < hi);
    const decided = rs.filter((r) => r.outcome);
    return { label, n: rs.length, replied: rs.filter((r) => REPLIED.has(r.outcome)).length, interviews: rs.filter((r) => r.outcome === 'interview' || r.outcome === 'offer').length, decided: decided.length };
  });

  const cos = new Map();
  for (const r of applied) {
    const k = r.company ?? r.companyName ?? '?';
    const c = cos.get(k) ?? { id: r.company, name: r.companyName ?? (k === '?' ? 'Marked before Stats existed' : null), applied: 0, replied: 0, rejected: 0, interviews: 0, offers: 0, noReply: 0, last: '', prepMs: 0 };
    c.applied++;
    if (REPLIED.has(r.outcome)) c.replied++;
    if (r.outcome === 'rejected') c.rejected++;
    if (r.outcome === 'interview' || r.outcome === 'offer') c.interviews++;
    if (r.outcome === 'offer') c.offers++;
    if (r.outcome === 'no_reply') c.noReply++;
    c.prepMs += r.prepMs ?? 0;
    if (appliedTime(r) > c.last) c.last = appliedTime(r);
    cos.set(k, c);
  }
  const decided = applied.filter((r) => r.outcome);
  const opens7 = (T.opens ?? []).filter((o) => now - Date.parse(o.at) < 7 * DAY).length;
  const browse7 = days14.slice(-7).reduce((s, d) => s + (T.browse?.[d] ?? 0), 0);
  return {
    weeks, appliedPerWeek: perWeek(dated, (r) => dayOf(r.appliedAt)), opensPerWeek: perWeek(T.opens ?? [], (o) => dayOf(o.at)),
    days14, browse: days14.map((d) => T.browse?.[d] ?? 0),
    byCat, prepRows,
    companies: [...cos.values()].sort((a, b) => b.applied - a.applied || String(b.last).localeCompare(String(a.last))),
    totals: {
      applied: applied.length,
      appliedWeek: dated.filter((r) => now - Date.parse(r.appliedAt) < 7 * DAY).length,
      opened: jobs.filter((r) => r.opened).length,
      opens7, browse7, browseToday: T.browse?.[todayD] ?? 0,
      replied: applied.filter((r) => REPLIED.has(r.outcome)).length,
      interviews: applied.filter((r) => r.outcome === 'interview' || r.outcome === 'offer').length,
      offers: applied.filter((r) => r.outcome === 'offer').length,
      rejected: applied.filter((r) => r.outcome === 'rejected').length,
      decided: decided.length,
      avgPrep: withPrep.length ? withPrep.reduce((s, r) => s + r.prepMs, 0) / withPrep.length : 0,
      prepped: withPrep.length,
    },
  };
}

const pct = (a, b) => (b ? `${Math.round(a / b * 100)}%` : '–');

export function createStats({ tracker, companyName, selectCompany }) {
  const dialog = h('dialog', { class: 'settings stats', 'aria-label': 'Your stats' });
  const button = h('button', { class: 'sg sm', type: 'button', title: 'Your applications, prep time, interviews and response score per company (this browser only)', onclick: () => open() }, '▤ Stats');
  const Q = { filter: 'applied', lim: 50 };

  const tile = (label, value, sub, tip) => h('div', { class: 'kpi', title: tip }, h('div', { class: 'lbl' }, label), h('div', { class: 'm kv' }, value), sub ? h('div', { class: 'mut ks' }, sub) : null);
  /** Vertical bars with a label under each and the value in a tooltip; one hue, magnitude only. */
  function bars(values, labels, { fmt: f = String, unit = '', cls = '' } = {}) {
    const max = Math.max(1, ...values);
    return h('div', { class: 'sbars ' + cls, role: 'img', 'aria-label': labels.map((l, i) => `${l}: ${f(values[i])}${unit}`).join(', ') },
      values.map((v, i) => h('div', { class: 'sb', title: `${labels[i]}: ${f(v)}${unit}` },
        h('span', { class: 'm sv' }, v ? f(v) : ''), h('span', { class: 'sf' }, h('i', { style: { height: (v / max * 100) + '%' } })), h('span', { class: 'm sl' }, labels[i]))));
  }
  const hbar = (label, v, max, right, tip) => h('div', { class: 'hb', title: tip }, h('span', { class: 'nm' }, label), h('span', { class: 'bar' }, h('span', { class: 'old', style: { width: (v / Math.max(1, max) * 100) + '%' } })), h('span', { class: 'm n' }, right));

  function render() {
    const T = tracker.data;
    const S = summarize(T);
    const t = S.totals;
    const cats = Object.entries(S.byCat).filter(([k]) => k !== '_none').sort((a, b) => b[1].applied - a[1].applied || b[1].opened - a[1].opened);
    const catMax = Math.max(1, ...cats.map(([, v]) => v.opened));
    const top = cats[0];

    const history = Object.values(T.jobs).filter((r) => (Q.filter === 'applied' ? r.appliedAt : Q.filter === 'prepping' ? r.prepAt : true))
      .sort((a, b) => String(b.appliedAt && b.appliedAt !== 'unknown' ? b.appliedAt : b.opened ?? '').localeCompare(String(a.appliedAt && a.appliedAt !== 'unknown' ? a.appliedAt : a.opened ?? '')));
    const opensBy = new Map();
    for (const o of T.opens) opensBy.set(o.key, (opensBy.get(o.key) ?? 0) + 1);

    const histRow = (r) => h('tr', null,
      h('td', null, safeUrl(r.url) ? h('a', { href: safeUrl(r.url), target: '_blank', rel: 'noopener noreferrer' }, r.title ?? 'Untitled role') : (r.title ?? `Posting ${r.id ?? ''} (marked before Stats existed)`),
        r.source ? h('span', { class: 'src-tag' }, 'HiringCafe') : null,
        h('div', { class: 'mut' }, r.company ? h('button', { class: 'co', type: 'button', onclick: () => { dialog.close(); selectCompany(r.company); } }, r.companyName ?? companyName(r.company)) : (r.companyName ?? ''),
          (r.cats ?? []).length ? ` · ${(r.cats ?? []).map((k) => CAT_LABEL[k] ?? k).join(', ')}` : '', r.platform ? ` · ${PLATFORM[r.platform] ?? r.platform}` : '')),
      h('td', { class: 'm' }, r.opened ? agoText(r.opened) : '–', opensBy.get(r.key) ? h('div', { class: 'mut' }, `${opensBy.get(r.key)} opens`) : null),
      h('td', { class: 'm', title: r.prepAt ? 'Timer running' : '' }, r.prepMs || r.prepAt ? durText(tracker.prepMs(r)) + (r.prepAt ? ' ⏱' : '') : '–'),
      h('td', { class: 'm' }, r.appliedAt ? (r.appliedAt === 'unknown' ? 'yes, date unknown' : agoText(r.appliedAt)) : '–'),
      h('td', null, r.appliedAt ? h('select', { class: 'se sm outcome o-' + (r.outcome || 'wait'), 'aria-label': `Outcome of ${r.title ?? 'this application'}`, onchange: (e) => { tracker.setOutcome(r.key, e.target.value); render(); } },
        OUTCOMES.map(([k, l]) => h('option', { value: k, selected: (r.outcome || '') === k }, l))) : null));

    const wkLabels = S.weeks.map((w) => fmt(w));
    dialog.replaceChildren(...[
      h('div', { class: 'shead' }, h('h2', null, 'Your stats'), h('button', { class: 'jb', type: 'button', onclick: () => dialog.close() }, 'Close')),
      h('p', { class: 'mut snote' }, 'Kept in this browser only, like your watchlist. Use ⏱ Prep on a role to time an application; set what came back with the menu next to Applied ✓. Export a backup in ✦ Settings.'),
      T.applyFix && !T.applyFix.done && T.applyFix.keys.length ? h('p', { class: 'snote fixnote' },
        `Fixed: clicking Apply ↗ used to mark a role as applied by itself. ${T.applyFix.keys.length} mark${T.applyFix.keys.length === 1 ? '' : 's'} made that way ${T.applyFix.keys.length === 1 ? 'was' : 'were'} removed, so the numbers below count only roles you marked yourself. `,
        h('button', { class: 'lk', type: 'button', onclick: () => { tracker.settleApplyFix(false); render(); } }, 'OK'), ' · ',
        h('button', { class: 'lk', type: 'button', title: 'If you did apply to them', onclick: () => { tracker.settleApplyFix(true); render(); } }, 'I did apply: put them back'),
        // Or one by one, for a mix of real applications and marks the click made (#133).
        h('ul', { class: 'fixlist' }, T.applyFix.keys.map((k) => T.jobs[k]).filter(Boolean).map((r) => h('li', null,
          `${r.title ?? `Posting ${r.id ?? ''}`}${r.companyName ? ` · ${r.companyName}` : r.company ? ` · ${companyName(r.company)}` : ''}${r.autoAppliedAt ? ` · ${agoText(r.autoAppliedAt)}` : ''} `,
          h('button', { class: 'lk', type: 'button', onclick: () => { tracker.reviewApplyFix(r.key, true); render(); } }, 'I applied'), ' · ',
          h('button', { class: 'lk', type: 'button', onclick: () => { tracker.reviewApplyFix(r.key, false); render(); } }, 'I didn’t'))))) : null,
      h('div', { class: 'kpis' },
        tile('Applied', num(t.applied), `${t.appliedWeek} this week`),
        tile('Interviews', num(t.interviews), t.offers ? `${t.offers} offer${t.offers === 1 ? '' : 's'}` : `${pct(t.interviews, t.applied)} of applications`, 'Applications marked Interview or Offer'),
        tile('Response rate', pct(t.replied, t.applied), `${t.replied} replies · ${t.rejected} not a fit`, 'Replies (not a fit, interview or offer) out of everything you applied to'),
        tile('Avg prep', t.prepped ? durText(t.avgPrep) : '–', t.prepped ? `over ${t.prepped} timed` : 'use ⏱ Prep on a role', 'From ⏱ Prep to Applied, pauses left out'),
        tile('Browsing', durText(t.browse7 * 1000), `last 7 days · ${durText(t.browseToday * 1000)} today`, 'Time this tab was in front and you were using it (idle over 5 minutes is not counted)'),
        tile('Links opened', num(t.opens7), 'last 7 days', 'Apply, Read and Open in Éleve clicks'),
        top ? tile('Mostly', CAT_LABEL[top[0]] ?? top[0], `${top[1].applied} applied · ${top[1].opened} opened`, 'The role type you apply to most') : null),
      h('div', { class: 'sgrid' },
        h('section', null, h('h3', { class: 'h' }, 'Applications per week'), bars(S.appliedPerWeek, wkLabels.map((l, i) => (i % 2 ? '' : l)), { unit: ' applied' })),
        h('section', null, h('h3', { class: 'h' }, 'Links opened per week'), bars(S.opensPerWeek, wkLabels.map((l, i) => (i % 2 ? '' : l)), { unit: ' opened', cls: 'alt' })),
        h('section', null, h('h3', { class: 'h' }, 'Time on Borderless per day'), bars(S.browse.map((s) => Math.round(s / 60)), S.days14.map((d, i) => (i % 2 ? '' : fmt(d))), { fmt: (m) => durText(m * 60e3), cls: 'alt2' })),
        h('section', null, h('h3', { class: 'h' }, 'Role types you open and apply to'),
          cats.length ? h('div', { class: 'hbars' }, cats.slice(0, 10).map(([k, v]) => hbar(CAT_LABEL[k] ?? k, v.opened, catMax, `${v.applied}/${v.opened}`, `${CAT_LABEL[k] ?? k}: opened ${v.opened}, applied to ${v.applied}`)),
            h('p', { class: 'mut note' }, 'Bar: roles opened. Number: applied / opened.')) : h('p', { class: 'mut' }, 'Open or apply to a few roles to see this.')),
        h('section', null, h('h3', { class: 'h' }, 'Does prep time help?'),
          t.prepped ? h('table', { class: 'stbl' }, h('thead', null, h('tr', null, ['Prep time', 'Applied', 'Replied', 'Interview'].map((x) => h('th', null, x)))),
            h('tbody', null, S.prepRows.map((r) => h('tr', null, h('td', null, r.label), h('td', { class: 'm' }, r.n), h('td', { class: 'm' }, r.n ? `${r.replied} · ${pct(r.replied, r.n)}` : '–'), h('td', { class: 'm' }, r.n ? `${r.interviews} · ${pct(r.interviews, r.n)}` : '–')))))
            : h('p', { class: 'mut' }, 'Time a few applications with ⏱ Prep, then mark what came back. This compares reply and interview rates by how long you prepared.')),
        h('section', null, h('h3', { class: 'h' }, 'Where you stand'),
          h('div', { class: 'funnel' }, [['Applied', t.applied], ['Heard back', t.replied], ['Interview', t.interviews], ['Offer', t.offers]].map(([l, n]) => hbar(l, n, t.applied, num(n), `${l}: ${n}`))),
          h('p', { class: 'mut note' }, `${t.applied - t.decided} still waiting for an answer.`))),
      h('section', null, h('h3', { class: 'h' }, 'Response score by company'),
        S.companies.length ? h('table', { class: 'stbl' },
          h('thead', null, h('tr', null, ['Company', 'Applied', 'Response', 'Not a fit', 'Interviews', 'Prep', 'Last applied'].map((x) => h('th', null, x)))),
          h('tbody', null, S.companies.slice(0, 40).map((c) => h('tr', null,
            h('td', null, c.id ? h('button', { class: 'co', type: 'button', onclick: () => { dialog.close(); selectCompany(c.id); } }, c.name ?? companyName(c.id)) : c.name ?? '?'),
            h('td', { class: 'm' }, c.applied), h('td', { class: 'm', title: 'Replies out of applications' }, pct(c.replied, c.applied)), h('td', { class: 'm' }, c.rejected), h('td', { class: 'm' }, c.interviews),
            h('td', { class: 'm' }, c.prepMs ? durText(c.prepMs) : '–'), h('td', { class: 'm' }, agoText(c.last))))))
          : h('p', { class: 'mut' }, 'No applications yet.')),
      h('section', null,
        h('div', { class: 'ph' }, h('h3', { class: 'h' }, 'History'),
          h('span', { class: 'segs' }, [['applied', 'Applied'], ['prepping', 'Prepping'], ['all', 'Everything opened']].map(([k, l]) => h('button', { class: 'sg sm' + (Q.filter === k ? ' on' : ''), type: 'button', 'aria-pressed': String(Q.filter === k), onclick: () => { Q.filter = k; Q.lim = 50; render(); } }, l)))),
        history.length ? h('table', { class: 'stbl hist' }, h('thead', null, h('tr', null, ['Role', 'First opened', 'Prep', 'Applied', 'Outcome'].map((x) => h('th', null, x)))), h('tbody', null, history.slice(0, Q.lim).map(histRow)))
          : h('p', { class: 'mut' }, 'Nothing here yet.'),
        history.length > Q.lim ? h('button', { class: 'sg more', type: 'button', onclick: () => { Q.lim += 100; render(); } }, `Show more (${history.length - Q.lim})`) : null),
    ].filter(Boolean));
  }
  function open() { render(); if (!dialog.open) dialog.showModal(); }
  tracker.onChange(() => { if (dialog.open) render(); });
  return { button, dialog, open, render };
}

export { OUTCOME_LABEL };
