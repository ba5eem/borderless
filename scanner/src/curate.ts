// Which companies Borderless leaves out, and why. Borderless lists remote employers whose
// hiring can be followed, so it drops:
//   - companies whose remote model is hybrid (remote-only, issue #63)
//   - companies with no job board and no careers page; a site's front page is not a
//     careers page, so checking it every hour tells nothing (issue #52)
//   - companies listed by hand in data/company_exclusions.json (issue #56)
//   - companies the US-citizen research (scripts/import_research.py) rejected as defunct, a
//     duplicate or not a real employer, or found not to hire remotely
// Companies the owner added by hand are their choice and stay. Employers research found are
// not: once the owner approves one in the review queue it follows the rules above like any
// other (issue #144). Ones research imported before that queue existed stay until reviewed.
// Excluded companies keep their rows and history but are not scanned or shown, like
// companies the owner removed in the admin.

import { isHomepage } from './pageroles.ts';
import type { BoardEntry, JobBoards, SeedCompany } from './types.ts';

export const BLOCKED = /HTTP (401|403|408|429|5\d\d)\b|fetch failed|timed? ?out|aborted|ECONN|ENOTFOUND|certificate/i;

export const REASONS = {
  hybrid: 'Hybrid, not remote',
  rejected: 'Rejected in research: defunct, a duplicate or not a real employer',
  not_remote: 'Not remote, by research checked against its own sources',
  no_careers_page: 'No job board or careers page',
};

/** True for a company the owner added by hand, or a research import not yet reviewed. */
export function ownersChoice(company: SeedCompany): boolean {
  if (!company.added_by_owner) return false;
  if (!String(company.added_via ?? '').startsWith('research')) return true;
  return !company.research_review;
}

/** The reason a company is left out, or null. */
export function exclusionReason(company: SeedCompany, boardEntry: BoardEntry | null | undefined, manual: Record<string, string> = {}): string | null {
  if (Object.hasOwn(manual, company.id)) return String(manual[company.id]);
  if (ownersChoice(company)) return null;
  if (company.remote_model?.value === 'hybrid') return REASONS.hybrid;
  const research = company.us_citizen_research;
  if (research?.status === 'Rejected') return REASONS.rejected;
  if (research?.status === 'Verified' && research.remote_scope === 'Not remote') return REASONS.not_remote;
  if (!boardEntry) return null; // not checked yet
  if ((boardEntry.boards ?? []).length) return null;
  const page = boardEntry.careers_page;
  if (page && !isHomepage(page.final_url || page.url)) return null;
  // A site that refused the check (bot protection, rate limits, outages) is not proof that
  // there is no careers page: keep it until a check gets through.
  const careersUrl = company.careers?.careers_url;
  if ((boardEntry.errors ?? []).some((e) => BLOCKED.test(e) && (!careersUrl || e.includes(careersUrl)))) return null;
  return REASONS.no_careers_page;
}

/** { id: reason } for every company left out. No prototype: `out[id]` is a reason or nothing, also for a company called "constructor" (#389). */
export function exclusions(companies: SeedCompany[], jobBoards: JobBoards, manual: Record<string, string> = {}): Record<string, string> {
  const out: Record<string, string> = Object.create(null);
  for (const c of companies) {
    const r = exclusionReason(c, Object.hasOwn(jobBoards, c.id) ? jobBoards[c.id] : null, manual);
    if (r) out[c.id] = r;
  }
  return out;
}
