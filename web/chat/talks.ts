// What a conversation of Chat (#418) is, and how many are kept. Pure; store.ts keeps them.
//
//   kv 'chats' { talks: { [job key]: { key, job, at, msgs, asks } },   the newest 60, and the one with Borderless ('home')
//                seen: { [job key]: time },                            jobs you opened here, for the dot in the list
//                ok?: 'claude' }                                       the AI service you were told about, and said yes to
//
// The first lines of a conversation, what the job is and that it is new, are not kept: they are said again from what is known then.

import type { AnswerPart } from '../copilot-tools.ts';
import type { IsoTime, Job } from '../types.ts';

/** Something to press under a message. It works while it is the last thing said. */
export type Card = 'resumes' | 'form' | 'details' | 'sent' | 'reply' | 'resume' | 'consent' | 'key' | 'kinds' | 'place' | 'prefs' | 'prep';
export interface Block { kind: 'p' | 'li' | 'q'; parts: AnswerPart[] }
export interface Msg {
  at: IsoTime;
  /** You said it. */
  me?: boolean;
  t?: string;
  /** Words of the posting, shown as a quote. */
  q?: string;
  k?: Card;
  /** The set question it asks. */
  a?: string;
  /** An AI answer in pieces, its quotes checked; what it cost; whether your résumé was read for it. */
  b?: Block[];
  usd?: number;
  cv?: boolean;
  /** A question it can keep for the employer. */
  keep?: string;
  /** Jobs to open, by posting id. */
  roles?: number[];
}
export interface Talk { key: string; job: Job | null; at: IsoTime; msgs: Msg[]; /** What to ask the employer. */ asks: string[] }
export interface Chats { talks: Record<string, Talk>; seen: Record<string, IsoTime>; ok?: string }

export const HOME = 'home', MAX_TALKS = 60, MAX_MSGS = 200, MAX_SEEN = 3000;
export const emptyChats = (): Chats => ({ talks: {}, seen: {} });

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max = 8000) => (typeof v === 'string' ? v.slice(0, max) : '');
const CARDS: Card[] = ['resumes', 'form', 'details', 'sent', 'reply', 'resume', 'consent', 'key', 'kinds', 'place', 'prefs', 'prep'];

function cleanPart(x: unknown): AnswerPart[] {
  if (typeof x === 'string') return [x];
  if (!isObj(x)) return [];
  if (typeof x.b === 'string') return [{ b: x.b }];
  const name = str(x.name, 300);
  return typeof x.company === 'string' ? [{ company: x.company, name }] : typeof x.role === 'string' ? [{ role: x.role, name }] : [];
}
function cleanMsg(x: unknown): Msg[] {
  if (!isObj(x) || typeof x.at !== 'string') return [];
  const m: Msg = { at: x.at };
  if (x.me === true) m.me = true;
  for (const f of ['t', 'q', 'a', 'keep'] as const) if (str(x[f])) m[f] = str(x[f]);
  if (CARDS.includes(x.k as Card)) m.k = x.k as Card;
  if (Array.isArray(x.b)) m.b = x.b.filter(isObj).map((b) => ({ kind: b.kind === 'li' || b.kind === 'q' ? b.kind : 'p', parts: Array.isArray(b.parts) ? b.parts.flatMap(cleanPart) : [] }));
  if (typeof x.usd === 'number' && x.usd >= 0) m.usd = x.usd;
  if (x.cv === true) m.cv = true;
  if (Array.isArray(x.roles)) m.roles = x.roles.filter((n): n is number => Number.isInteger(n)).slice(0, 20);
  return m.t || m.q || m.k || m.b || m.roles ? [m] : [];
}
/** What was stored, with anything damaged left out. */
export function cleanChats(x: unknown): Chats {
  const out = emptyChats();
  if (!isObj(x)) return out;
  if (isObj(x.talks)) for (const [key, t] of Object.entries(x.talks)) {
    if (!isObj(t) || typeof t.at !== 'string' || !Array.isArray(t.msgs)) continue;
    out.talks[key] = { key, job: isObj(t.job) ? t.job as Job : null, at: t.at, msgs: t.msgs.flatMap(cleanMsg).slice(-MAX_MSGS), asks: Array.isArray(t.asks) ? t.asks.map((a) => str(a, 2000)).filter(Boolean).slice(0, 40) : [] };
  }
  if (isObj(x.seen)) for (const [k, at] of Object.entries(x.seen)) if (typeof at === 'string') out.seen[k] = at;
  if (typeof x.ok === 'string') out.ok = x.ok;
  return pruned(out);
}
/** The newest conversations; the one with Borderless always stays. */
export function pruned(c: Chats, max = MAX_TALKS): Chats {
  const jobs = Object.values(c.talks).filter((t) => t.key !== HOME), seen = Object.entries(c.seen);
  if (jobs.length > max) {
    const keep = jobs.sort((a, b) => b.at.localeCompare(a.at)).slice(0, max);
    c.talks = Object.fromEntries([...(c.talks[HOME] ? [c.talks[HOME]] : []), ...keep].map((t) => [t.key, t]));
  }
  if (seen.length > MAX_SEEN) c.seen = Object.fromEntries(seen.sort((a, b) => b[1].localeCompare(a[1])).slice(0, MAX_SEEN));
  return c;
}
/** The conversations of a backup and of this browser together, the newer of each. */
export function mergeChats(a: unknown, b: unknown, prefer: 'local' | 'backup'): Chats {
  const x = cleanChats(a), y = cleanChats(b), talks = { ...y.talks };
  for (const [k, t] of Object.entries(x.talks)) if (!talks[k] || prefer === 'local') talks[k] = t;
  // Whether you agreed to send questions to an AI service is this browser's own answer.
  return pruned({ talks, seen: { ...y.seen, ...x.seen }, ...(x.ok ? { ok: x.ok } : {}) });
}
