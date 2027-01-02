// The desktop's side panel: a company, or what to do next. What it says of a company is worked out in company-view.ts, for
// the phone's page as well.

import { ageSelect, ageText, appliedBefore, coverageText, factChips, freshClass, jobActions, PLATFORM, postedLabel } from './jobui.ts';
import { activityKey, foldSection, newsKey, profileKey, rolesTitle, signalsKey } from './fold.ts';
import { addSpend } from './popups.ts';
import { ai, intel, need, newJobs, owner } from './parts.ts';
import { areaOf } from './nav.ts';
import { asideEl, goBack, panelOf, place, ROLES_FIRST, set } from './moves.ts';
import { away, effort, filtered, FILTERS, jobsView, S } from './companies.ts';
import { C, companyOf, detailFailed, details, loadDetail, P } from './data.ts';
import { CAT_LABEL, REMOTE, statusCls } from './constants.ts';
import { CATEGORIES } from './categories.ts';
import { companyChoices } from './avoid.ts';
import { createGlobe } from './globe.ts';
import { ext, fmtDay, h, host, safeUrl } from './dom.ts';
import { flagEl } from './flags.ts';
import { freshness, pips } from './matrix.ts';
import { hiringKey, whenTheyHire } from './season.ts';
import { keepFocus, putChildren } from './keepfocus.ts';
import { mine, save, stack, tracker } from './mine.ts';
import { newsEmpty, noteKeeper, NO_SEASON, PAGE_TEXT, pageRoles, panelBrief, panelEvidence, panelJob, panelRoles, panelStats, undatedText } from './company-view.ts';
import { panelWhere, whereControl } from './where.ts';
import { prepareBlock } from './prepare.ts';
import { projectBlock, projectKey } from './project.ts';
import { REAL_TIP } from './charts.ts';
import { render } from './shell.ts';
import { sharedHiring } from './services.ts';
import { startupEl, startupLine } from './startup.ts';
import { summaryControl } from './summary.ts';
import { usLine } from './uscitizen.ts';
import type { Company, CompanyDetail, DetailPosting } from './types.ts';
import type { Kid } from './dom.ts';
import type { LonLat } from './globe.ts';

type SelectEv = Event & { target: HTMLSelectElement };

/** What is known about how the company is remote, instead of where the row came from (issue #81). */
function profileTag(c: Company) {
  const how = c.remote === 'fully_remote' ? 'Fully remote' : c.remote === 'remote_first' ? 'Remote-first' : c.remote === 'remote_friendly' ? 'Some roles remote' : 'Remote';
  const [where, cls, tip] = c.status === 'source_verified_worldwide' ? ['worldwide', 'real', `A source says it hires worldwide${c.updated ? ` (${c.updated})` : ''}. See Evidence below.`]
    : c.status === 'likely_region_restricted' ? ['some regions only', 'unk', 'Evidence suggests it hires only in some regions. See Evidence below.']
      : ['worldwide unverified', 'part', 'A list of remote companies says it hires worldwide; no source checked yet. Read each role’s location before applying.'];
  return h('span', { class: 'tag ' + cls, title: tip }, `${how} · ${where}`);
}

function signal(label: string, val: number | null, w: number | null, how: string, what: string) {
  const known = val !== null && val !== undefined;
  return h('div', { title: `${what}. ${known ? how : 'Unknown: not filled with a guess.'}` },
    h('span', { style: { fontSize: '12.5px' } }, label),
    h('div', { class: 'dl' }, h('span', { class: 'ln' }), h('span', { class: 'sd' + (known ? '' : ' unk'), style: known ? { left: Math.max(0, Math.min(100, w ?? 0)) + '%' } : {} })),
    h('span', { class: 'm v' }, known ? val : 'n/a'));
}

const catChips = (cats: string[] | null | undefined) => (cats?.length ? h('span', { class: 'cats' }, cats.slice(0, 3).map((k) => h('span', { class: 'cat', title: `Role type: ${CAT_LABEL[k]} (read from the title)` }, CAT_LABEL[k]))) : null);
export const onTracked = () => { renderAside(); newJobs?.rerender(); };

