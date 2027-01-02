// Hiring Platform Intelligence (#330, tips #442): which hiring system an employer takes applications through,
// how sure that is and where it was seen, and which employers you applied to before use the same
// one. Worked out here from public company data and the applications in this browser; nothing is
// sent. It says that two employers use the same product, and never that they share anything about
// you: that is not known (platforms-data.ts has what is). The list of employers and systems is the
// catalog itself, so it grows with every employer added, board found or board that moves.

import { h } from './dom.ts';
import type { Kid } from './dom.ts';
import { PLATFORM, atsFromUrl } from './jobui.ts';
import { tipsBlock } from './ats-tips.ts';
import type { IsoTime, JobRecord, PulseCompany } from './types.ts';

/** confirmed: Borderless reads the employer's own board there. likely: only a link, or a board that stopped answering. */
export type Confidence = 'confirmed' | 'likely';
export type PlatformCompany = Pick<PulseCompany, 'id' | 'name'> & Partial<Pick<PulseCompany, 'boards' | 'careers' | 'page'>>;
export interface Identified { key: string; name: string; confidence: Confidence; source: string; url: string | null; checkedAt: IsoTime | null }
export interface Shared { key: string; name: string; confidence: Confidence; companies: { name: string; id: string | null }[] }
type Applied = Pick<JobRecord, 'platform' | 'url'>;

/** Sites that list other employers' jobs are not hiring systems. */
const isSystem = (k: string | null | undefined): k is string => !!k && k !== 'hiringcafe' && k in PLATFORM;

/** The hiring systems of an employer, each with how sure that is and its source. None found: an empty list. Pure. */
export function identify(c: PlatformCompany): Identified[] {
  const out = new Map<string, Identified>();
  for (const b of c.boards ?? []) {
    if (!isSystem(b.platform)) continue;
    const ok = !b.errors && b.status !== 'error', have = out.get(b.platform);
    if (have && (have.confidence === 'confirmed' || !ok)) continue;
    out.set(b.platform, { key: b.platform, name: PLATFORM[b.platform] ?? b.platform, confidence: ok ? 'confirmed' : 'likely', url: null, checkedAt: b.checkedAt,
      source: ok ? 'Its own job board there, read every hour' : 'Its job board there, which did not answer at the last check' });
  }
  if (out.size) return [...out.values()];
  for (const [url, source] of [[c.careers, 'Its careers link points there'], [c.page?.url, 'Its careers page is there']] as const) {
    const k = atsFromUrl(url);
    if (isSystem(k)) return [{ key: k, name: PLATFORM[k] ?? k, confidence: 'likely', source, url: url ?? null, checkedAt: c.page?.checkedAt ?? null }];
  }
  return [];
}

/** The system one application went through: the posting's board, its link, or the employer's if there is only one. Pure. */
export function systemOf(r: Applied, c: PlatformCompany | null | undefined): string | null {
  if (isSystem(r.platform)) return r.platform;
  const k = atsFromUrl(r.url);
  if (isSystem(k)) return k;
  const [only, more] = c ? identify(c) : [];
  return only && !more ? only.key : null;
}

const same = (s: unknown) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
/**
 * The employers you applied to before through a system that this one uses too, the latest first.
 * platform: the system of the posting you are looking at, when it is known. Pure.
 */
export function sharedBefore(c: PlatformCompany, jobs: Record<string, JobRecord> | undefined, companyOf: (id: string) => PlatformCompany | null | undefined, platform: string | null = null): Shared[] {
  const own = identify(c), mine = platform ? own.filter((p) => p.key === platform) : own;
  if (platform && !mine.length && isSystem(platform)) mine.push({ key: platform, name: PLATFORM[platform] ?? platform, confidence: 'confirmed', source: '', url: null, checkedAt: null });
  const past = Object.values(jobs ?? {}).filter((r) => r.appliedAt && r.company !== c.id && same(r.companyName) !== same(c.name))
    .sort((a, b) => Number(a.appliedAt === 'unknown') - Number(b.appliedAt === 'unknown') || String(b.appliedAt).localeCompare(String(a.appliedAt)));
  return mine.map((p) => {
    const companies = new Map<string, { name: string; id: string | null }>();
    for (const r of past) {
      const other = r.company ? companyOf(r.company) : null, name = (other?.name ?? r.companyName ?? '').trim();
      if (name && !companies.has(same(name)) && systemOf(r, other) === p.key) companies.set(same(name), { name, id: other?.id ?? null });
    }
    return { key: p.key, name: p.name, confidence: p.confidence, companies: [...companies.values()] };
  }).filter((s) => s.companies.length);
}

/** "You previously applied to A, B and 2 others, which also use Greenhouse." Pure. */
export function sharedText(s: Shared): string {
  const n = s.companies.length, first = s.companies.slice(0, n > 3 ? 2 : 3).map((x) => x.name), rest = n - first.length;
  const names = rest ? `${first.join(', ')} and ${rest} others` : first.length > 1 ? `${first.slice(0, -1).join(', ')} and ${first.at(-1)}` : first[0];
  return `You previously applied to ${names}, which also ${n === 1 ? 'uses' : 'use'} ${s.name}.${s.confidence === 'likely' ? ' This employer seems to use it too.' : ''}`;
}

/** Notes you opened stay open when the page is drawn again, as it is when the roles arrive. */
const opened = new Set<string>();
function note(title: string, says: string, ...inside: Kid[]) {
  const key = `${title} ${says}`;
  return h('details', { class: 'shp', open: opened.has(key) },
    // Noted at the click: a redraw may come before `toggle` does.
    h('summary', { onclick: (e: MouseEvent & { currentTarget: HTMLElement }) => { if ((e.currentTarget.parentElement as HTMLDetailsElement).open) opened.delete(key); else opened.add(key); } }, h('strong', null, title), says ? h('span', null, says) : null), ...inside);
}
/**
 * The note in the company panel and beside a posting, or null: what is known to help when you apply through
 * this employer's system (#442), and the employers you met there before. openMore: shows the Hiring systems view.
 */
export function hiringNote(systems: Pick<Identified, 'key' | 'name'>[], shared: Shared[], openMore?: (() => void) | null) {
  const tips = systems.length ? tipsBlock(systems) : null;
  if (!shared.length) return tips ? note(`Tips for applying through ${systems.map((s) => s.name).join(' and ')}`, '', tips) : null;
  return note('Shared hiring platform detected', shared.map(sharedText).join(' '),
    tips,
    h('p', null, 'This is for information, not a reason to skip the role. Some hiring platforms may process candidate information for several employers, but shared rejection data has not been established. Each employer normally keeps its own applicants and makes its own decisions.'),
    openMore ? h('button', { class: 'lk', type: 'button', onclick: openMore }, 'What is known about these systems →') : null);
}
