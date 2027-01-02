// Company intelligence views, wired once for both layouts (services.ts): Watchlist (#153), Compare
// (#159), Trends (#160) and Skills (#161), plus the evidence and consistency blocks of the
// company panel (#143, #160). Each view is self-contained and has one entry point (`views`),
// so the top-level navigation can place them wherever it ends up (#147).

import { h } from './dom.ts';
import { createHistory } from './history.ts';
import { createWatchlist } from './watchlist.ts';
import { createCompare } from './compare.ts';
import { createTrends, consistency as steadiness, consistencySection } from './trends.ts';
import { createSkills } from './skills.ts';
import { companyEvidence, evidenceBlock, reachChip } from './evidence.ts';
import { growth } from './growth.ts';
import type { Kid } from './dom.ts';
import type { ReachJob } from './evidence.ts';
import type { Company, CompanyDetail, Details, Mine, Pulse, SomeProfile } from './types.ts';
import type { Tracker } from './tracker.ts';

export type IntelView = 'watchlist' | 'compare' | 'trends' | 'skills' | 'platforms' | 'profile';
export interface IntelContext {
  companies: () => Company[];
  pulse: () => Pulse;
  mine: Mine;
  save: (opts?: { now?: boolean }) => void;
  details: Details;
  loadDetail: (id: string, opts?: { retry?: boolean; idle?: boolean }) => Promise<void>;
  tracker: Tracker;
  profile: () => SomeProfile | null | undefined;
  select: (id: string) => void;
  rerender: () => void;
  /** How public data is asked for: past the browser's own copy while the owner is signed in (#485). */
  keptOrNot?: () => RequestInit;
  /** The Career profile view (#336), loaded when it is first opened. */
  careerView?: (rerender: () => void) => Promise<CareerPage>;
}
interface CareerPage { view(): HTMLElement; aside(onCareer: boolean): HTMLElement[]; focusSection(id: string): void }
export type Intel = ReturnType<typeof createIntel>;

export const INTEL_VIEWS: [key: IntelView, name: string, tip: string][] = [
  ['watchlist', 'Watchlist digest', 'Everything that changed at the employers you watch since you last looked, quiet ones included'],
  ['compare', 'Compare', 'Two or three employers side by side, with dated sources'],
  ['trends', 'Trends', 'Openings, reopenings and closures month by month, with coverage'],
  ['skills', 'Skills', 'Titles, skills and certifications that keep coming up in your watched employers’ postings'],
  ['platforms', 'Hiring systems', 'The system each employer takes applications through, and what is known about it'],
  ['profile', 'Career profile', 'How your résumés and LinkedIn come across, your skills, and what your own applications say so far: strengths, gaps, opportunities and how you apply'],
];

/**
 * ctx: companies(), pulse(), mine, save(), details, loadDetail(id), tracker, profile(),
 * select(id), rerender().
 */