function jobRow(j: DetailPosting, c: Company) {
  const job = panelJob(j, c);
  const ap = tracker.isApplied(job);
  const fr = j.state === 'closed' ? { cls: 'f5', tip: 'Closed', age: null } : freshClass(j);
  const where = [j.location, j.workplace && j.workplace !== 'remote' && !(j.location || '').toLowerCase().includes(j.workplace) ? j.workplace : j.workplace === 'remote' && !/remote/i.test(j.location || '') ? 'remote' : null].filter(Boolean).join(' · ');
  return h('div', { class: `job ${fr.cls}` + (ap ? ' ap' : ''), 'data-job': String(j.id) },
    h('div', null,
      h('div', { class: 'jt', 'data-job-title': j.title, title: fr.tip }, ext(j.url, j.title) ?? j.title, ai ? ai.jobBadges(j.id) : null),
      h('div', { class: 'meta mut' },
        where || 'Location not given',
        (() => { const pl = postedLabel(j); return pl.source ? [' · ', h('span', { class: 'm age', title: `${pl.tip} ${fr.tip}` }, pl.text, ' · ', ageText(fr.age))] : [' · ', h('span', { class: 'm', title: pl.tip }, pl.text)]; })(),
        j.state !== 'open' ? [' ', h('span', { class: 'st ' + j.state, title: j.state === 'new' ? 'Appeared in the last 30 days' : j.state === 'reopened' ? 'Closed, then posted again' : 'No longer on the board' }, j.state === 'closed' ? 'closed ' + fmtDay(j.closedOn) : j.state)] : null,
        ' ', catChips(j.cats), ' ', intel?.reach(j, c)),
      h('div', { class: 'ef-line' }, factChips(j.facts, { profile: ai?.profile }), j.state === 'closed' ? null : effort.roleLine(j.id, c))),
    h('div', { class: 'jbs' },
      j.state === 'closed' ? null : jobActions(job, { tracker, openPosting: (id) => need('ai').openPosting(id), onChange: onTracked })));
}

/** Roles on a careers page: read on every hourly scan without AI (issue #54), or by Claude if you ran it. */
function pageRolesBlock(c: Company, d: CompanyDetail | null | undefined) {
  const pr = ai?.pageRoles(c);
  const out: Kid[] = [];
  const page = pageRoles(c, d, tracker, { showReported: S.showReported }), n = page.jobs.length;
  if (page.state === 'gone') {
    out.push(h('p', { class: 'warn' }, PAGE_TEXT.gone));
  } else if (page.state === 'none') {
    out.push(h('p', { class: 'none-note', title: 'The careers page itself says so; checked every hour' }, h('strong', null, 'No open roles right now.'), ' The careers page says it has no openings',
      page.checkedOn ? ` (checked ${fmtDay(page.checkedOn)})` : '', '.'));
  } else if (page.state === 'listed') {
    out.push(h('div', { class: 'lbl', style: { marginTop: '6px' }, title: 'Read from the page’s links and headings every hour, no AI. Titles only: open the page for details.' }, `${n} role${n === 1 ? '' : 's'} listed on the careers page`),
      page.shown.map(({ r, job }) => h('div', { class: 'job', 'data-job': `${r.title} ${r.url ?? ''}` }, h('div', null, h('div', { class: 'jt', 'data-job-title': r.title }, ext(job.url, r.title) ?? r.title), h('div', { class: 'meta mut' }, r.posted ? `posted ${fmtDay(r.posted)} ` : null, catChips(r.cats))),
        h('div', { class: 'jbs' }, jobActions(job, { tracker, onChange: onTracked })))),
      reportedNote(page.reported));
  } else if (page.state === 'empty') {
    out.push(h('p', { class: 'none-note' }, PAGE_TEXT.empty));
  } else if (page.state === 'unread') {
    out.push(h('p', { class: 'mut note' }, PAGE_TEXT.unread));
  }
  if (pr) {
    out.push(h('div', { class: 'lbl', style: { marginTop: '6px' } }, `Roles Claude read from the page on ${fmtDay(pr.at)}`),
      pr.roles.length ? pr.roles.map((r) => h('div', { class: 'job', 'data-job': `${r.title} ${pr.url ?? ''}` }, h('div', null, h('div', { class: 'jt', 'data-job-title': r.title }, ext(pr.url, r.title) ?? r.title, ' ', need('ai').whereBadge({ ...r, timezone: '', confidence: 'page', model: pr.model })),
        h('div', { class: 'meta mut' }, r.location || 'Location not given', r.team ? ` · ${r.team}` : '')))) : h('p', { class: 'mut' }, pr.note || 'No open roles on the page.'));
  } else if (!n && page.state !== 'none' && ai?.hasKey?.()) {
    out.push(h('p', { class: 'mut note' }, 'Claude has not read this page yet. It reads changed careers pages when you run it (Opportunities → ✦ Matches).'));
  }
  return out;
}

