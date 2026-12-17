// Company intelligence views, wired once for app.js and mobile.js: Watchlist (#153), Compare
// (#159), Trends (#160) and Skills (#161), plus the evidence and consistency blocks of the
// company panel (#143, #160). Each view is self-contained and has one entry point (`views`),
// so the top-level navigation can place them wherever it ends up (#147).

import { h } from './dom.js';
import { createHistory } from './history.js';
import { createWatchlist } from './watchlist.js';
import { createCompare } from './compare.js';
import { createTrends, consistencySection } from './trends.js';
import { createSkills } from './skills.js';
import { companyEvidence, evidenceBlock, reachChip } from './evidence.js';
import { growth } from './growth.js';

export const INTEL_VIEWS = [
  ['watchlist', 'Watchlist digest', 'Everything that changed at the employers you watch since you last looked, quiet ones included'],
  ['compare', 'Compare', 'Two or three employers side by side, with dated sources'],
  ['trends', 'Trends', 'Openings, reopenings and closures month by month, with coverage'],
  ['skills', 'Skills', 'Titles, skills and certifications that keep coming up in your watched employers’ postings'],
];

/**
 * ctx: companies(), pulse(), mine, save(), details, loadDetail(id), tracker, profile(),
 * select(id), rerender().
 */
export function createIntel(ctx) {
  let queued = false;
  // Many history and detail loads land together: one redraw for each frame.
  const rerender = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; ctx.rerender(); }); };
  const history = createHistory({ onLoad: rerender });
  const watched = (id) => !!ctx.mine.watch[id];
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
  const P = { cat: 'all', month: null, id: null };

  return {
    history, compare, watchlist,
    load: () => watchlist.load(),
    views: { watchlist: () => watchlist.view(), compare: () => compare.view(), trends: (list) => trends.view(list), skills: () => skills.view() },
    /** The label of a view button, with the unread count on Watchlist. */
    label: (k, t) => (k === 'watchlist' ? [t, ' ', h('span', { class: 'm n' }, watchlist.count())] : t),
    /** Company panel: the evidence block next to Watch. */
    evidence: (c, d) => evidenceBlock(companyEvidence(c, ctx.pulse().asOf, d?.company ?? null)),
    /** Company panel: hiring consistency (replaces the placeholder signals). */
    consistency(c, opts = {}) {
      if (P.id !== c.id) Object.assign(P, { id: c.id, month: null });
      const hist = c.tracked === 'board' ? history.get(c.id, 180) : null;
      return consistencySection(c, hist, history.state(c.id, 180), {
        cat: P.cat, picked: P.month, pick: (m) => { P.month = P.month === m ? null : m; rerender(); },
        retry: () => history.retry(c.id, 180), ...opts,
      });
    },
    /** A role's reach chip: Worldwide, Fits your location, Location restricted or Check requirements. */
    reach: (j, c) => reachChip(j, ctx.profile(), c.status === 'source_verified_worldwide' ? 'worldwide' : null),
    /**
     * Phones: the views of one tab (#149): the Watchlist tab shows the digest, the Intelligence
     * tab Compare, Trends and Skills. `tab` and `onTab` let the caller keep which one is open.
     */
    mobile({ tabs: keys = ['watchlist', 'compare', 'trends', 'skills'], tab = M.tab, onTab = null } = {}) {
      const tabs = [['watchlist', 'Changes'], ['compare', 'Compare'], ['trends', 'Trends'], ['skills', 'Skills']].filter(([k]) => keys.includes(k));
      M.tab = tabs.some(([k]) => k === tab) ? tab : tabs[0][0];
      return h('div', { class: 'intel-m' },
        tabs.length > 1 ? h('div', { class: 'segs isub', role: 'group', 'aria-label': 'Views' }, tabs.map(([k, t]) =>
          h('button', { class: 'sg sm' + (M.tab === k ? ' on' : ''), type: 'button', 'aria-pressed': String(M.tab === k), onclick: () => { M.tab = k; onTab?.(k); ctx.rerender(); } }, t))) : null,
        M.tab === 'compare' ? compare.view({ stacked: true }) : M.tab === 'trends' ? trends.view(ctx.companies().filter((c) => watched(c.id)), { stacked: true }) : M.tab === 'skills' ? skills.view() : watchlist.view());
    },
  };
}
const M = { tab: 'watchlist' };
