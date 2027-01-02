// What each open posting is about, as numbers, for the search by meaning (#588, docs/AI-SEARCH.md). The scan stores them
// with the posting, as it does its facts, and everybody gets the same file (GET /api/meaning). What a person searches
// for stays in their browser, so this server never sees a search.

import fs from 'node:fs';
import { createEmbedder } from '../../web/semantic/embed.ts';
import { MEANING_VERSION, meaningOf, packMeanings } from '../../web/search/meaning.ts';
import type { Embedder } from '../../web/semantic/embed.ts';
import type { Queryable } from './types.ts';

const MODEL = new URL('../../web/semantic/model/', import.meta.url);
let model: Embedder | null = null;
/** The same model the browser has, read from disk once: 4 MB. */
export function embedder(): Embedder {
  if (model) return model;
  const b = fs.readFileSync(new URL('vectors.bin', MODEL));
  return model = createEmbedder(JSON.parse(fs.readFileSync(new URL('words.json', MODEL), 'utf8')), b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer);
}

const keyOf = (hash: string) => `${MEANING_VERSION}:${hash.slice(0, 16)}`;
/** What meaning_key must be for a posting `p`'s stored numbers to count. */
const KEY = `'${MEANING_VERSION}:' || left(p.content_hash, 16)`;
/** What the scan stores with a posting. A text with nothing to read has a key and no numbers, so it is not read again. */
export function storedMeaning(description: string | null, contentHash: string): [meaning: Buffer | null, key: string] {
  const v = meaningOf(embedder(), description);
  return [v && Buffer.from(v.buffer, v.byteOffset, v.length), keyOf(contentHash)];
}

/** Reads open postings that have no numbers, or some of an older version, a batch at a time. Returns how many. */
export async function refreshMeanings(pool: Queryable, batch = 500): Promise<number> {
  let n = 0;
  for (let after = '0'; ;) {
    const { rows } = await pool.query<{ id: string; description: string | null; content_hash: string }>(
      `SELECT p.id, p.description, p.content_hash FROM postings p WHERE p.id > $1 AND p.closed_on IS NULL AND p.meaning_key IS DISTINCT FROM ${KEY} ORDER BY p.id LIMIT $2`, [after, batch]);
    const last = rows.at(-1);
    if (!last) return n;
    const read = rows.map((r) => storedMeaning(r.description, r.content_hash));
    // Not where a scan wrote a new text in the meantime: it read that one itself.
    await pool.query(
      `UPDATE postings p SET meaning = v.meaning, meaning_key = v.key FROM unnest($1::bigint[], $2::text[], $3::bytea[], $4::text[]) AS v(id, hash, meaning, key) WHERE p.id = v.id AND p.content_hash = v.hash`,
      [rows.map((r) => r.id), rows.map((r) => r.content_hash), read.map((r) => r[0]), read.map((r) => r[1])]);
    n += rows.length;
    after = last.id;
  }
}

/** The file of GET /api/meaning. `where`: which postings (api.ts has the same ones in /api/open). One that is not read yet is left out. */
export async function loadMeanings(db: Queryable, where: string): Promise<Buffer> {
  const { rows } = await db.query<{ id: string; meaning: Buffer }>(`SELECT p.id, p.meaning FROM postings p JOIN boards b ON b.id = p.board_id WHERE ${where} AND p.meaning IS NOT NULL AND p.meaning_key = ${KEY} ORDER BY p.id`);
  return Buffer.from(packMeanings(rows.map((r) => ({ id: Number(r.id), v: new Int8Array(r.meaning.buffer, r.meaning.byteOffset, r.meaning.length) })), embedder().dim).buffer);
}
