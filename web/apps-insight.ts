// Application insights (#416): what your own applications say when they are read together. Worked out in this
// browser from the tracker, your résumés, your answers and the words of the postings you applied to.
//
// Nobody here knows why an employer said no, and nothing on this page claims to. So every statement says what
// it is, and the four are never mixed:
//
//   fact       counted or read from your own records
//   pattern    something that repeats across applications: it happened together, which is not a cause
//   possible   one explanation that would fit, to test before you believe it
//   confirmed  what an employer told you, as you noted it
//
// Each comes with the number of applications behind it. Below MIN_SAY of them, nothing is said at all: the page
// says that there is too little to go on. A rejection with no interview still counts: what the posting asked
// for, how fast the no came and what you sent are all data, also when every answer so far was a no.

import { ENOUGH, kindLabel, kindOf } from './bullets.ts';
import { beside, shownSkills } from './career-stats.ts';
import { SENIORITY_LABEL, remoteLimit, seniorityOf, yearsAsked } from './facts.ts';
import { SKILL_BY_KEY, skillsIn } from './skillwords.ts';
import { applications } from './stats.ts';
import { MANUAL, REJECT_WHY, eventsOf, localDay, rejectWhy } from './tracker.ts';
import type { Career } from './career.ts';
import type { Experiment } from './apps-insight-store.ts';
import type { StatApplication } from './stats.ts';
import type { Day, Doc, RejectWhy, Seniority, TrackerData } from './types.ts';

/** Fewer applications than this say nothing: the page shows that there is too little, and no pattern. */
export const MIN_SAY = 5;
/** A no this many days after applying, or sooner, is an early one. */
export const EARLY_DAYS = 2;
export const WEEKS_DAYS = 14;

export type Status = 'waiting' | 'no_reply' | 'rejected' | 'interview' | 'offer' | 'withdrawn';
export type Origin = 'borderless' | 'added' | 'imported' | 'search';
export type Basis = 'fact' | 'pattern' | 'possible' | 'confirmed';
export type Confidence = 'low' | 'medium' | 'high';
/** How a skill a posting asks for stands with you. unknown: not in your résumés, and you have not said. */
export type SkillState = 'shown' | 'unshown' | 'no' | 'unknown';
export interface Ask { key: string; level: 'required' | 'preferred' }

/** One application in the one shape everything here reads, wherever it came from. null and '' mean not known. */
export interface AppRow {
  key: string; keys: string[]; title: string; company: string; origin: Origin; via: string;
  appliedOn: Day | null; status: Status;
  reached: { interview: boolean; offer: boolean; rejected: boolean };
  rejectedOn: Day | null;
  /** Days from applying to the no; null when either day is missing. */
  daysToNo: number | null;
  why: RejectWhy | null;
  /** Turned down for something that is not about your skills or résumé: region, permit, pay, a closed role. */
  outside: boolean;
  kind: string; seniority: Seniority | null; workplace: string; location: string;
  resume: string | null; cover: boolean;
  /** Whether the posting's words are kept; the rest below is read from them, and empty without them. */
  read: boolean;
  asks: Ask[]; years: number | null;
  /** Where the posting says you must be, if it does. */
  limit: string | null;
  /** The posting mentions a work permit, sponsorship or citizenship. */
  permit: boolean;
  feedback: string;
}
export interface InsightInput {
  T: Partial<TrackerData>;
  docs: Doc[];
  career: Career;
  /** The words of the postings you applied to, by the application's key. */
  postings: Map<string, string>;
  now?: number;
}

const DAY = 86_400_000;
const s = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const dayOf = (iso: string | null | undefined): Day | null => (iso && iso !== 'unknown' && Number.isFinite(Date.parse(iso)) ? localDay(iso) : null);
/** Whole days from one day to another. */
export const daysBetween = (a: Day, b: Day) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / DAY);

// ---------- what a posting asks for ----------
const PREF_HEAD = /\b(?:nice[- ]to[- ]haves?|preferred|bonus(?: points)?|pluses|good to have|desirable|desired|extra credit|not required|optional)\b/i;
const PREF_LINE = /\b(?:nice to have|preferred|(?:is|are|as|be) a (?:big |strong |huge |real )?(?:plus|bonus)|a plus\b|bonus points?|ideally|desirable|an advantage|not required|optional)\b/i;
const PERMIT = /\b(?:work (?:authori[sz]ation|permit|visa)|authori[sz]ed to work|right to work|eligib(?:le|ility) to work|visa sponsorship|sponsor(?:ship)?\b|security clearance|citizens?(?:hip)?\b|permanent residen(?:t|ce|cy))/i;
/**
 * The skills a posting names, and whether it asks for each or calls it a plus. A skill under a heading like
 * "Nice to have", or in a sentence that says "preferred" or "a plus", is preferred; named anywhere else, or in
 * the title, it is required. When both, required. Pure.
 */
