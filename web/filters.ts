// Free filters that run in the browser before anything is sent to Claude, and the rules that
// turn a job's worldwide label into "can this person apply" (PROJECT.md §15.4 step 2).

import { categoriesOf, CATEGORIES } from './categories.ts';
import { EXCLUDE_SPLIT, namesPlace, openLine } from './facts.ts';
import { citizenOf, countryNames, isUSCitizen, unsuited } from './seeker.ts';
import type { Eligible, PlacedJob, Profile, Reach, SomeProfile, Where, WorldwideLabel } from './types.ts';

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
const EU = 'austria|belgium|bulgaria|croatia|cyprus|czechia|czech republic|denmark|estonia|finland|france|germany|greece|hungary|ireland|italy|latvia|lithuania|luxembourg|malta|netherlands|poland|portugal|romania|slovakia|slovenia|spain|sweden';
const COUNTRY_REGIONS = ([
  [EU, ['europe', 'eu', 'emea']],
  ['united kingdom|uk|great britain|england|scotland|wales|norway|switzerland|iceland|serbia|ukraine|albania|bosnia and herzegovina|north macedonia|montenegro|moldova', ['europe', 'emea']],
  ['philippines|indonesia|vietnam|viet nam|thailand|malaysia|singapore|myanmar|cambodia|laos|brunei', ['apac', 'asia', 'asia pacific', 'southeast asia']],
  ['india|pakistan|bangladesh|sri lanka|nepal', ['apac', 'asia', 'asia pacific', 'south asia']],
  ['japan|south korea|korea|china|taiwan|hong kong|mongolia', ['apac', 'asia', 'asia pacific', 'east asia']],
  ['australia|new zealand', ['apac', 'asia pacific', 'oceania', 'anz']],
  ['united arab emirates|uae|saudi arabia|qatar|bahrain|kuwait|oman|israel|jordan|lebanon|turkey|türkiye', ['emea', 'middle east', 'mena']],
  ['egypt|morocco|tunisia|algeria', ['emea', 'africa', 'mena']],
  ['nigeria|kenya|south africa|ghana|uganda|rwanda|ethiopia|tanzania|senegal|cameroon|zimbabwe|zambia', ['emea', 'africa']],
  ['united states|usa|us|canada', ['north america', 'americas']],
  ['mexico', ['north america', 'americas', 'latam', 'latin america']],
  ['brazil|argentina|chile|colombia|peru|uruguay|paraguay|bolivia|ecuador|venezuela|costa rica|panama|guatemala|el salvador|honduras|nicaragua|dominican republic|puerto rico', ['americas', 'latam', 'latin america', 'south america']],
] as [string, string[]][]).map(([names, regions]): [RegExp, string[]] => [new RegExp(`^(?:${names})$`), regions]);

