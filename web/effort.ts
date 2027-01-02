// Is it worth applying? (#501) Six estimates for an open role, and for an employer from its roles: how hard it is to apply,
// how competitive, how likely a person reads it, how well it matches you, how long it takes, and all of that together.
//
// Fixed rules, no AI, in this browser: your profile never leaves it. Each estimate is the weighted mean of what is known.
// What is not known is left out, so it moves a score neither up nor down; it is listed as missing, and lowers the
// confidence. The points and weights are Borderless's own judgement, not measured chances, and the page says so.
// No DOM here: effort-ui.ts draws it.

import { AGE_NAME, AGES, daysOld } from './age.ts';
import { categoriesOf, CATEGORIES } from './categories.ts';
import { seniorityOf, SENIORITY_LABEL } from './facts.ts';
import { eligibility, reachKind, textLabel, whereShows } from './filters.ts';
import { RANK, speaks } from './seeker.ts';
import { SKILL_BY_KEY, skillKeyOf } from './skillwords.ts';
import { itemAt } from './sure.ts';
import type { Company, Day, Filters, Fit, FormField, OpenRole, OpenRoles, Reach, RoleAsks, Seniority, SomeProfile, WorldwideLabel } from './types.ts';

type P = SomeProfile | null | undefined;
export type Metric = 'difficulty' | 'competition' | 'review' | 'match' | 'time' | 'worth';
/** Where a factor comes from. */
export type From = 'posting' | 'title' | 'company' | 'location' | 'dates' | 'form' | 'you' | 'ai' | 'estimate';
export interface Factor { key: string; label: string; /** 0 to 100 on the metric's own scale; minutes for time. */ value: number; weight: number; says: string; from: From; quote?: string }
/** known: the share of what could count that is known, 0 to 1. */
export interface Score { value: number | null; known: number; factors: Factor[]; missing: string[] }
export type Confidence = 'high' | 'medium' | 'low';
export const confidenceOf = (known: number): Confidence => (known >= 0.6 ? 'high' : known >= 0.35 ? 'medium' : 'low');

export const METRICS: Record<Metric, { name: string; /** The head of its column. */ col: string; tip: string }> = {
  difficulty: { name: 'Application difficulty', col: 'Difficulty', tip: 'How much the application asks of you, from 1 (easy) to 100 (hard): years, degree, level, skills, letters, tests and interview stages the posting names. Company size counts only a little.' },
  competition: { name: 'Hiring competitiveness', col: 'Competition', tip: 'How many others probably want the same role and how many steps there are, from 0 to 100. An estimate, not a measured chance.' },
  review: { name: 'Human review likelihood', col: 'Human review', tip: 'How likely a person reads your application, from 0 to 100. An estimate from what the employer says, its size and how new the role is, not a measured chance.' },
  match: { name: 'Match with you', col: 'Match', tip: 'How close the role is to your skills, level and role types in Preferences, from 0 to 100. Worked out in this browser.' },
  time: { name: 'Time to apply', col: 'Minutes', tip: 'How long the application itself takes. Tests and interviews come later and are not in it.' },
  worth: { name: 'Overall opportunity', col: 'Overall', tip: 'What you get for your effort, from 0 to 100: match, effort, competition, human review, how new the role is and whether you can work from where you are. You choose what counts more.' },
};
/** A score in a word. Higher is not always better: see `good`. */
const WORDS: Record<Exclude<Metric, 'time'>, [upTo: number, word: string][]> = {
  difficulty: [[25, 'Easy'], [50, 'Moderate'], [75, 'Hard'], [100, 'Very hard']],
  competition: [[33, 'Lower'], [66, 'Medium'], [100, 'Higher']],
  review: [[33, 'Less likely'], [66, 'Uncertain'], [100, 'More likely']],
  match: [[39, 'Weak'], [69, 'Partial'], [100, 'Strong']],
  worth: [[39, 'Low'], [59, 'Fair'], [74, 'Good'], [100, 'Strong']],
};
export const wordOf = (m: Metric, v: number) => (m === 'time' ? 'min' : WORDS[m].find(([n]) => v <= n)?.[1] ?? '');
/** How good the value is for you, 0 (bad) to 3 (good), for its colour. */
export function goodness(m: Metric, v: number): 0 | 1 | 2 | 3 {
  const x = m === 'difficulty' || m === 'competition' ? 100 - v : m === 'time' ? 100 - v * 1.4 : v;
  return x >= 75 ? 3 : x >= 50 ? 2 : x >= 25 ? 1 : 0;
}

