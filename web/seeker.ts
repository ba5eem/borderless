// The person's side of a match, beyond skills (issues #255, #256): citizenship instead of a
// country of residence, the languages they work in, their level, and how far below it they would
// go right now. All of it is optional and kept in the profile in this browser only. No AI and
// no DOM: filters.ts, the lists and the forms use these.

import { seniorityOf } from './facts.ts';
import type { Level, Seniority, SomeProfile, Urgency } from './types.ts';

/** Any profile, or none yet. */
type P = SomeProfile | null | undefined;

const norm = (s: unknown) => String(s ?? '').trim().toLowerCase();

// Other ways people write a country, so "US" and "American" mean the same place.
const ALIASES: Record<string, string[]> = {
  'united states': ['us', 'usa', 'u.s.', 'u.s.a.', 'america', 'american', 'united states of america', 'the united states'],
  'united kingdom': ['uk', 'u.k.', 'britain', 'british', 'great britain', 'england'],
  philippines: ['the philippines', 'filipino', 'ph'],
  netherlands: ['the netherlands', 'holland', 'dutch'],
  germany: ['german'], canada: ['canadian'], australia: ['australian'], india: ['indian'], france: ['french'], spain: ['spanish'], brazil: ['brazilian'], ireland: ['irish'], mexico: ['mexican'], nigeria: ['nigerian'],
  czechia: ['czech republic'], 'united arab emirates': ['uae'],
  'bosnia and herzegovina': ['bosnia', 'bosnia-herzegovina'], 'trinidad and tobago': ['trinidad'], 'antigua and barbuda': ['antigua'],
  'saint kitts and nevis': ['st kitts and nevis', 'st. kitts and nevis'], 'são tomé and príncipe': ['sao tome and principe'],
  'saint vincent and the grenadines': ['st vincent and the grenadines', 'st. vincent and the grenadines'],
};
const CANON = new Map(Object.entries(ALIASES).flatMap(([k, l]) => l.map((a): [string, string] => [a, k])));
/** Short names a job post uses for the same country. */
const SHORT: Record<string, string[]> = { 'united states': ['us', 'usa', 'u.s.'], 'united kingdom': ['uk'], 'united arab emirates': ['uae'] };

/** Names with an "and" of their own, which does not part two countries (#271). */
const WITH_AND = new RegExp(`(?<!\\p{L})(?:${[...Object.keys(ALIASES), ...CANON.keys()].filter((n) => n.includes(' and ')).map((n) => n.replace(/\./g, '\\.').replace(' and ', '\\s+(?:and|&)\\s+')).join('|')})(?!\\p{L})`, 'giu');
const AND = '\u0001';

/** The countries in a "Citizenship" field ("US, Ireland"), lower case, each once. */
export function citizenOf(profile: P): string[] {
  const text = String(profile?.citizenship ?? '').replace(WITH_AND, (m) => m.replace(/\s+(?:and|&)\s+/i, AND));
  return [...new Set(text.split(/[,;/]|\band\b/i).map((c) => norm(c.replace(AND, ' and '))).filter(Boolean).map((c) => CANON.get(c) ?? c))];
}
/** Every name a posting may use for those countries. */
export const countryNames = (c: string): string[] => [c, ...(SHORT[c] ?? [])];
export const isUSCitizen = (profile: P) => citizenOf(profile).includes('united states');

const NAME: Record<string, string> = { 'united states': 'US', 'united kingdom': 'UK', 'united arab emirates': 'UAE' };
export const countryLabel = (c: string) => NAME[c] ?? c.replace(/(^|[\s-])(?!(?:and|the)\s)\p{L}/gu, (m) => m.toUpperCase());

// ---------- languages ----------
export const LANGUAGES = ['english', 'spanish', 'french', 'german', 'portuguese', 'italian', 'dutch', 'polish', 'swedish', 'norwegian', 'danish', 'finnish', 'russian', 'ukrainian', 'turkish', 'arabic', 'hebrew', 'hindi', 'mandarin', 'cantonese', 'chinese', 'japanese', 'korean', 'vietnamese', 'thai', 'indonesian', 'tagalog', 'romanian', 'czech', 'hungarian', 'greek'];
const LANG_RE = new RegExp(`\\b(${LANGUAGES.join('|')})\\b`, 'gi');
const same = (a: string, b: string) => a === b || (/^(mandarin|cantonese)$/.test(a) && b === 'chinese') || (/^(mandarin|cantonese)$/.test(b) && a === 'chinese') || (a === 'filipino' && b === 'tagalog');

/**
 * Whether the languages a title names are ones the person has: null when it names none or none
 * are set. "German & English" needs both; "French or Spanish" needs one.
 */
export function speaks(title: string | null | undefined, languages: string[] | null | undefined): boolean | null {
  const mine = (languages ?? []).map(norm).filter(Boolean);
  const t = norm(title), asked = [...new Set([...t.matchAll(LANG_RE)].map((m) => m[1]))];
  if (!mine.length || !asked.length) return null;
  const has = (l: string) => mine.some((m) => same(m, l));
  return asked.length > 1 && /\bor\b|\//.test(t) ? asked.some(has) : asked.every(has);
}

// ---------- level and how far from it ----------
export const LEVELS: [Level, string, string][] = [['junior', 'Junior', 'Up to about 2 years'], ['mid', 'Mid-level', 'About 2 to 5 years'], ['senior', 'Senior', 'About 5 years or more'], ['lead', 'Lead, staff or manager', 'You lead people or set direction']];
export const URGENCY: [Urgency, string, string][] = [
  ['choosy', 'Only the right role', 'Your level or one up'],
  ['open', 'Open to a step down', 'One level either side of yours'],
  ['any', 'I need a job now', 'Everything up to one level above, however far below your skills'],
];
/** Levels in order, for comparing two of them. */
export const RANK: Record<Seniority, number> = { intern: 0, junior: 1, mid: 2, senior: 3, lead: 4, staff: 4, manager: 4, principal: 4, director: 5, vp: 5 };
/** The lowest and highest title ranks to show, or null with no level set. */
export function levelRange(profile: P): [number, number] | null {
  const at = RANK[profile?.level as Level]; // undefined with no level, or one an older version saved
  if (at === undefined) return null;
  return ({ choosy: [at, at + 1], any: [0, at + 1] } as Partial<Record<string, [number, number]>>)[profile!.urgency!] ?? [at - 1, at + 1];
}

/**
 * Why a title does not suit this person: 'level', 'language' or null. Only what a title says
 * counts: "Backend Engineer" names no level, so it always stays.
 */
export function unsuited(title: string | null | undefined, profile: P): 'level' | 'language' | null {
  const range = levelRange(profile);
  if (range) {
    const rank = RANK[seniorityOf(title)!]; // undefined when the title names none
    if (rank !== undefined && (rank < range[0] || rank > range[1])) return 'level';
  }
  return speaks(title, profile?.languages) === false ? 'language' : null;
}
