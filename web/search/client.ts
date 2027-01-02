// The search by meaning, from the page's side (#588): off until you turn it on, because it downloads a few megabytes.
// The worker (worker.ts) does the searching; the conditions are checked here, where your labels and filters are.
//   kv 'aiSearch' { on }

import * as store from '../store.ts';
import { sure } from '../sure.ts';
import type { AiLabel, OpenRole, Profile, WorldwideLabel } from '../types.ts';
import type { Checkable, Sifted } from './conditions.ts';
import type { DocRow, Found } from './retrieve.ts';
import type { Asked, Loaded, SearchMessage, SearchReply } from './worker.ts';
import type { Wants } from './understand.ts';

declare module '../store.ts' {
  interface KvSchema { aiSearch: { on: boolean } }
}
export interface SearchContext {
  roles(): OpenRole[] | null;
  labelOf(id: number): AiLabel | WorldwideLabel | null | undefined;
  companyName(id: string): string;
  profile(): Profile;
  /** The text of your main résumé. */
  resume(): Promise<string>;
  onChange(): unknown;
}
export interface FindOptions { /** Also those that do not say where they can be done from. */ unsure?: boolean; /** The page's own filters. */ keep?: (r: OpenRole) => boolean }
export interface Result { found: Found; sifted: Sifted; roles: OpenRole[]; ms: number; /** They asked to be compared with a profile that says nothing. */ noProfile: boolean }
export type Search = ReturnType<typeof createSearch>;
type Sent = { ask: Asked } | { rows: DocRow[] };

// Most visits never search this way, so its parts come with the first search (#279).
const parts = () => Promise.all([import('./conditions.ts'), import('./metrics.ts'), import('./understand.ts'), import('../where.ts')]).then(([c, m, u, w]) => ({ ...c, ...m, ...u, ...w }));

export function createSearch(ctx: SearchContext) {
  let on = false, state: 'off' | 'loading' | 'ready' | 'failed' = 'off', error = '', loaded: Loaded | null = null;
  let worker: Worker | null = null, seq = 0, listed: OpenRole[] | null = null, loading: Promise<void> | null = null;
  const waiting = new Map<number, { ok: (r: SearchReply) => void; bad: (err: Error) => void }>();
  const drop = (err: Error) => { for (const w of waiting.values()) w.bad(err); waiting.clear(); worker?.terminate(); worker = null; listed = null; loading = null; };
  const post = (msg: Sent) => new Promise<SearchReply>((ok, bad) => {
    if (!worker) {
      worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<SearchReply>) => { const w = waiting.get(data.id); waiting.delete(data.id); if (data.error) w?.bad(new Error(data.error)); else w?.ok(data); };
      worker.onerror = () => drop(new Error('The search could not start in this browser.'));
    }
    waiting.set(++seq, { ok, bad });
    worker.postMessage({ id: seq, ...msg } as SearchMessage);
  });
  const started = store.get('kv', 'aiSearch').then((x) => { on = !!x?.on; if (on) ctx.onChange(); }, () => {});

  /** Gives the worker the list of open roles, again when a new scan changed it. */
  function ready(): Promise<void> {
    const roles = ctx.roles();
    if (!roles) return Promise.reject(new Error('The open roles are still loading.'));
    if (loading && listed === roles) return loading;
    listed = roles; state = 'loading'; error = ''; ctx.onChange();
    const mine = loading = post({ rows: roles.map((r): DocRow => [r.id, r.title, r.companies.map(ctx.companyName).join(' '), r.asks?.skills ?? []]) }).then((r) => {
      if (loading !== mine) return;
      loaded = r.loaded ?? null; state = 'ready'; ctx.onChange();
    }, (err: Error) => { if (loading === mine) { loading = null; listed = null; state = 'failed'; error = err.message; ctx.onChange(); } throw err; });
    return mine;
  }

  async function find(w: Wants, { unsure = false, keep = () => true }: FindOptions = {}): Promise<Result> {
    const [{ checker, kindOf, noteSearch, sift }] = await Promise.all([parts(), ready()]);
    const t = performance.now(), roles = sure(listed, 'the list of roles'), profile = ctx.profile();
    const s = sift(roles, checker(w, profile, { labelOf: (r: Checkable) => ctx.labelOf((r as OpenRole).id) }), { unsure, keep: (r) => keep(r as OpenRole) });
    const siftMs = performance.now() - t;
    const { about, stack, categories } = profile, resume = w.me ? await ctx.resume().catch(() => '') : '';
    const noProfile = w.me && !about?.trim() && !stack?.length && !categories?.length && !resume.trim();
    const { found } = await post({ ask: { text: w.text, not: w.not, me: w.me && !noProfile ? { profile: { about, stack, categories }, resume } : null, only: s.only } });
    const ms = performance.now() - t, f = sure(found, 'the answer');
    void noteSearch({ kind: kindOf(w), sift: siftMs, ...f.ms, total: ms, roles: roles.length });
    return { found: f, sifted: s, roles, ms, noProfile };
  }
  return {
    get on() { return on; }, get state() { return state; }, get error() { return error; }, get loaded() { return loaded; }, started, ready, find,
    async set(v: boolean) {
      on = v; error = '';
      if (!v) { drop(new Error('Turned off.')); state = 'off'; }
      await store.put('kv', 'aiSearch', { on }).catch(() => {});
      ctx.onChange();
    },
    /** For ✦ Ask and Chat (copilot-tools.ts find_roles): one sentence in, ids out. */
    lookup: {
      ready: () => on && !!ctx.roles(),
      async find(query: string, limit: number) {
        const { follow, namesPlace, notChecked, said, whereTally } = await parts(), w = follow(null, query);
        if (!w) return { ids: [], understood: [], not_checked: null, close: false };
        // A search that names no place goes by the page's own Where filter.
        const where = whereTally(ctx.profile()), { found } = await find(w, namesPlace(w) ? {} : { keep: (r) => where.keep({ label: ctx.labelOf(r.id) ?? null, location: r.location, workplace: r.workplace, limit: r.limit }) });
        return { ids: found.hits.slice(0, limit).map((x) => x.id), understood: [...(w.text ? [`Work: ${w.text}`] : []), ...said(w).map((x) => x.text)], not_checked: notChecked(w), close: found.close };
      },
    },
  };
}