// ---------- what you weigh ----------
export const WEIGHTS = { match: 5, effort: 4, competition: 3, review: 3, fresh: 2, place: 3 };
export type Weights = typeof WEIGHTS;
export const WEIGHT_NAMES: Record<keyof Weights, string> = { match: 'Matches me', effort: 'Little effort', competition: 'Less competition', review: 'A person reads it', fresh: 'Newly posted', place: 'I can work from where I am' };
/** Saved weights with anything damaged put right: whole numbers from 0 to 5. All at 0 would rank nothing, so that is the start again. */
export function cleanWeights(x: unknown): Weights {
  const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>, out = { ...WEIGHTS };
  for (const k of Object.keys(WEIGHTS) as (keyof Weights)[]) if (typeof o[k] === 'number' && Number.isFinite(o[k])) out[k] = Math.max(0, Math.min(5, Math.round(o[k])));
  return Object.values(out).some(Boolean) ? out : { ...WEIGHTS };
}

// ---------- one role ----------
/** A role to look at: a row of the list of open roles, or a title read off a careers page. */
export interface EffortRole extends Pick<OpenRole, 'title' | 'location' | 'workplace' | 'limit'> {
  id: number | null;
  firstSeen: Day | null;
  posted?: Day | null;
  asks?: RoleAsks | null;
  label?: WorldwideLabel | null;
  /** A current score by your AI service. */
  fit?: Fit | null;
  /** What its application form asks, once read. */
  form?: FormField[] | null;
}
export type EffortCompany = Pick<Company, 'sizeIdx' | 'size' | 'open'>;
export interface EffortContext { profile: P; today: Day; weights?: Weights }
export interface RoleScore extends Record<Metric, Score> {
  /** Why it is not open to you; then there is no overall score. */
  blocked: string | null;
  reach: Reach;
  /** Days since it was posted; null when not known. */
  age: number | null;
  /** The time is a least: its form has not been read. */
  atLeast: boolean;
}

/** Collects what is known for one score. The words are only made when somebody reads them. */
class Tally {
  sum = 0; weight = 0; all = 0; factors: Factor[] = []; missing: string[] = [];
  explain: boolean;
  constructor(explain: boolean) { this.explain = explain; }
  add(key: string, label: string, weight: number, value: number | null | undefined, from: From, says: () => string) {
    if (this.counts(label, weight, value)) this.factors.push({ key, label, value: Math.round(value), weight, says: says(), from });
  }
  /** The same for what comes from one thing that was read: the words are about `thing`, and without it nothing is known. */
  about<T>(thing: T | null | undefined, key: string, label: string, weight: number, value: number | null | undefined, from: From, says: (thing: T) => string) {
    const known = thing !== null && thing !== undefined;
    if (this.counts(label, weight, known ? value : null) && known) this.factors.push({ key, label, value: Math.round(value ?? 0), weight, says: says(thing), from });
  }
  /** Counts it, and says whether its words are wanted. */
  private counts(label: string, weight: number, value: number | null | undefined): value is number {
    if (!weight) return false;
    this.all += weight;
    if (value === null || value === undefined) { if (this.explain) this.missing.push(label); return false; }
    this.sum += value * weight; this.weight += weight;
    return this.explain;
  }
  /** least: the weight that must be known before a number is given at all. */
  score(least: number, floor = 0): Score {
    return { value: this.weight > 0 && this.weight >= least ? Math.max(floor, Math.round(this.sum / this.weight)) : null, known: this.all ? this.weight / this.all : 0, factors: this.factors, missing: this.missing };
  }
}

