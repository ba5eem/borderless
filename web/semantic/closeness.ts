// "Closest to you first" (#299): off until you turn it on, because it downloads 4 MB once. The
// ranking runs in this browser, in a worker; your profile and résumé go nowhere.
//   kv 'closeness' { on }

import * as store from '../store.ts';
import type { Profile } from '../types.ts';
import type { PersonRank, Question, RankMessage, RankReply, RolePair, WhyLine, WordsRank } from './worker.ts';

declare module '../store.ts' {
  interface KvSchema { closeness: { on: boolean }; }
}

export interface ClosenessContext {
  profile(): Pick<Profile, 'about' | 'stack' | 'categories'>;
  /** The text of your main résumé. */
  resume(): Promise<string>;
  onChange(): unknown;
}
export type Closeness = ReturnType<typeof createCloseness>;
/** Where a role comes for you, from 1, and why: the words it shares and your closest line. */
export interface Place { place: number; words: string[]; line: WhyLine | null }
export type Order = Map<number, Place>;
type Roles = { id: number; title: string }[];
type Asked = { roles: Roles; who: string; p?: Promise<Order | null> };

const LISTS = 3; // lists of roles the worker keeps: the one you search, the one that passes your filters, and the one before
export const TOP = 200; // the most roles a full AI run looks at when this is on

/** ctx: { profile(), resume() → Promise<string>, onChange() } */
export function createCloseness(ctx: ClosenessContext) {
  let on = false, error = '', worker: Worker | null = null, seq = 0, busy = 0;
  let now: { roles: Roles | null; who: string; map: Order | null } = { roles: null, who: '', map: null }, asked: Asked | null = null, found: { key: string | null; roles?: Roles; list: WordsRank | null } = { key: null, list: null };
  const waiting = new Map<number, { ok: (out: any) => void; bad: (err: Error) => void }>(); // each asks for its own kind of answer
  const drop = (err: Error) => { for (const w of waiting.values()) w.bad(err); waiting.clear(); worker?.terminate(); worker = null; sent = []; };
  let sent: { roles: Roles; list: number }[] = []; // what the worker has, the last used at the end
  const ask = <T extends RankReply['out']>(msg: Question, roles: Roles) => new Promise<T>((ok, bad) => {
    if (!worker) {
      worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<RankReply>) => { const w = waiting.get(data.id); waiting.delete(data.id); if (data.error) w?.bad(new Error(data.error)); else w?.ok(data.out); };
      worker.onerror = () => drop(new Error('It could not start in this browser.'));
    }
    waiting.set(++seq, { ok, bad });
    const had = sent.find((x) => x.roles === roles), it = had ?? { roles, list: seq };
    sent = [...sent.filter((x) => x !== had), it];
    const gone = sent.length > LISTS ? sent.shift()?.list : undefined;
    worker.postMessage({ id: seq, list: it.list, ...(had ? {} : { roles: pairs(roles) }), gone, ...msg } satisfies RankMessage);
  });
  const pairs = (roles: Roles) => roles.map((r): RolePair => [r.id, r.title]);
  const ready = store.get('kv', 'closeness').then((x) => { on = !!x?.on; if (on) ctx.onChange(); }, () => {});

  /** → Map(role id → { place, words, line }), or null when it is off, has nothing to go on, or failed. */
  async function rank(roles: Roles | null | undefined): Promise<Order | null> {
    await ready;
    if (!on || !roles?.length) return null;
    const { about, stack, categories } = ctx.profile(), resume = await ctx.resume().catch(() => ''), who = JSON.stringify([about, stack, categories, resume]);
    if (now.roles === roles && now.who === who) return now.map;
    if (asked?.p && asked.roles === roles && asked.who === who) return asked.p;
    const mine: Asked = asked = { roles, who };
    mine.p = (async () => {
      busy++;
      try {
        const out = await ask<PersonRank>({ person: { profile: { about, stack, categories }, resume } }, roles);
        const map = out.length ? new Map(out.map(([id, words, line], i): [number, Place] => [id, { place: i + 1, words: words ?? [], line: line ?? null }])) : null;
        if (asked === mine) { now = { roles, who, map }; error = map ? '' : 'Say something about yourself in ⚙ Preferences, or add a résumé, so there is something to compare with.'; }
        return map;
      } catch (err) { if (asked === mine) { now = { roles, who, map: null }; error = (err as Error).message; } return null; } finally { busy--; }
    })();
    return mine.p;
  }
  let next: { q: string; roles: Roles; mine: typeof found; after: () => unknown } | null = null, searching = false;
  async function search() {
    if (searching) return;
    searching = true;
    while (next) {
      const { q, roles, mine, after } = next;
      next = null;
      await ask<WordsRank>({ q }, roles).then((list) => { mine.list = list; if (found === mine) after(); }, () => {});
    }
    searching = false;
  }
  return {
    get on() { return on; }, get error() { return error; }, get busy() { return busy > 0; }, ready, rank,
    async set(v: boolean) { on = v; error = ''; now = { roles: null, who: '', map: null }; asked = null; if (!v) { next = null; drop(new Error('Turned off.')); } await store.put('kv', 'closeness', { on }).catch(() => {}); ctx.onChange(); },
    /** What is known right now, for drawing. Works out the rest and redraws when it is there. */
    order(roles: Roles | null | undefined): Order | null {
      if (!on || !roles) return null;
      const had = now;
      rank(roles).then(() => { if (now !== had) ctx.onChange(); });
      return now.roles === roles ? now.map : null;
    },
    /** Roles whose titles mean something like the words typed: [[id, 0 to 1]], or null until known. */
    like(q: string, roles: Roles, then: () => unknown): WordsRank | null {
      if (!on || q.trim().length < 3) return null;
      if (found.key === q && found.roles === roles) return found.list;
      found = { key: q, roles, list: null };
      // One at a time: what you typed while it was busy waits, and only the last of it is asked (#555).
      next = { q, roles, mine: found, after: then };
      void search();
      return null;
    },
  };
}
