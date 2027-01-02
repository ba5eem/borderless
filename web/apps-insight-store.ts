// What Application insights keeps (#416), in this browser only: the words of each posting you applied to, as
// they were then, and the changes you are trying out.
//
//   kv 'snapshots'   { [application key]: { at, text, from } }   from: 'borderless' (read off the posting) or 'you' (pasted)
//   kv 'experiments' { [id]: { id, name, change, start, end?, kind?, at } }
//   kv 'insightIdeas' { at, list }   the AI's guesses, when you asked for them: each with the statements it rests on
//
// A posting closes and its words go; the copy here stays, so that what it asked for can still be counted months
// later. It is taken once, when you apply, and never changed after that unless you paste another.

import * as store from './store.ts';
import { newId } from './browser-safe.ts';
import type { Idea } from './career.ts';
import type { Day, IsoTime } from './types.ts';

declare module './store.ts' {
  interface KvSchema {
    /** The words of the postings you applied to, and the changes you are trying (#416). */
    snapshots: Record<string, Snapshot>;
    experiments: Record<string, Experiment>;
    insightIdeas: SavedIdeas | null;
  }
}

export interface Snapshot { at: IsoTime; text: string; from: 'borderless' | 'you' }
/** A change to how you apply, from a day on; `kind` keeps it to one kind of job (bullets.ts kindOf). */
export interface Experiment { id: string; name: string; change: string; start: Day; end?: Day; kind?: string; at: IsoTime }

/** What an AI made of the page, and when. */
export interface SavedIdeas { at: IsoTime; list: Idea[] }
/** What was saved, or null for none or something damaged. Pure. */
export function cleanIdeas(x: unknown): SavedIdeas | null {
  if (!isObj(x) || !Array.isArray(x.list)) return null;
  const list = x.list.filter((i: unknown) => isObj(i) && typeof i.text === 'string' && i.text.trim() && Array.isArray(i.based_on)).map((i: Record<string, any>): Idea => ({ kind: i.kind === 'strength' || i.kind === 'gap' ? i.kind : 'opportunity', text: String(i.text), based_on: i.based_on.map(String), test: String(i.test ?? '') }));
  return { at: String(x.at ?? ''), list };
}

export const MAX_SNAPSHOT = 16_000;
export const MAX_SNAPSHOTS = 600;
const isObj = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isDay = (d: unknown): d is Day => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(`${d}T12:00:00`));

/** What was saved, with anything damaged left out. Pure. */
export function cleanSnapshots(x: unknown): Record<string, Snapshot> {
  const out: Record<string, Snapshot> = {};
  for (const [k, s] of Object.entries(isObj(x) ? x : {})) if (isObj(s) && typeof s.text === 'string' && s.text.trim()) out[k] = { at: String(s.at ?? ''), text: s.text.slice(0, MAX_SNAPSHOT), from: s.from === 'you' ? 'you' : 'borderless' };
  return out;
}
/** The same for the experiments: one without a name or a first day is not one. Pure. */
export function cleanExperiments(x: unknown): Record<string, Experiment> {
  const out: Record<string, Experiment> = {};
  for (const e of Object.values(isObj(x) ? x : {})) {
    if (!isObj(e) || typeof e.id !== 'string' || !isDay(e.start) || !String(e.name ?? '').trim()) continue;
    out[e.id] = { id: e.id, name: String(e.name).trim().slice(0, 120), change: String(e.change ?? '').trim().slice(0, 600), start: e.start, ...(isDay(e.end) && e.end >= e.start ? { end: e.end } : {}), ...(typeof e.kind === 'string' && e.kind ? { kind: e.kind } : {}), at: String(e.at ?? '') };
  }
  return out;
}