const LEVEL_EFFORT: Record<Seniority, number> = { intern: 10, junior: 20, mid: 40, senior: 60, lead: 75, manager: 75, staff: 78, principal: 85, director: 88, vp: 92 };
const LEVEL_CROWD: Record<Seniority, number> = { intern: 80, junior: 80, mid: 60, senior: 45, lead: 45, manager: 50, staff: 40, principal: 40, director: 50, vp: 50 };
const DEGREE = { none: 5, bachelor: 50, master: 75, phd: 95 }, DEGREE_NAME = { none: 'No degree needed', bachelor: 'Bachelor’s degree', master: 'Master’s degree', phd: 'PhD' };
const NEED_NAME = { required: '', equivalent: ', or experience instead', preferred: ', as a plus' };
export const degreeText = (d: NonNullable<RoleAsks['degree']>) => DEGREE_NAME[d.level] + (d.level === 'none' ? '' : NEED_NAME[d.need]);
// By size band, 1–10 up to 10,000+.
const SIZE_EFFORT = [15, 20, 35, 50, 65, 75, 80], SIZE_CROWD = [20, 30, 42, 55, 70, 82, 90], SIZE_REVIEW = [90, 82, 68, 52, 38, 28, 22];
const size = (c: EffortCompany, by: number[]) => by[c.sizeIdx] ?? null; // the last one is "unknown"
const yearsEffort = (y: number) => Math.min(95, 5 + y * 9);
const DAY = 86_400_000;
/** What its text asks, or null when there was none to read: then its silence is no answer. */
const textOf = (r: EffortRole) => (r.asks && !r.asks.unread ? r.asks : null);
/** Days since it was first seen; null when it was already there at the first read, or that is not known (as daysOld in age.ts has it), and is not old since either. */
export function ageOf(r: EffortRole, today: Day): { days: number; least: boolean } | null {
  if (!r.firstSeen) return null;
  const days = Math.round((Date.parse(today) - Date.parse(r.firstSeen)) / DAY);
  if (!Number.isFinite(days) || days < 0) return null;
  return !r.asks || r.asks.baseline ? (days > 30 ? { days, least: true } : null) : { days, least: false };
}
const byAge = (d: number, [a, b, c, e]: [number, number, number, number]) => (d <= 3 ? a : d <= 14 ? b : d <= 30 ? c : e);
const EXTRA_MIN = { video: 20, questions: 15, portfolio: 10 }, EXTRA_NAME = { video: 'A video', questions: 'Questions to answer', portfolio: 'A portfolio' };
const REACH_CROWD: Partial<Record<Reach, number>> = { worldwide: 85, us: 50, home: 50, elsewhere: 50 };
/** The most years a person at this level is likely to have; none for a lead. */
const LEVEL_YEARS: Record<string, number> = { junior: 2, mid: 5, senior: 10, lead: 20 };

/** What does not change with the person, read once for each role. */
const read = new WeakMap<object, { level: Seniority | null; cats: string[] }>();
function titleOf(r: EffortRole) {
  let x = read.get(r);
  if (!x) read.set(r, x = { level: seniorityOf(r.title), cats: categoriesOf(r.title).map((i) => itemAt(CATEGORIES, i).key) });
  return x;
}
/** Your skills as the keys postings are read by; what the list does not know is left out. */
export const skillKeys = (stack: string[] | undefined) => new Set((stack ?? []).map(skillKeyOf).filter((k) => k !== null));
let mine: { stack: string[] | undefined; keys: Set<string> } = { stack: undefined, keys: new Set() };
const myKeys = (profile: P) => (mine.stack === profile?.stack ? mine : (mine = { stack: profile?.stack, keys: skillKeys(profile?.stack) })).keys;

/** Where a role can be done from, for you. Many roles share a location line, so each is read once for a profile. */
type Place = { reach: Reach; can: ReturnType<typeof eligibility> };
let places: { profile: P; map: Map<string, Place> } = { profile: undefined, map: new Map() };
function placeOf(r: EffortRole, profile: P): Place {
  const read = (label: WorldwideLabel): Place => { const job = { ...r, label }; return { reach: reachKind(job, profile), can: eligibility(label, profile, job) }; };
  if (r.label) return read(r.label);
  if (places.profile !== profile) places = { profile, map: new Map() };
  const k = JSON.stringify([r.location, r.workplace, r.limit?.where]);
  let x = places.map.get(k);
  if (!x) places.map.set(k, x = read(textLabel(r)));
  return x;
}