export function asksOf(title: string | null | undefined, text: string | null | undefined): Ask[] {
  const all = skillsIn(title ?? '', text ?? '').map(([k]) => k), inTitle = new Set(skillsIn(title ?? '', '').map(([k]) => k));
  const level = new Map<string, Ask['level']>();
  let mode: Ask['level'] = 'required';
  for (const raw of String(text ?? '').split(/\n+/)) {
    const line = raw.trim();
    if (!line) continue;
    const found = skillsIn('', line).map(([k]) => k);
    // A short line with no skill in it is a heading: it says which part comes next.
    if (line.length <= 70 && !/[.!?]$/.test(line) && (!found.length || PREF_HEAD.test(line))) mode = PREF_HEAD.test(line) ? 'preferred' : 'required';
    const here: Ask['level'] = PREF_LINE.test(line) ? 'preferred' : mode;
    for (const k of found) if (level.get(k) !== 'required') level.set(k, here);
  }
  return all.map((key) => ({ key, level: inTitle.has(key) ? 'required' : level.get(key) ?? 'required' }));
}

// ---------- one shape for every application ----------
const statusOf = (m: StatApplication['m']): Status => (m.offer ? 'offer' : m.withdrawn ? 'withdrawn' : m.current === 'rejected' || (m.rejected && m.current !== 'interview') ? 'rejected' : m.interview ? 'interview' : m.noReply ? 'no_reply' : 'waiting');
/** Your applications, each as one row, newest first and the undated last. Records of the same role are one. Pure. */
export function rowsOf({ T, postings }: Pick<InsightInput, 'T' | 'postings'>): AppRow[] {
  const jobs = T.jobs ?? {};
  return applications(T).map((a): AppRow => {
    const { r, m } = a, group = a.keys.flatMap((k) => jobs[k] ?? []), pick = <X,>(f: (x: typeof r) => X | null | undefined | '') => group.map(f).find(Boolean) as X | undefined;
    const ev = group.flatMap((x) => eventsOf(x)), appliedOn = dayOf(r.appliedAt), no = ev.filter((e) => e.type === 'rejected').map((e) => dayOf(e.at)).filter(Boolean).sort().at(-1) ?? null;
    const text = a.keys.map((k) => postings.get(k)).find(Boolean) ?? '', title = r.title ?? '', location = pick<string>((x) => x.location) ?? '', workplace = pick<string>((x) => x.workplace) ?? '';
    const why = m.rejected ? group.map((x) => rejectWhy(eventsOf(x))).find(Boolean) ?? null : null;
    const days = appliedOn && no ? daysBetween(appliedOn, no) : null;
    return {
      key: r.key, keys: a.keys, title, company: pick<string>((x) => x.companyName) ?? '',
      origin: pick((x) => x.about?.imported) ? 'imported' : r.source === MANUAL ? 'added' : r.source ? 'search' : 'borderless', via: pick<string>((x) => x.about?.via) ?? '',
      appliedOn, status: statusOf(m), reached: { interview: m.interview, offer: m.offer, rejected: m.rejected },
      rejectedOn: no, daysToNo: days !== null && days >= 0 ? days : null, why, outside: m.outside,
      kind: kindOf(title), seniority: pick<Seniority>((x) => x.about?.seniority) ?? seniorityOf(title), workplace, location,
      resume: pick<string>((x) => x.docs?.resume) ?? null, cover: !!pick((x) => x.docs?.cover),
      read: !!text, asks: text ? asksOf(title, text) : [], years: text ? yearsAsked(text) : null,
      limit: text || location ? remoteLimit({ title, location, workplace: workplace === 'remote' || workplace === 'hybrid' || workplace === 'onsite' ? workplace : null, description: text })?.where ?? null : null,
      permit: PERMIT.test(text), feedback: pick<string>((x) => x.about?.feedback) ?? '',
    };
  }).sort((a, b) => (b.appliedOn ?? '').localeCompare(a.appliedOn ?? ''));
}

/** The employer answered, and the answer can be about you: an interview, a no, or silence you gave up on. */
const answered = (r: AppRow) => !r.outside && (r.reached.interview || r.reached.rejected || r.status === 'no_reply');
const won = (r: AppRow) => r.reached.interview || r.reached.offer;
/** It went nowhere, and not for a reason outside you: a no or silence, with no interview before it. */
export const unsuccessful = (r: AppRow) => !r.outside && !won(r) && (r.status === 'rejected' || r.status === 'no_reply');

