// Free filters that run in the browser before anything is sent to Claude, and the rules that
// turn a job's worldwide label into "can this person apply" (PROJECT.md §15.4 step 2).

import { shortHash } from './browser-safe.ts';
import { categoriesOf, CATEGORIES } from './categories.ts';
import { remoteLimit } from './facts.ts';
import { EXCLUDE_SPLIT, openLine, placesNamed, regionKeys, regionsFor } from './places.ts';
import { citizenOf, countryNames, isUSCitizen, unsuited } from './seeker.ts';
import { itemAt } from './sure.ts';
import type { Eligible, PlacedJob, Profile, Reach, SomeProfile, Where, WorldwideLabel } from './types.ts';

export { regionsFor };

/** Any profile, or none yet. */
type P = SomeProfile | null | undefined;

export const DEFAULT_PROFILE: Profile = {
  about: '',                       // pasted résumé summary: experience, strengths, what you want
  stack: [],                       // skills and tools, for the "Your stack" column and Claude's scoring
  categories: [],                  // role categories you want (categories.ts); none = every kind of role
  include: [],                     // extra words a title must contain one of; none = no word check
  exclude: ['intern', 'internship', 'working student'],
  citizenship: '',                 // countries you are a citizen of, e.g. "United States, Ireland" (#255); unset = nothing is ruled out by place
  livesIn: '',                     // country you are based in, if you stay in one; empty for nomads
  languages: [],                   // languages you work in; a title that names another one is left out
  level: '',                       // junior | mid | senior | lead (seeker.ts); unset = every level
  urgency: '',                     // choosy | open | any: how far below your level to look
  regions: [],                     // more regions you can be hired in; the country's own regions are added (regionsFor)
  where: { mode: 'worldwide', us: false, home: false, unstated: false }, // the Where filter (whereShows)
  scoreUnclear: true,              // also score roles whose location the posting doesn't state
};

const norm = (s: string | null | undefined) => (s ?? '').toLowerCase();

// Location is opt-in (issue #129): a fresh profile assumes no country or region, so nothing is
// hidden by place until you say your citizenship or where you are based. Profiles saved with the old default, which
// assumed APAC, are moved to the neutral one; regions you typed yourself are kept.
const OLD_DEFAULT_REGIONS = ['worldwide', 'anywhere', 'global', 'apac', 'asia', 'asia pacific', 'southeast asia'];
export function upgradeProfile(p: P): Profile {
  const out: Profile & { usAuthorized?: boolean } = { ...DEFAULT_PROFILE, ...p, where: whereOf(p) };
  if (Array.isArray(p?.regions) && p.regions.join('|') === OLD_DEFAULT_REGIONS.join('|')) out.regions = [];
  // The old "I can work for US employers" box forced US-only roles in. They are now one switch
  // of the Where filter, off until you turn it on.
  delete out.usAuthorized;
  return out;
}

