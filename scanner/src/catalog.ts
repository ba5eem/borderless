// The catalog: companies.json and data/job_boards.json with the owner's changes from the admin
// (company_edits, milestone 6) applied on top. Both the hourly job and the admin load it
// from here, so a change made in the admin survives the next hourly reload.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { syncCatalog } from './sync.ts';
import { exclusions } from './curate.ts';
import { keepLastGood } from './discover.ts';
import { ownEntries } from './ownboards.ts';
import type { Day, IsoTime, Workplace } from '../../web/types.ts';
import type { BoardEntry, BoardOverride, CompanyLinks, JobBoards, Pool, Queryable, SeedCompany } from './types.ts';

/** The owner's own check of a company's worldwide status, as company_edits.worldwide holds it. */
export interface OwnerWorldwide {
  status: string;
  confidence: string;
  note?: string | null;
  evidence_url?: string | null;
  quote?: string | null;
  on: Day;
}
/** A row of company_edits: what the owner changed about one company. */
export interface CompanyEdit {
  company_id: string;
  added?: SeedCompany | null;
  discovery?: BoardEntry | null;
  removed_at?: Date | IsoTime | null;
  worldwide?: OwnerWorldwide | null;
  links?: CompanyLinks | null;
}
/** A company's entry in data/verifications.json. */
export interface Verification { verdict: string; on: Day; url?: string | null; quote?: string | null; regions?: string[] }

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const repoFile = (...p: string[]) => path.join(root, ...p);
export const jobBoardsPath = () => process.env.JOB_BOARDS_FILE || repoFile('data', 'job_boards.json');

export const readSeed = (): SeedCompany[] => JSON.parse(fs.readFileSync(repoFile('companies.json'), 'utf8')).companies;
export function readJobBoards(): JobBoards {
  const p = jobBoardsPath();
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')).companies ?? {} : {};
}