// ---------- the funnel ----------
export interface Funnel {
  total: number; waiting: number; noReply: number; rejected: number; interviews: number; offers: number; withdrawn: number;
  /** Turned down for your region, a permit, pay or a closed role: counted in rejected, and left out of the rates. */
  outside: number;
  answered: number; undated: number;
  /** Interviews out of the answered ones, 0 to 1; null while fewer than MIN_SAY were answered. */
  interviewRate: number | null;
}
export function funnelOf(rows: AppRow[]): Funnel {
  const n = (f: (r: AppRow) => unknown) => rows.filter(f).length, ans = n(answered), interviews = n(won);
  return {
    total: rows.length, waiting: n((r) => r.status === 'waiting'), noReply: n((r) => r.status === 'no_reply'), rejected: n((r) => r.reached.rejected), interviews, offers: n((r) => r.reached.offer),
    withdrawn: n((r) => r.status === 'withdrawn'), outside: n((r) => r.outside), answered: ans, undated: n((r) => !r.appliedOn), interviewRate: ans >= MIN_SAY ? interviews / ans : null,
  };
}

// ---------- when a no came ----------
export type TimingKey = 'early' | 'days' | 'weeks' | 'interview' | 'undated';
export const TIMING: Record<TimingKey, string> = { early: `Within ${EARLY_DAYS} days`, days: `${EARLY_DAYS + 1} to ${WEEKS_DAYS} days`, weeks: `After more than ${WEEKS_DAYS} days`, interview: 'After an interview', undated: 'Day not known' };
export interface Timing { total: number; by: Record<TimingKey, number>; /** The middle wait in days of the dated ones with no interview; null under three. */ median: number | null; dated: number }
const timingKey = (r: AppRow): TimingKey => (r.reached.interview ? 'interview' : r.daysToNo === null ? 'undated' : r.daysToNo <= EARLY_DAYS ? 'early' : r.daysToNo <= WEEKS_DAYS ? 'days' : 'weeks');
const median = (xs: number[]) => { const a = [...xs].sort((x, y) => x - y); return a[Math.floor((a.length - 1) / 2)] ?? null; };
/** Every rejection by how long it took. One after an interview is its own group: that stage is known. Pure. */
export function timingOf(rows: AppRow[]): Timing {
  const no = rows.filter((r) => r.reached.rejected), by: Timing['by'] = { early: 0, days: 0, weeks: 0, interview: 0, undated: 0 };
  for (const r of no) by[timingKey(r)]++;
  const waits = no.flatMap((r) => (r.reached.interview ? [] : r.daysToNo ?? []));
  return { total: no.length, by, median: waits.length >= 3 ? median(waits) : null, dated: waits.length };
}

// ---------- how each group did ----------
export interface Group { key: string; label: string; n: number; answered: number; interviews: number; rejected: number; waiting: number; /** Beside the others, once both have ENOUGH answers. */ beside: 'better' | 'weaker' | '' }
export type Cut = 'kind' | 'seniority' | 'workplace' | 'resume' | 'origin' | 'via';
const ORIGIN: Record<Origin, string> = { borderless: 'Found on Borderless', added: 'Added by hand', imported: 'Imported from a file', search: 'Found by a search provider' };
const WORKPLACE: Record<string, string> = { remote: 'Remote', hybrid: 'Hybrid', onsite: 'On site' };
const NOT_KNOWN = 'Not known';
const tally = (rows: AppRow[]) => ({ used: rows.length, answered: rows.filter(answered).length, interviews: rows.filter(won).length });
/** The applications by one thing about them; what is not known is its own group, last. Pure. */
export function groupsOf(rows: AppRow[], cut: Cut, docName: (id: string) => string | null = () => null): Group[] {
  const of = (r: AppRow): [string, string] => {
    if (cut === 'kind') return r.kind ? [r.kind, kindLabel(r.kind)] : ['', 'Other jobs'];
    if (cut === 'seniority') return r.seniority ? [r.seniority, SENIORITY_LABEL[r.seniority]] : ['', 'Title does not say'];
    if (cut === 'workplace') { const at = WORKPLACE[r.workplace]; return at ? [r.workplace, at] : ['', NOT_KNOWN]; }
    if (cut === 'resume') return r.resume ? [r.resume, docName(r.resume) ?? 'A résumé that is gone'] : ['', 'Not linked'];
    if (cut === 'via') return r.via ? [r.via.toLowerCase(), r.via] : ['', NOT_KNOWN];
    return [r.origin, ORIGIN[r.origin]];
  };
  const by = new Map<string, { label: string; rows: AppRow[] }>();
  for (const r of rows) { const [k, label] = of(r); const g = by.get(k); if (g) g.rows.push(r); else by.set(k, { label, rows: [r] }); }
  return [...by].map(([key, g]): Group => {
    const t = tally(g.rows), rest = tally(rows.filter((r) => !g.rows.includes(r)));
    return { key, label: g.label, n: g.rows.length, answered: t.answered, interviews: t.interviews, rejected: g.rows.filter((r) => r.reached.rejected).length, waiting: g.rows.filter((r) => r.status === 'waiting').length,
      beside: key && t.answered >= ENOUGH && rest.answered >= ENOUGH ? beside(t, rest) : '' };
  }).sort((a, b) => Number(!a.key) - Number(!b.key) || b.n - a.n || a.label.localeCompare(b.label));
}

