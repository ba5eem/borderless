// Which lines of your résumés came before an interview. Each application counts for the lines of
// the résumé attached to it, with what came back (tracker.ts). Counted in this browser, no AI.
//
// Said with care, because a job hunt is few numbers and a "no" has many causes:
// - An interview counts in a line's favour at once, also when a rejection came later.
// - Rejections count against a line only after ENOUGH answered applications for the same kind of
//   job, and only when it did clearly worse than your other applications there.
// - No reply and no answer yet are shown, and count for nothing.
// A résumé taken out of Résumés & letters takes its results with it.

import { milestones } from './tracker.ts';
import { CATEGORIES, categoriesOf } from './categories.ts';
import type { Doc, JobRecord, ResumeParts } from './types.ts';

/** How many applications a line was sent with, and what came back. */
export interface LineCounts { used: number; interview: number; rejected: number; noReply: number; waiting: number }
/** A résumé line: its latest wording, its words, and its counts over all jobs and per kind of job. */
export interface Line { text: string; ws: Set<string>; all: LineCounts; by: Map<string, LineCounts> }
export type Verdict = 'better' | 'weaker' | '';
export type TrackRecord = ReturnType<typeof trackRecord>;
/** What Claude is told about a line that has a record. */
export interface BulletRecord { bullet: string; record: Verdict; interviews: number; answered: number }

/** Answered applications (an interview or a rejection) before anything counts against a line. */
export const ENOUGH = 8;

