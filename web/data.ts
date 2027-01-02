// The public data the page is drawn from: the Pulse (pulse.ts) with what is worked out for you, and the detail of each
// company, asked for when something shows it.

import { sum, SIZES } from './constants.ts';
import { companyAts } from './jobui.ts';
import { mine, stack } from './mine.ts';
import { intel, owner } from './parts.ts';
import { fetchPulse, trimOldest } from './pulse.ts';
import { render, shell } from './shell.ts';
import type { Company, CompanyDetail, Pulse, PulseCompany } from './types.ts';

/** /api/pulse. boot.ts sets it before anything is drawn. */
export let P: Pulse;
export let C: Company[] = []; // companies with derived fields
// By id, made once for each C: lists ask for a name for every one of tens of thousands of roles (#477).
let byId: { C: Company[]; map: Map<string, Company> } = { C: [], map: new Map() };
export function companyOf(id: string | null | undefined): Company | null {
  if (byId.C !== C) byId = { C, map: new Map(C.map((c) => [c.id, c])) };
  return byId.map.get(id ?? '') ?? null;
}
export const companyName = (id: string) => companyOf(id)?.name ?? id;
export const details = new Map<string, CompanyDetail | null>(); // null while it loads
let pulseGen = 0; // goes up with each new Pulse: what was asked for before it is not put back (#536)
const DETAILS = 50; // how many companies' roles stay in memory (#555); some have more than a thousand
/** Lets go of the companies opened longest ago, but of none a view is showing: it would ask for them again at once. */
const trimDetails = (newest: string) => trimOldest(details, DETAILS, (id, d) => !d || id === newest || id === shell?.company() || !!mine.watch[id] || !!intel?.compare.has(id));
export const detailFailed = new Set<string>(); // ids whose detail fetch failed: shown with Retry, not refetched on every render (#102)

function derive(c: PulseCompany): Company {
  const sizeIdx = SIZES.indexOf(c.size);
  const overlap = c.tech.filter((t) => stack().includes(t));
  const fit = c.tech.length && stack().length ? Math.min(100, 30 + overlap.length * 25 + (c.remote === 'fully_remote' || c.remote === 'remote_first' ? 15 : 0)) : null;
  const monthTotals = c.months ? c.months.map(sum) : null;
  return { ...c, sizeIdx: sizeIdx < 0 ? 7 : sizeIdx, overlap, fit, monthTotals, recent3: monthTotals ? sum(monthTotals.slice(-3)) : -1, ats: companyAts(c) };
}

/** Works everything out again: your skills, or what this browser keeps, may be others than before. */
export function rederive() { if (P) C = P.companies.map(derive); }
/** boot.ts: what the page is drawn from first. */
export function startWith(pulse: Pulse) { P = pulse; rederive(); }
/** Other data than the page was drawn from. start: it was drawn from an older copy, and the company it opened on by itself is chosen again. */
export function usePulse(next: Pulse, { start = false } = {}) {
  startWith(next);
  pulseGen++;
  details.clear();
  detailFailed.clear();
  shell?.onPulse(start);
  render();
}
/** Loads Pulse again after the owner changed something (milestone 6). */
export const reloadPulse = async () => { const { pulse } = await fetchPulse(); intel?.history.clear(); usePulse(pulse); };

/** When the page has nothing else to do. */
export const whenIdle = () => new Promise<void>((ok) => ((window as Partial<Window>).requestIdleCallback ? requestIdleCallback(() => ok(), { timeout: 2000 }) : setTimeout(ok, 300)));

/** The owner may have just corrected it: not the copy the browser kept, perhaps from before signing in (#485). */
export const keptOrNot = (): RequestInit => (owner?.signedIn ? { cache: 'no-cache' } : {});
/** Asks for what is known of a company, once. idle: not before the page has nothing else to do. */
export async function loadDetail(id: string, { retry = false, idle = false } = {}): Promise<void> {
  const had = details.get(id);
  if (had) { details.delete(id); details.set(id, had); } // opened again: the last to go
  if (details.has(id) || (detailFailed.has(id) && !retry)) return;
  detailFailed.delete(id);
  details.set(id, null);
  const gen = pulseGen;
  // Whoever waits for it gets what goes with the Pulse that came meanwhile.
  const overtaken = () => (idle ? undefined : loadDetail(id, { retry }));
  if (idle) await whenIdle();
  if (gen !== pulseGen) return overtaken();
  try {
    const r = await fetch(`/api/companies/${encodeURIComponent(id)}`, keptOrNot());
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const d: CompanyDetail = await r.json();
    if (gen !== pulseGen) return overtaken();
    details.set(id, d);
    trimDetails(id);
  } catch {
    if (gen !== pulseGen) return overtaken();
    details.delete(id);
    detailFailed.add(id);
  }
  shell?.onDetail(id);
}

/**
 * Waits for what this browser keeps, all of it together for at most LOCAL_MS: a slow or blocked
 * store must not leave the page blank (#394). What comes later than that is drawn when it comes.
 */
export const LOCAL_MS = 2500;
let tooLong: Promise<void> | null = null;
export function inTime(p: Promise<unknown>): Promise<unknown> {
  let late = false;
  tooLong ??= new Promise((r) => setTimeout(r, LOCAL_MS));
  return Promise.race([p.catch(() => {}).then(() => { if (late) { rederive(); render(); } }), tooLong.then(() => { late = true; })]);
}