// ---------- what the postings ask for, beside what you have ----------
export interface Gap {
  key: string; label: string; state: SkillState;
  /** Postings read that ask for it, and how many of those call it required. */
  n: number; required: number;
  /** The same among the applications that went nowhere. */
  unsuccessful: number;
}
export interface Gaps { read: number; unsuccessfulRead: number; list: Gap[] }
/** Each skill the postings name, by how often the ones that went nowhere ask for it. Pure. */
export function gapsOf(rows: AppRow[], docs: Doc[], career: Career): Gaps {
  const { have, said } = shownSkills(docs, career), read = rows.filter((r) => r.read), lost = read.filter(unsuccessful);
  const by = new Map<string, Gap>();
  for (const r of read) for (const a of r.asks) {
    const g: Gap = by.get(a.key) ?? { key: a.key, label: SKILL_BY_KEY.get(a.key)?.label ?? a.key, state: have.has(a.key) ? 'shown' : said.get(a.key) === true ? 'unshown' : said.get(a.key) === false ? 'no' : 'unknown', n: 0, required: 0, unsuccessful: 0 };
    by.set(a.key, g);
    g.n++;
    if (a.level === 'required') g.required++;
    if (unsuccessful(r)) g.unsuccessful++;
  }
  return { read: read.length, unsuccessfulRead: lost.length, list: [...by.values()].sort((a, b) => b.unsuccessful - a.unsuccessful || b.n - a.n || a.label.localeCompare(b.label)) };
}
/** Asked for often enough to be worth a line: three times or more, and in a fifth of what was read. */
const recurring = (n: number, of: number) => n >= 3 && n >= of * 0.2;

// ---------- recommendations ----------
export interface Rec {
  id: string; basis: Basis;
  /** What was seen. */
  pattern: string;
  /** The counts behind it, each a fact. */
  evidence: string[];
  /** How many applications it rests on. */
  n: number; confidence: Confidence;
  why: string; next: string;
  /** The skill it is about, so that the page can ask about it. */
  skill?: string;
}
/** From how many applications it rests on, and how much of them it is. Never high on a handful. Pure. */
export function confidenceOf(n: number, share: number): Confidence {
  if (n >= 20 && share >= 0.6) return 'high';
  return n >= 10 && share >= 0.4 ? 'medium' : 'low';
}
const SENIOR = new Set<string>(['senior', 'staff', 'principal', 'lead', 'manager', 'director', 'vp']);
const NOT_THE_CAUSE = 'This happened together. It does not show that it was the reason.';

