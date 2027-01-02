// Applications from a file (#416): a spreadsheet of the jobs you applied to before, saved as CSV, becomes the
// same records as the ones made here. Read in this browser; the file goes nowhere.
//
// Columns are found by their heading, in any order, and ones it does not know are left out and named. Nothing
// is filled in: a day it cannot read is "not known", a status it cannot read leaves the application waiting,
// and each such row says so before anything is saved. Each different status is shown with how it is read, for you to
// correct (#464).

import { localDay } from './browser-safe.ts';
import type { ManualApplication } from './tracker.ts';
import type { Day, OutcomePick, Seniority } from './types.ts';

export type Field = 'company' | 'title' | 'url' | 'appliedOn' | 'status' | 'outcomeOn' | 'location' | 'workplace' | 'seniority' | 'note' | 'feedback' | 'via' | 'posting' | 'screening';
export const FIELD_LABEL: Record<Field, string> = { company: 'Company', title: 'Job title', url: 'Link', appliedOn: 'Day applied', status: 'What came back', outcomeOn: 'Day it came back', location: 'Location', workplace: 'Remote or on site', seniority: 'Level', note: 'Note', feedback: 'What the employer said', via: 'Where you applied', posting: 'Posting text', screening: 'Screening questions' };
export const MAX_ROWS = 2000;
export const MAX_BYTES = 4_000_000;

const HEADS: [Field, RegExp][] = [
  ['posting', /^(?:job )?description$|^jd$|^posting(?: text)?$|^requirements$/],
  ['feedback', /feedback|employer said|reason given|rejection reason/],
  ['screening', /screening|knock ?out|questions/],
  ['outcomeOn', /^(?:response|reply|rejection|rejected|outcome|decision|status|closed)(?: date| on| day)$|^(?:last update|last updated|updated)(?: date| on)?$|^date (?:of )?(?:response|reply|rejection|outcome|decision)$|^(?:day )?(?:it |heard |came )+back(?: on)?$/],
  ['appliedOn', /^(?:date|day)? ?applied(?: on| date| day)?$|^appl(?:ication|y) (?:date|day)$|^date$|^(?:date )?(?:submitted|sent)(?: on| date)?$|^submission date$/],
  ['company', /^(?:company|employer|organi[sz]ation|firm)(?: name)?$/],
  ['title', /^(?:job |role |position )?title$|^(?:position|role|job|job name|job role)$/],
  ['url', /^(?:job |posting |application )?(?:url|link|web ?site)$/],
  ['status', /^(?:application )?(?:status|outcome|result|stage|state)$|^what came back$/],
  ['workplace', /^(?:work ?place|work (?:type|arrangement|model|mode)|remote|arrangement|remote or on ?site)\??$/],
  ['location', /^(?:job )?(?:location|city|country|place|where)$/],
  ['seniority', /^(?:seniority|level|job level|grade)$/],
  ['via', /^(?:source|via|site|platform|job board|board|found (?:on|via|at)|applied (?:via|through|on)|channel|where you applied)$/],
  ['note', /^(?:private )?(?:notes?|comments?|remarks?|details)$/],
];
/** Which field a heading is, or null for one that is not known. Pure. */
export function fieldOf(heading: string): Field | null {
  const t = heading.normalize('NFKC').toLowerCase().replace(/[_\-./]+/g, ' ').replace(/\s+/g, ' ').trim();
  return HEADS.find(([, re]) => re.test(t))?.[0] ?? null;
}

/** The rows of a CSV file: quotes, doubled quotes and line breaks inside them; commas, semicolons or tabs. Pure. */
export function parseCsv(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, ''), first = t.split(/\r?\n/, 1)[0] ?? '';
  const count = (c: string) => first.split(c).length - 1, sep = count('\t') > count(',') && count('\t') >= count(';') ? '\t' : count(';') > count(',') ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) {
      if (c === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cell); cell = ''; rows.push(row); row = []; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const real = (y: number, m: number, d: number): Day | null => {
  const day = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, t = new Date(`${day}T12:00:00Z`);
  return y >= 1990 && m >= 1 && m <= 12 && d >= 1 && d <= 31 && t.getUTCDate() === d && t.getUTCMonth() === m - 1 ? day : null;
};
/** Whether a day written with numbers could be read both ways: 3/4/2026. */
export const twoWays = (s: string): boolean => { const m = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})\b/.exec(s); return !!m && Number(m[1]) <= 12 && Number(m[2]) <= 12 && m[1] !== m[2]; };
/** A day as people write it, or null. 3/4/2026 is March 4 unless dayFirst. Pure. */
export function dayOf(value: string, dayFirst = false): Day | null {
  const v = value.trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/.exec(v);
  if (m) return real(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})(?:\s.*)?$/.exec(v);
  if (m) {
    const year = Number(m[3]), y = m[3]?.length === 2 ? 2000 + year : year, a = Number(m[1]), b = Number(m[2]);
    // Only one reading is a real day when one of the two is over 12.
    const first = a > 12 || (dayFirst && b <= 12);
    return first ? real(y, b, a) : real(y, a, b);
  }
  const mon = (w = '') => MONTHS.indexOf(w.slice(0, 3).toLowerCase()) + 1;
  m = /^(\d{1,2})(?:st|nd|rd|th)?[\s-]+([A-Za-z]{3,9})\.?,?[\s-]+(\d{4})$/.exec(v);
  if (m && mon(m[2])) return real(Number(m[3]), mon(m[2]), Number(m[1]));
  m = /^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/.exec(v);
  if (m && mon(m[1])) return real(Number(m[3]), mon(m[1]), Number(m[2]));
  return null;
}

