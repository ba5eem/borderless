// Where a company hires and where one role can be done from, kept apart (issue #143).
//
// Company policy comes from dated evidence: a short excerpt, its source, the date the source
// was last updated, the day Borderless last looked at it and a confidence, each explained in
// words. There is no percentage: an undated, stale or low-confidence source says why it is weak
// instead of turning into a smaller number.
//
// A role's reach comes from the role itself, never from the company: Worldwide, Fits your
// location, Location restricted or Check requirements. An employer that says it hires
// worldwide can still post a Germany-only role, and both facts are shown.
//
// Headquarters is context only: where the company is registered says nothing about where it hires.

import { h, ext, host } from './dom.ts';
import { staleUpTo } from './age.ts';
import { placesOf, reachKind } from './filters.ts';
import type { CompanyFacts, Day, EvidenceFacts, EvidenceItem, Headquarters, JobFacts, SomeProfile } from './types.ts';

export type PolicyKey = 'worldwide' | 'regions' | 'unconfirmed' | 'unknown';
interface Policy { key: PolicyKey; label: string; short: string }
/** What a company says about where it hires, with its source and how far to trust it. */
export interface CompanyEvidence {
  policy: PolicyKey;
  label: string;
  short: string;
  excerpt: string | null;
  url: string | null;
  source: string | null;
  basis: string | null;
  updated: string | null;
  checkedOn: Day | null;
  verifiedOn: Day | null;
  confidence: string | null;
  age: 'fresh' | 'aging' | 'stale' | 'undated';
  notes: string[];
  others: EvidenceItem[];
}
export type ReachKey = 'worldwide' | 'fits' | 'restricted' | 'check';
export interface RoleReach { key: ReachKey; label: string; cls: string; why: string }
/** The parts of a role its reach is read from. */
export interface ReachJob { workplace?: string | null; location?: string | null; facts?: Partial<Pick<JobFacts, 'limit'>> | null }

export const POLICY: Record<string, Policy> = {
  source_verified_worldwide: { key: 'worldwide', label: 'Says it hires worldwide', short: 'Worldwide' },
  likely_region_restricted: { key: 'regions', label: 'Hires in some regions only', short: 'Some regions' },
  requires_verification: { key: 'unconfirmed', label: 'Worldwide hiring not confirmed', short: 'Unconfirmed' },
};
const NO_POLICY: Policy = { key: 'unknown', label: 'No hiring-policy evidence', short: 'No evidence' };

export const CONFIDENCE: Record<string, string> = {
  high: 'High confidence: the company’s own careers page or postings, checked by Borderless within 90 days.',
  // A profile's rating is from when the list was made, in December 2026, and does not follow the calendar: 2024 or later was medium.
  medium: 'Medium confidence: a profile of this company updated within about three years of when it was rated, or a check of its own pages more than 90 days old.',
  low: 'Low confidence: a profile of this company last updated more than about three years before it was rated, a company page not yet read, or a regional list.',
  unverified: 'Unverified: only a general list of remote companies names it. Nothing about this company in particular says where it hires.',
};
const FLAG_NOTES: Record<string, string> = {
  worldwide_region_but_source_policy_is_hybrid_review_needed: 'The source says “worldwide” but also “hybrid”: the two disagree.',
  worldwide_region_but_source_policy_is_remote_friendly_review_needed: 'The source says “worldwide” but only “remote-friendly”: worldwide roles may be the exception.',
  large_enterprise_remote_roles_often_country_specific: 'A large employer named only on a list: its remote roles are usually tied to a country.',
};