/** What to look at first, the best supported first. Nothing below MIN_SAY applications. Pure. */
export function recommend(rows: AppRow[], gaps: Gaps, docName: (id: string) => string | null = () => null): Rec[] {
  const out: Rec[] = [], F = funnelOf(rows), T = timingOf(rows);
  if (rows.length < MIN_SAY) return out;
  const lost = rows.filter(unsuccessful);

  // What employers told you comes first: it is the only part that is known.
  for (const [k, label] of REJECT_WHY) {
    const told = rows.filter((r) => r.why === k);
    if (told.length < 2) continue;
    const next = { region: 'Set where you live in ⚙ Preferences, and Opportunities can list only roles open to you. Check the location line before you apply.', permit: 'Look for “sponsorship” or “authorized to work” in a posting before you apply, and leave out the ones you cannot meet.',
      filled: 'Apply sooner after a role is posted: New jobs lists what came in since your last visit.', salary: 'Where a posting gives its pay, compare it with yours before applying.', experience: 'Compare the years a posting asks for with yours, and try a group of applications one level lower.' }[k];
    out.push({ id: `told-${k}`, basis: 'confirmed', pattern: `${s(told.length, 'employer')} told you: ${label.charAt(0).toLowerCase()}${label.slice(1)}.`, evidence: [`${told.length} of your ${F.rejected} rejections came with this reason, as you noted it.`, told.slice(0, 4).map((r) => r.company || r.title).filter(Boolean).join(', ')].filter(Boolean),
      n: told.length, confidence: 'high', why: k === 'experience' ? 'It is what they said, so it is the one reason here that is known.' : 'It is what they said. It says nothing about your skills or your résumé.', next });
  }

  // Skills the postings behind those applications keep asking for.
  const of = gaps.unsuccessfulRead, say = (g: Gap) => `${g.unsuccessful} of the ${of} postings read behind applications that went nowhere ask for ${g.label}${g.required < g.n ? ` (${g.required} of ${g.n} as a requirement, the rest as a plus)` : ''}.`;
  const often = of >= MIN_SAY ? gaps.list.filter((g) => recurring(g.unsuccessful, of)) : [];
  for (const g of often.filter((x) => x.state === 'unknown').slice(0, 3)) out.push({ id: `skill-${g.key}`, basis: 'possible', skill: g.label, pattern: `Your applications often ask for ${g.label}, and your résumés do not mention it.`, evidence: [say(g), `Asked for in ${g.n} of all ${gaps.read} postings read.`],
    n: of, confidence: confidenceOf(of, g.unsuccessful / of), why: `A résumé that does not show something a posting asks for can be passed over. ${NOT_THE_CAUSE}`, next: `Say whether you have used ${g.label}. If you have, Customize résumé can add it where it fits. If not, nothing is added: it is something to learn, or a kind of role to apply to less.` });
  for (const g of often.filter((x) => x.state === 'unshown').slice(0, 3)) out.push({ id: `unshown-${g.key}`, basis: 'pattern', skill: g.label, pattern: `You have ${g.label}, and your main résumés do not say so.`, evidence: [say(g), 'You confirmed it in your Career profile.'],
    n: of, confidence: confidenceOf(of, g.unsuccessful / of), why: `A reader only knows what the résumé says. ${NOT_THE_CAUSE}`, next: `Use Customize résumé on the next role that asks for ${g.label}, or add a line about it to your main résumé.` });
  for (const g of often.filter((x) => x.state === 'no').slice(0, 2)) out.push({ id: `gap-${g.key}`, basis: 'pattern', skill: g.label, pattern: `Many of these jobs ask for ${g.label}, which you said you have not done.`, evidence: [say(g)],
    n: of, confidence: confidenceOf(of, g.unsuccessful / of), why: `Where it is a requirement, the lack of it may count. ${NOT_THE_CAUSE}`, next: `Leave out roles that require ${g.label}, or learn it. It is never added to a résumé made here.` });

  // A very quick no.
  if (T.dated >= MIN_SAY && T.by.early / T.dated >= 0.5) out.push({ id: 'early', basis: 'possible', pattern: `Most of your rejections came within ${EARLY_DAYS} days of applying.`, evidence: [`${T.by.early} of the ${T.dated} rejections with both days known, and no interview.`, T.median !== null ? `The middle wait was ${T.median ? s(T.median, 'day') : 'less than a day'}.` : ''].filter(Boolean),
    n: T.dated, confidence: confidenceOf(T.dated, T.by.early / T.dated), why: 'A no this fast often follows a fixed rule: where you live, a work permit, an answer on the form, a minimum requirement. It can also be a quick reader. The timing does not say which, or whether a person read it.',
    next: 'For the next application of this kind, check the location line, the permit wording and the screening questions before anything else.' });

  // Where the postings say you must be, and permits.
  const lostRead = lost.filter((r) => r.read || r.location), limited = lostRead.filter((r) => r.limit), places = [...new Set(limited.flatMap((r) => r.limit ?? []))];
  if (lostRead.length >= MIN_SAY && limited.length >= 3 && limited.length / lostRead.length >= 0.3) out.push({ id: 'limit', basis: 'possible', pattern: 'Many of the jobs you applied to are open only to people in one place.', evidence: [`${limited.length} of ${lostRead.length} that went nowhere name a place you must be in: ${places.slice(0, 4).join(', ')}${places.length > 4 ? ' and more' : ''}.`],
    n: lostRead.length, confidence: confidenceOf(lostRead.length, limited.length / lostRead.length), why: 'If you are not there, such an application is often turned down whatever the résumé says. Whether you are is not known here.', next: 'If you are outside those places, set where you live in ⚙ Preferences and keep to roles open to you.' });
  const readLost = lost.filter((r) => r.read), permit = readLost.filter((r) => r.permit);
  if (readLost.length >= MIN_SAY && permit.length >= 3 && permit.length / readLost.length >= 0.3) out.push({ id: 'permit', basis: 'possible', pattern: 'Many of these postings mention a work permit, sponsorship or citizenship.', evidence: [`${permit.length} of the ${readLost.length} postings read behind applications that went nowhere.`],
    n: readLost.length, confidence: confidenceOf(readLost.length, permit.length / readLost.length), why: 'Where you do not meet such a rule, the application usually stops there. Whether you meet it is not known here.', next: 'Read that sentence in each posting before applying. If you meet it, say so at the top of your résumé.' });

  // The level you apply at.
  const lvl = groupsOf(rows, 'seniority'), senior = rows.filter((r) => r.seniority && SENIOR.has(r.seniority)), st = tally(senior);
  const weak = lvl.find((g) => g.beside === 'weaker');
  if (weak) out.push({ id: `level-${weak.key}`, basis: 'pattern', pattern: `${weak.label} roles have led to fewer interviews than your other applications.`, evidence: [`${s(weak.interviews, 'interview')} from ${weak.answered} answered, beside ${F.interviews - weak.interviews} from ${F.answered - weak.answered} for the rest.`],
    n: weak.answered, confidence: confidenceOf(weak.answered, 0.5), why: `It may be the level, or something else those roles share. ${NOT_THE_CAUSE}`, next: 'Try a group of applications one level away and compare: start an experiment below.' });
  else if (st.answered >= ENOUGH && !st.interviews && senior.length / rows.length >= 0.6) out.push({ id: 'level-senior', basis: 'possible', pattern: 'Most of your applications are for senior roles or above, and none of them has led to an interview so far.', evidence: [`${senior.length} of ${rows.length} applications; ${st.answered} answered, no interview.`],
    n: st.answered, confidence: confidenceOf(st.answered, senior.length / rows.length), why: 'Senior postings often ask for more years, or for leading people. Your own level is not known here, so this is only one thing that would fit.', next: 'Compare the years each posting asks for with yours. Try a group one level lower and compare: start an experiment below.' });

  // Interviews that do not become offers: the one stage that is known.
  if (F.interviews >= 3 && !F.offers && T.by.interview >= 3) out.push({ id: 'interviews', basis: 'pattern', pattern: 'Your applications get interviews, and none has become an offer yet.', evidence: [`${s(F.interviews, 'interview')}, ${T.by.interview} of them followed by a rejection, no offer.`],
    n: F.interviews, confidence: confidenceOf(F.interviews, T.by.interview / F.interviews), why: 'The résumé is doing its job: the no comes after you talk. That points at the interview, not the application.', next: 'Use ✦ Interview prep on the next one, and note what each interviewer asked.' });

  // Which résumé.
  for (const g of groupsOf(rows, 'resume', docName).filter((x) => x.key && x.beside)) out.push({ id: `resume-${g.key}`, basis: 'pattern', pattern: g.beside === 'better' ? `Applications sent with “${g.label}” led to more interviews than the rest.` : `Applications sent with “${g.label}” led to fewer interviews than the rest.`,
    evidence: [`${s(g.interviews, 'interview')} from ${g.answered} answered, beside ${F.interviews - g.interviews} from ${F.answered - g.answered} for the rest.`], n: g.answered, confidence: confidenceOf(g.answered, 0.5),
    why: `The jobs it went to may differ too. ${NOT_THE_CAUSE}`, next: g.beside === 'better' ? 'Use it for the next similar roles, and see whether it holds.' : 'See which of its lines did worse under Applications, What works.' });

  // No answer at all.
  const silent = rows.filter((r) => r.status === 'no_reply' || r.status === 'waiting');
  if (rows.length >= 10 && !F.interviews && silent.length / rows.length >= 0.7) out.push({ id: 'silence', basis: 'fact', pattern: 'Most of your applications have had no answer at all.', evidence: [`${silent.length} of ${rows.length}: ${F.waiting} waiting, ${F.noReply} marked no reply.`],
    n: rows.length, confidence: confidenceOf(rows.length, silent.length / rows.length), why: 'Silence says the least of all: a role may be filled, paused or flooded. It is not a judgement of you.', next: 'Follow up once after a week or two, and apply soon after a role is posted.' });

  // Spread thin.
  const kinds = groupsOf(rows, 'kind').filter((g) => g.key);
  if (rows.length >= 15 && !F.interviews && F.answered >= ENOUGH && kinds.length >= 4 && (kinds[0]?.n ?? 0) / rows.length < 0.5) out.push({ id: 'focus', basis: 'possible', pattern: `Your applications are spread over ${kinds.length} kinds of jobs.`, evidence: [kinds.slice(0, 5).map((g) => `${g.label} (${g.n})`).join(', '), `${F.answered} answered, no interview.`],
    n: rows.length, confidence: 'low', why: 'One résumé rarely fits several kinds of jobs equally well. Whether that is what happened is not known.', next: 'Pick the kind that fits you best, send the next group there with a résumé made for it, and compare: start an experiment below.' });

  const rank: Record<Basis, number> = { confirmed: 0, fact: 1, pattern: 2, possible: 3 }, conf: Record<Confidence, number> = { high: 0, medium: 1, low: 2 };
  return out.map((r, i) => ({ r, i })).sort((a, b) => rank[a.r.basis] - rank[b.r.basis] || conf[a.r.confidence] - conf[b.r.confidence] || a.i - b.i).map((x) => x.r);
}

