// What a full ATS scan found, in the shape and words a person reads (ats-view.ts draws it): the scores, what to fix
// first, the skills, the searches a recruiter could run, what a parser read, and every check. Pure, no AI.
//
// Not a promise: no employer publishes how its system scores. Without a job description there is no overall score,
// and a skill that is missing was not found in the text, which does not say that the person lacks it.

import { matchSkills } from './skillwords.ts';
import type { AtsReport, AtsRequirement } from './vendor/ats/analyze.ts';

export interface AtsPart { key: string; label: string; about: string; score: number | null }
export interface AtsFix { what: string; how: string; lines: string[] }
/** must: the posting requires it. near: something related is there. */
export interface AtsGap { name: string; must: boolean; near: boolean }
export interface AtsSearch { label: string; query: string; hit: 'yes' | 'close' | 'no'; gone: string[] }
export type CheckState = 'fail' | 'warning' | 'pass' | 'skipped';
export interface AtsCheck { name: string; state: CheckState; say: string }
export interface AtsView {
  /** Why the file could not be read at all; then there is nothing else. */
  blocked: string | null;
  /** Null without a job description. */
  score: number | null;
  /** There was a job description. */
  posting: boolean;
  parts: AtsPart[];
  fixes: AtsFix[];
  skills: { missing: AtsGap[]; listed: string[]; shown: string[] } | null;
  searches: AtsSearch[];
  checks: { group: string; items: AtsCheck[] }[];
  read: { text: string; name: string | null; emails: string[]; phones: string[]; sections: string[]; jobs: string[]; pages: number | null; pasted: boolean };
  /** The posting's job title, and those of the person, newest first. */
  title: string | null;
  titles: string[];
  english: boolean;
}

const PARTS: [key: string, label: string, about: string][] = [
  ['compatibility', 'Match', 'How much of what the posting asks for your résumé shows'],
  ['parseability', 'Readable', 'Whether software can get the words out in order'],
  ['content', 'Content', 'Sections, contact details and how the lines are written'],
  ['formatting', 'Layout', 'Length, dates, tables, pictures and fonts'],
  ['consistency', 'Consistent', 'Dates and claims that agree with each other'],
];
const nameOf = (r: AtsRequirement) => (r.labels?.length ? r.labels.join(' or ') : r.text);
const tidy = (s: string | null | undefined) => (s ?? '').replace(/\b(\d+)\s(\w+)\(s\)/g, (_, n: string, what: string) => `${n} ${what}${n === '1' ? '' : 's'}`).replace(/\((?:see )?ATS-[A-Z]+-\d+\)/g, '').replace(/\s+/g, ' ').trim();
const SKILL = new Set(['skill', 'certification', 'soft_skill']);
const uniq = (xs: string[]) => [...new Set(xs)];

export function viewOf(r: AtsReport, jobText = ''): AtsView {
  const posting = !!jobText.trim(), lines = r.document.lines.filter((l) => !l.hidden).map((l) => l.text), text = lines.join('\n');
  const scores: Record<string, number | null | undefined> = { ...r.scores.standalone as Partial<Record<string, number>> | null, compatibility: r.scores.compatibility?.score };
  const reqs = (r.requirements ?? []).filter((x) => x.applicable && !x.inferred && SKILL.has(x.kind));
  const is = (...s: string[]) => reqs.filter((x) => s.includes(x.status));
  const gaps = new Map<string, AtsGap>();
  for (const x of is('not_found', 'not_met', 'related', 'negated', 'learning')) { const name = nameOf(x), was = gaps.get(name); gaps.set(name, { name, must: !!was?.must || x.importance === 'mandatory', near: x.status === 'related' || x.status === 'learning' }); }
  const listed = uniq(is('listed').map(nameOf)), shown = uniq(reqs.map(nameOf)).filter((n) => !gaps.has(n) && !listed.includes(n));
  // The scanner reads a posting's list of requirements. What it names in running text is found with the word lists that read the postings on Borderless.
  const known = [...gaps.keys(), ...listed, ...shown].join(' | ').toLowerCase();
  if (posting) for (const s of matchSkills({ posting: jobText, resume: text }).rows) {
    if (known.includes(s.label.toLowerCase())) continue;
    if (s.have) shown.push(s.label); else gaps.set(s.label, { name: s.label, must: false, near: false });
  }
  const groups = new Map<string, AtsCheck[]>();
  for (const x of r.rules) {
    const state = x.status as string;
    if (x.ignored || x.suppressedBy || !['pass', 'fail', 'warning', 'skipped'].includes(state) || x.category === 'informational') continue;
    const group = r.scores.ruleCategories[x.category]?.label ?? x.category;
    groups.set(group, [...groups.get(group) ?? [], { name: x.name, state: state as CheckState, say: state === 'pass' ? '' : tidy(x.message) }]);
  }
  return {
    blocked: r.status === 'blocked' ? r.blockedReason?.message ?? 'No text could be read from this file.' : null,
    score: r.scores.readiness.display ?? null, posting,
    parts: PARTS.filter(([k]) => posting || k !== 'compatibility').map(([key, label, about]) => ({ key, label, about, score: typeof scores[key] === 'number' ? Math.round(scores[key]) : null })),
    fixes: r.recommendations.filter((x) => x.kind === 'rule').map((x) => ({ what: tidy(x.message) || x.title, how: tidy(x.recommendation),
      lines: uniq((x.items ?? []).map((i) => String((i as { text?: unknown }).text ?? '').trim()).filter(Boolean)).slice(0, 3) })),
    skills: posting && r.status !== 'blocked' ? { missing: [...gaps.values()].sort((a, b) => Number(b.must) - Number(a.must)), listed, shown: uniq(shown) } : null,
    searches: (r.searches?.results ?? []).slice(0, 8).flatMap(({ label, query, exact, synonyms }): AtsSearch[] => (!('match' in exact) || !('match' in synonyms) ? []
      : [{ label, query, hit: exact.match ? 'yes' : synonyms.match ? 'close' : 'no', gone: uniq(synonyms.terms.filter((t) => !t.matched).map((t) => t.term.replace(/"/g, ''))) }])),
    checks: [...groups].map(([group, items]) => ({ group, items })),
    read: { text, name: r.resume.contact.name, emails: r.resume.contact.emails, phones: r.resume.contact.phones, sections: r.resume.sections.flatMap((s) => s.heading ?? []),
      jobs: r.resume.experience.map((e) => [e.title, e.employer, e.dates].filter(Boolean).join(' · ')), pages: r.document.layout.pageCount ?? null, pasted: r.input.pasted },
    title: r.job?.title ?? null,
    titles: uniq([...r.resume.experience.map((e) => e.title), r.resume.headline].flatMap((t) => t || [])),
    english: r.language.code === 'en' || !r.language.code,
  };
}
