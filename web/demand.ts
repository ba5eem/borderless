// What employers ask for right now, by kind of role: how many of the open remote roles Borderless tracks name each skill.
// The server counts it once after each scan, for every kind at once (/api/demand), and the browser picks the kind and
// compares it with a résumé here: the server is never told which one. Pure.
//
// Only roles whose text could be read count, and with too few of them nothing is said.

import { CATEGORIES, categoriesOf } from './categories.ts';
import { unpackAsks } from './asks.ts';
import { SKILL_BY_KEY, namedIn } from './skillwords.ts';
import type { Day, OpenList } from './types.ts';

/** Fewer roles than this say nothing about a kind of role. */
export const LEAST_ROLES = 30;
const TOP = 30;
/** One kind of role: how many were read, and how many of them name each skill, most first. */
export interface DemandKind { key: string; label: string; roles: number; skills: [key: string, n: number][] }
export interface Demand { day: Day; roles: number; kinds: DemandKind[] }

/** Named by fewer employers than this, a skill says what those ask for, not what the kind of role does. */
const LEAST_EMPLOYERS = 5;
/** An employer's standing text ("our recruiting team") names a field of work in most of its roles, whatever they are. Tools, languages and certificates are not named that way. */
const STANDING = { roles: 10, share: 0.6 };

export function demandOf(open: Pick<OpenList, 'rows' | 'skills'>, day: Day): Demand {
  const keys = open.skills ?? [], read: { board: number; title: string; skills: string[] }[] = [];
  const boards = new Map<number, { roles: number; n: Map<string, number> }>();
  for (const [, board, title, , , , , , packed] of open.rows) {
    const a = unpackAsks(packed, keys);
    if (!a || a.unread) continue; // no text, so its silence says nothing
    const skills = [...new Set(a.skills)], b = boards.get(board) ?? { roles: 0, n: new Map<string, number>() };
    b.roles++;
    for (const s of skills) b.n.set(s, (b.n.get(s) ?? 0) + 1);
    boards.set(board, b);
    read.push({ board, title, skills });
  }
  const standing = (board: number, s: string) => { const b = boards.get(board); return SKILL_BY_KEY.get(s)?.kind === 'skill' && !!b && b.roles >= STANDING.roles && (b.n.get(s) ?? 0) / b.roles >= STANDING.share; };
  const all = new Map<number, { roles: number; n: Map<string, { n: number; boards: Set<number> }> }>();
  for (const { board, title, skills } of read) for (const c of categoriesOf(title)) {
    const k = all.get(c) ?? { roles: 0, n: new Map() };
    k.roles++;
    for (const s of skills) if (!standing(board, s)) { const x = k.n.get(s) ?? { n: 0, boards: new Set() }; x.n++; x.boards.add(board); k.n.set(s, x); }
    all.set(c, k);
  }
  return { day, roles: read.length, kinds: CATEGORIES.flatMap(({ key, label }, i): DemandKind[] => {
    const k = all.get(i);
    return !k || k.roles < LEAST_ROLES ? [] : [{ key, label, roles: k.roles,
      skills: [...k.n].filter(([, x]) => x.boards.size >= LEAST_EMPLOYERS).map(([s, x]): [string, number] => [s, x.n]).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, TOP) }];
  }) };
}

/** The kind of role these titles name, the first that has enough roles: the posting's title goes first, then the person's own. */
export function kindOf(d: Demand, titles: (string | null | undefined)[]): DemandKind | null {
  for (const t of titles) for (const c of categoriesOf(t ?? '')) { const k = d.kinds.find((x) => x.key === CATEGORIES[c]?.key); if (k) return k; }
  return null;
}

export interface Wanted { label: string; pct: number; n: number; have: boolean }
/** What these roles name most, and whether the résumé names it too. Under one in twenty is left out. */
export function wantedIn(k: DemandKind, resume: string, most = 10): Wanted[] {
  const have = namedIn(resume);
  return k.skills.map(([key, n]) => ({ label: SKILL_BY_KEY.get(key)?.label ?? key, n, pct: Math.round(n / k.roles * 100), have: have.has(key) })).filter((w) => w.pct >= 5).slice(0, most);
}