// ---------- where it seems to stop ----------
export interface Break { stage: 'start' | 'before' | 'interview' | 'silence' | 'none' | 'unknown'; text: string; from: string }
/** Where your applications stop, as far as the records say. A stage is named only when they show it. Pure. */
export function breakOf(rows: AppRow[]): Break {
  const F = funnelOf(rows), T = timingOf(rows);
  if (rows.length < MIN_SAY) return { stage: 'unknown', text: 'Too few applications to say where they stop.', from: `${s(rows.length, 'application')} so far; this needs ${MIN_SAY}.` };
  if (F.answered < MIN_SAY) return { stage: 'unknown', text: 'Not known yet: too few of your applications have an answer.', from: `${F.answered} answered, ${F.waiting} waiting. Note what comes back and this fills in.` };
  if (F.offers) return { stage: 'none', text: 'Your applications reach interviews and offers.', from: `${s(F.interviews, 'interview')} and ${s(F.offers, 'offer')} from ${F.answered} answered.` };
  if (F.interviews >= 3 && T.by.interview >= 3) return { stage: 'interview', text: 'After the interview: you are invited, and the no comes after you talk.', from: `${s(F.interviews, 'interview')}, ${T.by.interview} followed by a rejection, no offer yet.` };
  if (F.interviews) return { stage: 'none', text: 'Some applications reach an interview. Too few to say where the others stop.', from: `${s(F.interviews, 'interview')} from ${F.answered} answered.` };
  if (T.dated >= MIN_SAY && T.by.early / T.dated >= 0.5) return { stage: 'start', text: `Right at the start: most rejections come within ${EARLY_DAYS} days, before any interview.`, from: `${T.by.early} of ${T.dated} dated rejections. Whether a person or a rule decided is not known.` };
  if (F.noReply + F.waiting > F.rejected && F.noReply >= MIN_SAY) return { stage: 'silence', text: 'Before any answer: most of your applications are met with silence.', from: `${F.noReply} marked no reply and ${F.waiting} waiting, beside ${F.rejected} rejections.` };
  return { stage: 'before', text: 'Before the first interview. Which step that is, the records do not say.', from: `${F.rejected} rejections and ${F.noReply} without a reply from ${F.answered} answered, no interview.${T.total && !T.dated ? ' Add the day each no came and the timing shows too.' : ''}` };
}

