// Which one role to start with (#414), and why: the rules behind "Help me choose" (choose-ui.ts). Ranked in this
// browser from what is known already; no AI is asked. The order is never shown as a score: the reasons are, and
// what is not known says so. Pure.

import { categoriesOf, CATEGORIES } from './categories.ts';
import { whereReason, preferenceReasons } from './explain.ts';
import { salaryText } from './facts.ts';
import { eligibility, reachKind, textLabel, whereShows } from './filters.ts';
import { undecided } from './insights.ts';
import { matchSkills } from './workspace.ts';
import { ageDays } from './jobui.ts';
import type { AiLabel, Day, Eligible, Fit, Job, JobFacts, JobRecord, OpenRole, Profile, TrackerData } from './types.ts';

export type Stage = 'started' | 'saved' | 'new';
/** A role you could start with. */
export interface Option { job: Job; key: string; role: OpenRole | null; r: JobRecord | null; stage: Stage; label: AiLabel | null; fit: Fit | null; /** Its place among the roles closest to you, 1 the closest. */ place: number | null }
/** What the posting itself adds, once it is read. */
export interface Posting { text: string; facts: JobFacts | null; location: string | null; workplace: OpenRole['workplace']; closed: boolean; /** The last day it was seen, when its board is not read any more: open or not is not known (#487). */ untracked?: Day | null; skills: ReturnType<typeof matchSkills> | null }

export interface OptionInput {
  /** Every open role, and the ones that pass your title filters. */
  open: OpenRole[];
  candidates: OpenRole[];
  T: Partial<TrackerData>;
  profile: Profile;
  labelOf(id: number): AiLabel | null;
  fitOf(id: number): Fit | null;
  placeOf?(id: number): number | null;
  isHidden(job: Job & { companies?: string[] }): boolean;
  companyName(id: string): string;
  /** Roles you worked on, by their key. */
  worked: Set<string>;
}
export const jobOfRole = (p: OpenRole, companyName: (id: string) => string): Job => ({ id: p.id, title: p.title, company: p.companies[0] ?? null, companyName: p.companies.map(companyName).join(' / '), url: null, cats: categoriesOf(p.title).flatMap((i) => CATEGORIES[i]?.key ?? []), platform: p.platform, location: p.location, workplace: p.workplace });
export const stageFor = (r: JobRecord | null, worked: Set<string>): Stage => (r && (worked.has(r.key) || r.docs?.resume || r.prepStartedAt) ? 'started' : r?.savedAt ? 'saved' : 'new');

/** The roles there are to choose from: open, not ruled out by where you are, and not answered by you already. */
export function optionsOf(x: OptionInput): Option[] {
  const mine = new Map<number, OpenRole>(), jobs = x.T.jobs ?? {};
  for (const p of x.candidates) mine.set(p.id, p);
  // One you saved or started counts also when your title filters leave it out.
  for (const p of x.open) { const r = jobs[String(p.id)]; if (r && stageFor(r, x.worked) !== 'new') mine.set(p.id, p); }
  const out: Option[] = [];
  for (const p of mine.values()) {
    const key = String(p.id), r = jobs[key] ?? null, job = jobOfRole(p, x.companyName), label = x.labelOf(p.id), stage = stageFor(r, x.worked);
    if ((r && !undecided(r)) || x.isHidden({ ...job, companies: p.companies })) continue;
    const placed = { label, location: p.location, workplace: p.workplace, limit: p.limit };
    if (eligibility(label ?? textLabel(p), x.profile, placed) === 'no' || (stage === 'new' && !whereShows(reachKind(placed, x.profile), x.profile))) continue;
    out.push({ job, key, role: p, r, stage, label, fit: x.fitOf(p.id), place: x.placeOf?.(p.id) ?? null });
  }
  return out;
}

/** Only a role known to be open is one to start with; one not read yet counts as open, as its list says. */
export const canStart = (p: Posting | null | undefined): boolean => !p?.closed && !p?.untracked;