/** All six for one role. explain: with the factors, the words and what is missing. */
export function scoreRole(r: EffortRole, c: EffortCompany, { profile, today, weights = WEIGHTS }: EffortContext, { explain = false } = {}): RoleScore {
  const a = textOf(r), named = r.asks?.skills ?? [], { level, cats } = titleOf(r), form = r.form?.filter((f) => f.group !== 'voluntary') ?? null;
  const { reach, can } = placeOf(r, profile), age = ageOf(r, today);
  const sizeSays = () => `${c.size} employees`;
  const must = form?.filter((f) => f.required) ?? [], written = must.filter((f) => f.type === 'textarea').length;
  const letterField = form?.find((f) => f.type === 'file' && /cover|motivation/i.test(f.label));
  const cover = letterField ? (letterField.required ? 'asked' : a?.cover === 'asked' ? 'asked' : 'optional') : a?.cover ?? null;

  // ---------- how hard ----------
  const d = new Tally(explain);
  d.about(a?.years, 'years', 'Years of experience', 3, a?.years ? yearsEffort(a.years) : null, 'posting', (n) => `${n}+ years asked`);
  d.about(a?.degree, 'degree', 'Degree', 2, a?.degree ? (a.degree.need === 'required' ? DEGREE[a.degree.level] : Math.round(DEGREE[a.degree.level] * (a.degree.need === 'equivalent' ? 0.6 : 0.4))) : null, 'posting', degreeText);
  d.about(level, 'level', 'Level', 1.5, level && LEVEL_EFFORT[level], 'title', (l) => `${SENIORITY_LABEL[l]}, from the title`);
  d.about(a, 'skills', 'Skills named', 1.5, a?.skills.length ? Math.min(90, 15 + a.skills.length * 7) : null, 'posting', (x) => x.skills.map((k) => SKILL_BY_KEY.get(k)?.label ?? k).join(', '));
  d.add('form', 'Application form', 2, form ? Math.min(95, 10 + must.length * 3 + written * 12) : null, 'form', () => `${must.length} required question${must.length === 1 ? '' : 's'}${written ? `, ${written} to write out` : ''}`);
  d.about(cover, 'cover', 'Cover letter', 1.5, cover && { asked: 75, optional: 25, no: 5 }[cover], letterField ? 'form' : 'posting', (x) => ({ asked: 'Asked for', optional: 'Optional', no: 'Not wanted' })[x]);
  d.about(a, 'extra', 'Video, questions or portfolio', 1, a?.extra.length ? Math.min(95, 45 + a.extra.length * 20) : null, 'posting', (x) => x.extra.map((e) => EXTRA_NAME[e]).join(', '));
  d.about(a?.test, 'test', 'Test or assignment', 2.5, a?.test ? (a.test === 'takehome' ? 90 : 75) : null, 'posting', (t) => (t === 'takehome' ? 'A take-home assignment or trial' : 'A skills or coding test'));
  d.about(a?.stages, 'stages', 'Interview stages', 1.5, a?.stages ? Math.min(95, a.stages * 16) : null, 'posting', (n) => `${n} stages named`);
  const own = d.weight; // size alone says nothing about one role
  d.add('size', 'Company size', 0.5, size(c, SIZE_EFFORT), 'company', sizeSays);
  const difficulty = own ? d.score(1.5, 1) : { ...d.score(0), value: null };

  // ---------- how competitive ----------
  const k = new Tally(explain);
  k.add('size', 'Company size', 2, size(c, SIZE_CROWD), 'company', () => `${sizeSays()}: a larger employer is usually better known`);
  k.add('reach', 'Where it is open', 2, REACH_CROWD[reach], 'location', () => (reach === 'worldwide' ? 'Open worldwide, so to more people' : 'Limited to some places, so to fewer people'));
  k.about(level, 'level', 'Level', 1, level && LEVEL_CROWD[level], 'title', (l) => `${SENIORITY_LABEL[l]}: ${LEVEL_CROWD[l] >= 60 ? 'more' : 'fewer'} people can apply`);
  k.about(a, 'steps', 'Tests and stages', 1, a?.test || a?.stages ? Math.max(a.test ? 70 : 0, Math.min(95, (a.stages ?? 0) * 16)) : null, 'posting', (x) => [x.test ? 'a test' : '', x.stages ? `${x.stages} stages` : ''].filter(Boolean).join(' and '));
  k.about(age, 'age', 'How long it has been open', 1, age && byAge(age.days, [30, 50, 65, 78]), 'dates', ageText);
  const competition = k.score(2);

  // ---------- does a person read it ----------
  const h = new Tally(explain);
  h.about(a?.reader, 'reader', 'Who reads applications', 3, a?.reader ? { person: 95, email: 85, ai: 25 }[a.reader] : null, 'posting', (x) => ({ person: 'It says people read them', email: 'You send it to an e-mail address', ai: 'It says AI tools help to review them' })[x]);
  const forSize = size(c, SIZE_REVIEW);
  h.about(forSize, 'size', 'Company size', 2, forSize, 'company', (v) => `${sizeSays()}: ${v >= 50 ? 'fewer' : 'more'} applications for each person who hires`);
  h.about(age, 'age', 'How new it is', 1.5, age && byAge(age.days, [80, 65, 45, 28]), 'dates', ageText);
  h.add('load', 'Roles open at once', 1, c.open === null || c.open === undefined ? null : c.open <= 3 ? 78 : c.open <= 15 ? 62 : c.open <= 60 ? 45 : 30, 'company', () => `${c.open} open role${c.open === 1 ? '' : 's'}`);
  const review = h.score(2);

  // ---------- how well it matches you ----------
  const m = new Tally(explain), keys = myKeys(profile), have = named.filter((s) => keys.has(s)).length;
  const my = RANK[profile?.level as Seniority] as number | undefined, gap = my === undefined || !level ? null : RANK[level] - my;
  const wanted = profile?.categories ?? [], hit = cats.some((x) => wanted.includes(x)), speak = speaks(r.title, profile?.languages);
  m.about(r.fit, 'fit', 'Your AI’s score', 5, r.fit?.score, 'ai', (f) => f.summary || 'Scored against your profile');
  m.add('skills', 'Your skills', 3, keys.size && named.length ? Math.round(have / named.length * 100) : null, 'you', () => `${have} of the ${named.length} it names`);
  m.about(gap, 'level', 'Your level', 2, gap === null ? null : gap === 0 ? 100 : gap === 1 ? 60 : gap === -1 ? 75 : gap < 0 ? 45 : 15, 'you', (g) => (g === 0 ? 'Your level' : g > 0 ? 'Above your level' : 'Below your level'));
  const most = LEVEL_YEARS[profile?.level ?? ''];
  m.about(a?.years, 'years', 'Years asked', 1.5, most && a?.years ? Math.max(0, 100 - Math.max(0, a.years - most) * 20) : null, 'you', (n) => `${n}+ years asked${most && n > most ? ', more than usual at your level' : ', usual at your level'}`);
  m.add('type', 'Role type', 2, wanted.length && cats.length ? (hit ? 100 : 10) : null, 'you', () => (hit ? 'One you want' : 'Not one you picked'));
  m.add('language', 'Language', 2, speak === null ? null : speak ? 100 : 0, 'you', () => (speak ? 'One you work in' : 'Names a language you do not list'));
  const match = m.score(1.5);

  // ---------- how long ----------
  const steps: Factor[] = [], step = (key: string, lab: string, value: number, says: string, from: From) => { steps.push({ key, label: lab, value, weight: 1, says, from }); };
  if (a || form) {
    if (form) { const quick = form.length - written - (letterField ? 1 : 0); step('form', 'The form', Math.max(3, Math.round(quick * 0.8)), `${form.length} questions`, 'form'); if (written) step('written', 'Written answers', written * 6, `${written} required`, 'form'); }
    else step('form', 'The form and your résumé', 10, 'The usual time; its form has not been read', 'estimate');
    if (cover === 'asked') step('cover', 'Cover letter', 30, 'Asked for', letterField ? 'form' : 'posting');
    for (const e of a?.extra ?? []) if (!(e === 'questions' && form)) step(e, EXTRA_NAME[e], EXTRA_MIN[e], 'Asked for in the posting', 'posting');
  }
  const time: Score = { value: steps.length ? steps.reduce((s, x) => s + x.value, 0) : null, known: form ? 1 : a?.cover || a?.extra.length ? 0.4 : 0.2, factors: explain ? steps : [], missing: form ? [] : a ? ['What its form asks'] : ['The text of the posting'] };

  // ---------- all of it ----------
  const blocked = reach === 'office' ? 'Office or hybrid, not remote' : can === 'no' ? 'Not open to where you can work from' : speak === false ? 'Names a language you do not list' : null;
  const w = new Tally(explain), part = (s: Score, up: boolean) => (s.value === null ? null : up ? s.value : 100 - s.value);
  const ease = difficulty.value === null ? null : time.value === null ? 100 - difficulty.value : Math.round(((100 - difficulty.value) * 2 + Math.max(0, 100 - time.value * 1.2)) / 3);
  w.add('match', WEIGHT_NAMES.match, weights.match, part(match, true), 'you', () => `Match ${match.value}`);
  w.add('effort', WEIGHT_NAMES.effort, weights.effort, ease, 'posting', () => `Difficulty ${difficulty.value}${time.value === null ? '' : `, ${timeText(time.value, !form)}`}`);
  w.add('competition', WEIGHT_NAMES.competition, weights.competition, part(competition, false), 'estimate', () => `Competitiveness ${competition.value}`);
  w.add('review', WEIGHT_NAMES.review, weights.review, part(review, true), 'estimate', () => `Human review ${review.value}`);
  w.about(age, 'fresh', WEIGHT_NAMES.fresh, weights.fresh, age && byAge(age.days, [100, 75, 45, 15]), 'dates', ageText);
  w.add('place', WEIGHT_NAMES.place, weights.place, can === 'yes' ? 100 : reach === 'unstated' ? null : 50, 'location', () => (can === 'yes' ? 'Open to you' : 'Limited to a place: check it'));
  // Nothing is ranked on its employer and its date alone: the role itself has to say something.
  // It is known as well as its parts are.
  const parts: [keyof Weights, number][] = [['match', match.known], ['effort', difficulty.known], ['competition', competition.known], ['review', review.known], ['fresh', Number(!!age)], ['place', Number(reach !== 'unstated')]];
  const all = parts.reduce((s, [x]) => s + weights[x], 0);
  const worth = { ...w.score(0), known: all ? parts.reduce((s, [x, n]) => s + weights[x] * n, 0) / all : 0 }, none = blocked || (match.value === null && difficulty.value === null) || w.weight < w.all * 0.4;
  return { difficulty, competition, review, match, time, worth: none ? { ...worth, value: null } : worth, blocked, reach, age: daysOld(r, today), atLeast: !form };
}
const ageText = (a: { days: number; least: boolean }) => (a.days === 0 ? 'First seen today' : `First seen ${a.least ? 'at least ' : ''}${a.days} day${a.days === 1 ? '' : 's'} ago`);
export const timeText = (min: number, atLeast: boolean) => `${min}${atLeast ? '+' : ''} min`;

