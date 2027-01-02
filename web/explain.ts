// Why a role is (or is not) recommended (issue #168), kept apart in four kinds so you can tell
// them apart: where you can work from (eligibility), what the posting itself says (facts),
// what you asked for (your profile), and Claude's opinion (model judgment). No AI here and no
// DOM: the Matches and Opportunities views render what these return.

import { eligibility, textLabel, located, placesOf } from './filters.ts';
import { placesNamed } from './places.ts';
import { citizenOf, countryLabel } from './seeker.ts';
import { categoriesOf, CATEGORIES } from './categories.ts';
import { SENIORITY_LABEL, EMPLOYMENT_LABEL, salaryText } from './facts.ts';
import { itemAt } from './sure.ts';
import type { AiLabel, Day, Eligible, Fit, PlacedJob, PostingBrief, SomeProfile, WorldwideLabel } from './types.ts';

type P = SomeProfile | null | undefined;
/** Any label: one an AI service or the owner made says more than one read from the location line. */
type AnyLabel = WorldwideLabel & Partial<Pick<AiLabel, 'evidence' | 'model'>>;
export type LabelSource = 'text' | 'owner' | 'claude';

/** Who said where a role can be done from: the owner, Claude, or only the location line. */
export const labelSource = (l: WorldwideLabel | null | undefined): LabelSource | null => (!l ? null : l.src === 'text' ? 'text' : l.source === 'owner' ? 'owner' : 'claude');
const SOURCE_TEXT: Record<LabelSource, string> = { text: 'Read from the location line only; not checked', owner: 'Checked by the owner', claude: 'Checked by Claude' };

const placeText = (l: WorldwideLabel) => (l.scope === 'worldwide' ? 'worldwide' : l.scope === 'unclear' ? 'not stated'
  : l.scope === 'onsite_or_hybrid' ? `office or hybrid${l.regions?.length ? ` (${l.regions.join(', ')})` : ''}` : (l.regions ?? []).join(', ') || l.scope.replace(/_/g, ' '));

export interface WhereReason { e: Eligible | null; text: string; evidence: string; src: LabelSource | null; srcText: string }
/**
 * Where a role can be done from, against your profile: { e: yes|maybe|no, text, evidence,
 * src, srcText }. With no checked label the location line stands in, marked as such.
 */
export function whereReason(label: AnyLabel | null | undefined, profile: P, p: PlacedJob | null = null): WhereReason {
  const l: AnyLabel | null = label ?? (p ? textLabel(p) : null);
  if (!l) return { e: null, text: 'Not known where it can be done from.', evidence: '', src: null, srcText: '' };
  const e = eligibility(l, profile, p);
  const src = labelSource(l);
  // A limit in the posting's own words counts besides the label, as in the Where filter (#450).
  const said = src !== 'owner' && p?.limit?.where || null, free = l.scope === 'worldwide' || l.scope === 'unclear';
  const mine = placesOf(profile);
  const cit = citizenOf(profile).map(countryLabel).join(' and ');
  const you = profile?.livesIn ? `you work from ${profile.livesIn}` : cit ? `you are a citizen of ${cit === 'US' ? 'the US' : cit}` : mine.length ? `your regions are ${mine.join(', ')}` : '';
  const place = said && free ? said : said && src !== 'text' && !placeText(l).toLowerCase().includes(said.toLowerCase()) ? `${placeText(l)}, and to ${said} in the posting` : placeText(l);
  // "Austin, TX" is in your country, and may still not be where you live.
  const named = placesNamed(place), within = named.length > 0 && !placesNamed(place, { whole: true }).length;
  let text: string;
  if (said && free && l.scope === 'worldwide' && e === 'no') text = `Read as open worldwide, but the posting limits it to ${said}; ${you}.`;
  else if (l.scope === 'worldwide' && !said) text = 'Open worldwide.';
  else if (l.scope === 'unclear' && !said) text = 'The posting does not say where you can work from.';
  else if (l.scope === 'onsite_or_hybrid') text = `Office or hybrid${l.regions?.length ? ` in ${l.regions.join(', ')}` : ''}: not remote.`;
  else if (!located(profile)) text = `Limited to ${place} (set your citizenship in ⚙ Preferences to check it).`;
  else if (e === 'yes') text = !profile?.livesIn && cit ? `Limited to ${place}, and ${you}. Check whether it also asks you to live there.` : within ? `Limited to ${place}, in ${named.map((x) => x.where.replace(/^United/, 'the United')).join(', ')}; ${you}. Check whether you have to live in that place.` : `Limited to ${place}, which includes where ${you}.`;
  else if (e === 'maybe' && !named.length) text = `Limited to ${place}. Borderless does not know which country that is, so check it yourself${you ? `; ${you}` : ''}.`;
  else if (e === 'maybe') text = cit ? `Limited to ${place}. Your citizenship may let you work there; check whether it also asks you to live there.` : `Limited to ${place}: counted as maybe because you turned on US-only roles.`;
  else text = `Limited to ${place}; ${you}.`;
  const evidence = src === 'text' ? (p?.location ? `Location: “${p.location}”` : 'No location given.') : l.evidence ? `“${l.evidence}”` : 'The posting does not say.';
  const by = src === 'claude' ? `${SOURCE_TEXT.claude}${l.model ? ` (${l.model}` : ''}${l.confidence ? `${l.model ? ', ' : ' ('}${l.confidence} confidence)` : l.model ? ')' : ''}` : src ? SOURCE_TEXT[src] : '';
  return { e, text, evidence, src, srcText: by };
}