// ---------- what is missing ----------
/** What would make this page say more, each with how much is missing. Pure. */
export function missingOf(rows: AppRow[]): string[] {
  const out: string[] = [], n = rows.length, of = (k: number) => `${k} of ${n}`;
  if (!n) return out;
  const unread = rows.filter((r) => !r.read).length, undated = rows.filter((r) => !r.appliedOn).length, noDay = rows.filter((r) => r.reached.rejected && !r.reached.interview && r.daysToNo === null).length, unlinked = rows.filter((r) => !r.resume).length;
  if (unread) out.push(`${of(unread)} applications have no posting text, so what they asked for is not counted. Paste it with Edit on an application you added, or with ✎ Work on it.`);
  if (undated) out.push(`${of(undated)} have no day applied, so they are left out of the timing and of experiments.`);
  if (noDay) out.push(`${s(noDay, 'rejection')} without the day it came: left out of the timing.`);
  if (unlinked) out.push(`${of(unlinked)} do not say which résumé you sent, so résumés cannot be compared for them.`);
  return out;
}

// ---------- experiments ----------
export interface Side { sent: number; answered: number; interviews: number; rejected: number; waiting: number }
export interface Comparison { before: Side; after: Side; verdict: 'better' | 'worse' | 'same' | 'early'; text: string; /** Undated applications, which cannot be placed on either side. */ left: number }
const sideOf = (rows: AppRow[]): Side => ({ sent: rows.length, answered: rows.filter(answered).length, interviews: rows.filter(won).length, rejected: rows.filter((r) => r.reached.rejected).length, waiting: rows.filter((r) => r.status === 'waiting').length });
/**
 * Your applications before a change, beside the ones since. Nothing is said about which did better until both
 * sides have ENOUGH answers, and then only for a clear difference: the same rule as everywhere else. Pure.
 */
export function compare(rows: AppRow[], x: Pick<Experiment, 'start' | 'end' | 'kind'>, today: Day = localDay()): Comparison {
  const mine = rows.filter((r) => !x.kind || r.kind === x.kind), dated = mine.filter((r): r is AppRow & { appliedOn: Day } => !!r.appliedOn), end = x.end ?? today;
  const before = sideOf(dated.filter((r) => r.appliedOn < x.start)), after = sideOf(dated.filter((r) => r.appliedOn >= x.start && r.appliedOn <= end));
  const need = (side: Side) => Math.max(0, ENOUGH - side.answered), left = mine.length - dated.length;
  if (need(before) || need(after)) {
    const what = [need(after) ? `${need(after)} more answered since the change` : '', need(before) ? `${need(before)} more answered from before it` : ''].filter(Boolean).join(' and ');
    return { before, after, left, verdict: 'early', text: `Too early to compare: it needs ${what}. Each side needs ${ENOUGH} answers before anything is said.` };
  }
  const a = { used: after.sent, answered: after.answered, interviews: after.interviews }, b = { used: before.sent, answered: before.answered, interviews: before.interviews };
  const up = beside(a, b), down = beside(b, a);
  const small = Math.min(after.answered, before.answered) < 30 ? ' The numbers are small: a sign, not proof.' : '';
  if (up === 'better' || down === 'weaker') return { before, after, left, verdict: 'better', text: `More interviews since the change.${small} Other things may have changed too.` };
  if (down === 'better' || up === 'weaker') return { before, after, left, verdict: 'worse', text: `Fewer interviews since the change.${small} Other things may have changed too.` };
  return { before, after, left, verdict: 'same', text: 'No clear difference so far.' };
}

