// What every job row shares, wherever it is shown (company panel, new-jobs popup, Matches,
// HiringCafe): how fresh it is (issue #79), tags read from the posting (#82), a warning when
// "remote" is limited to a country (#83), which job system it uses (#80), and the actions:
// Apply, Read, Prep timer, Open in Éleve, Applied and what came back (#72, #74, #77).

import { h, safeUrl, fmtDay } from './dom.js';
import { SENIORITY_LABEL, EMPLOYMENT_LABEL, salaryText } from './facts.js';
import { OUTCOMES, durText, agoText } from './tracker.js';
import { openInEleve } from './eleve.js';
import { reportButton } from './report.js';
import { placesOf } from './filters.js';

export const PLATFORM = { greenhouse: 'Greenhouse', lever: 'Lever', ashby: 'Ashby', workable: 'Workable', recruitee: 'Recruitee', smartrecruiters: 'SmartRecruiters', breezy: 'Breezy', teamtailor: 'Teamtailor', workday: 'Workday', rippling: 'Rippling', bamboohr: 'BambooHR', pinpoint: 'Pinpoint', gem: 'Gem', homerun: 'Homerun', jobvite: 'Jobvite', icims: 'iCIMS', personio: 'Personio', jazzhr: 'JazzHR', hiringcafe: 'HiringCafe' };
// Job systems recognised from a careers link, for companies Borderless reads off a page.
const ATS_HOSTS = [
  [/greenhouse\.io/, 'greenhouse'], [/lever\.co/, 'lever'], [/ashbyhq\.com/, 'ashby'], [/workable\.com/, 'workable'], [/recruitee\.com/, 'recruitee'],
  [/smartrecruiters\.com/, 'smartrecruiters'], [/breezy\.hr/, 'breezy'], [/teamtailor\.com/, 'teamtailor'], [/myworkdayjobs\.com|workday\.com/, 'workday'],
  [/rippling\.com/, 'rippling'], [/bamboohr\.com/, 'bamboohr'], [/pinpointhq\.com/, 'pinpoint'], [/jobs\.gem\.com/, 'gem'], [/homerun\.co/, 'homerun'],
  [/jobvite\.com/, 'jobvite'], [/icims\.com/, 'icims'], [/personio\.(de|com)/, 'personio'], [/applytojob\.com/, 'jazzhr'],
];
export function atsFromUrl(u) {
  const s = String(u || '').toLowerCase();
  for (const [re, k] of ATS_HOSTS) if (re.test(s)) return k;
  return null;
}
/** The job systems a company applies through: its boards, else what its careers link shows. */
export function companyAts(c) {
  const fromBoards = [...new Set((c.boards ?? []).map((b) => b.platform).filter(Boolean))];
  if (fromBoards.length) return fromBoards;
  const k = atsFromUrl(c.careers) ?? atsFromUrl(c.page?.url);
  return k ? [k] : [];
}

// ---------- freshness (issue #79) ----------
const DAY = 86400000;
export const FRESH_STEPS = [
  [1, 'f0', 'Posted in the last day: apply now'],
  [3, 'f1', 'Posted 1 to 3 days ago'],
  [7, 'f2', 'Posted this week'],
  [14, 'f3', 'Posted 1 to 2 weeks ago'],
  [30, 'f4', 'Posted 2 to 4 weeks ago: getting stale'],
  [Infinity, 'f5', 'Posted over a month ago: stale'],
];
/** How old a posting is, in days, from its posted day or the day it was first seen. */
export function ageDays(j, now = Date.now()) {
  const d = j.posted || j.posted_on || j.firstSeen || j.first_seen;
  if (!d) return null;
  const t = Date.parse(String(d).length === 10 ? d + 'T00:00:00Z' : d);
  return Number.isFinite(t) ? Math.max(0, (now - t) / DAY) : null;
}
/** Whether a posting's age comes from the day Borderless first saw it rather than a posted date. */
const fromFirstSeen = (j) => j.postedSource === 'first_seen' || !(j.posted || j.posted_on);
export function freshClass(j, now) {
  const a = ageDays(j, now);
  if (a === null) return { cls: 'f5', tip: 'No posted date', age: null };
  const [, cls, tip] = FRESH_STEPS.find(([max]) => a < max);
  return { cls, tip: fromFirstSeen(j) ? tip.replace(/^Posted/, 'First seen') : tip, age: a };
}

const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d ?? '') && Number.isFinite(Date.parse(d + 'T00:00:00Z'));
/**
 * The date shown on a role and where it came from (issue #135): the employer's date, a date
 * counted back from "Posted 3 days ago", the day Borderless first saw it, or unknown.
 */