export type StaleWhy = 'posting' | 'profile' | 'both';
export interface StaleFit { fit: Fit; why: StaleWhy }
/**
 * Fit scores made for an earlier version of a posting or of your profile (a fit is kept under
 * id:postingHash:profileHash). They are never used as current; Matches shows them as out of
 * date with the reason. Map of posting id → { fit, why: 'posting' | 'profile' | 'both' }.
 */
export function staleFits(fits: Map<string, Fit>, byId: Map<number, { id: number; hash: string }>, profHash: string): Map<number, StaleFit> {
  const out = new Map<number, StaleFit>();
  for (const [key, fit] of fits) {
    const [id, hash, ph] = key.split(':');
    const p = byId.get(Number(id));
    if (!p || (p.hash === hash && ph === profHash)) continue;
    if (fits.has(`${id}:${p.hash}:${profHash}`)) continue;
    const why = p.hash !== hash && ph !== profHash ? 'both' : p.hash !== hash ? 'posting' : 'profile';
    const had = out.get(p.id);
    if (!had || String(fit.at ?? '') > String(had.fit.at ?? '')) out.set(p.id, { fit, why });
  }
  return out;
}
export const STALE_WHY: Record<StaleWhy, string> = { posting: 'the posting changed', profile: 'your profile changed', both: 'the posting and your profile changed' };

/**
 * What the posting itself says, and what it leaves out. `brief` is the posting's facts and
 * dates (links.ts); without it only the first-seen day is known.
 */
export function postingFacts(p: { firstSeen?: Day | null } | null | undefined, brief: PostingBrief | null | undefined) {
  const f = brief?.facts ?? null;
  const known: string[] = [], missing: string[] = [];
  if (brief?.posted) known.push(`${brief.postedSource === 'first_seen' ? 'First seen' : brief.postedApprox ? 'Posted about' : 'Posted'} ${brief.posted}`);
  else if (p?.firstSeen) { known.push(`First seen ${p.firstSeen}`); if (brief) missing.push('no posted date'); }
  if (!f) return { known, missing, loaded: !!brief };
  if (f.limit) known.push(`Remote limited to ${f.limit.where}`);
  if (f.seniority) known.push(SENIORITY_LABEL[f.seniority]); else missing.push('seniority');
  if (f.years) known.push(`${f.years}+ years asked`); else missing.push('years of experience');
  if (f.salary) known.push(salaryText(f.salary)); else missing.push('pay');
  if (f.type) known.push(EMPLOYMENT_LABEL[f.type]); else missing.push('employment type');
  return { known, missing, loaded: true };
}