// Broad words say nothing about a place: a listing limited to "Americas (global team)" must not
// count as open to you because "global" is in your regions.
const BROAD = new Set(['worldwide', 'anywhere', 'global', 'remote', 'international']);
const clean = (list: string[]) => [...new Set(list)].filter((m) => m && !BROAD.has(m));
/** Where you are: the country you are based in, its regions and any regions you added. */
function basedIn(profile: P) {
  const lives = norm(profile?.livesIn).trim();
  // Under every name a posting may use: "excluding US" is about someone in the United States (#359).
  const at = citizenOf({ citizenship: lives }), c = (at.length === 1 && at[0]) || lives;
  return clean([lives, ...countryNames(c), ...regionsFor(c), ...(profile?.regions ?? []).map((r) => norm(r).trim())]);
}
/** Where you can be hired from: the countries you are a citizen of and where you are (#255). */
export function placesOf(profile: P): string[] {
  return clean([...citizenOf(profile).flatMap((c) => [...countryNames(c), ...regionsFor(c)]), ...basedIn(profile)]);
}
/** The places an "except" rules you out by: where you are based, or your citizenship when that is all you gave. */
const excludedBy = (profile: P) => (norm(profile?.livesIn).trim() ? basedIn(profile) : placesOf(profile));
/** Whether the profile says anything about where you are. */
export const located = (profile: P) => judgeOf(profile).located;
const words = (list: string[]) => list.map((w) => w.trim().toLowerCase()).filter(Boolean);
const patterns = new Map<string, RegExp>(); // made once: the same few words are looked for in every title and place (#537)
const has = (text: string, w: string) => {
  let re = patterns.get(w);
  if (!re) {
    if (patterns.size > 5000) patterns.clear(); // places from location lines come by here too
    patterns.set(w, re = new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`));
  }
  return re.test(text);
};

/** Step 1: title and location wording. True if the posting is worth a Claude check. */
export function passesCodeFilter(p: PlacedJob & { title: string }, profile: SomeProfile): boolean {
  const title = norm(p.title);
  const inc = words(profile.include ?? []), exc = words(profile.exclude ?? []);
  const cats = profile.categories ?? [];
  if (cats.length) {
    const mine = categoriesOf(p.title).map((i) => itemAt(CATEGORIES, i).key);
    if (!mine.some((k) => cats.includes(k))) return false;
  }
  if (inc.length && !inc.some((w) => has(title, w))) return false;
  if (exc.some((w) => has(title, w))) return false;
  if (unsuited(p.title, profile)) return false;
  if (p.workplace === 'onsite' || p.workplace === 'hybrid') return false;
  const loc = norm(p.location);
  if (/\b(on-?site|in[- ]office|in[- ]person|hybrid)\b/.test(loc)) return false;
  return true;
}

const OPEN_WORDS = /\b(worldwide|anywhere|global(?:ly)?|international|all countries|any country)\b/i;
/** An exclusion with no place before it ("Remote, excluding US") leaves every other place open (#359). */
const openBefore = (inc: string) => !/[a-z]/i.test(inc) || OPEN_WORDS.test(inc);
const AMBIGUOUS_REV = new Set(['pacific', 'atlantic', 'north', 'south', 'east', 'west', 'central']);
const OTHER_SCOPES = new Set<string>(['worldwide', 'unclear', 'onsite_or_hybrid']);

// ---------- one reading of where a role can be done from ----------
// The Where filter, the chip, Matches and "Help me choose" all go by judge(), so a role is never home in one and
// closed to you in another (#450).

/** Your places, as places.ts names them, and the words you typed that it does not know. */
interface MyPlaces { keys: Set<string>; words: string[] }
const myPlaces = (list: string[]): MyPlaces => {
  const keys = new Set<string>(), words: string[] = [];
  for (const m of list) {
    // Your own country is Georgia when you say so; in a location line that is the US state.
    const named = m === 'georgia' ? [] : placesNamed(m === 'us' ? 'US' : m);
    if (!named.length) { keys.add(m); words.push(m); }
    for (const p of named) { keys.add(p.key); if (p.kind === 'country') for (const r of regionKeys(p.where)) keys.add(r); }
  }
  return { keys, words };
};
/** open: from anywhere. here: where you are. passport: a country you are a citizen of. unknown: a place not known here. */
type Judged = 'open' | 'here' | 'passport' | 'us' | 'unknown' | 'elsewhere';
const US_KEYS = new Set(['united states', 'north america', 'americas']);
/** A label or a limit may say "us" in small letters; in a list of places it is the country. */
const capsUS = (r: string) => r.replace(/\bus\b/g, 'US');

/** One judge for a list of places, any one of which will do. */
function placeJudge(profile: P) {
  const all = myPlaces(placesOf(profile)), here = norm(profile?.livesIn).trim() ? myPlaces(basedIn(profile)) : all, out = myPlaces(excludedBy(profile));
  // Once a place is read, only that one is compared: "south africa" is not "africa" (#458).
  const within = (r: string, { keys, words }: MyPlaces, named: ReturnType<typeof placesNamed>) => named.some((p) => keys.has(p.key) || (p.kind === 'region' && !AMBIGUOUS_REV.has(p.key) && [...keys].some((k) => has(k, p.key))))
    || words.some((m) => has(r, m) || (!named.length && !AMBIGUOUS_REV.has(r) && has(m, r)));
  const one = (text: string): Judged => {
    const named = placesNamed(capsUS(text)), r = norm(text).trim();
    if (OPEN_WORDS.test(r) && !named.length) return 'open';
    if (within(r, here, named)) return 'here';
    if (within(r, all, named)) return 'passport';
    return named.some((p) => US_KEYS.has(p.key)) ? 'us' : named.length || AMBIGUOUS_REV.has(r) ? 'elsewhere' : 'unknown';
  };
  return (places: string[]): Judged => {
    const found = new Set<Judged>();
    for (const r of places) {
      if (!EXCLUDE_SPLIT.test(r)) { found.add(one(r)); continue; }
      const [inc = '', exc] = r.split(EXCLUDE_SPLIT);
      // "US, except California" leaves the US in: only whole countries and regions rule you out.
      if (exc && within(norm(exc), out, placesNamed(capsUS(exc), { whole: true }))) return 'elsewhere';
      found.add(openBefore(inc) ? 'open' : one(inc));
    }
    const [first] = found;
    if (first && found.size === 1) return first;
    return (['here', 'passport', 'us', 'unknown'] as const).find((k) => found.has(k)) ?? 'elsewhere';
  };
}

/** The judge of a profile, made once (#537). A changed profile is a new object, never the old one with other fields. */
const judges = new WeakMap<SomeProfile, { of: ReturnType<typeof placeJudge>; located: boolean }>();
function judgeOf(profile: P) {
  let j = profile ? judges.get(profile) : undefined;
  if (!j) { j = { of: placeJudge(profile), located: placesOf(profile).length > 0 }; if (profile) judges.set(profile, j); }
  return j;
}

/** Where one role can be done from, from its label and the limit read from its text. Not for office roles. */
function judge(l: WorldwideLabel, job: PlacedJob | null | undefined, profile: P): Judged | 'unstated' {
  const owner = l.source === 'owner' && l.src !== 'text', limit = job?.limit;
  const places = !OTHER_SCOPES.has(l.scope), listed = places ? (l.regions ?? []).map((r) => r.trim()).filter(Boolean) : [];
  const limited = limit?.where && !owner ? limit.where.split(/,\s*/).filter(Boolean) : [];
  if (!listed.length && !limited.length) return l.scope === 'worldwide' ? 'open' : places ? 'unknown' : 'unstated';
  const { of } = judgeOf(profile);
  // When the location line itself sets the limit, the two are one list, read twice.
  if (!limited.length || (listed.length && l.src === 'text' && remoteLimit({ location: job?.location }))) return of(listed);
  if (!listed.length) return of(limited);
  // Otherwise they are two rules, and a role has to pass both (#369): "EMEA" and "must live in
  // Germany" is Germany. A label with only a city in it ("Lyon") says nothing against the limit.
  const a = of(listed), b = of(limited);
  if (b === 'elsewhere' || a === 'unknown' || a === 'open') return b;
  if (a === 'elsewhere' || b === 'open' || b === 'unknown') return a;
  return (['us', 'passport'] as const).find((k) => a === k || b === k) ?? 'here';
}

/**
 * Can this person apply, from a worldwide label: 'yes', 'maybe' or 'no'.
 * Facts about the job come from the label and, where the role itself is given, the limit read from its
 * text (job.limit); the person's side comes from the profile. What is not known is a maybe.
 */
export function eligibility(label: WorldwideLabel, profile: P, job?: PlacedJob | null): Eligible;
export function eligibility(label: WorldwideLabel | null | undefined, profile: P, job?: PlacedJob | null): Eligible | null;
export function eligibility(label: WorldwideLabel | null | undefined, profile: P, job: PlacedJob | null = null): Eligible | null {
  if (!label) return null;
  if (label.scope === 'onsite_or_hybrid') return 'no';
  const k = judge(label, job, profile);
  if (k === 'open') return 'yes';
  // No country or region set: a place limit is shown, not used to rule the role out (#129).
  if (!located(profile)) return 'maybe';
  // A citizen may work there, but a role can still ask you to live there: maybe, once you have
  // said you are based somewhere else.
  return k === 'here' ? 'yes' : k === 'elsewhere' || (k === 'us' && !whereOf(profile).us) ? 'no' : 'maybe';
}

// ---------- the Where filter: worldwide first ----------
// Most "remote" roles are remote inside one country. The Where filter shows only roles open
// worldwide unless you turn on more: US-only roles, roles limited to where you live, roles that
// do not say. "Anywhere" shows every remote role. Every list uses it, so none disagree.
export const DEFAULT_WHERE: Where = { mode: 'worldwide', us: false, home: false, unstated: false };
export const whereOf = (profile: P): Where => ({ ...DEFAULT_WHERE, ...(profile?.where ?? {}) });
/**
 * Where one role can be done from, in one word, from every source together: the label (the
 * owner's, Claude's, or one read from the location line), and the limit read from the location
 * and the description (facts.ts). A limit anywhere wins over a worldwide label, except the
 * owner's: a role that says "France only" in its text is not worldwide.
 *   worldwide: open from anywhere (or "worldwide except" places that are not yours)
 *   unstated:  the posting does not say where it can be done from
 *   home:      limited to places that include a country you are a citizen of, or where you are
 *   us:        limited to the United States or North America
 *   elsewhere: limited to other countries or regions, excludes yours, or a place not known here
 *   office:    office or hybrid
 * job: { label, location, workplace, limit } (label null = read the location line).
 */
export function reachKind(job: PlacedJob | null | undefined, profile: P): Reach {
  if (job?.workplace === 'onsite' || job?.workplace === 'hybrid') return 'office';
  const l = job?.label ?? textLabel(job ?? {});
  if (l.scope === 'onsite_or_hybrid') return 'office';
  const k = judge(l, job, profile);
  return k === 'open' ? 'worldwide' : k === 'here' || k === 'passport' ? 'home' : k === 'unknown' ? 'elsewhere' : k;
}

/** Whether roles limited to your own countries show. For a US citizen the US-only switch is the same one (#255). */
export const homeOn = (profile: P) => { const w = whereOf(profile); return w.home || (w.us && isUSCitizen(profile)); };

/** Whether the Where filter shows a role of this kind. Office roles go by the remote-only toggles. */
export function whereShows(kind: Reach, profile: P): boolean {
  const w = whereOf(profile);
  if (w.mode === 'anywhere' || kind === 'worldwide' || kind === 'office') return true;
  return (kind === 'unstated' && w.unstated) || (kind === 'us' && w.us) || (kind === 'home' && homeOn(profile));
}

/** The Where filter in words, for counts and notes. */
export const WHERE_KINDS = {
  us: 'US-only',
  home: 'limited to your own countries',
  elsewhere: 'limited to other countries or regions',
  unstated: 'not saying where',
};

// "US (Global team)", "Global HQ: Austin", "Anywhere in Canada": the place is what is left without these.
const GLOBAL_TEAM = /\b(?:any ?where\s+(?:in|within)|(?:global(?:ly)?|international)(?:\s+(?:team|hq|headquarters|company|remote))?)\b/gi;

/**
 * A stand-in label read from a role's location line only, for roles Claude or the owner has not
 * checked yet. Marked src: 'text' so it is shown as unverified and never counted as checked.
 */
export function textLabel(p: PlacedJob): WorldwideLabel {
  const loc = (p.location ?? '').trim();
  if (p.workplace === 'onsite' || p.workplace === 'hybrid' || /\b(on-?site|in[- ]office|in[- ]person|hybrid)\b/i.test(loc)) return { scope: 'onsite_or_hybrid', regions: [], src: 'text' };
  // "Anywhere except the US" is not open to someone in the US: an exclusion keeps the whole line
  // as one place, so reachKind and eligibility read both sides of it.
  const excludes = EXCLUDE_SPLIT.test(loc);
  if (openLine(loc)) return { scope: 'worldwide', regions: [], src: 'text' };
  const rest = loc.replace(/\b(remote|fully remote|remote[- ]first|work from home|wfh|distributed)\b/gi, ' ').replace(excludes ? /$^/ : GLOBAL_TEAM, ' ').replace(/[()\-–—:]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!rest) return { scope: 'unclear', regions: [], src: 'text' };
  if (excludes) return { scope: 'regions', regions: [rest.replace(/^[\s,;/|]+/, '').replace(/\s*,\s*(?=(?:except|exclud|not in|outside))/i, ' ')], src: 'text' };
  return { scope: 'regions', regions: rest.split(/[;/|]|\s+or\s+|\s+and\s+/i).map((r) => r.replace(/^[\s,]+|[\s,]+$/g, '')).filter(Boolean), src: 'text' };
}

/** Whether a labelled posting goes on to fit scoring. */
export function worthScoring(label: WorldwideLabel, profile: SomeProfile, job: PlacedJob | null = null): boolean | undefined {
  const e = eligibility(label, profile, job);
  if (e === 'yes') return true;
  if (e === 'maybe') return label.scope === 'unclear' || !located(profile) ? profile.scoreUnclear : whereOf(profile).us || homeOn(profile);
  return false;
}

const LOCATION_HINT = /\b(remote|location|located|based|countr(y|ies)|time ?zones?|hours|region|eligib|authori[sz]|visa|sponsor|reside|residen|anywhere|worldwide|global|international|relocat|on-?site|office|hybrid|payroll|employer of record|contractor)\b/i;

/**
 * Shortens a long description for the worldwide check: the start, every sentence that talks
 * about location or eligibility, and the end, where those rules often sit.
 */
export function locationExcerpt(text: string | null | undefined, max = 4000): string {
  const t = (text ?? '').replace(/\s+\n/g, '\n').trim();
  if (t.length <= max) return t;
  const head = t.slice(0, 900), tail = t.slice(-900);
  const middle = t.slice(900, -900).split(/(?<=[.!?\n])\s+/).filter((s) => LOCATION_HINT.test(s));
  let mid = '';
  for (const s of middle) { if (mid.length + s.length > max - 1900) break; mid += s + ' '; }
  return `${head}\n[…]\n${mid.trim()}\n[…]\n${tail}`;
}

/** Shortens a description for fit scoring: the start carries the role, the stack and the level. */
export function fitExcerpt(text: string | null | undefined, max = 6000): string {
  const t = (text ?? '').trim();
  return t.length <= max ? t : t.slice(0, max - 600) + '\n[…]\n' + t.slice(-600);
}

/** A short stable hash of the profile parts that change fit scores. */
export async function profileHash(profile: Profile): Promise<string> {
  const basis = JSON.stringify([profile.about.trim(), [...profile.stack].sort(), norm(profile.livesIn), false, /* was usAuthorized: kept so earlier scores stay current */ ...(profile.categories?.length ? [[...profile.categories].sort()] : []),
    // Later parts are named and only there once set, so scores made before them stay current.
    ...(['citizenship', 'languages', 'level', 'urgency'] as const).filter((k) => profile[k]?.length).map((k) => `${k}:${[profile[k]].flat().map(norm).sort().join(',')}`)]);
  return shortHash(basis);
}