const TIER: Record<Stage, number> = { started: 2, saved: 1, new: 0 };
/** What you started comes first, then what you saved. Within those: an AI score you already have, where it is open, how close it is to you, the kinds of job you apply to, skills in your résumé, and how new it is. */
export function rankOptions(list: Option[], { profile, usual = {}, postings = new Map<string, Posting>(), now = Date.now() }: { profile: Profile; usual?: Record<string, number>; postings?: Map<string, Posting>; now?: number }): Option[] {
  const points = (o: Option) => {
    const p = o.role, cats = o.job.cats ?? [], age = ageDays({ firstSeen: p?.firstSeen }, now), s = postings.get(o.key)?.skills;
    return (o.fit ? Math.max(-3, Math.min(4, (o.fit.score - 60) / 10)) : 0)
      + (p && reachKind({ label: o.label, location: p.location, workplace: p.workplace, limit: p.limit }, profile) === 'worldwide' ? (o.label ? 2 : 1) : 0)
      + (o.place ? 2 * Math.max(0, 1 - o.place / 200) : 0)
      + (cats.some((c) => (profile.categories ?? []).includes(c)) ? 1 : 0) + 2 * Math.max(0, ...cats.map((c) => usual[c] ?? 0))
      + (s && s.total >= 3 ? 4 * s.have / s.total : 0)
      + (age === null ? 0 : age <= 7 ? 1 : age > 60 ? -1 : 0);
  };
  return list.filter((o) => canStart(postings.get(o.key))).map((o) => ({ o, p: points(o) }))
    .sort((a, b) => TIER[b.o.stage] - TIER[a.o.stage] || b.p - a.p || String(b.o.role?.firstSeen ?? '').localeCompare(String(a.o.role?.firstSeen ?? '')) || a.o.key.localeCompare(b.o.key)).map((x) => x.o);
}

/** yes: speaks for it. part: something to check. no: speaks against it. unknown: not known here. */
export type Mark = 'yes' | 'part' | 'no' | 'unknown';
export interface Reason { key: 'where' | 'wants' | 'skills' | 'pay' | 'fit'; label: string; mark: Mark; text: string; note?: string }
const ELIG: Record<Eligible, Mark> = { yes: 'yes', maybe: 'part', no: 'no' };
/** Where you stand, line by line. post: null while it could not be read. */
export function reasonsFor(o: Option, post: Posting | null, { profile, hasResume }: { profile: Profile; hasResume: boolean }): Reason[] {
  const placed = o.role ?? (post ? { location: post.location, workplace: post.workplace, limit: post.facts?.limit ?? null } : null);
  const w = whereReason(o.label, profile, placed), title = o.job.title ?? '', wants = preferenceReasons({ title }, profile), s = post?.skills ?? null, out: Reason[] = [];
  const wanted = !!profile.categories?.length || !!profile.include?.length;
  out.push({ key: 'where', label: 'Where', mark: w.e ? ELIG[w.e] : 'unknown', text: w.text, note: [w.evidence, w.srcText].filter(Boolean).join(' · ') });
  out.push({ key: 'wants', label: 'What you asked for', mark: !wanted ? 'unknown' : wants.some((t) => t.startsWith('Not one of')) ? 'part' : 'yes', text: wanted ? wants.join('. ') : 'You have not said what kind of job you want.' });
  out.push(!post?.text ? { key: 'skills', label: 'Skills', mark: 'unknown', text: 'The posting could not be read here.' }
    : !hasResume ? { key: 'skills', label: 'Skills', mark: 'unknown', text: 'Add a résumé to see which of its skills you already show.' }
      : !s?.total ? { key: 'skills', label: 'Skills', mark: 'unknown', text: 'It names none of the skills Borderless knows.' }
        : { key: 'skills', label: 'Skills', mark: s.have >= s.total * 0.6 ? 'yes' : 'part', text: `${s.have} of the ${s.total} it names ${s.have === 1 ? 'is' : 'are'} in your résumé.` });
  const pay = post?.facts?.salary;
  out.push({ key: 'pay', label: 'Pay', mark: pay ? 'yes' : 'unknown', text: pay ? `${salaryText(pay)}, from the posting.` : 'Not found in the posting.' });
  if (o.fit) out.push({ key: 'fit', label: 'Earlier AI score', mark: o.fit.score >= 80 ? 'yes' : o.fit.score >= 60 ? 'part' : 'no', text: `${o.fit.score}. ${o.fit.summary}`, note: 'From a run you started before. Nothing was asked now.' });
  return out;
}

export interface Step { key: 'read' | 'resume' | 'cover' | 'apply'; label: string; done: boolean; optional?: boolean }
/** What is left to do for it, in order. */
export function stepsFor(r: JobRecord | null, T: Partial<TrackerData>): Step[] {
  const read = !!r && (T.opens ?? []).some((o) => o.key === r.key && (o.kind === 'read' || o.kind === 'apply' || o.kind === 'link'));
  return [
    { key: 'read', label: 'Read the posting', done: read || !!r?.appliedAt },
    { key: 'resume', label: 'Get the résumé ready', done: !!r?.docs?.resume },
    { key: 'cover', label: 'Write a letter', done: !!r?.docs?.cover, optional: true },
    { key: 'apply', label: 'Apply on their site', done: !!r?.appliedAt },
  ];
}
