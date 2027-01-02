// What goes into each field of an application form (#415), and where it came from. Fixed rules, no AI,
// nothing sent anywhere. Every value is one of:
//
//   verified   you typed it: in your application details, as a saved answer to this very question, or
//              for this application; or it is a file you added yourself
//   found      read from your own résumé or profile (details.ts), until you save your own. Shown as such, to check
//   generated  a résumé or letter written here by an AI service from your own files, which you read before sending
//   inferred   a suggestion worked out from what you said, shown for you to confirm. Never used until you do
//   missing    nothing is known, so you are asked
//   yours      left for you on the employer's page: consent, and voluntary questions about who you are
//
// Nothing is guessed. A question about your right to work is answered only by you: the most that
// happens here is a suggestion, and only where the country you named is the one the role names.

import { countryLabel, countryNames } from '../seeker.ts';
import { LINK_NAME, countriesOf, isLink, qKey } from './details.ts';
import type { ApplyForm, Doc, FormField, Job } from '../types.ts';
import type { Details, Prepared, SavedAnswer } from './types.ts';

export type From = 'verified' | 'found' | 'generated' | 'inferred' | 'missing' | 'yours';
export type Kind = 'first' | 'last' | 'full' | 'preferred' | 'email' | 'phone' | 'location' | 'country' | 'linkedin' | 'github' | 'website' | 'company'
  | 'salary' | 'notice' | 'relocate' | 'sponsorship' | 'workauth' | 'resume' | 'cover' | 'file' | 'consent' | 'voluntary' | 'question';
/** One field with what goes into it. For a file, `value` is its name and `doc` its id in Résumés & letters. */
export interface Filled { field: FormField; kind: Kind; value: string | string[] | null; doc?: string; from: From; why: string; /** You emptied the box for this application: what would be in it otherwise. */ held?: string | string[] }
export interface FillContext {
  details: Partial<Details>;
  /** Which of them were read from your résumé or profile, and where. */
  found?: Partial<Record<keyof Details, string>>;
  answers: Record<string, SavedAnswer>;
  /** What you answered or confirmed for this application. */
  given: Prepared['answers'];
  resume: Pick<Doc, 'id' | 'name' | 'resume'> | null;
  cover: Pick<Doc, 'id' | 'name' | 'letter'> | null;
  job: Pick<Job, 'location'>;
}

export const FROM_LABEL: Record<From, [label: string, tip: string]> = {
  verified: ['Yours', 'You typed it yourself, or it is a file you added'],
  found: ['Found', 'Read from your own résumé or profile. Check it, or save your own in Your details.'],
  generated: ['Written here', 'Written here by an AI service from your own files. Read it before you send it.'],
  inferred: ['Suggested', 'Worked out from what you said. It is not used until you confirm it.'],
  missing: ['Needs you', 'Nothing is known for this, and nothing is guessed'],
  yours: ['On their page', 'Left for you to answer on the employer’s page'],
};

