// Your application details (#415): what nearly every form asks again, typed by you once and kept in
// this browser only. Also the answers you approved for questions, to use where a form asks the same
// one in the same words. Nothing here is guessed: what your own résumé or profile says plainly (#430) is
// used with a mark that says where it was read, until you save your own. Your work history, education and skills
// are not copied here; they stay in your résumés and on the Career page. Pure: store.ts keeps it.

import { citizenOf, countryLabel } from '../seeker.ts';
import type { Doc, SomeProfile } from '../types.ts';
import type { Details, QuickApplyData, SavedAnswer } from './types.ts';

export interface DetailField { key: keyof Details; label: string; hint?: string; type?: 'email' | 'tel' | 'url'; auto?: string; choices?: [value: string, label: string][] }
/** The boxes of the details form, in order. */
export const DETAIL_FIELDS: DetailField[] = [
  { key: 'firstName', label: 'First name', auto: 'given-name' },
  { key: 'lastName', label: 'Last name', auto: 'family-name' },
  { key: 'preferredName', label: 'Name you go by', hint: 'Only if a form asks for it.', auto: 'nickname' },
  { key: 'email', label: 'Email', type: 'email', auto: 'email' },
  { key: 'phone', label: 'Phone', hint: 'With the country code, like +63 917 555 0100.', type: 'tel', auto: 'tel' },
  { key: 'city', label: 'City', auto: 'address-level2' },
  { key: 'country', label: 'Country you live in', auto: 'country-name' },
  { key: 'linkedin', label: 'LinkedIn', type: 'url', auto: 'off' },
  { key: 'github', label: 'GitHub', type: 'url', auto: 'off' },
  { key: 'website', label: 'Website or portfolio', type: 'url', auto: 'url' },
  { key: 'company', label: 'Current employer', hint: 'Leave it empty if you have none.', auto: 'organization' },
  { key: 'workIn', label: 'Countries where you may work without a visa or sponsorship', hint: 'Separated by commas. Used only to suggest an answer, which you confirm each time.', auto: 'off' },
  { key: 'relocate', label: 'Would you move for a job?', choices: [['', 'Not said'], ['yes', 'Yes'], ['no', 'No']] },
  { key: 'salary', label: 'Salary you expect', hint: 'As you would write it, like USD 90,000 a year.', auto: 'off' },
  { key: 'notice', label: 'Notice period, or when you can start', auto: 'off' },
];
/** Without these no form can be sent. */
export const NEEDED: (keyof Details)[] = ['firstName', 'lastName', 'email'];
const MAX = 300;
/** The newest this many roles taken out of Quick apply are remembered. */
const MAX_OUT = 1000;
const text = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX);
const isObj = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** What was typed, tidied; empty boxes are left out. Pure. */
export function cleanDetails(x: unknown): Partial<Details> {
  const out: Partial<Details> = {}, d = isObj(x) ? x : {};
  for (const f of DETAIL_FIELDS) {
    const v = text(d[f.key]);
    if (f.key === 'relocate') { if (v === 'yes' || v === 'no') out.relocate = v; } else if (v) out[f.key] = v;
  }
  return out;
}
const LINK_IS: Record<'linkedin' | 'github' | 'website', RegExp> = {
  linkedin: /^(?:https?:\/\/)?(?:[\w-]+\.)*(?:linkedin\.com|lnkd\.in)\/\S+$/i, github: /^(?:https?:\/\/)?(?:(?:[\w-]+\.)*github\.com\/\S+|[\w-]+\.github\.io(?:\/\S*)?)$/i,
  website: /^(?:https?:\/\/)?(?:[\p{L}\p{N}_-]+\.)+[\p{L}][\p{L}\p{N}-]+(?::\d+)?(?:[/?#]\S*)?$/iu,
};
export const LINK_NAME = { linkedin: 'a LinkedIn address', github: 'a GitHub address', website: 'a web address' };
/** Whether a detail is a link of its kind, or a few of them (#451). Pure. */
export const isLink = (key: keyof typeof LINK_NAME, v: string | undefined): v is string => { const all = (v ?? '').split(/[\s,;|]+/).filter(Boolean); return all.length > 0 && all.every((x) => LINK_IS[key].test(x)); };
/**
 * The links among your details that are not one. In 1.18.0 and earlier an answer to "How did you hear about us? (LinkedIn, a friend)" could
 * be saved as your LinkedIn. It is kept, shown and never used, until you correct it. Pure.
 */
export const wrongLinks = (d: Partial<Details>): (keyof typeof LINK_NAME)[] => (['linkedin', 'github', 'website'] as const).filter((k) => d[k] && !isLink(k, d[k]));
/** The needed details that are still empty, by their labels. Pure. */
export const detailsMissing = (d: Partial<Details>): string[] => DETAIL_FIELDS.filter((f) => NEEDED.includes(f.key) && !d[f.key]).map((f) => f.label);
/** How many boxes are filled, of how many. Pure. */
export const detailsCount = (d: Partial<Details>): [filled: number, of: number] => [DETAIL_FIELDS.filter((f) => d[f.key]).length, DETAIL_FIELDS.length];

/** One question in any wording of case, spacing and punctuation: what a saved answer is kept under. Pure. */
export const qKey = (label: unknown) => String(label ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, MAX);
const cleanAnswer = (a: unknown): string | string[] | null => (Array.isArray(a) ? a.map(text).filter(Boolean).slice(0, 50) : String(a ?? '').trim().slice(0, 4000) || null);
/** The saved answers, with anything damaged left out. Pure. */
export function cleanAnswers(x: unknown): Record<string, SavedAnswer> {
  const out: Record<string, SavedAnswer> = {};
  for (const [k, v] of Object.entries(isObj(x) ? x : {})) {
    const a = isObj(v) ? cleanAnswer(v.a) : null;
    if (isObj(v) && typeof v.q === 'string' && a !== null && (!Array.isArray(a) || a.length) && qKey(v.q) === k) out[k] = { q: v.q.slice(0, 600), a, at: String(v.at ?? '') };
  }
  return out;
}
/** Everything Quick apply saved, with anything damaged left out. Pure. */
export function cleanData(x: unknown): QuickApplyData {
  const d = isObj(x) ? x : {}, prepared: QuickApplyData['prepared'] = {};
  for (const [k, p] of Object.entries(isObj(d.prepared) ? d.prepared : {})) {
    if (!isObj(p) || p.key !== k || !isObj(p.job)) continue;
    prepared[k] = { ...p, answers: isObj(p.answers) ? p.answers : {}, log: Array.isArray(p.log) ? p.log.filter((e: unknown) => isObj(e) && typeof e.what === 'string') : [], form: isObj(p.form) && Array.isArray(p.form.fields) ? p.form : null } as QuickApplyData['prepared'][string];
  }
  const out = Object.fromEntries(Object.entries(isObj(d.out) ? d.out : {}).filter((e): e is [string, string] => typeof e[1] === 'string' && !Object.hasOwn(prepared, e[0])).sort((a, b) => b[1].localeCompare(a[1])).slice(0, MAX_OUT));
  const quiet = (['fill', 'hand'] as const).filter((k) => Array.isArray(d.quiet) && d.quiet.includes(k));
  return { details: cleanDetails(d.details), answers: cleanAnswers(d.answers), prepared, out, ...(quiet.length ? { quiet } : {}) };
}

/** The countries of "US, Philippines", lower case and by their usual names. Pure. */
export const countriesOf = (list: string | undefined) => citizenOf({ citizenship: list ?? '' });

export interface Suggested { values: Partial<Details>; from: Partial<Record<keyof Details, string>> }
const CONTACT = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+|linkedin\.com\/in\/|(?:\+|\(?\d)[\d\s().-]{6,18}\d/i;
/** Words that start a résumé or name a job, and are in nobody's name. */
const NO_NAME = /\b(?:r[ée]sum[ée]|curriculum|vitae|cv|profile|summary|contact|experience|about|engineer|developer|designer|manager|director|lead|senior|junior|architect|analyst|consultant|scientist|administrator|specialist|assistant|officer|software|full|stack|front|back|end|data|product|remote|page)\b/i;
/**
 * The name at the top of a résumé (#430), or null. Only where it is plainly one: the first line is two to four
 * words that begin with a capital, none of them a heading or a job, and how to reach the person follows within
 * the next lines. A name in capitals is written the usual way. Pure.
 */
export function nameOnTop(resume: string | undefined): string | null {
  const L = String(resume ?? '').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 7), line = L[0] ?? '';
  const words = line.split(' ');
  if (line.length > 60 || words.length < 2 || words.length > 4 || NO_NAME.test(line) || !L.slice(1).some((l) => CONTACT.test(l.replace(/\b\d{4}\s*[-–]\s*\d{4}\b/g, '')))) return null;
  if (!words.every((w) => /^\p{Lu}[\p{L}'’.-]*$/u.test(w)) || words.filter((w) => w.replace(/\P{L}/gu, '').length > 1).length < 2) return null;
  return line === line.toUpperCase() ? line.toLowerCase().replace(/(^|[\s'’.-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase()) : line;
}

/**
 * What your main résumé and your profile say for the boxes that are still empty, each with where it
 * was read. They are shown in the form for you to check, and saved only when you save. Pure.
 */
export function suggestDetails(have: Partial<Details>, resumes: Pick<Doc, 'name' | 'text' | 'resume'>[], profile: SomeProfile | null | undefined): Suggested {
  const values: Partial<Details> = {}, from: Suggested['from'] = {};
  const put = (k: Exclude<keyof Details, 'relocate'>, v: string | undefined, where: string) => { const t = text(v); if (t && !have[k] && !values[k]) { values[k] = t; from[k] = where; } };
  const d = resumes.find((r) => r.text || r.resume);
  if (d) {
    const where = `From ${d.name}`, top = `${(d.resume?.contact ?? []).join('\n')}\n${String(d.text ?? '').slice(0, 2000)}`;
    const [first, ...rest] = text(d.resume?.name || nameOnTop(d.text)).split(' ');
    if (first && rest.length) { put('firstName', first, where); put('lastName', rest.join(' '), where); }
    put('email', /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/.exec(top)?.[0], where);
    const phone = [...top.matchAll(/(?:\+|\(?\d)[\d\s().-]{6,18}\d/g)].map((m) => m[0].trim()).find((p) => { const n = p.replace(/\D/g, '').length; return n >= 8 && n <= 15 && !/^\d{4}\s*-\s*\d{4}$/.test(p); });
    put('phone', phone, where);
    put('linkedin', /(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[\w%.-]+/i.exec(top)?.[0], where);
    put('github', /(?:https?:\/\/)?github\.com\/[\w-]+/i.exec(top)?.[0], where);
  }
  put('country', profile?.livesIn, 'From “I live in” in your profile');
  put('workIn', citizenOf(profile).map(countryLabel).join(', '), 'From your citizenship in your profile');
  return { values, from };
}
/** Your details, with what your résumé and profile say for the boxes you left empty (#430). found: where each of those was read. */
export interface Known { details: Partial<Details>; found: Suggested['from'] }
export function knownDetails(have: Partial<Details>, resumes: Pick<Doc, 'name' | 'text' | 'resume'>[], profile: SomeProfile | null | undefined): Known {
  const { values, from } = suggestDetails(have, resumes, profile);
  return { details: { ...values, ...have }, found: from };
}