export function createIntel(ctx: IntelContext) {
  let queued = false;
  // Many history and detail loads land together: one redraw for each frame.
  const rerender = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; ctx.rerender(); }); };
  const history = createHistory({ onLoad: rerender, keptOrNot: ctx.keptOrNot });
  const watched = (id: string) => !!ctx.mine.watch[id];
  const base = { ...ctx, rerender };
  const compare = createCompare({ ...base, history });
  const watchlist = createWatchlist({ ...base, compare });
  const trends = createTrends({
    ...base, watched, history,
    catalogNote: () => {
      const g = growth(ctx.pulse().catalog?.history ?? [], ctx.companies().length);
      return `The catalog count in the header (${g.delta !== null ? `${g.delta >= 0 ? '+' : ''}${g.delta} since ${g.since}` : 'companies added over time'}) counts companies added to Borderless, not employers growing.`;
    },
  });
  const skills = createSkills({ ...base, watched, history });
  /** A view that loads when it is first opened. */
  const later = (get: () => Promise<{ view(): HTMLElement }>) => {
    let it: { view(): HTMLElement } | null = null, loading = false, failed = false;
    const load = () => { loading = true; failed = false; get().then((v) => { it = v; }, () => { failed = true; }).finally(() => { loading = false; rerender(); }); };
    return (): HTMLElement => {
      if (it) return it.view();
      if (!loading && !failed) load();
      return failed ? h('div', { class: 'intel' }, h('div', { class: 'wempty' }, h('p', null, 'This view could not be loaded.'), h('button', { class: 'jb', type: 'button', onclick: () => { load(); rerender(); } }, 'Try again'))) : h('div', { class: 'loading' }, 'Loading…');
    };
  };
  const platforms = later(() => import('./platforms-ui.ts').then((m) => m.createPlatforms(base)));
  let career: CareerPage | null = null, section = '';
  const profile = later(() => ctx.careerView!(rerender).then((v) => { if (section) v.focusSection(section); return (career = v); }));
  const P: { cat: string; month: string | null; id: string | null } = { cat: 'all', month: null, id: null };

  return {
    history, compare, watchlist,
    /** The side panel of Career and Applications (#403, #434): what to do next. It loads with the Career view. */
    careerAside: (onCareer: boolean): HTMLElement[] => career?.aside(onCareer) ?? [profile()],
    /** Career, from one of its parts on: it may still have to load (#559). Going there is the caller's. */
    focusCareer(id: string) { if (career) career.focusSection(id); else section = id; rerender(); },
    load: () => watchlist.load(),
    views: { watchlist: () => watchlist.view(), compare: () => compare.view(), trends: (list: Company[]) => trends.view(list), skills: () => skills.view(), platforms, profile },
    /** The label of a view button, with the unread count on Watchlist. */
    label: (k: string, t: string): Kid => (k === 'watchlist' ? [t, ' ', h('span', { class: 'm n' }, watchlist.count())] : t),
    /** Company panel: the evidence block next to Watch. */
    evidence: (c: Company, d: CompanyDetail | null | undefined) => evidenceBlock(companyEvidence(c, ctx.pulse().asOf, d?.company ?? null)),
    /** The months of an employer's history that were read, and those with an opening; null until it is there. */
    months(c: Company) { const hist = c.tracked === 'board' ? history.get(c.id, 365) : null; return hist ? steadiness(hist) : null; },
    /** Company panel: hiring consistency (replaces the placeholder signals). */
    consistency(c: Company, opts: { sec?: string; title?: string; before?: Kid } = {}) {
      if (P.id !== c.id) Object.assign(P, { id: c.id, month: null });
      const hist = c.tracked === 'board' ? history.get(c.id, 365) : null;
      return consistencySection(c, hist, history.state(c.id, 365), {
        cat: P.cat, picked: P.month, pick: (m: string) => { P.month = P.month === m ? null : m; rerender(); },
        retry: () => history.retry(c.id, 365), ...opts,
      });
    },
    /** A role's reach chip: Worldwide, Fits your location, Location restricted or Check requirements. */
    reach: (j: ReachJob, c: Company) => reachChip(j, ctx.profile(), c.status === 'source_verified_worldwide' ? 'worldwide' : null),
    /**
     * Phones: the views of one tab (#149): the Watchlist tab shows the digest, the Intelligence
     * tab Compare, Trends and Skills. `tab` and `onTab` let the caller keep which one is open.
     */
    mobile({ tabs: keys = ['watchlist', 'compare', 'trends', 'skills'], tab = M.tab, onTab = null }: { tabs?: IntelView[]; tab?: IntelView; onTab?: ((tab: IntelView) => void) | null } = {}) {
      const tabs = ([['watchlist', 'Changes'], ['compare', 'Compare'], ['trends', 'Trends'], ['skills', 'Skills'], ['platforms', 'Hiring systems'], ['profile', 'Career profile']] as [IntelView, string][]).filter(([k]) => keys.includes(k));
      M.tab = tabs.some(([k]) => k === tab) ? tab : tabs[0][0];
      return h('div', { class: 'intel-m' },
        tabs.length > 1 ? h('div', { class: 'segs isub', role: 'group', 'aria-label': 'Views' }, tabs.map(([k, t]) =>
          h('button', { class: 'sg sm' + (M.tab === k ? ' on' : ''), type: 'button', 'aria-pressed': String(M.tab === k), onclick: () => { M.tab = k; onTab?.(k); ctx.rerender(); } }, t))) : null,
        M.tab === 'compare' ? compare.view({ stacked: true }) : M.tab === 'trends' ? trends.view(ctx.companies().filter((c) => watched(c.id)), { stacked: true }) : M.tab === 'skills' ? skills.view() : M.tab === 'platforms' ? platforms() : M.tab === 'profile' ? profile() : watchlist.view());
    },
  };
}
const M: { tab: IntelView } = { tab: 'watchlist' };