// ---------- the filters ----------
export type EffortFilters = Pick<Filters, 'fDiff' | 'fDegree' | 'fYears' | 'fLetter' | 'fTest' | 'fTime' | 'fMatch' | 'fPlace' | 'fAge'>;
export type EffortSelect = keyof EffortFilters;
/** [key, name, choices]. What a posting does not mention is said in the choice, never taken for a no. */
export const EFFORT_FILTERS: [key: EffortSelect, name: string, options: [value: string, label: string][]][] = [
  ['fDiff', 'Application difficulty', [['all', 'Any difficulty'], ['1-25', 'Easy (1–25)'], ['1-50', 'Easy or moderate (1–50)'], ['26-50', 'Moderate (26–50)'], ['1-75', 'Up to hard (1–75)'], ['51-100', 'Hard or very hard (51–100)'], ['76-100', 'Very hard (76–100)']]],
  ['fDegree', 'Degree', [['all', 'Any degree'], ['none', 'None asked or mentioned'], ['bachelor', 'Bachelor’s at most'], ['master', 'Master’s at most']]],
  ['fYears', 'Years of experience', [['all', 'Any experience'], ['2', 'Up to 2 years, or not said'], ['5', 'Up to 5 years, or not said'], ['8', 'Up to 8 years, or not said']]],
  ['fLetter', 'Cover letter', [['all', 'With or without letter'], ['no', 'No cover letter asked for'], ['yes', 'Asks for a cover letter']]],
  ['fTest', 'Tests', [['all', 'With or without test'], ['no', 'No test mentioned'], ['yes', 'Mentions a test']]],
  ['fTime', 'Time to apply', [['all', 'Any time to apply'], ['15', 'About 15 minutes or less'], ['30', 'About 30 minutes or less'], ['60', 'About an hour or less']]],
  ['fMatch', 'Match with you', [['all', 'Any match'], ['40', 'Partial or strong match (40+)'], ['70', 'Strong match (70+)']]],
  ['fAge', AGE_NAME, AGES],
  ['fPlace', 'Where you can work from', [['all', 'Open to you or not'], ['you', 'Open to you'], ['worldwide', 'Open worldwide']]],
];
export const filtersOn = (S: EffortFilters) => EFFORT_FILTERS.filter(([k]) => S[k] !== 'all').map(([k]) => k);
const DEGREE_RANK = { none: 0, bachelor: 1, master: 2, phd: 3 };
/** Whether one role passes every filter that is on. What could not be read passes none that asks about it. */
export function rolePasses(r: EffortRole, s: RoleScore, S: EffortFilters): boolean {
  const a = textOf(r), most = (v: number | null, n: string) => v !== null && v <= +n;
  if (S.fDiff !== 'all') { const [lo = NaN, hi = NaN] = S.fDiff.split('-').map(Number), v = s.difficulty.value; if (v === null || !(v >= lo && v <= hi)) return false; }
  if (S.fDegree !== 'all' && !(a && (!a.degree || a.degree.need === 'preferred' || DEGREE_RANK[a.degree.level] <= (DEGREE_RANK[S.fDegree as 'none'] ?? 3)))) return false;
  if (S.fYears !== 'all' && !(a && (a.years === null || a.years <= +S.fYears))) return false;
  if (S.fLetter !== 'all' && !(a && (a.cover === 'asked') === (S.fLetter === 'yes'))) return false;
  if (S.fTest !== 'all' && !(a && !!a.test === (S.fTest === 'yes'))) return false;
  if (S.fTime !== 'all' && !most(s.time.value, S.fTime)) return false;
  if (S.fMatch !== 'all' && !(s.match.value !== null && s.match.value >= +S.fMatch)) return false;
  if (S.fAge !== 'all' && !(s.age !== null && s.age <= Number(S.fAge))) return false;
  if (S.fPlace !== 'all' && (s.blocked || !(s.reach === 'worldwide' || (S.fPlace === 'you' && s.reach === 'home')))) return false;
  return true;
}