export function postedLabel(j) {
  const day = j.posted ?? j.posted_on ?? null;
  const source = j.postedSource ?? (day ? (j.postedApprox ? 'relative' : 'board') : null);
  if (!isDay(day) || !source) return { text: 'undated', tip: 'The board gives no posted date', source: null };
  if (source === 'relative') return { text: '~' + fmtDay(day), tip: 'Approximate: the board only says how many days ago it was posted.', source };
  if (source === 'first_seen') return { text: 'seen ' + fmtDay(day), tip: 'First seen by Borderless on this day. The board gives no posted date, so it may have been posted a little earlier.', source };
  return { text: fmtDay(day), tip: 'Posted date from the job board.', source };
}

// ---------- coverage (issue #132) ----------
const when = (t) => (t ? new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
/** What a company's numbers rest on: when its board or careers page was last read, and how that went. */
export function coverageText(cov) {
  if (!cov) return '';
  switch (cov.state) {
    case 'unchecked': return 'Not read yet: the scan has not reached it, so the number of roles is unknown.';
    case 'failed': return 'Could not be read yet, so the number of roles is unknown.';
    case 'stale': return `The last read failed; these numbers are from the last good read, ${when(cov.checkedAt)}.`;
    case 'truncated': return `Read ${when(cov.checkedAt)}, but the board lists more roles than were read.`;
    case 'gone': return 'The careers address now leads to the front page.';
    default: return `Checked ${when(cov.checkedAt)}.`;
  }
}
export const ageText = (a) => (a === null ? 'undated' : a < 1 ? 'today' : a < 2 ? '1d ago' : a < 14 ? `${Math.floor(a)}d ago` : a < 60 ? `${Math.floor(a / 7)}w ago` : `${Math.floor(a / 30)}mo ago`);

// ---------- workplace (issues #134, #169) ----------
/**
 * remote, hybrid, onsite, or null when nothing says. The board's own hybrid or onsite flag wins
 * over the location line ("Remote / London", or Remote, OR the city), and hybrid or office
 * wording in the location wins over a remote flag.
 */
export function workplaceOf(j) {
  const w = String(j?.workplace || '').toLowerCase(), loc = String(j?.location || '');
  if (w === 'hybrid' || w === 'onsite') return w;
  if (/\bhybrid\b/i.test(loc)) return 'hybrid';
  if (/\b(on-?site|in[- ]office|in[- ]person)\b/i.test(loc)) return 'onsite';
  if (w === 'remote' || /\b(remote|anywhere|worldwide|global(ly)?)\b/i.test(loc)) return 'remote';
  return null;
}
/** For "Remote only": hides hybrid and office roles; a role with no workplace stated stays. */
export const isRemoteRole = (j) => { const w = workplaceOf(j); return w !== 'hybrid' && w !== 'onsite'; };

// ---------- remote limits (issue #83) ----------
const norm = (s) => String(s || '').toLowerCase().trim();
/**
 * Whether a limit still lets you apply, from your ✦ profile: yes, maybe or no. Maybe is US work
 * rights from abroad, or no country set yet: then nothing is ruled out by place (#129).
 */
export function limitFits(limit, profile) {
  if (!limit) return 'yes';
  const where = norm(limit.where);
  const mine = placesOf(profile);
  if (!mine.length) return 'maybe';
  if (mine.some((m) => where === m || where.split(', ').includes(m) || (m.length > 2 && where.includes(m)))) return 'yes';
  if (where === 'united states' && profile?.usAuthorized) return 'maybe';
  return 'no';
}

// ---------- tags (issue #82) ----------
export function factChips(facts, { profile, platform } = {}) {
  const f = facts ?? {};
  const chips = [];
  if (f.limit) {
    const fit = limitFits(f.limit, profile);
    const label = f.limit.scope === 'country' ? `${f.limit.where === 'United States' ? 'US' : f.limit.where} only` : `${f.limit.where} only`;
    chips.push(h('span', { class: `fx lim l-${fit}`, title: `Remote is limited to ${f.limit.where}${fit === 'yes' ? ', which matches your profile' : fit === 'maybe' ? (placesOf(profile).length ? '; you said you can work for US employers, but check whether it also asks you to live there' : '; set the country you work from (✦ Settings) to check it') : ''}.\n“${f.limit.quote}”` }, '⌖ ', label));
  }
  if (f.years) chips.push(h('span', { class: 'fx', title: `Asks for at least ${f.years} years of experience` }, `${f.years}+ yrs`));
  if (f.seniority) chips.push(h('span', { class: 'fx', title: 'Seniority, read from the title' }, SENIORITY_LABEL[f.seniority]));
  if (f.salary) chips.push(h('span', { class: 'fx pay', title: 'Pay range stated in the posting' }, salaryText(f.salary)));
  if (f.type && f.type !== 'full_time') chips.push(h('span', { class: 'fx', title: 'Employment type stated in the posting' }, EMPLOYMENT_LABEL[f.type]));
  if (platform) chips.push(h('span', { class: 'fx ats', title: `Applications go through ${PLATFORM[platform] ?? platform}` }, PLATFORM[platform] ?? platform));
  return chips.length ? h('span', { class: 'fxs' }, chips) : null;
}

// ---------- actions ----------
/**
 * The action buttons for a job. `job`: { id?, key?, title, company, companyName, url, cats, platform, source }.
 * ctx: { tracker, openPosting?, onChange }
 * Apply only opens the posting. It used to mark the role applied too, which counted every
 * posting you looked at as an application; "Mark applied" is now the only way to say you did.
 */
export function jobActions(job, ctx) {
  const { tracker, openPosting, onChange } = ctx;
  const r = tracker.get(job);
  const applied = !!r?.appliedAt;
  const url = safeUrl(job.url);
  const out = [];
  if (url) out.push(h('a', { class: 'jb apply', href: url, target: '_blank', rel: 'noopener noreferrer', title: 'Open the posting on the company’s site. Come back and press “Mark applied” once you have applied.',
    onclick: () => { tracker.open(job, 'apply'); onChange?.(); } }, 'Apply ↗'));
  if (openPosting && job.id !== null && job.id !== undefined && !job.source) out.push(h('button', { class: 'jb', type: 'button', title: 'Read the whole posting here', onclick: () => { tracker.open(job, 'read'); openPosting(job.id); } }, 'Read'));
  if (!applied && tracker.setSaved) {
    const saved = !!r?.savedAt;
    out.push(h('button', { class: 'jb save', type: 'button', 'aria-pressed': String(saved), title: saved ? 'Saved in Applications. Click to unsave.' : 'Save it to Applications to come back to, without applying (this browser only)',
      onclick: () => { tracker.setSaved(job, !saved); onChange?.(); } }, saved ? '★ Saved' : '☆ Save'));
  }
  if (!applied) {
    const running = !!r?.prepAt, ms = tracker.prepMs(r);
    out.push(h('button', { class: 'jb prep' + (running ? ' on' : ''), type: 'button', 'aria-pressed': String(running),
      title: running ? 'Prep timer running: click to pause. It stops when you mark the job applied.' : 'Start a prep timer for this application. Stats show how long each one takes.',
      onclick: () => { tracker.prep(job); onChange?.(); } }, running ? `⏱ ${durText(ms)}` : ms ? `⏱ Prep ${durText(ms)}` : '⏱ Prep'));
  }
  out.push(h('button', { class: 'jb', type: 'button', title: 'Tailor your résumé to this posting in Éleve (opens eleve.cyclebyte.dev/app/ with the job filled in; nothing you paste there leaves your browser)',
    onclick: () => { tracker.open(job, 'eleve'); openInEleve({ id: job.source ? null : job.id ?? null, title: job.title, company: job.companyName, url: job.url, jd: job.jd }); } }, 'Open in Éleve'));
  out.push(h('button', { class: 'jb', type: 'button', 'aria-pressed': String(applied), title: applied ? `Applied ${agoText(r.appliedAt)}${r.prepMs ? ` after ${durText(r.prepMs)} of prep` : ''}. Click to undo.` : 'Remember that you applied (this browser only)',
    onclick: () => { tracker.setApplied(job, !applied); onChange?.(); } }, applied ? 'Applied ✓' : 'Mark applied'));
  out.push(reportButton(job, ctx));
  if (applied) {
    out.push(h('select', { class: 'se sm outcome o-' + (r.outcome || 'wait'), 'aria-label': 'What came back', title: 'What came back from this application. Feeds the response score in Stats.',
      onchange: (e) => { tracker.setOutcome(r.key, e.target.value); onChange?.(); } },
    OUTCOMES.map(([k, t]) => h('option', { value: k, selected: (r.outcome || '') === k }, t))));
  }
  return out;
}

/** "You applied here 2 weeks ago" for a company, from the tracker (issue #76). */
export function appliedBefore(tracker, companyId, { exceptKey } = {}) {
  const past = tracker.forCompany(companyId).filter((r) => r.key !== exceptKey);
  if (!past.length) return null;
  const [last] = past;
  const tip = past.slice(0, 8).map((r) => `${r.title ?? 'A role'}: applied ${agoText(r.appliedAt)}${r.outcome ? ` · ${OUTCOMES.find(([k]) => k === r.outcome)?.[1]}` : ''}`).join('\n');
  return h('span', { class: 'prev', title: tip }, `↺ Applied here ${agoText(last.appliedAt)}`, past.length > 1 ? ` (+${past.length - 1})` : '');
}