export type InsightStore = ReturnType<typeof createInsightStore>;
/** Read again before each write, so that two tabs keep each other's. */
export function createInsightStore(db: Pick<typeof store, 'get' | 'update'> = store) {
  let S: Record<string, Snapshot> = {}, E: Record<string, Experiment> = {}, A: SavedIdeas | null = null, loaded: Promise<void> | null = null;
  const listeners = new Set<() => void>(), now = () => new Date().toISOString(), tell = () => { for (const f of listeners) f(); };
  const load = () => (loaded ??= Promise.all([db.get('kv', 'snapshots'), db.get('kv', 'experiments'), db.get('kv', 'insightIdeas')]).then(([s, e, a]) => { S = cleanSnapshots(s); E = cleanExperiments(e); A = cleanIdeas(a); }).catch(() => {}));
  /** Keeps the words of a posting. One read off Borderless never goes over one you pasted, or over an earlier copy. */
  async function keep(key: string, text: string, from: Snapshot['from']): Promise<void> {
    const t = String(text ?? '').replace(/\r\n?/g, '\n').trim().slice(0, MAX_SNAPSHOT);
    await load();
    if (!key || (!t && from === 'borderless') || (from === 'borderless' && S[key])) return;
    if ((S[key]?.text ?? '') === t) return;
    await db.update('kv', 'snapshots', (was) => {
      const all = cleanSnapshots(was);
      if (t) all[key] = { at: now(), text: t, from }; else delete all[key];
      // The newest stay when there are more than fit.
      for (const [k] of Object.entries(all).sort(([, a], [, b]) => b.at.localeCompare(a.at)).slice(MAX_SNAPSHOTS)) delete all[k];
      return (S = all);
    });
    tell();
  }
  const writeE = (fn: (all: Record<string, Experiment>) => void) => load().then(() => db.update('kv', 'experiments', (was) => { const all = cleanExperiments(was); fn(all); return (E = all); })).then(tell);
  return {
    load, keep,
    /** The words kept for an application, or ''. */
    text: (key: string) => S[key]?.text ?? '',
    get snapshots() { return S; },
    get experiments() { return Object.values(E).sort((a, b) => b.start.localeCompare(a.start) || b.at.localeCompare(a.at)); },
    /** A new experiment, or changes to one (with its id). Returns its id. */
    saveExperiment: async (x: Omit<Experiment, 'id' | 'at'> & { id?: string }) => {
      const id = x.id ?? newId();
      await writeE((all) => { const c = cleanExperiments({ x: { ...all[id], ...x, id, at: all[id]?.at ?? now() } })[id]; if (c) { if (!x.end) delete c.end; if (!x.kind) delete c.kind; all[id] = c; } });
      return id;
    },
    removeExperiment: (id: string) => writeE((all) => { delete all[id]; }),
    /** The AI's guesses, if you asked for them. */
    get ideas() { return A; },
    /** Keeps them, or removes them with null. */
    setIdeas: (list: Idea[] | null) => load().then(() => db.update('kv', 'insightIdeas', () => (A = list ? { at: now(), list } : null))).then(tell),
    onChange: (fn: () => void) => { listeners.add(fn); return () => listeners.delete(fn); },
  };
}
/** The one the page uses. */
export const insightStore = createInsightStore();

/** The words of a posting on Borderless, or '' when it has none or is gone. A public page: nothing about you is sent. */
export const postingText = (id: number): Promise<string> => fetch(`/api/postings/${encodeURIComponent(id)}`).then(async (res) => (res.ok ? String(((await res.json()) as { description?: string | null }).description ?? '') : ''));

/** Where the words of a posting can be read from: what you pasted for it, or the posting on Borderless. */
export interface PostingSource { pasted(key: string): Promise<string>; posting(id: number): Promise<string> }
/** An application as far as this needs it. */
interface Applied { key: string; id?: number | null; source?: string | null; appliedAt?: string }
/**
 * Keeps the words of the postings you applied to that have none yet: the newest first, four at a time, each
 * asked for once. `since` keeps it to applications made after that time (ms), for the copy taken as you apply.
 */
export function createCapture(S: Pick<InsightStore, 'load' | 'keep' | 'text'>, src: PostingSource) {
  const asked = new Set<string>();
  let busy = 0;
  async function run(records: Applied[], { since = 0, max = 80 }: { since?: number; max?: number } = {}): Promise<number> {
    await S.load();
    const todo = records.filter((r) => r.appliedAt && !asked.has(r.key) && !S.text(r.key) && (!since || Date.parse(r.appliedAt) >= since))
      .sort((a, b) => String(b.appliedAt).localeCompare(String(a.appliedAt))).slice(0, max);
    if (!todo.length) return 0;
    for (const r of todo) asked.add(r.key);
    busy += todo.length;
    let kept = 0;
    const one = async () => {
      for (let r = todo.shift(); r; r = todo.shift()) {
        try {
          const mine = await src.pasted(r.key), text = mine || (r.id != null && !r.source ? await src.posting(r.id) : '');
          if (text) { await S.keep(r.key, text, mine ? 'you' : 'borderless'); kept++; }
        } catch { /* left out: the page says how many postings could be read */ }
        busy--;
      }
    };
    await Promise.all([one(), one(), one(), one()]);
    return kept;
  }
  return { run, get busy() { return busy; } };
}