// ---------- an employer, from its roles ----------
export interface Summary { value: number | null; lo: number; hi: number; n: number; known: number }
export interface CompanyScore extends Record<Metric, Summary> {
  /** The roles looked at: those listed for you, or all remote ones when none is. */
  roles: { role: EffortRole; score: RoleScore }[];
  of: number;
  listed: boolean;
  best: EffortRole | null;
}
/** The middle of its roles; the best one for match and overall, because you apply to one role. */
function sumUp(list: RoleScore[], m: Metric): Summary {
  const on = list.filter((s) => s[m].value !== null), v = on.map((s) => s[m].value).filter((x) => x !== null).sort((a, b) => a - b), lo = v[0], hi = v.at(-1);
  if (lo === undefined || hi === undefined) return { value: null, lo: 0, hi: 0, n: 0, known: 0 };
  const known = on.reduce((s, x) => s + x[m].known, 0) / on.length, mid = v.length >> 1;
  return { value: m === 'match' || m === 'worth' ? hi : v.length % 2 ? itemAt(v, mid) : Math.round((itemAt(v, mid - 1) + itemAt(v, mid)) / 2), lo, hi, n: v.length, known };
}
export function scoreCompany(c: EffortCompany, roles: EffortRole[], ctx: EffortContext, { cat = 'all' } = {}): CompanyScore {
  const all = roles.filter((r) => cat === 'all' || titleOf(r).cats.includes(cat)).map((role) => ({ role, score: scoreRole(role, c, ctx) })).filter((x) => x.score.reach !== 'office');
  const mineOnly = all.filter((x) => !x.score.blocked && whereShows(x.score.reach, ctx.profile)), use = mineOnly.length ? mineOnly : all, list = use.map((x) => x.score);
  const out = { roles: use, of: all.length, listed: mineOnly.length > 0 } as CompanyScore;
  for (const m of Object.keys(METRICS) as Metric[]) out[m] = sumUp(list, m);
  out.best = out.worth.value === null ? null : use.find((x) => x.score.worth.value === out.worth.value)?.role ?? null;
  return out;
}