// A status is a few words, and one of them can turn the others around: "Not hired", "Passed phone screen",
// "Applied - Rejected" (#464). What these rules cannot tell stays unread, and the page asks.
const WAITING = new Set('a already and applied application applications active awaiting back been being decision for from have hear i in is it just my n new na not online on open pending process progress received reply response result results review reviewed reviewing sent still submitted tbd the their to under via waiting was yet'.split(' '));
/** Only such words in it: nothing came back yet. */
const waits = (t: string) => (t.match(/\p{L}+/gu) ?? []).every((w) => WAITING.has(w)) && !/\bnot\b(?! yet)/.test(t);
const NOT = String.raw`(?:\b(?:not|never|no|without|neither)\b|\w+n['’]?t\b)`;
const near = (a: string, b: string) => new RegExp(`${a}[^,;.()]{0,30}?${b}`);
const ELSE = /\b(?:hired|chose|selected|picked|went with|offered (?:it )?to)\b.{0,12}\b(?:some(?:one|body) else|another|other|internal\w*)/;
const NO_OFFER = near(NOT, String.raw`\b(?:offer\w*|hired|accepted|selected|successful|chosen|shortlisted|got the job|get the job|moving forward|pass(?:ed)?|a fit|a match|the (?:right )?(?:fit|match)|fit|match)\b`), OFFER_NOT = near(String.raw`\boffer\w*`, `${NOT}[^,;.()]{0,12}(?:receiv|made|extend|given|came|get|got)`);
const SAID_NO = /reject|declin|turned down|unsuccessful|no longer|(?:position|role|job|req\w*|opening|vacancy) (?:was |is |been )?(?:closed|filled|cancel\w*|frozen)|denied|\bfail(?:ed)?\b|^(?:(?:they|company|employer) )?passed$|\bpassed on (?:me|my)\b|^no[.!]?$|\b(?:a|hard|said|was) no\b|[-:–—] ?no$/;
const TALK = /interview|screen|phone|\bcalls?\b|on-?site|assessment|technical|\bround\b|take[- ]?home|\bfinal\b|\bpanel\b|recruiter chat|\btests?\b|challenge/;