// ---------- everything the page shows ----------
export interface Insights { rows: AppRow[]; enough: boolean; funnel: Funnel; timing: Timing; stops: Break; gaps: Gaps; recs: Rec[]; missing: string[]; reasons: [RejectWhy, string, number][]; feedback: AppRow[] }
export function insights(input: InsightInput): Insights {
  const rows = rowsOf(input), gaps = gapsOf(rows, input.docs, input.career), docName = (id: string) => input.docs.find((d) => d.id === id)?.name ?? null;
  return {
    rows, enough: rows.length >= MIN_SAY, funnel: funnelOf(rows), timing: timingOf(rows), stops: breakOf(rows), gaps, recs: recommend(rows, gaps, docName), missing: missingOf(rows),
    reasons: REJECT_WHY.map(([k, label]): [RejectWhy, string, number] => [k, label, rows.filter((r) => r.why === k).length]).filter(([, , n]) => n),
    feedback: rows.filter((r) => r.feedback),
  };
}

// ---------- what an AI is given, when you ask it ----------
/** A statement of this page, numbered, for the AI you chose. kind: 'fact' or 'pattern', never more than the page says. */
export interface Statement { n: number; kind: 'fact' | 'pattern'; part: string; text: string; from: string }
/**
 * The page as numbered statements: counts and patterns only. No employer's name, no posting, nothing you typed:
 * the AI reads what was worked out here, and guesses from that. Pure.
 */
export function statementsOf(I: Insights): Statement[] {
  const out: Omit<Statement, 'n'>[] = [], F = I.funnel, T = I.timing, G = I.gaps;
  if (!I.enough) return [];
  out.push({ kind: 'fact', part: 'funnel', text: `${F.total} applications: ${F.waiting} waiting, ${F.noReply} with no reply, ${F.rejected} turned down, ${F.interviews} with an interview, ${F.offers} with an offer, ${F.withdrawn} withdrawn.`, from: `${F.answered} have an answer that can be about the person; ${F.outside} were turned down for their region, a permit, pay or a closed role.` });
  out.push({ kind: I.stops.stage === 'unknown' ? 'fact' : 'pattern', part: 'where it stops', text: I.stops.text, from: I.stops.from });
  if (T.total) out.push({ kind: 'fact', part: 'rejection timing', text: `Of ${T.total} rejections: ${(Object.keys(TIMING) as TimingKey[]).map((k) => `${T.by[k]} ${TIMING[k].toLowerCase()}`).join(', ')}.`, from: T.median === null ? 'Too few dated ones for a middle wait.' : `The middle wait was ${T.median} days.` });
  for (const [, label, n] of I.reasons) out.push({ kind: 'fact', part: 'reasons employers gave', text: `${label}: ${n}.`, from: 'As the person noted it. The only reasons that are known.' });
  for (const r of I.recs.filter((x) => !x.id.startsWith('told-'))) out.push({ kind: r.basis === 'fact' ? 'fact' : 'pattern', part: 'recommendation', text: r.pattern, from: `${r.evidence.join(' ')} Confidence: ${r.confidence}.` });
  for (const g of G.list.filter((x) => x.n >= 2).slice(0, 12)) out.push({ kind: 'fact', part: 'what the postings ask for', text: `${g.label}: asked for in ${g.n} of ${G.read} postings read, ${g.unsuccessful} of the ${G.unsuccessfulRead} behind applications that went nowhere; required in ${g.required}.`, from: { shown: 'Their résumés show it.', unshown: 'They said they have it; their main résumés do not say so.', no: 'They said they have not done it.', unknown: 'Not in their résumés; they have not said whether they have it.' }[g.state] });
  for (const cut of ['kind', 'seniority', 'workplace'] as const) for (const g of groupsOf(I.rows, cut).filter((x) => x.key && x.n >= 3).slice(0, 6)) out.push({ kind: g.beside ? 'pattern' : 'fact', part: `by ${cut}`, text: `${g.label}: ${g.n} sent, ${g.answered} answered, ${g.interviews} with an interview, ${g.rejected} turned down.`, from: g.beside ? `${g.beside === 'better' ? 'More' : 'Fewer'} interviews than the rest, with ${ENOUGH} answers on both sides.` : 'No clear difference from the rest, or too few answers to say.' });
  for (const m of I.missing) out.push({ kind: 'fact', part: 'what is missing', text: m, from: 'Nothing is guessed for these.' });
  return out.map((x, i) => ({ n: i + 1, ...x }));
}