// ---------- the order of the list ----------
/** The sorts that use a score: what they sort by, and whether the highest goes first. */
export const EFFORT_SORTS: Record<string, { by: Metric; high: boolean }> = {
  worth: { by: 'worth', high: true }, easy: { by: 'difficulty', high: false }, hardest: { by: 'difficulty', high: true }, quick: { by: 'time', high: false },
  match: { by: 'match', high: true }, calm: { by: 'competition', high: false }, human: { by: 'review', high: true },
};
/** For sort(): employers with no score come last both ways. */
export function byScore(a: Summary | null, b: Summary | null, high: boolean): number {
  const x = a?.value ?? null, y = b?.value ?? null;
  if (!a || !b || x === null || y === null) return Number(x === null) - Number(y === null);
  return (high ? y - x : x - y) || b.known - a.known;
}

// ---------- every employer, worked out when it is asked for ----------
export interface IndexSource {
  open: () => OpenRoles | null;
  profile: () => P;
  today: () => Day;
  weights: () => Weights;
  cat: () => string;
  labelOf: (id: number) => WorldwideLabel | null | undefined;
  fitOf: (id: number) => Fit | null | undefined;
  /** Anything else a score rests on: when one of these is another than before, all are worked out again. */
  marks: () => unknown[];
}
export type EffortIndex = ReturnType<typeof createIndex>;
export function createIndex(src: IndexSource) {
  let open: OpenRoles | null = null, roles = new Map<string, EffortRole[]>(), byId = new Map<number, EffortRole>();
  let key: unknown[] = [], made = new Map<string, CompanyScore>(), version = 0;
  const forms = new Map<number, FormField[]>();
  function sync() {
    const now = src.open();
    if (now !== open) {
      open = now; roles = new Map(); byId = new Map();
      const put = (id: string, r: EffortRole) => { const l = roles.get(id); if (l) l.push(r); else roles.set(id, [r]); };
      for (const p of now ?? []) { const r: EffortRole = { ...p, form: forms.get(p.id) ?? null }; byId.set(p.id, r); for (const id of p.companies) put(id, r); }
      for (const [id, list] of Object.entries(now?.pages ?? {})) for (const [title, , posted] of list) put(id, { id: null, title, posted, location: null, workplace: null, limit: null, firstSeen: null, asks: null });
    }
    const k = [now, src.profile(), src.weights(), src.today(), forms.size, ...src.marks()];
    if (k.length !== key.length || k.some((x, i) => x !== key[i])) { key = k; made = new Map(); version++; }
  }
  const ctx = (): EffortContext => ({ profile: src.profile(), today: src.today(), weights: src.weights() });
  const withAi = (r: EffortRole) => { if (r.id !== null) { r.label = src.labelOf(r.id) ?? null; r.fit = src.fitOf(r.id) ?? null; } return r; };
  return {
    /** The list of open roles is here. */
    ready: () => !!src.open(),
    /** Goes up when any score may have changed. */
    version: () => { sync(); return version; },
    of(c: Company): CompanyScore | null {
      sync();
      if (!open) return null;
      const cat = src.cat(), k = `${cat} ${c.id}`;
      let x = made.get(k);
      if (!x) made.set(k, x = scoreCompany(c, (roles.get(c.id) ?? []).map(withAi), ctx(), { cat }));
      return x;
    },
    /** One role with everything that counts in it, or null when the list does not have it. */
    role(id: number, c: Company): { role: EffortRole; score: RoleScore } | null {
      sync();
      const r = byId.get(id);
      return r ? { role: withAi(r), score: scoreRole(r, c, ctx(), { explain: true }) } : null;
    },
    explain: (r: EffortRole, c: Company) => scoreRole(r, c, ctx(), { explain: true }),
    hasForm: (id: number) => forms.has(id),
    setForm(id: number, fields: FormField[]) { forms.set(id, fields); const r = byId.get(id); if (r) r.form = fields; },
  };
}