/** A status in a spreadsheet's words as an outcome here: { pick, stage? }, or null when it cannot be read. Pure. */
export function statusOf(value: string): { pick: OutcomePick; stage?: string } | null {
  const v = value.replace(/\s+/g, ' ').trim(), t = v.toLowerCase();
  if (waits(t)) return { pick: '' };
  const no = (): { pick: OutcomePick } => ({ pick: /region|location|country|geograph/.test(t) ? 'rejected:region' : /visa|permit|sponsor|authori[sz]/.test(t) ? 'rejected:permit' : /filled|closed|cancel|frozen/.test(t) ? 'rejected:filled' : /salar|\bpay\b|compensation/.test(t) ? 'rejected:salary' : /experience|junior|years/.test(t) ? 'rejected:experience' : 'rejected' });
  // A no to a no, an answer still to come, or an offer taken back: it does not say what came back.
  if (near(NOT, String.raw`\b(?:reject|declin|withdr|ghost)`).test(t) || /offer.*(?:withdr|rescind|revoked|expired)|(?:withdrew|rescinded|revoked) .*offer|(?:awaiting|waiting|pending|expect|hoping|possible|potential)\w*\b.*\boffer|\boffer (?:pending|expected)|\boffer\w*\W+(?:was |is )?not accepted|interview cancel/.test(t)) return null;
  // You said no to an offer: there was one.
  if (/(?:declin\w*|reject\w*|turned down|refused) (?:(?:the|their|an?|my) )?(?:job )?offer\b|\boffer(?:ed)?\W+(?:was |but |i |and )*(?:declin|reject|turned|refused)/.test(t)) return { pick: 'offer' };
  if (/\bi (?:have |had )?(?:declined|rejected|passed|said no|turned (?:it|them) down)|\b(?:declined|rejected) by me\b/.test(t)) return { pick: 'withdrawn' };
  if (NO_OFFER.test(t) || OFFER_NOT.test(t)) return /\byet\b/.test(t) ? { pick: '' } : no();
  if (ELSE.test(t)) return { pick: 'rejected' };
  if (SAID_NO.test(t)) return no();
  if (/withdr[ae]w|cancel+ed|pulled out/.test(t)) return /\b(?:they|company|employer)\b/.test(t) ? null : { pick: 'withdrawn' };
  if (/\bno (?:\w+ )?(?:reply|response|answer|news|update|feedback|contact|word)\b|ghost|silence|never heard|nothing/.test(t)) return { pick: 'no_reply' };
  if (new RegExp(NOT).test(t)) return null;
  if (/\boffer|\bhired\b|^(?:i )?accepted$|got the job/.test(t)) return { pick: 'offer' };
  if (TALK.test(t)) return { pick: 'interview', ...(/^interview(?:ed|ing)?$/.test(t) ? {} : { stage: v.slice(0, 80) }) };
  // "Applied through a friend": nothing in it says more.
  if (/^(?:applied|submitted|sent|pending|waiting|awaiting|in progress|in review|under review)\b/.test(t)) return { pick: '' };
  return null;
}
/** How a status is told apart from another one in the same file. */
export const statusKey = (v: string) => v.replace(/\s+/g, ' ').trim().toLowerCase();
/** A file's text. Excel saves CSV in the old Windows letters unless asked for UTF-8: "Nestlé" is no valid UTF-8 then (#464). Pure. */
export function decodeCsv(bytes: Uint8Array): string {
  if ((bytes[0] === 0xff && bytes[1] === 0xfe)) return new TextDecoder('utf-16le').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}
const workplaceOf = (v: string): string | null => { const t = v.toLowerCase(); return /hybrid/.test(t) ? 'hybrid' : /on-?site|office|in[- ]person/.test(t) || /^(?:no|false|n)$/.test(t) ? 'onsite' : /remote|home|anywhere/.test(t) || /^(?:yes|true|y)$/.test(t) ? 'remote' : null; };
const LEVELS: [Seniority, RegExp][] = [['intern', /intern|trainee|apprentice/], ['vp', /\bvp\b|vice president|executive|chief|c-level/], ['director', /director|head/], ['principal', /principal/], ['staff', /staff/], ['lead', /lead/], ['manager', /manag/], ['senior', /senior|\bsr\b/], ['junior', /junior|\bjr\b|entry|graduate|associate/], ['mid', /mid|intermediate|regular/]];
const levelOf = (v: string): Seniority | null => LEVELS.find(([, re]) => re.test(v.toLowerCase()))?.[0] ?? null;