const BY_NAME: [RegExp, Kind][] = [
  [/^first_?name$/i, 'first'], [/^last_?name$/i, 'last'], [/^(name|full_?name)$/i, 'full'], [/^preferred_?(first_?)?name$/i, 'preferred'],
  [/^email$/i, 'email'], [/^phone$/i, 'phone'], [/^location$/i, 'location'], [/^org$/i, 'company'],
  [/^urls\[linkedin\]$/i, 'linkedin'], [/^urls\[github\]$/i, 'github'], [/^urls\[(portfolio|other|website)\]$/i, 'website'],
];
// The narrow ones first: "Will you require sponsorship in your current location?" is about sponsorship, not about a location.
const SPONSOR = /sponsor|work permit|immigration permission|\bvisa\b/i, AUTH = /(authori[sz]ed|eligible|entitled|permitted|legally able|legal right|the right) to work|work authori[sz]ation/i;
/** "Do you require work authorization?" asks what "Do you need sponsorship?" asks, not whether you have it (#482). */
const NEEDS_AUTH = /\b(require|need)s?\b[^.?]{0,40}\b(work authori[sz]ation|authori[sz]ation to work)/i;
const BY_LABEL: [RegExp, Kind][] = [
  [SPONSOR, 'sponsorship'], [NEEDS_AUTH, 'sponsorship'], [AUTH, 'workauth'],
  [/relocat/i, 'relocate'],
  [/^(legal )?first name|^given name/i, 'first'], [/^(legal )?last name|^family name|^surname/i, 'last'],
  [/preferred (first )?name|name (you|you'd|you would) (prefer|like)|what should we call you/i, 'preferred'],
  [/^(full |legal |your )?name$/i, 'full'],
  [/^e-?mail( address)?$/i, 'email'], [/^(phone|mobile)( number)?$/i, 'phone'],
  [/^current (company|employer)/i, 'company'],
  [/country (of|where) .*(resid|live|based)|country (do )?you (currently )?(live|reside)|^(current )?country$|country of residence/i, 'country'],
  [/^(current )?(location|city)\b|where are you (currently )?(based|located)/i, 'location'],
];
// Links, pay and notice only where the whole label names that field (#451): "How did you hear about us? (LinkedIn, a friend)"
// and "Describe your experience with GitHub Actions" are questions, and a link there is no answer. Every word of the label must be one of these.
const words = (s: string) => new Set(s.split(' '));
const ASKS = 'your my the a to of for in please provide enter share add include paste give us optional required';
const LINK = words(`${ASKS} or link links url urls address profile profiles page account public personal professional online other web site blog linkedin github gitlab portfolio website websites`);
const PAY = words(`${ASKS} salary compensation pay remuneration expected desired target expectation expectations requirement requirements range annual yearly base gross total per year currency usd eur gbp`);
const NOTICE = /^(?:(?:your |current )?notice period(?: (?:required|length))?|when (?:can|could) you start(?: work(?:ing)?)?(?: with us| (?:in )?(?:this|the) (?:role|job|position))?|(?:your )?(?:(?:earliest|desired|preferred|possible|available|expected|anticipated|potential) )*start date|(?:your )?earliest (?:possible |available )?(?:date )?(?:you (?:can|could) )?start)$/;
function fieldOf(label: string): Kind | null {
  // What is in brackets explains or lists examples; it does not name the field.
  const plain = label.toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/linked[ -]in\b/g, 'linkedin').replace(/git hub\b/g, 'github').replace(/[^\p{L}\p{N}]+/gu, ' ').trim(), all = plain.split(' ');
  const only = (set: Set<string>) => all.every((w) => set.has(w));
  if (only(LINK)) for (const k of ['linkedin', 'github'] as const) if (all.includes(k)) return k;
  if (only(LINK) && /\b(portfolio|websites?)\b/.test(plain)) return 'website';
  if (only(PAY) && (/\bsalary\b/.test(plain) || (/\b(compensation|pay|remuneration)\b/.test(plain) && /\b(expect|desired|target|requirement)/.test(plain)))) return 'salary';
  return NOTICE.test(plain) ? 'notice' : null;
}
/** Kinds that only a box of one line can be. */
const TEXT_ONLY = new Set<Kind>(['first', 'last', 'full', 'preferred', 'email', 'phone', 'linkedin', 'github', 'website', 'company', 'salary', 'notice']);
const CONSENT = /consent|privacy (policy|notice|statement)|\bi (agree|acknowledge|certify|confirm|understand)\b|terms (of|and)/i;

/** What a field is about, from its name in the form and its label. Anything not recognised is a question for you. Pure. */
export function kindOf(f: FormField): Kind {
  if (f.group === 'voluntary') return 'voluntary';
  const label = f.label.replace(/[’‘]/g, "'").trim(), typed = f.type === 'text' || f.type === 'textarea';
  if (f.type === 'file') return /cover|motivation/i.test(`${f.name} ${label}`) ? 'cover' : /resume|résumé|curriculum|\bcv\b/i.test(`${f.name} ${label}`) ? 'resume' : 'file';
  if (f.name === 'data_compliance' || (!typed && (f.options?.length ?? 0) <= 2 && CONSENT.test(label))) return 'consent';
  const k = BY_NAME.find(([re]) => re.test(f.name))?.[1] ?? BY_LABEL.find(([re]) => re.test(label))?.[1] ?? fieldOf(label) ?? 'question';
  if (TEXT_ONLY.has(k) && f.type !== 'text') return 'question';
  return k;
}

const yesNo = ({ options }: FormField) => options?.length === 2 && ['no', 'yes'].every((x) => options.some((o) => qKey(o) === x));
const option = (f: FormField, want: string) => f.options?.find((o) => qKey(o) === qKey(want)) ?? null;
/** The choice of a country select that is the country you named, under any of its usual names. */
function countryOption(f: FormField, country: string): string | null {
  const [c] = countriesOf(country);
  if (!c) return null;
  const names = [country, c, `the ${c}`, ...countryNames(c), ...(c === 'united states' ? ['united states of america'] : [])];
  for (const n of names) { const o = option(f, n); if (o) return o; }
  return null;
}
/** A value as this field can take it: text as it is, a choice only if it is one of the form's own. */
function fit(f: FormField, v: string | string[] | null | undefined): string | string[] | null {
  if (v === null || v === undefined) return null;
  if (f.type === 'multiselect') { const list = (Array.isArray(v) ? v : [v]).map((x) => option(f, x)); return list.length && list.every((x): x is string => x !== null) ? list : null; }
  const s = Array.isArray(v) ? v.join(', ') : String(v);
  if (!s.trim()) return null;
  return f.type === 'select' ? option(f, s) : s;
}

/** What your details say for a field of this kind, or null. */
function fromDetails(f: FormField, kind: Kind, d: Partial<Details>): string | null {
  const text = (v: string | undefined) => (v && f.type !== 'select' && f.type !== 'multiselect' ? v : null);
  switch (kind) {
    case 'first': return text(d.firstName);
    case 'last': return text(d.lastName);
    case 'full': return d.firstName && d.lastName ? text(`${d.firstName} ${d.lastName}`) : null;
    case 'preferred': return text(d.preferredName);
    case 'email': return text(d.email);
    case 'phone': return text(d.phone);
    // One that is no such link was saved there by mistake, and is not an answer (#451).
    case 'linkedin': case 'github': case 'website': return isLink(kind, d[kind]) ? text(d[kind]) : null;
    case 'company': return text(d.company);
    case 'salary': return text(d.salary);
    case 'notice': return text(d.notice);
    case 'location': return f.type === 'select' ? (d.city ? option(f, d.city) : null) : text([d.city, d.country].filter(Boolean).join(', ') || undefined);
    case 'country': return !d.country ? null : f.type === 'select' ? countryOption(f, d.country) : text(d.country);
    case 'relocate': return d.relocate && yesNo(f) ? option(f, d.relocate) : null;
    default: return null;
  }
}

/** The details behind a field of each kind. */
const USES: Partial<Record<Kind, (keyof Details)[]>> = { first: ['firstName'], last: ['lastName'], full: ['firstName', 'lastName'], preferred: ['preferredName'], email: ['email'], phone: ['phone'], linkedin: ['linkedin'], github: ['github'], website: ['website'], company: ['company'], salary: ['salary'], notice: ['notice'], location: ['city', 'country'], country: ['country'], relocate: ['relocate'] };
/** The one detail that an answer typed into a form is, whoever the employer. Pay and dates can differ from role to role, so they are not among them. */
export const DETAIL_OF: Partial<Record<Kind, Exclude<keyof Details, 'relocate'>>> = { first: 'firstName', last: 'lastName', preferred: 'preferredName', email: 'email', phone: 'phone', linkedin: 'linkedin', github: 'github', website: 'website', company: 'company' };
/** What an answer typed into a form says for your details that are still empty (#429, #430). Pure. */
export function learned(kind: Kind, value: string | string[], have: Partial<Details>): Partial<Details> {
  const v = Array.isArray(value) ? '' : value.replace(/\s+/g, ' ').trim(), key = DETAIL_OF[kind];
  if (!v || ((key === 'linkedin' || key === 'github' || key === 'website') && !isLink(key, v))) return {};
  if (key) return have[key] ? {} : { [key]: v };
  const [first, ...rest] = v.split(' ');
  return kind === 'full' && rest.length && !have.firstName && !have.lastName ? { firstName: first, lastName: rest.join(' ') } : {};
}

const NOT = /\b(without|not|no|never|cannot|unless|except)\b|n['’]t\b/i;
const NEEDS = /\b(require|requires|requiring|need|needs|needing|request|requesting)\b[^.?]*\b(sponsor\w*|visas?|permit|immigration|authori[sz]ation)\b|\b(sponsor\w*|visas?|permit)\b[^.?]*\b(required|needed|necessary)\b/i;
const HAVE = /(authori[sz]ed|eligible|entitled|permitted|legally able) to work|\b(have|hold|possess)\b[^.?]*\b(right to work|work authori[sz]ation)/i, PARTLY = /expir|temporar|restrict|limited|pending|renew|transfer/i;
/**
 * The plain answer to a question about your right to work, for someone who needs no sponsorship there; null where its
 * wording is not one of the plain ones. "Can you work here without sponsorship?" has the word and wants the other answer (#482).
 */
function plainAnswer(label: string, kind: Kind): 'yes' | 'no' | null {
  const q = label.replace(/\byes\s*(?:\/|or)\s*no\b/gi, ' ');
  if (NOT.test(q) || (SPONSOR.test(q) && AUTH.test(q.replace(NEEDS_AUTH, ' ')))) return null; // the second: a question that asks both at once cannot be answered with one word
  if (kind === 'sponsorship') return NEEDS.test(q) ? 'no' : null;
  return HAVE.test(q) && !PARTLY.test(q) ? 'yes' : null;
}

const SHORT = /(?<![A-Za-z])(US|USA|U\.S\.|UK|UAE)(?![A-Za-z])/g;
/** Whether a text names this country: by its full name, or in capitals by its short one ("Remote, US"). */
function names(text: string, country: string): boolean {
  const low = text.toLowerCase();
  if (new RegExp(`(?<!\\p{L})${country.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\p{L})`, 'u').test(low)) return true;
  const short = new Set(countryNames(country).map((n) => n.toUpperCase()));
  return [...text.matchAll(SHORT)].some((m) => short.has(m[0]));
}
/**
 * A suggestion for a yes-or-no question about your right to work, or null. Only where a country you
 * said you may work in is the one the question or the role names. Never the other way round: that
 * a country is not on your list is no reason to answer for you.
 */
function suggestWork(f: FormField, kind: Kind, ctx: FillContext): { value: string; why: string } | null {
  if (!WORK.has(kind) || f.type !== 'select' || !yesNo(f)) return null;
  const plain = plainAnswer(f.label, kind);
  if (!plain) return null;
  const where = `${f.label} ${f.help ?? ''}`, place = String(ctx.job.location ?? '');
  const c = countriesOf(ctx.details.workIn).find((x) => names(where, x) || names(place, x));
  if (!c) return null;
  const value = option(f, plain);
  return value ? { value, why: `${ctx.found?.workIn ? `${ctx.found.workIn}: you should not need a visa or sponsorship in ${countryLabel(c)}` : `You said you may work in ${countryLabel(c)} without a visa or sponsorship`}, and this role names it. Confirm it, or change it.` } : null;
}

/** The kinds that are about your right to work. */
export const WORK = new Set<Kind>(['sponsorship', 'workauth']);
const MISSING: Partial<Record<Kind, string>> = { question: 'Needs your answer', sponsorship: 'About your right to work: only you can answer it', workauth: 'About your right to work: only you can answer it' };

/** One field with what goes into it. Pure. */
export function fillOne(f: FormField, ctx: FillContext): Filled {
  const answer = Object.hasOwn(ctx.given, f.name) ? ctx.given[f.name]?.value ?? null : null;
  // Emptied by you: nothing you have elsewhere is put back in, here or by the extension (#467).
  if (answer !== null && !answer.length) {
    const { [f.name]: _, ...given } = ctx.given, x = fillOne(f, { ...ctx, given });
    return x.value === null || x.from === 'yours' || f.type === 'file' ? x : { field: f, kind: x.kind, value: null, from: 'missing', why: 'You left it empty for this application', held: x.value };
  }
  const kind = kindOf(f), make = (value: Filled['value'], from: From, why: string, doc?: string): Filled => ({ field: f, kind, value, from, why, ...(doc ? { doc } : {}) });
  if (kind === 'voluntary') return make(null, 'yours', 'Voluntary. Answer it on the employer’s page, or leave it. Borderless does not keep it.');
  if (kind === 'consent') return make(null, 'yours', 'Yours to give on the employer’s page.');
  if (kind === 'file') return make(null, 'yours', 'Another file, which you attach on the employer’s page.');
  if (kind === 'resume') return ctx.resume ? make(ctx.resume.name, ctx.resume.resume ? 'generated' : 'verified', ctx.resume.resume ? 'A résumé made here from your own résumés' : 'A résumé you added', ctx.resume.id) : make(null, 'missing', 'No résumé chosen yet');
  if (kind === 'cover') return ctx.cover ? make(ctx.cover.name, ctx.cover.letter ? 'generated' : 'verified', ctx.cover.letter ? 'A letter written here for this role' : 'A letter you added', ctx.cover.id) : make(null, 'missing', 'No cover letter for this role yet');
  const given = fit(f, answer);
  if (given !== null) return make(given, 'verified', DETAIL_OF[kind] && ctx.details[DETAIL_OF[kind]] === given && !ctx.found?.[DETAIL_OF[kind]] ? 'Your answer, kept in your details too' : 'Your answer for this application');
  const mine = fit(f, fromDetails(f, kind, ctx.details));
  if (mine !== null) {
    const read = (USES[kind] ?? []).map((k) => ctx.found?.[k]).find(Boolean);
    return read ? make(mine, 'found', `${read}. Check it.`) : make(mine, 'verified', 'From your application details');
  }
  const k = qKey(f.label), before = Object.hasOwn(ctx.answers, k) ? ctx.answers[k] : null, saved = before ? fit(f, before.a) : null;
  // The same words about your right to work can mean another country at another employer: your earlier answer is a suggestion there.
  if (saved !== null) return WORK.has(kind) ? make(saved, 'inferred', 'You answered this question so before. Confirm it for this role, or change it.') : make(saved, 'verified', 'Your saved answer to this question');
  const guess = suggestWork(f, kind, ctx);
  if (guess) return make(guess.value, 'inferred', guess.why);
  if ((kind === 'linkedin' || kind === 'github' || kind === 'website') && ctx.details[kind]) return make(null, 'missing', `Your details say “${ctx.details[kind].length > 60 ? `${ctx.details[kind].slice(0, 57).trim()}…` : ctx.details[kind]}” here, which is not ${LINK_NAME[kind]}, so it is not used. Correct it in your details`);
  const had = kind !== 'question' && !WORK.has(kind);
  return make(null, 'missing', MISSING[kind] ?? (had && (f.type === 'select' || f.type === 'multiselect') ? 'Your details do not match one of its choices: pick one' : 'Not in your application details yet'));
}
/** Every field of a form with what goes into it. Pure. */
export const fill = (form: ApplyForm, ctx: FillContext): Filled[] => form.fields.map((f) => fillOne(f, ctx));

/** Whether a field still stands between you and sending: required, and either empty or only a suggestion. */
export const blocks = (x: Filled) => x.field.required && (x.from === 'missing' || x.from === 'inferred');
/** What you would put in: the fields that have a value you stand behind. */
export const toSend = (filled: Filled[]) => filled.filter((x) => x.value !== null && (x.from === 'verified' || x.from === 'found' || x.from === 'generated'));

/** A short mark of an application's content, to notice that it changed after you approved it. Nothing secret rests on it. Pure. */
export function markOf(url: string | null, filled: Filled[], resume: string | null, cover: string | null): string {
  const text = JSON.stringify([url, resume, cover, toSend(filled).map((x) => [x.field.name, x.doc ?? x.value])]);
  let a = 0x811c9dc5, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b ^ c, 1597334677); }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}
