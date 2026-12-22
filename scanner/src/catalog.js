// The catalog: companies.json and data/job_boards.json with the owner's changes from the admin
// (company_edits, milestone 6) applied on top. Both the hourly job and the admin load it
// from here, so a change made in the admin survives the next hourly reload.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { syncCatalog } from './sync.js';
import { exclusions } from './curate.js';
import { ownEntries } from './ownboards.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const repoFile = (...p) => path.join(root, ...p);
export const jobBoardsPath = () => process.env.JOB_BOARDS_FILE || repoFile('data', 'job_boards.json');

export const readSeed = () => JSON.parse(fs.readFileSync(repoFile('companies.json'), 'utf8')).companies;
export function readJobBoards() {
  const p = jobBoardsPath();
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')).companies ?? {} : {};
}

const readJson = (p, fallback) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : fallback);
/** Companies left out by hand: { id: reason }. */
export const readManualExclusions = () => readJson(repoFile('data', 'company_exclusions.json'), {}).companies ?? {};
/** Hand-checked corrections of found boards (see discover.js applyOverride). */
export const readOverrides = () => readJson(repoFile('data', 'job_board_overrides.json'), {}).companies ?? {};
/** Culture page, news feeds and headquarters per company, from `cli.js enrich`. */
export const companyLinksPath = () => process.env.COMPANY_LINKS_FILE || repoFile('data', 'company_links.json');
export const readCompanyLinks = () => readJson(companyLinksPath(), {}).companies ?? {};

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
export function withOwnerCheck(company, w) {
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

/**
 * Applies the owner's edits to the seed lists.
 * Returns { companies, jobBoards, removed } ready for syncCatalog.
 */
export function applyEdits(seed, jobBoards, edits) {
  const byId = new Map(edits.map((e) => [e.company_id, e]));
  const seedIds = new Set(seed.map((c) => c.id));
  const added = edits.filter((e) => e.added && !seedIds.has(e.company_id)).map((e) => e.added);
  const companies = [...seed, ...added].map((c) => {
    const w = byId.get(c.id)?.worldwide;
    return w ? withOwnerCheck(c, w) : c;
  });
  const boards = { ...jobBoards };
  for (const e of edits) {
    // The newer of the weekly re-check and the owner's own check wins.
    if (e.discovery && (!boards[e.company_id] || (e.discovery.checked_on ?? '') >= (boards[e.company_id].checked_on ?? ''))) boards[e.company_id] = e.discovery;
  }
  // The owner's link corrections (a broken culture page, #162) replace the found ones field by field.
  const links = Object.fromEntries(edits.filter((e) => e.links).map((e) => [e.company_id, e.links]));
  return { companies, jobBoards: boards, removed: edits.filter((e) => e.removed_at).map((e) => e.company_id), links };
}

export async function loadEdits(db) {
  const { rows } = await db.query('SELECT company_id, added, discovery, removed_at, worldwide, links FROM company_edits ORDER BY company_id');
  return rows;
}

/** Companies the owner added, for the weekly re-check. */
export async function addedCompanies(db) {
  return (await loadEdits(db)).filter((e) => e.added && !e.removed_at).map((e) => e.added);
}

/** Loads the files and the owner's edits into the database. */
export async function syncAll(db) {
  const merged = applyEdits(readSeed(), readJobBoards(), await loadEdits(db));
  // The server's own copy of the list may hold boards found before a rule or correction changed.
  merged.jobBoards = ownEntries(merged.companies, merged.jobBoards, readOverrides());
  // Companies Borderless leaves out by rule or by hand are handled like removed ones.
  const excluded = exclusions(merged.companies, merged.jobBoards, readManualExclusions());
  const removed = [...new Set([...merged.removed, ...Object.keys(excluded)])];
  const links = readCompanyLinks();
  for (const [id, l] of Object.entries(merged.links)) links[id] = { ...(Object.hasOwn(links, id) ? links[id] : {}), ...l };
  const res = await syncCatalog(db, merged.companies, merged.jobBoards, { removed, excluded, links });
  return { ...res, excluded: Object.keys(excluded).length };
}
