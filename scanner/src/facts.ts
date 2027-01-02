// What fixed rules read from a posting's text: its facts (web/facts.ts) and the skills it names
// (web/skillwords.ts). The scan stores both with the posting. Reading them for a visitor never
// writes (#361): a row stored under older rules has its text read again in memory, and the scanner
// (refreshFacts) puts the stored ones right.

import crypto from 'node:crypto';
import { jobFacts, FACTS_VERSION } from '../../web/facts.ts';
import { QUOTE_VERSION, SKILLS, skillsIn } from '../../web/skillwords.ts';
import type { JobFacts, Workplace } from '../../web/types.ts';
import type { Queryable } from './types.ts';

/** Changes by itself with the word lists, so stored skills are never of another list. */
export const SKILLS_VERSION = crypto.createHash('sha256').update(JSON.stringify([QUOTE_VERSION, SKILLS.map(([key, , , re]) => [key, re.source, re.flags])])).digest('hex').slice(0, 12);

/** What skills_key must be for a posting `p`'s stored skills to count. */
const SKILLS_KEY = `'${SKILLS_VERSION}:' || left(p.content_hash, 16)`;
const FACTS_OLD = `(p.facts IS NULL OR coalesce((p.facts->>'v')::int, 0) < ${FACTS_VERSION})`;
const SKILLS_OLD = `p.skills_key IS DISTINCT FROM ${SKILLS_KEY}`;

export type Skills = [key: string, quote: string][];
/** The columns facts are read from (FACT_COLS). Ids are bigint, which the database gives as text. */
export interface FactRow { id: string; title: string; location: string | null; workplace: Workplace | null; facts: JobFacts | null; fact_text?: string | null }

// The text comes along only where what is stored is missing or old.
export const FACT_COLS = `p.facts, CASE WHEN ${FACTS_OLD} THEN p.description END AS fact_text`;
export const SKILL_COLS = `CASE WHEN p.skills_key = ${SKILLS_KEY} THEN p.skills END AS skills, CASE WHEN ${SKILLS_OLD} THEN p.description END AS skill_text`;

/** Lets other requests through now and then while many texts are read. */
const breathe = (n: number) => (n % 100 === 99 ? new Promise<void>((ok) => { setImmediate(ok); }) : undefined);

/** Fills in the facts of rows read with FACT_COLS. */
export async function readFacts<R extends FactRow>(rows: R[]): Promise<R[]> {
  let n = 0;
  for (const r of rows) {
    if (r.fact_text !== null && r.fact_text !== undefined) {
      r.facts = jobFacts({ title: r.title, location: r.location, workplace: r.workplace, description: r.fact_text });
      await breathe(n++);
    }
    delete r.fact_text;
  }
  return rows;
}

/** Fills in the skills of rows read with SKILL_COLS. */
export async function readSkills<R extends { title: string; skills: Skills | null; skill_text?: string | null }>(rows: R[]): Promise<R[]> {
  let n = 0;
  for (const r of rows) {
    if (r.skill_text !== null && r.skill_text !== undefined) { r.skills = skillsIn(r.title, r.skill_text); await breathe(n++); }
    delete r.skill_text;
  }
  return rows;
}

// Only which skills, without the sentences: for the list of every open role.
export const SKILL_KEY_COLS = `CASE WHEN p.skills_key = ${SKILLS_KEY} THEN jsonb_path_query_array(p.skills, '$[*][0]') END AS skill_keys, CASE WHEN ${SKILLS_OLD} THEN p.description END AS skill_text`;
const SKILL_AT = new Map(SKILLS.map(([key], i) => [key, i]));
/** The skills of rows read with SKILL_KEY_COLS, as places in SKILLS. */
export async function readSkillPlaces<R extends { title: string; skill_keys: string[] | null; skill_text?: string | null }>(rows: R[]): Promise<number[][]> {
  const out: number[][] = [];
  let n = 0;
  for (const r of rows) {
    if (!r.skill_keys && r.skill_text) await breathe(n++);
    out.push((r.skill_keys ?? skillsIn(r.title, r.skill_text ?? '').map(([k]) => k)).map((k) => SKILL_AT.get(k)!).filter((i) => i !== undefined));
  }
  return out;
}