const MARK = /^\s*(?:[-–—*•▪●◦‣·]|o(?=\s))\s*(?=\S)/;
const SMALL = new Set('a an the and or of to in on for with by from at as that which who is are was were be it its this our their into using used use via per over than while across'.split(' '));
/** The words a line is compared by. */
export function words(s: unknown): Set<string> {
  const all = String(s).normalize('NFKC').toLowerCase().replace(/(\d)[,\s](?=\d{3}\b)/g, '$1').match(/[\p{L}\p{N}][\p{L}\p{N}+#.%]*/gu) ?? [];
  return new Set(all.map((w) => w.replace(/\.+$/, '')).filter((w) => w && !SMALL.has(w)).map((w) => (/^\p{L}{5,}$/u.test(w) ? w.replace(/(?:ing|ed|es|e|(?<!s)s)$/, '') : w)));
}
const isList = (s: string) => /^[^:.]{2,40}:\s/.test(s) && (s.match(/,/g) ?? []).length >= 2;
const isFact = (s: string) => /@|https?:|\b(?:19|20)\d\d\s*[-–—]|\b(?:university|college|bachelor|master|bsc|msc|diploma)\b/i.test(s);

/** The lines of a résumé that say what you did: its bullets, or its sentences where it has none. */
export function bulletsOf(doc: { text?: string | null; resume?: Pick<ResumeParts, 'experience' | 'other'> } | null | undefined): string[] {
  let out: string[];
  if (doc?.resume) out = [...doc.resume.experience.flatMap((e) => e.bullets), ...doc.resume.other.flatMap((o) => o.items)];
  else {
    const rows = String(doc?.text ?? '').split('\n');
    out = [];
    let open = false; // the last line was a bullet: one that starts in lower case goes on with it
    for (const row of rows) {
      if (MARK.test(row)) { out.push(row.replace(MARK, '').trim()); open = true; }
      else if (open && /^\s*[\p{Ll}(]/u.test(row)) out[out.length - 1] += ` ${row.trim()}`;
      else open = false;
    }
    if (out.length < 3) out = [...out, ...rows.filter((r) => !MARK.test(r)).flatMap((r) => r.split(/(?<=[.!?])\s+(?=\p{Lu})/u)).map((s) => s.trim()).filter((s) => !isFact(s))];
  }
  return [...new Set(out.map((s) => String(s).replace(/\s+/g, ' ').trim()))].filter((s) => s.length <= 600 && !isList(s) && words(s).size >= 4);
}

// Software roles are one category elsewhere; a line can work for one of these and not another.
const SOFTWARE: [key: string, label: string, re: RegExp][] = [
  ['full', 'Full stack', /\bfull[- ]?stack\b/i],
  ['front', 'Front end', /\bfront[- ]?end\b|\b(?:react|vue|angular|ui) (?:developer|engineer)\b/i],
  ['back', 'Back end', /\bback[- ]?end\b|\b(?:node(?:\.?js)?|api) (?:developer|engineer)\b/i],
  ['ops', 'DevOps and platform', /\bdev ?ops\b|\bsre\b|\bsite reliability\b|\b(?:platform|infrastructure|cloud) engineer/i],
  ['mobile', 'Mobile', /\b(?:mobile|ios|android|react native) (?:\w+ )?(?:developer|engineer)\b/i],
  ['data', 'Data and machine learning', /\bdata (?:\w+ )?engineer\b|\b(?:ml|machine learning|ai) (?:\w+ )?engineer\b/i],
];
const LABEL = new Map([...SOFTWARE.map(([k, l]): [string, string] => [k, l]), ...CATEGORIES.map((c): [string, string] => [c.key, c.label])]);
/** The kind of job a title is, or '' when it does not say. */
export const kindOf = (title: string | null | undefined): string => SOFTWARE.find(([, , re]) => re.test(title ?? ''))?.[0] ?? categoriesOf(title ?? '').map((i) => CATEGORIES[i]?.key)[0] ?? '';
export const kindLabel = (k: string) => LABEL.get(k) ?? 'Other jobs';

const zero = (): LineCounts => ({ used: 0, interview: 0, rejected: 0, noReply: 0, waiting: 0 });
const answered = (s: LineCounts) => s.interview + s.rejected;
function outcomeOf(r: JobRecord): Exclude<keyof LineCounts, 'used'> {
  const m = milestones(r);
  return m.interview ? 'interview' : m.rejected ? 'rejected' : m.noReply ? 'noReply' : 'waiting';
}

/** Lines that say the same thing in nearly the same words, found by the words they share. */
function groups() {
  const list: Line[] = [], at = new Map<string, Line[]>();
  function find(text: string): Line | null {
    const ws = words(text), shared = new Map<Line, number>();
    for (const w of ws) for (const g of at.get(w) ?? []) shared.set(g, (shared.get(g) ?? 0) + 1);
    let best: Line | null = null, top = 0;
    for (const [g, n] of shared) {
      const small = Math.min(ws.size, g.ws.size), same = n / (ws.size + g.ws.size - n);
      if ((same >= 0.55 || (small >= 5 && n / small >= 0.85)) && same > top) { best = g; top = same; }
    }
    return best;
  }
  function add(text: string): Line {
    const g: Line = { text, ws: words(text), all: zero(), by: new Map() };
    list.push(g);
    for (const w of g.ws) { const of = at.get(w); if (of) of.push(g); else at.set(w, [g]); }
    return g;
  }
  return { list, find, add };
}

/**
 * The record. jobs: the tracker's; docOf(id): a document. →
 * { lines: [{ text, all, by }], all, by: Map(kind → counts), applied, counted, noResume, noText, outside, find(text) }
 * Counts are { used, interview, rejected, noReply, waiting }. A line keeps its latest wording. Pure.
 */
export function trackRecord(jobs: Record<string, JobRecord> | null | undefined, docOf: (id: string) => Pick<Doc, 'id' | 'text' | 'resume'> | null | undefined) {
  const G = groups(), read = new Map<string, string[]>(), all = zero(), by = new Map<string, LineCounts>();
  const sent = Object.values(jobs ?? {}).filter((r) => r.appliedAt).sort((a, b) => String(a.appliedAt).localeCompare(String(b.appliedAt)));
  let noResume = 0, noText = 0, outside = 0;
  for (const r of sent) {
    if (milestones(r).outside) { outside++; continue; } // the region, a permit, a closed role: not about what the résumé says (#407)
    const doc = r.docs?.resume ? docOf(r.docs.resume) : null;
    if (!doc) { noResume++; continue; }
    const said = read.get(doc.id) ?? bulletsOf(doc);
    read.set(doc.id, said);
    if (!said.length) { noText++; continue; }
    const kind = kindOf(r.title), how = outcomeOf(r), mine = new Set<Line>();
    const ofKind = by.get(kind) ?? zero();
    by.set(kind, ofKind);
    const count = (s: LineCounts) => { s.used++; s[how]++; };
    count(all); count(ofKind);
    for (const text of said) {
      const g = G.find(text) ?? G.add(text);
      if (mine.has(g)) continue; // one application counts once for a line
      mine.add(g);
      g.text = text;
      const here = g.by.get(kind) ?? zero();
      g.by.set(kind, here);
      count(g.all); count(here);
    }
  }
  return { lines: G.list, all, by, applied: sent.length, counted: all.used, noResume, noText, outside, find: G.find };
}

/** 'better', 'weaker' or '' (too early, or no different): a line's counts beside those of all your applications. */
function compare(s: LineCounts | undefined, base: LineCounts): Verdict {
  const n = s ? answered(s) : 0, expected = n * (base.interview / (answered(base) || 1));
  if (!s || !n) return '';
  if (s.interview && s.interview > expected + 1e-9) return 'better';
  return n >= ENOUGH && expected >= 1 && s.interview <= expected / 2 ? 'weaker' : '';
}
/** How a line did for one kind of job, or over all of them: weaker there means weaker for some kind. */
export function verdict(rec: TrackRecord, line: Line, kind: string | null = null): Verdict {
  if (kind === null) return compare(line.all, rec.all) === 'better' ? 'better' : [...line.by.keys()].some((k) => verdict(rec, line, k) === 'weaker') ? 'weaker' : '';
  const v = compare(line.by.get(kind), rec.by.get(kind) ?? zero());
  return kind === '' && v === 'weaker' ? '' : v; // titles that do not say are not one kind
}
/**
 * What it says about a new job: that kind of job alone once ENOUGH of those were answered. Before
 * that an interview for any job counts, but a rejection for another kind of job never does.
 */
export function verdictFor(rec: TrackRecord, line: Line, kind: string): Verdict {
  if (kind && answered(rec.by.get(kind) ?? zero()) >= ENOUGH) return verdict(rec, line, kind);
  return verdict(rec, line) === 'better' ? 'better' : '';
}

/** For Claude: the lines of these résumés that have a record, in the résumés' own words. texts: [text] */
export function recordFor(rec: TrackRecord, texts: string[], title: string | null | undefined, max = 60): BulletRecord[] {
  const kind = kindOf(title), out = new Map<string, BulletRecord>();
  for (const text of texts) for (const line of bulletsOf({ text })) {
    const g = rec.find(line), v = g && verdictFor(rec, g, kind);
    if (g && v && !out.has(line)) out.set(line, { bullet: line, record: v, interviews: g.all.interview, answered: answered(g.all) });
  }
  return [...out.values()].sort((a, b) => (a.record === b.record ? b.interviews - a.interviews : a.record === 'better' ? -1 : 1)).slice(0, max);
}