/** One row of the file: the application it would make, its posting text, and what could not be read. */
export interface CsvRow { line: number; app: ManualApplication | null; posting: string; notes: string[] }
export interface CsvRead {
  /** The file's headings, each with the field it is read as, or null when it is left out. */
  columns: { heading: string; field: Field | null }[];
  rows: CsvRow[];
  /** Why the file cannot be used at all. */
  error: string;
  /** Each different status of the file, in its order: how many rows have it, and what it is read as (`understood`: by the rules here). */
  statuses: { text: string; rows: number; pick: OutcomePick; understood: boolean }[];
  /** Some days could be read two ways (3/4/2026). */
  twoWays: boolean;
}
/** Reads the file. Nothing is saved here: the page shows this first. `today` bounds the days. `read`: what you say a status means, by statusKey(). Pure. */
export function readCsv(text: string, { dayFirst = false, today = localDay(), read }: { dayFirst?: boolean; today?: Day; read?: ReadonlyMap<string, OutcomePick> } = {}): CsvRead {
  const empty = (error: string): CsvRead => ({ columns: [], rows: [], statuses: [], error, twoWays: false });
  if (text.length > MAX_BYTES) return empty('This file is too large. Split it, or leave out the posting texts.');
  const table = parseCsv(text), [head] = table;
  if (!head || table.length < 2) return empty('No rows found. The first line should name the columns: Company, Job title, Day applied, Status…');
  const used = new Set<Field>(), columns = head.map((heading) => { const f = fieldOf(heading); const field = f && !used.has(f) ? f : null; if (field) used.add(field); return { heading: heading.trim(), field }; });
  if (!used.has('company') || !used.has('title')) return empty(`The file needs a column for the company and one for the job title. Found: ${columns.map((c) => c.heading).filter(Boolean).join(', ') || 'none'}.`);
  if (table.length - 1 > MAX_ROWS) return empty(`This file has ${table.length - 1} rows. At most ${MAX_ROWS} at a time.`);
  let both = false;
  const statuses = new Map<string, CsvRead['statuses'][number]>();
  const rows = table.slice(1).map((cells, i): CsvRow => {
    const get = (f: Field) => { const c = columns.findIndex((x) => x.field === f); return c < 0 ? '' : (cells[c] ?? '').trim(); }, notes: string[] = [], line = i + 2;
    const company = get('company').replace(/\s+/g, ' '), title = get('title').replace(/\s+/g, ' ');
    if (!company || !title) return { line, app: null, posting: '', notes: [`No ${!company ? 'company' : 'job title'}: left out.`] };
    const day = (f: 'appliedOn' | 'outcomeOn', what: string): Day | null => {
      const v = get(f);
      if (!v) return null;
      if (twoWays(v)) both = true;
      const d = dayOf(v, dayFirst);
      if (!d) notes.push(`${what} “${v}” could not be read: kept as not known.`);
      else if (d > today) { notes.push(`${what} ${d} is in the future: kept as not known.`); return null; }
      return d;
    };
    const appliedOn = day('appliedOn', 'The day applied'), status = get('status'), ruled = statusOf(status), said = read?.get(statusKey(status));
    const st = said === undefined || said === ruled?.pick ? ruled : { pick: said, stage: undefined };
    if (status) { const s = statuses.get(statusKey(status)) ?? { text: status.replace(/\s+/g, ' ').trim(), rows: 0, pick: st?.pick ?? '', understood: !!ruled }; s.rows++; statuses.set(statusKey(status), s); }
    let outcomeOn = day('outcomeOn', 'The day it came back');
    if (status && !st) notes.push(`The status “${status}” was not understood: kept as waiting.`);
    if (outcomeOn && appliedOn && outcomeOn < appliedOn) { notes.push('The answer is dated before the application: its day is kept as not known.'); outcomeOn = null; }
    const url = get('url'), okUrl = /^https?:\/\/\S+$/i.test(url);
    if (url && !okUrl) notes.push('The link does not start with https://: left out.');
    const wp = get('workplace'), workplace = wp ? workplaceOf(wp) : null, lv = get('seniority'), seniority = lv ? levelOf(lv) : null;
    if (wp && !workplace) notes.push(`“${wp}” was not understood as remote, hybrid or on site: left out.`);
    if (lv && !seniority) notes.push(`The level “${lv}” was not understood: left out.`);
    const opt = <X,>(v: X | '' | null) => (v ? v : undefined);
    return { line, posting: get('posting'), notes, app: {
      title: title.slice(0, 200), companyName: company.slice(0, 120), url: okUrl ? url.slice(0, 2000) : null, appliedOn, outcome: st?.pick ?? '', outcomeOn: st?.pick ? outcomeOn : null, note: get('note') || null,
      location: opt(get('location')), workplace: opt(workplace), seniority: opt(seniority), feedback: opt(get('feedback')), screening: opt(get('screening')), via: opt(get('via')), stage: opt(st?.stage), imported: true } };
  });
  return { columns, rows, statuses: [...statuses.values()], error: '', twoWays: both };
}

const squash = (v: unknown) => String(v ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
/** What makes two applications the same one: employer, title and the day applied. */
export const sameKey = (company: unknown, title: unknown, day: string | null | undefined) => `${squash(company)}|${squash(title)}|${day ?? ''}`;

/** A file to start from. */
export const CSV_SAMPLE = [
  'Company,Job title,Day applied,Status,Day it came back,Location,Remote,Level,Where you applied,Link,What the employer said,Notes,Job description',
  'Example Co,Senior Backend Engineer,2026-11-03,Rejected,2026-11-05,Remote - US,Remote,Senior,LinkedIn,https://example.com/jobs/1,,Applied with the short résumé,"We are looking for… (paste the posting here)"',
  'Sample Ltd,Full Stack Developer,2026-11-10,Phone screen,2026-11-18,Berlin,Hybrid,,Company site,,,,',
  'Another Inc,Software Engineer,2026-11-12,,,,,,,,,,',
].join('\n');