/** The regions a country is part of, e.g. Germany → Europe and EMEA, the Philippines → APAC. */
export function regionsFor(country: string | null | undefined): string[] {
  const c = (country ?? '').trim().toLowerCase();
  return c ? COUNTRY_REGIONS.find(([re]) => re.test(c))?.[1] ?? [] : [];
}
const clean = (list: string[]) => [...new Set(list)].filter((m) => m && !BROAD.has(m));
/** Where you are: the country you are based in, its regions and any regions you added. */
function basedIn(profile: P) {
  const lives = norm(profile?.livesIn).trim();
  // Under every name a posting may use: "excluding US" is about someone in the United States (#359).
  const at = citizenOf({ citizenship: lives }), c = at.length === 1 ? at[0] : lives;
  return clean([lives, ...countryNames(c), ...regionsFor(c), ...(profile?.regions ?? []).map((r) => norm(r).trim())]);
}
/** Where you can be hired from: the countries you are a citizen of and where you are (#255). */
export function placesOf(profile: P): string[] {
  return clean([...citizenOf(profile).flatMap((c) => [...countryNames(c), ...regionsFor(c)]), ...basedIn(profile)]);
}
/** The places an "except" rules you out by: where you are based, or your citizenship when that is all you gave. */
const excludedBy = (profile: P) => (norm(profile?.livesIn).trim() ? basedIn(profile) : placesOf(profile));
/** Whether the profile says anything about where you are. */
export const located = (profile: P) => placesOf(profile).length > 0;
const words = (list: string[]) => list.map((w) => w.trim().toLowerCase()).filter(Boolean);
const has = (text: string, w: string) => new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`).test(text);

/** Step 1: title and location wording. True if the posting is worth a Claude check. */
export function passesCodeFilter(p: PlacedJob & { title: string }, profile: SomeProfile): boolean {
  const title = norm(p.title);
  const inc = words(profile.include ?? []), exc = words(profile.exclude ?? []);
  const cats = profile.categories ?? [];
  if (cats.length) {
    const mine = categoriesOf(p.title).map((i) => CATEGORIES[i].key);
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

const US = /\b(us|u\.s\.|usa|united states|north america|americas)\b/i;
/** An exclusion with no place before it ("Remote, excluding US") leaves every other place open (#359). */
const openBefore = (inc: string | undefined) => !/[a-z]/i.test(inc ?? '') || OPEN_WORDS.test(inc!);
const AMBIGUOUS_REV = new Set(['pacific', 'atlantic', 'north', 'south', 'east', 'west', 'central']);

/**
 * Can this person apply, from a worldwide label: 'yes', 'maybe' or 'no'.
 * Facts about the job come from the label; the person's side comes from the profile.
 */
export function eligibility(label: WorldwideLabel | null | undefined, profile: P): Eligible | null {
  if (!label) return null;
  if (label.scope === 'worldwide') return 'yes';
  if (label.scope === 'onsite_or_hybrid') return 'no';
  if (label.scope === 'unclear') return 'maybe';
  // No country or region set: a place limit is shown, not used to rule the role out (#129).
  if (!located(profile)) return 'maybe';
  const regions = (label.regions ?? []).map(norm);
  const mine = placesOf(profile), out = excludedBy(profile);
  const matchesRegion = (r: string, m: string) => has(r, m) || (!AMBIGUOUS_REV.has(r) && has(m, r));
  // A citizen may work there, but a role can still ask you to live there: maybe, once you have
  // said you are based somewhere else.
  const here = norm(profile!.livesIn).trim() ? basedIn(profile) : mine;
  let byPassport = false;
  for (const r of regions) {
    if (EXCLUDE_SPLIT.test(r)) {
      const [inc, exc] = r.split(EXCLUDE_SPLIT);
      if (exc && out.some((m) => has(exc, m))) return 'no';
      // "Worldwide except X" is open to everyone else.
      if (openBefore(inc) || mine.some((m) => matchesRegion(inc.trim(), m))) return 'yes';
      continue;
    }
    // Whole words only: "us" must not match inside "australia".
    if (here.some((m) => matchesRegion(r, m))) return 'yes';
    if (mine.some((m) => matchesRegion(r, m))) byPassport = true;
  }
  if (byPassport) return 'maybe';
  if (whereOf(profile).us && regions.some((r) => !EXCLUDE_SPLIT.test(r) && US.test(r))) return 'maybe';
  return 'no';
}

// ---------- the Where filter: worldwide first ----------
// Most "remote" roles are remote inside one country. The Where filter shows only roles open
// worldwide unless you turn on more: US-only roles, roles limited to where you live, roles that
// do not say. "Anywhere" shows every remote role. Every list uses it, so none disagree.
export const DEFAULT_WHERE: Where = { mode: 'worldwide', us: false, home: false, unstated: false };
export const whereOf = (profile: P): Where => ({ ...DEFAULT_WHERE, ...(profile?.where ?? {}) });
const US_PLACE = /\b(us|u\.s\.?|usa|united states(?: of america)?|north america|americas)\b/i;
const OPEN_WORDS = /\b(worldwide|anywhere|global(?:ly)?|international|all countries|any country)\b/i;
// Region and country names a limit can be judged by. A city or state is not one of them.
const KNOWN_PLACES = new Set([...COUNTRY_REGIONS.flatMap(([re, regions]) => [...re.source.slice(4, -2).split('|'), ...regions]), 'u.s.', 'u.s']);
const knownPlace = (r: string) => [...KNOWN_PLACES].some((k) => has(r, k));
const LIMITED_SCOPES = new Set(['regional', 'single_country', 'regions']);

/**
 * Where one role can be done from, in one word, from every source together: the label (the
 * owner's, Claude's, or one read from the location line), and the limit read from the location
 * and the description (facts.ts). A limit anywhere wins over a worldwide label, except the
 * owner's: a role that says "France only" in its text is not worldwide.
 *   worldwide: open from anywhere (or "worldwide except" places that are not yours)
 *   unstated:  the posting does not say where it can be done from
 *   home:      limited to places that include a country you are a citizen of, or where you are
 *   us:        limited to the United States or North America
 *   elsewhere: limited to other countries or regions, or excludes yours
 *   office:    office or hybrid
 * job: { label, location, workplace, limit } (label null = read the location line).
 */
export function reachKind(job: PlacedJob | null | undefined, profile: P): Reach {
  const { label = null, limit = null } = job ?? {};
  if (job?.workplace === 'onsite' || job?.workplace === 'hybrid') return 'office';
  const l = label ?? textLabel(job ?? {});
  if (l.scope === 'onsite_or_hybrid') return 'office';
  const owner = l.source === 'owner' && l.src !== 'text';
  const listed = LIMITED_SCOPES.has(l.scope) ? (l.regions ?? []).map((r) => norm(r).trim()).filter(Boolean) : [];
  // A time zone is a place for this: where its people are.
  const limited = limit?.where && !owner ? norm(limit.where).replace('european time zones', 'europe').split(/,\s*/).filter(Boolean) : [];
  if (!listed.length && !limited.length) return l.scope === 'worldwide' ? 'worldwide' : LIMITED_SCOPES.has(l.scope) ? 'elsewhere' : 'unstated';
  const mine = placesOf(profile), out = excludedBy(profile);
  const matches = (r: string) => mine.some((m) => has(r, m) || (!AMBIGUOUS_REV.has(r) && has(m, r)));
  // Any one of these places will do.
  const oneOf = (places: string[]): 'worldwide' | 'home' | 'us' | 'elsewhere' => {
    let open = 0, home = false, us = false;
    for (const r of places) {
      if (EXCLUDE_SPLIT.test(r)) {
        const [inc, exc] = r.split(EXCLUDE_SPLIT);
        if (exc && out.some((m) => has(exc, m))) return 'elsewhere';
        if (openBefore(inc)) { open++; continue; }
        if (matches(inc.trim())) home = true;
        else if (US_PLACE.test(inc)) us = true;
        continue;
      }
      if (OPEN_WORDS.test(r)) { open++; continue; }
      if (matches(r)) home = true;
      else if (US_PLACE.test(r)) us = true;
    }
    if (open === places.length) return 'worldwide';
    return home ? 'home' : us ? 'us' : 'elsewhere';
  };
  // When the location line names a place, the limit was read from that same line: one list, read twice.
  const text = !label || label.src === 'text';
  if (!listed.length || !limited.length || (text && namesPlace(job?.location ?? ''))) return oneOf([...listed, ...limited]);
  // Otherwise they are two rules, and a role has to pass both (#369): "EMEA" and "must live in
  // Germany" is Germany. A label with only a city in it ("Lyon") says nothing against the limit.
  const a = oneOf(listed), b = oneOf(limited);
  if (b === 'elsewhere' || (a === 'elsewhere' && !listed.some(knownPlace))) return b;
  if (a === 'elsewhere' || b === 'worldwide') return a;
  return a === 'us' ? 'us' : b;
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
  return { scope: 'regions', regions: rest.split(/[,;/|]|\s+or\s+|\s+and\s+/i).map((r) => r.trim()).filter(Boolean), src: 'text' };
}

/** Whether a labelled posting goes on to fit scoring. */
export function worthScoring(label: WorldwideLabel, profile: SomeProfile): boolean | undefined {
  const e = eligibility(label, profile);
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
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(basis));
  return [...new Uint8Array(buf)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
}
