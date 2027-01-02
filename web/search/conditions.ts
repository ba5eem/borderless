// The conditions of a search (understand.ts), checked against a role by rule and never by closeness (#588): a role
// limited to Germany is not "almost" open to somebody in Cebu. What a posting does not say is a "maybe", which the page
// counts and can show, and does not pass off as a yes.

import { reachKind, eligibility, textLabel } from '../filters.ts';
import { seniorityOf } from '../facts.ts';
import { ageShows } from '../age.ts';
import { RANK } from '../seeker.ts';
import { split } from '../semantic/embed.ts';
import { SKILL_BY_KEY } from '../skillwords.ts';
import { LEVEL_RANKS, excludedSkills } from './understand.ts';
import type { Day, Eligible, OpenRole, PlacedJob, SomeProfile, WorldwideLabel } from '../types.ts';
import type { Wants } from './understand.ts';

/** 'passport': limited to a country they are a citizen of and do not live in, where a role can still ask them to live. */
export type Why = 'place' | 'passport' | 'level' | 'years' | 'days' | 'must' | 'not' | 'noAsk';
/** yes, maybe (the posting does not say), or the condition it fails. */
export type Verdict = { ok: 'yes' } | { ok: 'maybe'; why: Why } | { ok: 'no'; why: Why };
export type Checkable = Pick<OpenRole, 'title' | 'location' | 'workplace' | 'limit' | 'firstSeen' | 'posted' | 'asks'>;

/** Whether a search says where the role must be open to. Without that, the page's own Where filter decides. */
export const namesPlace = (w: Wants) => w.worldwide || !!w.livesIn || !!w.citizenship;
/** The person a search describes, for the place rules: what it says, and the profile where it is silent. */
const personOf = (w: Wants, profile: SomeProfile | null | undefined): SomeProfile => ({
  citizenship: w.citizenship ?? profile?.citizenship ?? '', livesIn: w.livesIn ?? profile?.livesIn ?? '', where: { mode: 'worldwide', us: false, home: true, unstated: false },
});

const levels = new Map<string, ReturnType<typeof seniorityOf>>();
function levelOf(title: string) {
  let s = levels.get(title);
  if (s === undefined) { if (levels.size > 100_000) levels.clear(); levels.set(title, s = seniorityOf(title)); }
  return s;
}
type PlaceSaid = Eligible | 'passport';
/** Kept between searches for the last few people described: a follow-up question is mostly about the same one. */
const people = new Map<string, Map<string, PlaceSaid>>();
function placesSaid(who: string): Map<string, PlaceSaid> {
  let m = people.get(who);
  if (!m) { people.set(who, m = new Map()); const [first] = people.keys(); if (people.size > 4 && first !== undefined) people.delete(first); }
  return m;
}

/** One checker for a whole list. `labelOf`: a check the owner or the person's AI made of a role. */
export function checker(w: Wants, profile: SomeProfile | null | undefined, { today, labelOf = () => null }: { today?: Day; labelOf?: (r: Checkable) => WorldwideLabel | null | undefined } = {}): (r: Checkable) => Verdict {
  const place = namesPlace(w), who = personOf(w, profile), ranks = new Set(w.levels.flatMap((l) => LEVEL_RANKS[l]));
  const banned = new Set(excludedSkills(w)), notWords = w.not.map((x) => split(x).map(stem)), no = (why: Why): Verdict => ({ ok: 'no', why });
  // Thousands of roles say "Remote - US". Reading places was most of the time a search took (#592), so each wording is read once.
  const said = placesSaid(JSON.stringify([w.worldwide, who.citizenship, who.livesIn]));
  const placeOf = (job: PlacedJob): PlaceSaid => {
    const kind = reachKind(job, who);
    if (kind === 'office') return 'no';
    if (kind === 'worldwide') return 'yes';
    if (kind === 'unstated') return 'maybe';
    if (w.worldwide) return 'no';
    const e = eligibility(job.label ?? textLabel(job), who, job);
    return e === 'maybe' && kind === 'home' ? 'passport' : e;
  };
  return (r) => {
    let maybe: Why | null = null;
    if (place) {
      const label = labelOf(r) ?? null, key = label ? '' : `${r.location ?? ''}\n${r.workplace ?? ''}\n${r.limit?.where ?? ''}`;
      let p = label ? undefined : said.get(key);
      if (!p) { p = placeOf({ label, location: r.location, workplace: r.workplace, limit: r.limit }); if (!label) said.set(key, p); }
      if (p === 'no') return no('place');
      if (p === 'maybe') maybe = 'place';
      if (p === 'passport') maybe = 'passport';
    }
    if (ranks.size) {
      const s = levelOf(r.title);
      // "Backend Engineer" names no level: it may be right, and is never called senior.
      if (!s) maybe ??= 'level'; else if (!ranks.has(RANK[s])) return no('level');
    }
    if (w.years !== null) { if (r.asks?.years && r.asks.years > w.years) return no('years'); }
    if (w.days !== null && !ageShows(r, String(w.days), today)) return no('days');
    const has = r.asks?.skills ?? [];
    if (w.must.some((k) => !has.includes(k))) return no('must');
    if (has.some((k) => banned.has(k))) return no('not');
    if (notWords.length) { const t = new Set(split(r.title).map(stem)); if (notWords.some((ws) => ws.length && ws.every((x) => t.has(x)))) return no('not'); }
    for (const k of w.noAsk) {
      if (!r.asks || r.asks.unread) { maybe ??= 'noAsk'; continue; }
      if (k === 'degree' ? r.asks.degree?.need === 'required' && r.asks.degree.level !== 'none' : k === 'cover' ? r.asks.cover === 'asked' : !!r.asks.test) return no('noAsk');
    }
    return maybe ? { ok: 'maybe', why: maybe } : { ok: 'yes' };
  };
}

/** One form for "engineer" and "engineers". Only plurals: "accounting" and "account" are different work. */
export const stem = (w: string): string => (w.length > 4 && w.endsWith('ies') ? `${w.slice(0, -3)}y` : w.length > 3 && /[^su]s$/.test(w) && !/(?:is|ss|us)$/.test(w) ? w.slice(0, -1) : w);
/** Skills in words. */
export const skillLabel = (k: string) => SKILL_BY_KEY.get(k)?.label ?? k;

/** What the conditions leave of a list. */
export interface Sifted {
  /** For each role: 2 it passes, 1 it passes but the posting does not say all of it, 0 it is left out. */
  only: Uint8Array; kept: number;
  /** Roles left out, by the first condition they fail. */
  out: Partial<Record<Why, number>>;
  /** Right in all else, but they do not say where they can be done from, or only the passport fits. Left out unless `unsure`. */
  unsure: { unstated: number; passport: number };
}
export function sift(list: Checkable[], check: (r: Checkable) => Verdict, { unsure = false, keep = () => true }: { unsure?: boolean; keep?: (r: Checkable, i: number) => boolean } = {}): Sifted {
  const s: Sifted = { only: new Uint8Array(list.length), kept: 0, out: {}, unsure: { unstated: 0, passport: 0 } };
  list.forEach((r, i) => {
    if (!keep(r, i)) return;
    const v = check(r);
    if (v.ok === 'no') { s.out[v.why] = (s.out[v.why] ?? 0) + 1; return; }
    if (v.ok === 'maybe' && (v.why === 'place' || v.why === 'passport')) { s.unsure[v.why === 'place' ? 'unstated' : 'passport']++; if (!unsure) return; }
    s.only[i] = v.ok === 'yes' ? 2 : 1;
    s.kept++;
  });
  return s;
}