/** The skills each of these postings names, by posting id. */
export async function postingSkills(db: Queryable, ids: number[]): Promise<Map<number, string[]>> {
  const { rows } = await db.query<{ id: string; title: string; keys: string[] | null; skill_text: string | null }>(
    `SELECT p.id, p.title, CASE WHEN p.skills_key = ${SKILLS_KEY} THEN jsonb_path_query_array(p.skills, '$[*][0]') END AS keys,
            CASE WHEN ${SKILLS_OLD} THEN p.description END AS skill_text
       FROM postings p WHERE p.id = ANY($1::bigint[])`, [ids],
  );
  return new Map(rows.map((r) => [Number(r.id), r.keys ?? skillsIn(r.title, r.skill_text ?? '').map(([k]) => k)]));
}

/**
 * JSON that PostgreSQL takes, for every jsonb column that holds words from outside (#454). A text cut in the
 * middle of an emoji leaves half of it, which jsonb refuses, and so it does a NUL: one such posting or page
 * would stop a whole migration, board or scan. They go. JSON writes both as \uXXXX, in names too; with an
 * escaped backslash before it, it is those six characters, and stays.
 */
export const safeJson = (value: unknown): string => JSON.stringify(value, (_, v: unknown) => (typeof v === 'string' && !v.isWellFormed() ? v.replace(/\p{Surrogate}/gu, '').trim() : v))
  .replace(/(?<!\\)((?:\\\\)*)\\u(?:0000|d[89a-f][0-9a-f]{2})/g, '$1');

/** What the scan stores with a posting: facts, skills and skills_key, the JSON as text. */
export function storedFacts(p: { title: string; location: string | null; workplace: Workplace | null; description: string | null }, contentHash: string): [facts: string, skills: string, skillsKey: string] {
  return [safeJson(jobFacts(p)), safeJson(skillsIn(p.title, p.description ?? '')), `${SKILLS_VERSION}:${contentHash.slice(0, 16)}`];
}

interface StoredWords { id: string; title: string; location: string | null; workplace: Workplace | null; description: string | null; content_hash: string }
/**
 * Reads the facts and skills of postings stored under older rules again, a batch at a time: the
 * open ones, and those closed in the year a company's history shows. Returns how many.
 */
export async function refreshFacts(pool: Queryable, batch = 500): Promise<number> {
  let n = 0;
  for (let after: number | string = 0; ;) {
    const { rows }: { rows: StoredWords[] } = await pool.query<StoredWords>(
      `SELECT p.id, p.title, p.location, p.workplace, p.description, p.content_hash FROM postings p
        WHERE p.id > $1 AND (p.closed_on IS NULL OR p.closed_on > current_date - 370) AND (${FACTS_OLD} OR ${SKILLS_OLD}) ORDER BY p.id LIMIT $2`,
      [after, batch],
    );
    if (!rows.length) return n;
    const read = rows.map((r) => storedFacts(r, r.content_hash));
    // Not where a scan wrote a new text in the meantime: it read that one itself.
    await pool.query(
      `UPDATE postings p SET facts = v.facts, skills = v.skills, skills_key = v.key
         FROM unnest($1::bigint[], $2::text[], $3::jsonb[], $4::jsonb[], $5::text[]) AS v(id, hash, facts, skills, key)
        WHERE p.id = v.id AND p.content_hash = v.hash`,
      [rows.map((r) => r.id), rows.map((r) => r.content_hash), read.map((r) => r[0]), read.map((r) => r[1]), read.map((r) => r[2])],
    );
    n += rows.length;
    after = rows.at(-1)!.id;
  }
}