/** "2 roles you reported hidden. Show them": the way back to roles you reported or hid. */
function reportedNote(n: number) {
  if (!n) return null;
  return h('p', { class: 'mut note' }, S.showReported ? `Showing ${n} role${n === 1 ? '' : 's'} you reported or hid. ` : `${n} role${n === 1 ? '' : 's'} you reported or hid, hidden. `,
    h('button', { class: 'lk', type: 'button', onclick: () => { S.showReported = !S.showReported; renderAside(); } }, S.showReported ? 'Hide them' : 'Show them'));
}

const ago = (day: string) => {
  const n = Math.round((Date.parse(P.asOf) - Date.parse(day)) / 86400000);
  return n <= 0 ? 'today' : n === 1 ? 'yesterday' : n < 14 ? `${n} days ago` : n < 60 ? `${Math.round(n / 7)} weeks ago` : `${Math.round(n / 30)} months ago`;
};
const NEWS_FRESH_DAYS = 14;

/** The Where choice made in the company panel (#510). */
const panelPick = panelWhere();
/** Where the company is based. */
export const globe = createGlobe();
/** Puts away a company opened outside Discover. */
function closeCompany() {
  place.here = false;
  renderAside();
  need('nav').el.querySelector<HTMLElement>('[aria-current="page"]')?.focus({ preventScroll: true });
}
const labelOf = (id: number) => ai?.labelOf(id);
/** Draws the side panel again; the control you are on keeps the focus (#473). */
export const renderAside = () => keepFocus([asideEl], drawAside);
const noteOf = noteKeeper(mine, save);
export function drawAside() {
  const panel = panelOf(), own = panel === 'next';
  asideEl.hidden = need('layout').splitter.hidden = panel === 'none';
  if (panel === 'none') { asideEl.replaceChildren(); return; }
  asideEl.setAttribute('aria-label', own ? 'What to do next' : 'Company detail');
  need('layout').splitter.setAttribute('aria-label', own ? 'Resize the side panel' : 'Resize the company panel');
  need('layout').splitter.title = `Drag to resize the ${own ? 'side' : 'company'} panel (or use ← →)`;
  if (own) {
    asideEl.replaceChildren(...intel?.careerAside(areaOf(S.view) === 'career') ?? [h('div', { class: 'loading' }, 'Loading…')]);
    return;
  }
  const c = companyOf(S.sel);
  if (!c) {
    const none = !jobsView() && !filtered().length;
    asideEl.replaceChildren(h('div', { class: 'loading' }, none ? 'No company matches these filters.' : 'Pick a company.',
      none ? [' ', h('button', { class: 'lk', type: 'button', onclick: () => set({ ...FILTERS, sort: S.sort, lim: 60 }) }, 'Clear filters')] : null));
    return;
  }
  const d = details.get(c.id);
  const failed = !d && detailFailed.has(c.id);
  const held = !d && !failed && !details.has(c.id) && heldBack(c);
  const wait = failed ? 'Could not load' : held ? 'Not loaded yet' : 'Loading…';
  const watched = !!mine.watch[c.id], f = freshness(c);
  const stats = panelStats(c, d, P, labelOf), { depts: dept, inDepts: dTot, daily, dailyMax: dmax } = stats;
  globe.focus(c.hq as Partial<LonLat> | null, c.hq ? [c.hq.city, c.hq.country].filter(Boolean).join(', ') : '');

  // News alert at the top (issue #67): something from the last two weeks.
  const fresh = d?.news?.find((n) => !n.approx && safeUrl(n.url) && Date.parse(P.asOf) - Date.parse(n.day) <= NEWS_FRESH_DAYS * 86400000);
  const alert = fresh ? h('a', { class: 'news-alert', href: safeUrl(fresh.url), target: '_blank', rel: 'noopener noreferrer', title: `From ${host(fresh.url).split('/')[0]}, ${fresh.day}` },
    h('span', { class: 'na' }, 'News'), h('span', { class: 'nt' }, fresh.title), h('span', { class: 'nd m' }, ago(fresh.day))) : null;
  const sumKey = { getKey: () => ai?.claudeKey ?? '', addSpend };
  const alertSum = fresh ? summaryControl({ url: fresh.url, title: fresh.title, company: c.name }, sumKey) : null;

  const choices = companyChoices(c, tracker, { redraw: () => render() });
  const outside = c.id === place.pinned && !away(c.id) && !jobsView() && !filtered().some((x) => x.id === c.id);
  const header = h('div', { class: 'hdr' },
    place.here ? h('p', { class: 'note' }, h('button', { class: 'lk', type: 'button', onclick: closeCompany }, ['career', 'applications'].includes(areaOf(S.view)) ? '← What to do next' : '✕ Close this company')) : null,
    outside && !place.here ? h('p', { class: 'mut note', role: 'status' }, `${c.name} is outside your current filters. `,
      h('button', { class: 'lk', type: 'button', onclick: goBack }, place.back?.id ? `← Back to ${companyOf(place.back.id)?.name ?? 'the list'}` : '← Back to the list')) : null,
    failed ? h('p', { class: 'mut note', role: 'alert' }, 'This company’s details could not be loaded. ', h('button', { class: 'lk', type: 'button', onclick: () => { loadDetail(c.id, { retry: true }); renderAside(); } }, 'Retry')) : null,
    held ? h('p', { class: 'mut note', role: 'status' }, `Its ${(c.open ?? 0).toLocaleString('en-US')} open roles are a large download, so they wait until you ask. `, loadRolesBtn(c)) : null,
    h('div', { class: 'row' },
      h('div', { class: 'who' },
        h('h1', null, c.name, startupEl(c), flagEl(c.hq)),
        h('div', { class: 'links' }, ext(c.site, host(c.site)), ext(c.careers, 'Careers'),
          safeUrl(c.culture) ? h('a', { href: safeUrl(c.culture), target: '_blank', rel: 'noopener noreferrer', title: 'How the company says it works: its culture, values or about page' }, 'Culture') : null,
          c.aliases.length ? h('span', { class: 'mut' }, 'aka ' + c.aliases.join(', ')) : null),
        h('div', { class: 'hq mut', title: c.hq ? `Headquarters, from Wikidata (${c.hq.wikidata}). Where the company is registered, not where it hires.` : 'Headquarters not known' }, c.hq ? `HQ · ${[c.hq.city, c.hq.country].filter(Boolean).join(', ')} · context only` : 'HQ · not known'),
        h('span', { class: 'wbtns' }, h('button', { class: 'jb', 'data-act': 'watch', 'aria-pressed': String(watched), title: watched ? 'Remove from your watchlist' : 'Add to your watchlist (this browser only)', onclick: () => { if (watched) delete mine.watch[c.id]; else mine.watch[c.id] = true; save({ now: true }); render(); } }, `★ ${watched ? 'Watching' : 'Watch'}`), intel?.compare.toggleButton(c.id), choices.button)),
      globe.el),
    choices.note,
    // Company hiring policy with its dated source, next to Watch; each role says its own reach (#143).
    h('div', { class: 'stat ' + statusCls(c) }, h('span', { class: 'cg' }), intel?.evidence(c, d)),
    h('div', { class: 'applyvia' },
      c.ats.length ? h('span', { class: 'fx ats', title: c.tracked === 'board' ? 'Read every hour from this job system; you apply through it' : 'Seen in the careers link' }, 'Applies via ', c.ats.map((k) => PLATFORM[k] ?? k).join(', '))
        : h('span', { class: 'fx', title: 'No known job system: applications go through the company’s own careers page' }, 'Applies on its careers page'),
      appliedBefore(tracker, c.id)),
    sharedHiring(c.id));
  // The roles come straight after the name and how to apply (#439); what else there is to say about the company follows them.
  const about = [alert, alertSum, startupLine(c), usLine(c), c.atsWarning ? h('div', { class: 'warn' }, 'ATS warning · applications go through a third-party platform') : null].filter(Boolean);
  const aboutEl = about.length ? h('div', { class: 'about-co' }, about) : null;

  const news = h('section', { 'data-sec': 'news' },
    h('div', { class: 'ph' }, h('h2', { class: 'h' }, 'News and releases'), h('span', { class: 'tag real', title: 'From the company’s own blog, news or release feeds, read every hour' }, 'Feeds')),
    !d ? h('div', { class: 'loading' }, wait)
      : d.news?.length ? [h('ul', { class: 'news' }, d.news.slice(0, S.newsAll ? 8 : 3).map((n) => h('li', null, ext(n.url, n.title), ' ', h('span', { class: 'm mut', title: n.approx ? 'Date first seen; the feed gives none' : `Published ${n.day}, ${ago(n.day)}` }, fmtDay(n.day)), ' ', n === fresh ? null : summaryControl({ url: safeUrl(n.url), title: n.title, company: c.name }, sumKey)))),
        d.news.length > 3 ? h('button', { class: 'lk sm', type: 'button', onclick: () => { S.newsAll = !S.newsAll; renderAside(); } }, S.newsAll ? 'Show fewer' : `Show ${Math.min(8, d.news.length) - 3} more`) : null]
        : h('p', { class: 'mut note' }, newsEmpty(d)));

  const profile = h('section', { 'data-sec': 'profile' },
    h('div', { class: 'ph' }, h('h2', { class: 'h' }, 'Profile'), profileTag(c)),
    h('div', { class: 'grid3' },
      h('div', { title: `${f.tip}. A longer bar is more recent.` }, h('div', { class: 'lbl' }, 'Evidence'), h('div', { class: 'm val' }, c.updated || 'no date'), h('div', { class: 'fr ' + f.cls, style: { marginTop: '3px' } }, h('span', { style: { width: f.w + '%' } }))),
      h('div', { title: 'Company size band (employees)' }, h('div', { class: 'lbl' }, 'Size'), h('div', { class: 'm val' }, c.size), h('div', { style: { marginTop: '2px' } }, pips(c.sizeIdx === 7 ? 0 : c.sizeIdx + 1, 7))),
      h('div', { title: 'How the company says it works. Remote-friendly: some roles are remote, others are not.' }, h('div', { class: 'lbl' }, 'Remote model'), h('div', { class: 'val' }, (c.remote && REMOTE[c.remote]) ?? 'Not collected'))),
    h('div', { class: 'line' }, h('span', { class: 'mut' }, 'Stack '), h('span', { class: 'm' }, c.tech.length ? c.tech.map((t, i) => [i ? ', ' : '', h('span', { class: stack().includes(t) ? 'mine' : '', title: stack().includes(t) ? 'In your stack' : null }, t)]) : 'Not collected')),
    h('div', { class: 'line' }, h('span', { class: 'mut' }, 'Overlap with you '), !stack().length ? h('button', { class: 'lk', type: 'button', onclick: () => need('prefs').open() }, 'add your skills in ⚙ Preferences') : c.tech.length ? (c.overlap.join(', ') || 'none') : 'unknown, no stack data'));

  // Activity
  let activity: HTMLElement | null = null, roles: HTMLElement | null = null;
  if (c.tracked !== 'board') {
    roles = h('section', { 'data-sec': 'roles', 'data-tour': 'roles' },
      h('div', { class: 'ph' }, h('h2', { class: 'h' }, rolesTitle(null, c.tracked === 'page' ? c.open : null)), h('span', { class: 'tag unk', title: 'No job board, so there is no history of roles opening and closing' }, 'No history')),
      c.tracked === 'page' ? (d ? pageRolesBlock(c, d) : h('div', { class: 'loading' }, wait)) : null,
      h('p', { class: 'src' }, c.tracked === 'page'
        ? ['No readable job board was found. The careers page ', ext(c.page?.url, host(c.page?.url)), ' is checked every hour',
          c.page?.changedOn ? `; it last changed on ${fmtDay(c.page.changedOn)}` : '', '. ', coverageText(c.coverage)]
        : 'Neither a job board nor a careers page could be reached for this company.'));
  } else {
    activity = h('section', { 'data-sec': 'activity' },
      h('div', { class: 'ph' }, h('h2', { class: 'h' }, 'Last 30 days · new vs closed'), h('span', { class: 'tag real', title: REAL_TIP }, 'Real')),
      daily?.length ? h('div', { class: 'd30' }, daily.map((x) => {
        const before = P.trackingSince && x.day < P.trackingSince;
        return h('div', { class: 'd' + (before ? ' before' : ''), title: before ? `${fmtDay(x.day)}: before tracking began` : `${fmtDay(x.day)}: ${x.opened} new (green, up), ${x.closed} closed (red, down)` },
          h('div', { class: 'up' }, h('span', { style: { height: Math.round(x.opened / dmax * 100) + '%' } })), h('div', { class: 'zero' }),
          h('div', { class: 'dn' }, h('span', { style: { height: Math.round(x.closed / dmax * 100) + '%' } })));
      })) : h('div', { class: 'loading d30-wait' }, daily ? 'No activity yet' : wait),
      // While loading, the chart's place is kept so the panel does not jump when it arrives (#208).
      h('div', { class: 'm mut ends', style: daily?.length ? null : { visibility: 'hidden' } }, h('span', null, daily?.[0] ? fmtDay(daily[0].day) : '·'), h('span', null, 'today')),
      dTot ? [h('div', { style: { marginTop: '8px', fontSize: '11.5px' }, class: 'mut' }, 'Open roles by department'),
        h('div', { class: 'mix' }, dept.map((x) => h('span', { class: x.key, title: `${x.label}: ${x.n} open (${Math.round(x.n / dTot * 100)}%)`, style: { width: (x.n / dTot * 100) + '%' } }))),
        h('div', { class: 'mixl' }, dept.map((x) => h('span', null, `${x.label} `, h('span', { class: 'm' }, Math.round(x.n / dTot * 100) + '%'))))] : null,
      c.coverage ? h('div', { class: 'mut cov' + (c.coverage.state === 'ok' ? '' : ' warn'), style: { fontSize: '11.5px' } }, coverageText(c.coverage)) : null,
      h('div', { class: 'big' },
        h('span', { title: c.open === null ? coverageText(c.coverage) : 'Remote roles open on the job board now' }, h('strong', { class: 'm' }, stats.open ?? '?'), ' open'),
        h('span', { class: 'mut', title: 'Appeared in the last 30 days' }, h('strong', { class: 'm', style: { color: 'var(--green2)' } }, c.new30 ?? '?'), ' new · 30d'),
        h('span', { class: 'mut', title: 'Taken down in the last 30 days' }, h('strong', { class: 'm', style: { color: 'var(--red2)' } }, c.closed30 ?? '?'), ' closed · 30d')));
  }

  const hasBoard = c.tracked === 'board';
  // Hiring consistency from observed months replaces the eligibility score and the placeholders (#143, #160).
  const signals = need('intel').consistency(c, { sec: 'signals', title: 'Signals', before: h('div', { class: 'sig' },
    signal('Open roles now', hasBoard ? c.open : null, Math.min(100, Math.log2(1 + (c.open ?? 0)) / Math.log2(65) * 100), 'Open on the job board at the last check.', 'How many roles are open'),
    signal('New roles, 30 days', hasBoard ? c.new30 : null, Math.min(100, Math.log2(1 + (c.new30 ?? 0)) / Math.log2(33) * 100), 'Appeared after tracking began.', 'How fast it is adding roles'),
    signal('Stack fit', c.fit, c.fit, 'Stack tags vs. yours.', 'How well its tech matches yours')) });

  if (hasBoard) {
    // Starts as in Opportunities and Matches; the Where choice you make here stays here (#510).
    const pf = panelPick.profile(ai?.profile), age = S.roleAge ?? S.fAge;
    const { all, ofAge, cats: roleCats, cat, shown, hidden, note: wNote, reported, undated } = panelRoles(c, d?.open ?? [], { cat: S.roleCat, age, showReported: S.showReported, hideApplied: S.hideApplied }, { asOf: P.asOf, profile: pf, labelOf, tracker });
    const closed = d ? d.closed : [];
    const tog = (key: 'hideApplied', label: string, title: string) => h('button', { class: 'sg sm' + (S[key] ? ' on' : ''), 'aria-pressed': String(S[key]), title, onclick: () => { S[key] = !S[key]; renderAside(); } }, label);
    roles = h('section', { 'data-sec': 'roles', 'data-tour': 'roles' },
      h('div', { class: 'ph' }, h('h2', { class: 'h' }, rolesTitle(d ? shown.length : null, d ? all.length : c.open)), h('div', { class: 'segs' },
        tog('hideApplied', 'Hide applied', 'Hide roles you marked as applied'))),
      all.length ? h('div', { class: 'rpick' }, Object.keys(roleCats).length > 1 || cat !== 'all' ? h('select', { class: 'se sm rcat', 'aria-label': 'Role type', title: 'Show one kind of role', onchange: (e: SelectEv) => { S.roleCat = e.target.value; renderAside(); } },
        h('option', { value: 'all' }, `Every role type · ${ofAge.length}`),
        CATEGORIES.filter((k) => roleCats[k.key]).map((k) => h('option', { value: k.key, selected: cat === k.key }, `${k.label} · ${roleCats[k.key]}`))) : null, ageSelect(age, (v) => { S.roleAge = v; renderAside(); })) : null,
      d ? [
        // Above the roles: it says why there are so many or so few (#441).
        all.length ? h('div', { class: 'mut note where-top', title: 'Read from the location line and the description, no AI: e.g. “Remote within the United States”.' },
          whereControl(pf, (patch) => { panelPick.set(ai?.profile, patch.where); renderAside(); }, hidden, { compact: true }), wNote ? h('span', { class: 'wnote' }, wNote) : null,
          panelPick.own() ? h('span', { class: 'wown' }, 'For this panel only. ', h('button', { class: 'lk', type: 'button', onclick: () => { const own = panelPick.own(); panelPick.clear(); if (own) void ai?.updateProfile({ where: own }).then(() => render()); } }, 'Use it in every list')) : null) : null,
        shown.slice(0, S.roleLim ?? ROLES_FIRST).map((j) => jobRow(j, c)),
        shown.length > (S.roleLim ?? ROLES_FIRST) ? h('button', { class: 'sg more', onclick: () => { S.roleLim = (S.roleLim ?? ROLES_FIRST) + 50; renderAside(); } }, `Show more (${shown.length - (S.roleLim ?? ROLES_FIRST)})`) : null,
        shown.length ? null : h('p', { class: 'mut' }, all.length ? 'No roles match these filters.' : 'No remote roles open right now.'),
        undated ? h('p', { class: 'mut note' }, undatedText(undated)) : null,
        reportedNote(reported),
        closed.length ? h('button', { class: 'sg sm more', onclick: () => { S.showClosed = !S.showClosed; renderAside(); } }, `${S.showClosed ? '▾' : '▸'} Closed in the last 30 days (${closed.length})`) : null,
        S.showClosed ? closed.map((j) => jobRow(j, c)) : null,
        h('p', { class: 'mut note' }, 'Whether each role is truly open worldwide can be checked by Claude in your browser (Opportunities → ✦ Matches). Applied marks stay in this browser.'),
      ] : h('div', { class: 'loading' }, failed ? wait : held ? loadRolesBtn(c) : 'Loading roles…'));
  }

  // When they hire and what to prepare (#263).
  const season = whenTheyHire(c, C, P);
  const prepare = h('section', { 'data-sec': 'prepare' },
    h('div', { class: 'ph' }, h('h2', { class: 'h' }, 'When they hire, and what to prepare')),
    season ?? h('p', { class: 'mut note' }, NO_SEASON),
    h('div', { class: 'lbl', style: { marginTop: '10px' } }, 'Ideas to prepare'),
    prepareBlock(c, d, { profile: ai?.profile, getKey: () => (ai?.hasKey() ? ai.apiKey : ''), addSpend }));

  const worth = foldSection(h('section', { 'data-sec': 'effort' }, h('h2', { class: 'h' }, 'Is it worth applying?'), effort.section(c)), effort.keyLine(c));

  const facts = panelEvidence(c, d);
  const evidence = h('section', { 'data-sec': 'evidence' },
    h('h2', { class: 'h' }, 'Evidence'),
    h('p', { class: 'src' }, facts.basis, ' ', ext(facts.source, 'Open source')),
    facts.flags.map((t) => h('div', { class: 'flag' }, h('span', null, '▲'), h('span', null, t))),
    facts.boards.length ? h('div', { class: 'boards' }, h('div', { class: 'lbl' }, 'Read every hour from'), facts.boards.map((b) =>
      h('div', null, h('span', null, `${b.name} · `, h('span', { class: 'm' }, b.token), b.shared ? h('span', { class: 'mut' }, b.shared) : null),
        h('span', { class: 'm mut', title: b.error ?? 'Last read fine' }, b.state)))) : null);
  const note = noteOf(c.id, { id: 'note', placeholder: 'Who you know there, when to check back (stays in this browser)' }, (box) => h('section', { 'data-sec': 'note' }, h('h2', { class: 'h' }, 'Private note'), box), { still: !need('layout').editing });

  const brief = panelBrief(c, d, { asOf: P.asOf, profile: ai?.profile, tracker });
  const project = d || c.tracked !== 'board' ? foldSection(h('section', { 'data-sec': 'project' }, h('h2', { class: 'h' }, 'A project to show them'),
    projectBlock(c, d, brief, { profile: ai?.profile, getKey: () => (ai?.hasKey() ? ai.apiKey : ''), addSpend })), projectKey(brief, c)) : null;

  // Everything but the roles is one line until you open it (#436, #437, #438).
  foldSection(news, newsKey(d, wait));
  foldSection(profile, profileKey(c, c.remote ? REMOTE[c.remote] : undefined, stack().length > 0));
  if (activity) foldSection(activity, activityKey(c));
  foldSection(signals, signalsKey(c, need('intel').months(c)));
  foldSection(prepare, hiringKey(c, C, P));
  foldSection(evidence, facts.line);
  const placed = need('layout').arrange('aside', { news, profile, activity, signals, roles, effort: worth, prepare, project, evidence, note });
  const sections = placed.map(([, el]) => el);
  if (aboutEl) sections.splice(placed[0]?.[0] === 'roles' ? 1 : 0, 0, aboutEl);
  putChildren(asideEl, [header, ...sections, owner?.companyTools(c)].filter(Boolean) as Node[]);
  need('layout').decorate(asideEl, 'aside');
  if (!d && !failed && !held) loadDetail(c.id, { idle: !place.picked });
}

// First open: the panel shows the company the list starts on, which nobody picked. Its roles load
// once the page is idle, so they never hold up the matrix, and a company with more than
// HELD_ROLES open roles (the biggest are tens of megabytes) waits for a click on Load roles.
// A company you pick loads at once, whatever its size.
const HELD_ROLES = 1000;
const heldBack = (c: Company) => !place.picked && c.tracked === 'board' && (c.open ?? 0) > HELD_ROLES;
const loadRolesBtn = (c: Company) => h('button', { class: 'sg sm', type: 'button', onclick: () => { place.picked = true; renderAside(); } }, `Load ${(c.open ?? 0).toLocaleString('en-US')} roles`);
