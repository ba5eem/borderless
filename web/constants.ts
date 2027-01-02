// Words, orders and small sums that the desktop and the phone layout both use (#538). One copy, so a word changed here
// changes in both.

import { CATEGORIES } from './categories.ts';
import { MON } from './dom.ts';
import type { Company } from './types.ts';

export { MON };

export const monLabel = (ym: string) => `${MON[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;
/** The letter of a month, for an axis. */
export const monLetter = (ym: string) => MON[+ym.slice(5, 7) - 1]?.charAt(0) ?? '';
export const SIZES = ['1-10', '11-50', '51-250', '251-1000', '1001-5000', '5001-10000', '10000+', 'unknown'];
export const STATUS: Record<string, { label: string; tiny: string; sk: string }> = {
  source_verified_worldwide: { label: 'Source-verified worldwide', tiny: 'Sourced', sk: 'ok' },
  requires_verification: { label: 'Requires verification', tiny: 'Unproven', sk: 'req' },
  likely_region_restricted: { label: 'Likely region-restricted', tiny: 'Regional', sk: 'reg' },
};
export const statusCls = (c: Company) => `k-${c.conf} s-${(c.status && STATUS[c.status]?.sk) ?? 'req'}`;
// Borderless is remote-only: hybrid companies are left out by the scanner (curate.ts, issue #63).
// Remote-friendly companies stay, labelled, because some of their roles are remote; their
// office and hybrid roles are hidden by the "Remote only" toggle on the roles list.
export const REMOTE: Record<string, string> = { fully_remote: 'Fully remote', remote_first: 'Remote-first', remote_friendly: 'Remote-friendly (some roles remote)', hybrid: 'Hybrid' };
export const REMOTE_FILTER: [string, string][] = [['all', 'Any remote model'], ['remote', 'Fully remote or remote-first'], ['remote_friendly', 'Remote-friendly (some roles)'], ['unknown', 'Model not stated']];
export const CAT_LABEL: Record<string, string> = Object.fromEntries(CATEGORIES.map((c) => [c.key, c.label]));
export const FLAGS: Record<string, string> = {
  worldwide_evidence_older_than_2024: 'Worldwide evidence is older than 2024; policy may have changed',
  worldwide_region_but_source_policy_is_hybrid_review_needed: 'Source says region "worldwide" but policy "hybrid": contradictory, review needed',
  worldwide_region_but_source_policy_is_remote_friendly_review_needed: 'Region "worldwide" but only "remote-friendly"; worldwide roles may be the exception',
  large_enterprise_remote_roles_often_country_specific: 'Large enterprise with list-only evidence; remote roles are usually tied to a country',
  company_size_unknown: 'Company size is unknown in the source list',
  jobs_url_is_homepage_no_careers_page_found: 'Jobs URL is the homepage; no careers page found',
  no_direct_careers_page_jobs_url_is_third_party_platform: 'No direct careers page; jobs URL is a third-party platform',
  merged_duplicate_rows: 'Merged from duplicate rows in the source list',
  website_uses_http: 'Website uses a legacy http:// URL',
};
export const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
/** The shade of a month's square, by how many roles were posted in it. */
export const bucket = (n: number) => (n <= 0 ? 0 : n === 1 ? 1 : n === 2 ? 2 : n <= 4 ? 3 : n <= 8 ? 4 : n <= 16 ? 5 : n <= 32 ? 6 : n <= 64 ? 7 : 8);
/** How long a search box rests before the list is drawn (#529). What is typed counts at once. */
export const TYPING_MS = 150;