const years = (from: string | null, to: string | null | undefined) => {
  if (!from || !to) return null;
  const a = Date.parse(from.length === 7 ? from + '-01' : from), b = Date.parse(to);
  return Number.isFinite(a) && Number.isFinite(b) ? (b - a) / (365.25 * 86400000) : null;
};
/** "Dec 2023" from YYYY-MM-DD or YYYY-MM. */
export const monthYear = (d: string | null | undefined) => (d ? new Date(Date.parse((d.length === 7 ? d + '-01' : d.slice(0, 10)) + 'T00:00:00Z')).toLocaleString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');

/**
 * Company hiring-policy evidence: `c` is a Pulse company, `detail` the company detail's
 * `company` (every source, when loaded). Returns { policy, label, short, excerpt, url, source,
 * updated, checkedOn, verifiedOn, confidence, age: 'fresh' | 'aging' | 'stale' | 'undated',
 * notes: [string], others: [source] }.
 */
export function companyEvidence(c: Partial<CompanyFacts> | null | undefined, asOf: Day | null | undefined, detail: Partial<EvidenceFacts> | null | undefined = null): CompanyEvidence {
  const p = POLICY[c?.status as string] ?? NO_POLICY;
  const updated = c?.updated ?? null;
  const y = years(updated, asOf);
  const age = !updated ? 'undated' : asOf && updated <= staleUpTo(asOf) ? 'stale' : y === null || y < 1 ? 'fresh' : 'aging';
  const notes: string[] = [];
  if (age === 'undated') notes.push(c?.status ? 'Undated: the source gives no date, so it may describe an old policy.' : 'No source says where this company hires.');
  else if (age === 'stale') notes.push(`Stale: the source was last updated in ${monthYear(updated)}${y === null ? '' : `, more than ${Math.floor(y)} years before the last scan`}. Policies change; read the careers page before relying on it.`);
  else if (age === 'aging') notes.push(`The source was last updated in ${monthYear(updated)}, over a year ago.`);
  const sureness = CONFIDENCE[c?.conf ?? ''];
  if (sureness && c?.conf !== 'high') notes.push(sureness);
  for (const f of c?.flags ?? []) if (FLAG_NOTES[f]) notes.push(FLAG_NOTES[f]);
  for (const r of detail?.restrictions ?? []) notes.push(`Restriction noted: ${r}`);
  if (c?.ownerCheck?.on) notes.push(`Checked by the site owner on ${c.ownerCheck.on}${c.ownerCheck.note ? `: ${c.ownerCheck.note}` : ''}.`);
  else if (c?.status && !detail?.verifiedOn) notes.push('Not yet confirmed against the live careers page.');
  const all = detail?.evidence ?? [];
  const main = all.find((e) => e.main) ?? null;
  return {
    policy: p.key, label: p.label, short: p.short,
    excerpt: c?.quote || main?.text || null,
    url: c?.ev ?? main?.url ?? null,
    source: c?.src ?? main?.source ?? (c?.ev ? host(c.ev).replace(/\/.*/s, '') : null),
    basis: c?.basis ?? null,
    updated, checkedOn: detail?.checkedOn ?? null, verifiedOn: detail?.verifiedOn ?? null,
    confidence: c?.conf ?? null, age, notes,
    others: all.filter((e) => !e.main),
  };
}

/** A few words that hold without hover: "Worldwide · Oct 2023 · low". */
export function evidenceShort(ev: CompanyEvidence): string {
  return [ev.short, ev.updated ? monthYear(ev.updated) : ev.policy === 'unknown' ? null : 'undated', ev.confidence].filter(Boolean).join(' · ');
}

export const REACH: Record<ReachKey, { label: string; cls: string }> = {
  worldwide: { label: 'Worldwide', cls: 'r-ww' },
  fits: { label: 'Fits your location', cls: 'r-fit' },
  restricted: { label: 'Location restricted', cls: 'r-lim' },
  check: { label: 'Check requirements', cls: 'r-chk' },
};
const WORLDWIDE_LOC = /\b(worldwide|anywhere|global(ly)?|all countries|any country|international)\b/i;
const OFFICE = /\b(hybrid|on-?site|in[- ]office|in[- ]person)\b/i;
const norm = (s: unknown) => String(s || '').toLowerCase().trim();

/**
 * Where one role can be done from, from the role alone: { key, label, why }. `companyPolicy`
 * only adds context to the explanation; it never makes a role worldwide.
 */
export function roleReach(job: ReachJob | null | undefined, profile: SomeProfile | null | undefined, companyPolicy: string | null = null): RoleReach {
  const lim = job?.facts?.limit;
  const w = norm(job?.workplace), loc = String(job?.location || '');
  const said = companyPolicy === 'worldwide' ? ' The company’s policy says worldwide, but this role does not.' : '';
  if (w === 'hybrid' || w === 'onsite' || OFFICE.test(loc)) return { key: 'restricted', ...REACH.restricted, why: `Office or hybrid: tied to ${loc || 'an office'}.${said}` };
  if (lim) {
    const mine = placesOf(profile), kind = reachKind({ limit: lim }, profile);
    const quote = lim.quote ? ` “${lim.quote}”` : '';
    if (kind === 'home') return { key: 'fits', ...REACH.fits, why: `Limited to ${lim.where}, which is where you said you can work from.${profile?.citizenship ? ' Check whether it also asks you to live there.' : ''}${quote}` };
    if (kind === 'us' && profile?.where?.us) return { key: 'check', ...REACH.check, why: `Limited to ${lim.where === 'United States' ? 'the United States' : lim.where}. You turned on US-only roles; check whether it also asks you to live there.${quote}` };
    return { key: 'restricted', ...REACH.restricted, why: `${lim.where} only.${mine.length ? '' : ' Set your citizenship (⚙ Preferences) to see whether it fits you.'}${said}${quote}` };
  }
  if (WORLDWIDE_LOC.test(loc)) return { key: 'worldwide', ...REACH.worldwide, why: `The posting’s location says “${loc}”. Still read it for tax or time-zone conditions.` };
  return { key: 'check', ...REACH.check, why: `The posting does not say where it can be done from.${companyPolicy === 'worldwide' ? ' The company says it hires worldwide, which is not a promise for this role.' : ''} Read its requirements.` };
}

/** The reach chip for a job row: the label in words, the reason on hover and for screen readers. */
export function reachChip(job: ReachJob, profile: SomeProfile | null | undefined, companyPolicy?: string | null) {
  const r = roleReach(job, profile, companyPolicy);
  return h('span', { class: `fx reach ${REACH[r.key].cls}`, title: r.why }, r.label, h('span', { class: 'vh' }, `: ${r.why}`));
}

// Open or folded, for every company, until the page is left. Noted at the click too: `toggle` comes later, and a redraw may come first.
let evOpen = false;
/**
 * The evidence block next to Watch: what the company says in one line, and behind it (#422) the
 * excerpt, the source link, the dates, the reasons it may be weak, and older or other sources.
 * compact: a cell of Compare, short and never folded.
 */
export function evidenceBlock(ev: CompanyEvidence, { hq = null, compact = false }: { hq?: Headquarters | null; compact?: boolean } = {}) {
  const dates = [
    ev.updated ? `source updated ${ev.updated}` : ev.policy !== 'unknown' ? 'source undated' : null,
    ev.checkedOn ? `looked at ${ev.checkedOn}` : null,
    ev.verifiedOn ? `confirmed on the careers page ${ev.verifiedOn}` : null,
  ].filter(Boolean).join(' · ');
  // "Not confirmed" says it all; a claim keeps how far to trust it beside it.
  const claim = compact || ev.policy === 'worldwide' || ev.policy === 'regions';
  const head = [h('strong', null, ev.label),
      claim && ev.confidence ? h('span', { class: 'tag ' + (ev.confidence === 'high' || ev.confidence === 'medium' ? 'real' : 'unk') }, `${ev.confidence} confidence`) : null,
      claim && (ev.age === 'stale' || ev.age === 'undated') ? h('span', { class: 'tag part' }, ev.age) : null];
  const rest = [
    ev.excerpt ? h('p', { class: 'evq' }, `“${ev.excerpt}”`) : null,
    h('p', { class: 'evs mut' }, ev.url ? ext(ev.url, ev.source || 'Source') : 'No source link', dates ? ` · ${dates}` : ''),
    compact ? null : ev.notes.map((n) => h('p', { class: 'evn' }, n)),
    !compact && ev.others.length ? h('details', { class: 'evo' }, h('summary', null, `Other sources (${ev.others.length})`),
      h('ul', null, ev.others.map((o) => h('li', null, o.url ? ext(o.url, o.source || host(o.url)) : (o.source || 'Source'), o.text ? ` “${o.text}”` : '', h('span', { class: 'm mut' }, ` ${o.updated ?? 'undated'}`))))) : null,
    hq ? h('p', { class: 'evhq mut' }, `HQ ${[hq.city, hq.country].filter(Boolean).join(', ')}: context only, not where it hires.`) : null,
    compact ? null : h('p', { class: 'evr mut' }, 'Each role below says for itself: Worldwide, Fits your location, Location restricted or Check requirements.')];
  const cls = `evb p-${ev.policy} a-${ev.age}`;
  if (compact) return h('div', { class: cls }, h('div', { class: 'evh' }, head), rest);
  return h('details', { class: cls, open: evOpen, ontoggle: (e: Event & { target: HTMLDetailsElement }) => { if (e.target.isConnected && e.target.classList.contains('evb')) evOpen = e.target.open; } },
    h('summary', { class: 'evh', title: 'The source, its date and how far to trust it', onclick: (e: MouseEvent & { currentTarget: HTMLElement }) => { evOpen = !(e.currentTarget.parentElement as HTMLDetailsElement).open; } }, head), rest);
}
