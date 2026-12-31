// Worldwide-hiring evidence for one company (issue #143): every source, newest first, with the
// dates around it, for the company detail. No numbers are made from it: the browser shows the
// excerpt, the source, its date and the confidence, and says in words what each one is worth.

import type { EvidenceFacts, EvidenceItem } from '../../web/types.ts';
import type { CompanyRow } from './types.ts';

const clip = (s: string | null | undefined, n: number) => { const t = String(s ?? '').trim(); return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t; };

/** Every worldwide-hiring source for a company, newest first, and the dates around them. */
export function evidenceFacts(row: Pick<CompanyRow, 'seed'>): EvidenceFacts {
  const w = row.seed?.worldwide_hiring ?? {};
  // The first one is the source Pulse shows (companyFacts in api.ts): `main` marks it.
  const list = (w.evidence ?? []).map((e, i): EvidenceItem => ({
    main: i === 0,
    url: e.url ?? null,
    source: e.source_name ?? null,
    type: e.source_type ?? null,
    text: clip(e.region_text, 240) || null,
    updated: e.source_updated_at ?? null,
  }));
  list.sort((a, b) => (b.updated ?? '').localeCompare(a.updated ?? ''));
  return {
    evidence: list,
    region: w.source_region ?? null,
    restrictions: (w.location_restriction_notes ?? []).map((n) => clip(typeof n === 'string' ? n : n?.text, 240)).filter(Boolean),
    checkedOn: w.evidence_checked_on ?? null,
    verifiedOn: w.borderless_verified_on ?? null,
  };
}