const readJson = <T>(p: string, fallback: { companies?: Record<string, T> }): { companies?: Record<string, T> } => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : fallback);
/** Companies left out by hand: { id: reason }. */
export const readManualExclusions = () => readJson<string>(repoFile('data', 'company_exclusions.json'), {}).companies ?? {};
/** Hand-checked corrections of found boards (see discover.ts applyOverride). */
export const readOverrides = () => readJson<BoardOverride>(repoFile('data', 'job_board_overrides.json'), {}).companies ?? {};
/** An employer's own rule about the office, which its postings leave out (#508). */
export interface OfficePolicy { workplace: Exclude<Workplace, 'remote'>; url: string; quote: string; checked_on: Day }
/** By board, as platform:token. */
export const readOfficePolicies = (): Record<string, OfficePolicy> => { const p = repoFile('data', 'office_policies.json'); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')).boards ?? {} : {}; };
/** Culture page, news feeds and headquarters per company, from `cli.js enrich`. */
export const companyLinksPath = () => process.env.COMPANY_LINKS_FILE || repoFile('data', 'company_links.json');
export const readCompanyLinks = () => readJson<CompanyLinks>(companyLinksPath(), {}).companies ?? {};

/** What the verification loop found on companies' own pages, merged by the owner (#302, docs/VERIFY-LOOP.md). */
export const readVerifications = () => readJson<Verification>(repoFile('data', 'verifications.json'), {}).companies ?? {};

export const WORLDWIDE_STATUSES = ['source_verified_worldwide', 'requires_verification', 'likely_region_restricted'];
export const CONFIDENCES = ['high', 'medium', 'low', 'unverified'];
// Flags about the old worldwide evidence; an owner check answers them.
const EVIDENCE_FLAGS = new Set([
  'worldwide_evidence_older_than_2024',
  'worldwide_region_but_source_policy_is_hybrid_review_needed',
  'worldwide_region_but_source_policy_is_remote_friendly_review_needed',
  'large_enterprise_remote_roles_often_country_specific',
]);

/** A company record with the owner's worldwide check applied. */
export function withOwnerCheck(company: SeedCompany, w: OwnerWorldwide): SeedCompany {
  const wh = company.worldwide_hiring ?? {};
  const evidence = w.evidence_url
    ? [{ url: w.evidence_url, source_name: 'Checked by the owner', source_type: 'owner_check', region_text: w.quote ?? '', source_updated_at: w.on }, ...(wh.evidence ?? [])]
    : wh.evidence ?? [];
  return {
    ...company,
    worldwide_hiring: {
      ...wh,
      status: w.status,
      confidence: w.confidence,
      basis: w.note || `Checked by the owner on ${w.on}.`,
      source_last_updated: w.on,
      borderless_verified_on: w.on,
      owner_check: { on: w.on, note: w.note ?? '', previous_status: wh.status ?? null, previous_confidence: wh.confidence ?? null },
      evidence,
    },
    data_quality_flags: (company.data_quality_flags ?? []).filter((f) => !EVIDENCE_FLAGS.has(f)),
  };
}

const FRESH_DAYS = 90; // how long a check counts as "high" (PROJECT.md §11)
/** Whether a check is recent enough for "high"; false for a date that is missing or cannot be read (#385). */
const isFresh = (on: Day | null | undefined, today: Day) => (Date.parse(today) - Date.parse(on ?? '')) / 86_400_000 <= FRESH_DAYS;
const today = (): Day => new Date().toISOString().slice(0, 10);

/** A seed record whose "high" check has grown old counts as medium, whenever the list was made (#393). */
export function withAge(company: SeedCompany, on: Day = today()): SeedCompany {
  const wh = company.worldwide_hiring;
  return wh?.confidence === 'high' && !isFresh(wh.borderless_verified_on, on) ? { ...company, worldwide_hiring: { ...wh, confidence: 'medium' } } : company;
}

const FOUND: Record<string, [status: string, says: string]> = {
  worldwide_confirmed: ['source_verified_worldwide', 'Its own pages say it hires worldwide'],
  regional_only: ['likely_region_restricted', 'Its own pages limit where it hires'],
  hybrid_or_onsite: ['likely_region_restricted', 'Its own pages ask people to be in an office'],
};
/** A company record with a check of its own pages applied. An older check stays, with less confidence. */
export function withVerification(company: SeedCompany, v: Verification, on: Day = today()) {
  const found = FOUND[v.verdict];
  if (!found) return company;
  const wh = company.worldwide_hiring ?? {}, [status, says] = found, fresh = isFresh(v.on, on);
  return {
    ...company,
    worldwide_hiring: {
      ...wh, status, confidence: fresh ? 'high' : 'medium',
      basis: `${says}${v.regions?.length ? `: ${v.regions.join(', ')}` : ''}. Checked on ${v.on}. Each role can still say otherwise.`,
      source_last_updated: v.on, evidence_checked_on: v.on, borderless_verified_on: v.on,
      evidence: [{ url: v.url, source_name: 'The company’s own page', source_type: 'company_page', region_text: v.quote, source_updated_at: v.on }, ...(wh.evidence ?? [])],
    },
    data_quality_flags: (company.data_quality_flags ?? []).filter((f) => !EVIDENCE_FLAGS.has(f)),
  };
}

/**
 * The board entry in use: the newer of the weekly re-check and the check the owner asked for.
 * Neither is typed in by hand (that is data/job_board_overrides.json, which goes over both), so the
 * newer one knows better, except where the weekly one could not tell: a page or board that did not
 * answer takes nothing away from what the owner's check found (#367). One that answers "not found" does.
 */
export function entryInUse(company: SeedCompany | undefined, mine: BoardEntry | null | undefined, file: BoardEntry | null | undefined): BoardEntry | null {
  if (!mine || !file) return mine ?? file ?? null;
  if ((mine.checked_on ?? '') >= (file.checked_on ?? '')) return mine;
  if (!company) return file;
  const weekly = { ...file, boards: file.boards ?? [] };
  const kept = keepLastGood(company, mine, weekly);
  if (kept === weekly) return file;
  const boards = kept.boards.filter((b) => !b.misses || weekly.boards.includes(b));
  return boards.length === weekly.boards.length && kept.careers_page === file.careers_page ? file : { ...kept, boards };
}

/**
 * Applies the owner's edits to the seed lists.
 * Returns { companies, jobBoards, removed } ready for syncCatalog.
 */
export function applyEdits(seed: SeedCompany[], jobBoards: JobBoards, edits: CompanyEdit[]) {
  const byId = new Map(edits.map((e) => [e.company_id, e]));
  const seedIds = new Set(seed.map((c) => c.id));
  const added = edits.flatMap((e) => (e.added && !seedIds.has(e.company_id) ? [e.added] : []));
  const companies = [...seed, ...added].map((c) => {
    const w = byId.get(c.id)?.worldwide;
    return w ? withOwnerCheck(c, w) : c;
  });
  const boards = { ...jobBoards }, company = new Map(companies.map((c) => [c.id, c]));
  for (const e of edits) {
    if (!e.discovery) continue;
    const entry = entryInUse(company.get(e.company_id), e.discovery, Object.hasOwn(jobBoards, e.company_id) ? jobBoards[e.company_id] : null);
    if (entry) boards[e.company_id] = entry;
  }
  // The owner's link corrections (a broken culture page, #162) replace the found ones field by field.
  const links = Object.fromEntries(edits.flatMap((e) => (e.links ? [[e.company_id, e.links]] : [])));
  return { companies, jobBoards: boards, removed: edits.filter((e) => e.removed_at).map((e) => e.company_id), links };
}

export async function loadEdits(db: Queryable): Promise<CompanyEdit[]> {
  const { rows } = await db.query<CompanyEdit>('SELECT company_id, added, discovery, removed_at, worldwide, links FROM company_edits ORDER BY company_id');
  return rows;
}

/** Companies the owner added, for the weekly re-check. */
export async function addedCompanies(db: Queryable): Promise<SeedCompany[]> {
  return (await loadEdits(db)).flatMap((e) => (e.added && !e.removed_at ? [e.added] : []));
}

/** What the files say with the owner's edits on top, and which companies are left out: what a sync loads. */
export function currentCatalog(allEdits: CompanyEdit[] = []) {
  // Checks of companies' own pages first: the owner's word goes over them.
  const checks = readVerifications(), checked = (c: SeedCompany) => { const v = Object.hasOwn(checks, c.id) ? checks[c.id] : undefined; return v ? withVerification(c, v) : withAge(c); };
  // One the owner added with a status of their own keeps it; one added undecided takes the check.
  const edits = allEdits.map((e) => (e.added?.worldwide_hiring?.status === 'requires_verification' ? { ...e, added: checked(e.added) } : e));
  const merged = applyEdits(readSeed().map(checked), readJobBoards(), edits);
  // The server's own copy of the list may hold boards found before a rule or correction changed.
  merged.jobBoards = ownEntries(merged.companies, merged.jobBoards, readOverrides());
  // Companies Borderless leaves out by rule or by hand are handled like removed ones.
  const excluded = exclusions(merged.companies, merged.jobBoards, readManualExclusions());
  return { ...merged, excluded, removed: [...new Set([...merged.removed, ...Object.keys(excluded)])] };
}

/** Loads the files and the owner's edits into the database. */
export async function syncAll(db: Pool) {
  const { companies, jobBoards, excluded, removed, links: edited } = currentCatalog(await loadEdits(db));
  const links = readCompanyLinks();
  for (const [id, l] of Object.entries(edited)) links[id] = { ...(Object.hasOwn(links, id) ? links[id] : {}), ...l };
  const res = await syncCatalog(db, companies, jobBoards, { removed, excluded, links });
  return { ...res, excluded: Object.keys(excluded).length };
}
