// The DISC readings you have (#398), every one of them, so that two versions of a résumé, or a résumé
// and LinkedIn, can be put side by side. Kept in this browser only. What a reading is: disc.ts.
//
//   kv 'disc' { scans: { [id]: Scan }, linkedin?: { text, name, at } }
//
// A résumé is read again whenever its text changes, with fixed rules and for free. The same text read
// with the same version is the same reading: it is not written down twice, and an AI is not paid twice.

import * as store from './store.ts';
import { newId, shortHash } from './browser-safe.ts';
import { RULES, DIM_KEYS, TRAIT_KEYS, analyze, checkQuotes, inputKey, inputOf } from './disc.ts';
import { sure } from './sure.ts';
import type { DiscResult, ProfileInput, Source } from './disc.ts';
import type { Doc, IsoTime } from './types.ts';

declare module './store.ts' {
  interface KvSchema { disc: DiscData; }
}

export const LINKEDIN = 'linkedin';
export type By = 'rules' | 'ai';
export interface Scan {
  id: string;
  source: Source;
  /** The document's id, or 'linkedin'. */
  ref: string;
  /** What it was called then. */
  name: string;
  at: IsoTime;
  /** Which text it was: the same letters and digits mean the same text. */
  input: string;
  by: By;
  /** The rules, or the AI's model and prompt. */
  version: string;
  result: DiscResult;
}
export interface LinkedInText { text: string; name: string; at: IsoTime }
export interface DiscData { scans: Record<string, Scan>; linkedin?: LinkedInText }

const isObj = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v);
const whole = (r: unknown) => isObj(r) && Array.isArray(r.evidence) && Array.isArray(r.limits) && isObj(r.observed) && ['sections', 'skills', 'titles', 'vague'].every((k) => Array.isArray(r.observed[k]))
  && isObj(r.dims) && DIM_KEYS.every((d) => isObj(r.dims[d])) && isObj(r.traits) && TRAIT_KEYS.every((t) => isObj(r.traits[t])) && (r.shares === null || isObj(r.shares));
/** What was saved, with anything damaged left out. Pure. */
export function cleanDisc(x: unknown): DiscData {
  const d = isObj(x) ? x : {}, scans: DiscData['scans'] = {};
  for (const [id, s] of Object.entries(isObj(d.scans) ? d.scans : {})) if (isObj(s) && typeof s.ref === 'string' && typeof s.input === 'string' && whole(s.result)) scans[id] = { ...s, id, source: s.source === 'linkedin' ? 'linkedin' : 'resume', by: s.by === 'ai' ? 'ai' : 'rules', name: String(s.name ?? ''), at: String(s.at ?? ''), version: String(s.version ?? '') } as Scan;
  const l = isObj(d.linkedin) && typeof d.linkedin.text === 'string' && d.linkedin.text.trim() ? { text: d.linkedin.text, name: String(d.linkedin.name ?? ''), at: String(d.linkedin.at ?? '') } : undefined;
  return { scans, ...(l ? { linkedin: l } : {}) };
}
/** Newest first. Pure. */
export const newest = (d: DiscData, keep: (s: Scan) => boolean = () => true) => Object.values(d.scans).filter(keep).sort((a, b) => b.at.localeCompare(a.at));

export type DiscStore = ReturnType<typeof createDisc>;
/** Read again before each write, so that two tabs keep each other's. */
export function createDisc() {
  let D: DiscData = { scans: {} }, loaded: Promise<DiscData> | null = null;
  const listeners = new Set<() => void>();
  const load = () => (loaded ??= store.get('kv', 'disc').then((x) => (D = cleanDisc(x))).catch(() => D));
  async function write(fn: (d: DiscData) => void) {
    await load();
    await store.update('kv', 'disc', (x) => { const next = cleanDisc(x); fn(next); D = next; return next; });
    for (const f of listeners) f();
  }
  /** Writes a reading down, unless the last one of the same text, by the same reader, is the same. */
  async function keep(s: Omit<Scan, 'id' | 'at'>): Promise<Scan> {
    await load();
    const same = (d: DiscData) => { const last = newest(d, (x) => x.ref === s.ref && x.by === s.by)[0]; return last && last.input === s.input && last.version === s.version ? last : null; };
    let out = same(D);
    if (out) return out;
    await write((d) => { out = same(d); if (!out) { const id = newId(); out = d.scans[id] = { ...s, id, at: new Date().toISOString() }; } });
    return sure(out as Scan | null, 'the reading');
  }
  const scan = async (ref: string, source: Source, name: string, x: ProfileInput) => keep({ ref, source, name, input: await shortHash(inputKey(x)), by: 'rules', version: RULES, result: analyze(x) });
  const textOf = (ref: string, docs: { get(id: string): Doc | null }): { source: Source; name: string; x: ProfileInput } | null => {
    if (ref === LINKEDIN) return D.linkedin ? { source: 'linkedin', name: 'LinkedIn profile', x: inputOf('linkedin', D.linkedin.text) } : null;
    const d = docs.get(ref);
    return d?.text ? { source: 'resume', name: d.name, x: inputOf('resume', d.text) } : null;
  };
  return {
    load, textOf,
    get data() { return D; },
    /** Reads a résumé with the fixed rules. Letters, and files without text, are not read. */
    scanDoc: async (d: Pick<Doc, 'id' | 'name' | 'kind' | 'text'>) => (d.kind === 'resume' && d.text?.trim() ? scan(d.id, 'resume', d.name, inputOf('resume', d.text)) : null),
    /** An AI's reading of this very text that is there already: the same question is not paid for twice. */
    async known(x: ProfileInput, version: string) { await load(); const input = await shortHash(inputKey(x)); return newest(D, (s) => s.by === 'ai' && s.input === input && s.version === version)[0] ?? null; },
    /** An AI's evidence, checked against the text and counted like the rules' own. */
    async keepAi(ref: string, t: { source: Source; name: string; x: ProfileInput }, version: string, found: Parameters<typeof checkQuotes>[1] | Scan) {
      const result = Array.isArray(found) ? analyze(t.x, checkQuotes(t.x, found)) : found.result;
      return keep({ ref, source: t.source, name: t.name, input: await shortHash(inputKey(t.x)), by: 'ai', version, result });
    },
    /** Saves your LinkedIn text and reads it. */
    async setLinkedIn(text: string, name: string) { await write((d) => { d.linkedin = { text, name, at: new Date().toISOString() }; }); return scan(LINKEDIN, 'linkedin', 'LinkedIn profile', inputOf('linkedin', text)); },
    /** The LinkedIn text, and every reading of it. */
    removeLinkedIn: () => write((d) => { delete d.linkedin; for (const s of Object.values(d.scans)) if (s.ref === LINKEDIN) delete d.scans[s.id]; }),
    remove: (id: string) => write((d) => { delete d.scans[id]; }),
    removeAll: () => write((d) => { d.scans = {}; }),
    onChange: (fn: () => void) => { listeners.add(fn); return () => listeners.delete(fn); },
  };
}
/** The one the page uses. */
export const disc = createDisc();
