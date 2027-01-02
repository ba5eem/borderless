// Keeps the conversations of Chat (#418) in this browser (talks.ts says what one is). Read again before
// each write, so that two tabs keep each other's.

import * as store from '../store.ts';
import { keep } from '../keeper.ts';
import { cleanChats, emptyChats, pruned, MAX_MSGS } from './talks.ts';
import type { Chats, Msg, Talk } from './talks.ts';
import type { Job } from '../types.ts';

declare module '../store.ts' {
  interface KvSchema { chats: Chats; }
}

export type Talks = ReturnType<typeof createTalks>;
export function createTalks() {
  let D: Chats = emptyChats(), loaded: Promise<unknown> | null = null, last: Promise<unknown> = Promise.resolve();
  const now = () => new Date().toISOString();
  const load = () => (loaded ??= store.get('kv', 'chats').then((x) => { D = cleanChats(x); }).catch(() => {}));
  /** Done to what is shown at once, and to what is stored when its turn comes. */
  function write(fn: (c: Chats) => void): void {
    fn(D);
    last = last.then(load).then(() => keep('chats', () => store.update('kv', 'chats', (x) => { const c = cleanChats(x); fn(c); return pruned(c); })));
  }
  const talk = (c: Chats, key: string, job: Job | null): Talk => (c.talks[key] ??= { key, job, at: now(), msgs: [], asks: [] });
  // Only what is needed to list and open the job again.
  const slim = (j: Job | null): Job | null => j && { id: j.id ?? null, key: j.key, title: j.title, company: j.company, companyName: j.companyName, url: j.url, cats: j.cats, platform: j.platform, location: j.location, workplace: j.workplace, source: j.source, sharedUrl: j.sharedUrl, expiresAt: j.expiresAt };
  return {
    load,
    get data() { return D; },
    get: (key: string): Talk | null => D.talks[key] ?? null,
    /** Adds what was said, in order. */
    say(key: string, job: Job | null, msgs: Omit<Msg, 'at'>[]) {
      const at = now(), list = msgs.map((m): Msg => ({ at, ...m })), j = slim(job);
      write((c) => { const t = talk(c, key, j); t.at = at; t.msgs = [...t.msgs, ...list].slice(-MAX_MSGS); });
    },
    /** Takes back the last message, such as a question that is asked again after you agree to send it. */
    drop: (key: string, card: Msg['k']) => write((c) => { const t = c.talks[key]; if (t && t.msgs.at(-1)?.k === card) t.msgs = t.msgs.slice(0, -1); }),
    keepQuestion: (key: string, job: Job | null, q: string) => { const j = slim(job); write((c) => { const t = talk(c, key, j); if (!t.asks.includes(q)) t.asks = [...t.asks, q].slice(-40); }); },
    dropQuestion: (key: string, q: string) => write((c) => { const t = c.talks[key]; if (t) t.asks = t.asks.filter((x) => x !== q); }),
    clear: (key: string) => write((c) => { if (c.talks[key]) c.talks[key].msgs = []; }),
    seen: (key: string) => { const at = now(); write((c) => { c.seen[key] = at; }); },
    allow: (service: string) => write((c) => { c.ok = service; }),
    flush: () => last,
  };
}
