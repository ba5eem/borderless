// The search by meaning, away from the page so that it stays quick to use (#588). It loads the word model and the list of
// what every open role is about from this site. What you type comes here from the page and goes no further.

import { createEmbedder } from '../semantic/embed.ts';
import { personVector, piecesOf } from '../semantic/hybrid.ts';
import { sure } from '../sure.ts';
import { unpackMeanings } from './meaning.ts';
import { createIndex, skillsOfText } from './retrieve.ts';
import type { Embedder, WordList } from '../semantic/embed.ts';
import type { PersonProfile } from '../semantic/hybrid.ts';
import type { DocRow, Found, Index } from './retrieve.ts';

export interface Person { profile: PersonProfile; resume: string }
export interface Asked { text: string; not: string[]; me: Person | null; only: Uint8Array }
export type SearchMessage = { id: number; rows: DocRow[]; ask?: undefined } | { id: number; ask: Asked; rows?: undefined };
/** Milliseconds of each part of getting ready. */
export interface Loaded { model: number; meanings: number; index: number; roles: number; withMeaning: number }
export interface SearchReply { id: number; loaded?: Loaded; found?: Found; error?: string }

let model: Promise<Embedder> | null = null, index: Index | null = null;
const now = () => performance.now();
const file = async (url: URL | string, what: string) => { const r = await fetch(url); if (!r.ok) throw new Error(`${what} did not load. Check your connection and try again.`); return r; };
const words = () => (model ??= Promise.all([file(new URL('../semantic/model/words.json', import.meta.url), 'The word model').then((r) => r.json() as Promise<WordList>), file(new URL('../semantic/model/vectors.bin', import.meta.url), 'The word model').then((r) => r.arrayBuffer())])
  .then(([w, b]) => createEmbedder(w, b)).catch((err) => { model = null; throw err; }));

/** Makes the list ready to be searched. Without the numbers of the texts it searches the titles, and says how many had any. */
async function load(rows: DocRow[]): Promise<Loaded> {
  const t = now(), took = { model: 0, meanings: 0 };
  const [m, meanings] = await Promise.all([words().then((x) => { took.model = now() - t; return x; }),
    file('/api/meaning', 'The list').then((r) => r.arrayBuffer()).then(unpackMeanings).then((x) => { took.meanings = now() - t; return x; }).catch((err) => { console.warn('Searching titles only:', err); return null; })]);
  const a = now();
  index = createIndex(rows, m, meanings);
  return { ...took, index: now() - a, roles: rows.length, withMeaning: index.withBody };
}
async function answer({ text, not, me, only }: Asked): Promise<Found> {
  const m = await words(), pieces = me ? piecesOf(me.profile, me.resume) : [];
  return sure(index, 'the list to search').search({ text, not, only,
    me: me && { v: personVector(pieces, m.embed, m.dim), skills: skillsOfText(`${me.profile.about ?? ''}\n${(me.profile.stack ?? []).join(', ')}\n${me.resume}`) } });
}

if (typeof self !== 'undefined' && typeof document === 'undefined' && typeof self.postMessage === 'function') {
  // One after another: a question waits for the list before it.
  let line: Promise<unknown> = Promise.resolve();
  self.onmessage = ({ data }: MessageEvent<SearchMessage>) => {
    line = line.then(async () => { self.postMessage({ id: data.id, ...(data.rows ? { loaded: await load(data.rows) } : { found: await answer(data.ask) }) } satisfies SearchReply); })
      .catch((err) => { self.postMessage({ id: data.id, error: (err as Error | undefined)?.message || String(err) } satisfies SearchReply); });
  };
}