/** How the role meets what you asked for in your profile (role types, title words). */
export function preferenceReasons(p: { title: string }, profile: P): string[] {
  const out: string[] = [];
  const cats = profile?.categories ?? [];
  const mine = categoriesOf(p.title).map((i) => itemAt(CATEGORIES, i));
  if (cats.length) {
    const hit = mine.filter((c) => cats.includes(c.key)).map((c) => c.label);
    out.push(hit.length ? `Role type you want: ${hit.join(', ')}` : 'Not one of the role types you want');
  } else out.push(mine.length ? `Role type: ${mine.map((c) => c.label).join(', ')} (you have not picked role types)` : 'No role type read from the title');
  const inc = (profile?.include ?? []).filter((w) => w && String(p.title).toLowerCase().includes(w.toLowerCase()));
  if (inc.length) out.push(`Title has “${inc.join('”, “')}”`);
  if (profile?.stack?.length) {
    const s = profile.stack.filter((t) => new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(p.title));
    if (s.length) out.push(`Title names your ${s.join(', ')}`);
  }
  return out;
}

/** reason: one of report.ts's reasons. */
export interface Contradiction { text: string; source: string; reason: string }
/**
 * Where two sources disagree (a contradiction is shown, never resolved silently): a label that
 * says worldwide against a posting that limits remote work to a place, or a remote label for a
 * role the board marks as office or hybrid. Each has its sources and a report reason.
 */
export function contradictions(label: WorldwideLabel | null | undefined, p: PlacedJob | null | undefined, brief: PostingBrief | null | undefined): Contradiction[] {
  const out: Contradiction[] = [];
  const src = labelSource(label);
  if (!label || src === 'text') return out;
  const by = src === 'owner' ? 'The owner' : 'Claude';
  const lim = brief?.facts?.limit;
  if (label.scope === 'worldwide' && lim) {
    out.push({ text: `${by} read it as open worldwide, but the posting limits remote work to ${lim.where}.`, source: `From the ${{ description: 'description', title: 'job title', location: 'location line' }[lim.from ?? 'location']}: “${lim.quote}”`, reason: 'country_limited' });
  }
  if (label.scope !== 'onsite_or_hybrid' && (p?.workplace === 'onsite' || p?.workplace === 'hybrid')) {
    out.push({ text: `${by} read it as remote, but the job board marks it ${p.workplace}.`, source: 'From the job board’s own workplace field', reason: p.workplace });
  }
  return out;
}

export type MatchState = 'good' | 'ok' | 'low' | 'stale' | 'unscored' | 'unknown' | 'ineligible';
export interface MatchParts { label?: WorldwideLabel | null; fit?: Pick<Fit, 'score'> | null; stale?: unknown; profile: P; p?: PlacedJob | null }
/**
 * The one state a role is shown in, so they look different: ineligible (the place rules you
 * out), good / ok / low (a current score), stale (only an out-of-date score), unknown (no one
 * has checked where it can be done from) or unscored (checked and open to you, not scored).
 */
export function matchState({ label, fit, stale, profile, p }: MatchParts): MatchState {
  const l = label ?? (p ? textLabel(p) : null);
  if (l && eligibility(l, profile, p) === 'no') return 'ineligible';
  if (fit) return fit.score >= 80 ? 'good' : fit.score >= 60 ? 'ok' : 'low';
  if (stale) return 'stale';
  if (!label || labelSource(label) === 'text') return 'unknown';
  return 'unscored';
}
export const STATES: Record<MatchState, [name: string, tip: string]> = {
  good: ['Strong fit', 'Scored 80 or more against your current profile'],
  ok: ['Worth a look', 'Scored 60 to 79 against your current profile'],
  low: ['Low fit', 'Scored under 60 against your current profile'],
  stale: ['Score out of date', 'Scored for an earlier version of the posting or your profile; not used until it is scored again'],
  unscored: ['Not scored', 'Location checked and open to you; not scored against your profile yet'],
  unknown: ['Location unchecked', 'No one has checked where this role can be done from; the badge is read from the location line'],
  ineligible: ['Not open to you', 'The place it is limited to does not match where you can work from'],
};
