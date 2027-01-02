// Small pieces of the phone layout: its line icons, and the badges that say where a role can be done from.

import { h } from './dom.ts';
import { eligibility, textLabel } from './filters.ts';
import { citizenOf, countryLabel } from './seeker.ts';
import type { AI } from './ai-ui.ts';
import type { Eligible, OpenRole, PlacedJob, Profile, WorldwideLabel } from './types.ts';

/** Where a role can be done from: the label, and whether that is worldwide, where you are, open to you. */
export interface Elig { l: WorldwideLabel; ww: Eligible; here: Eligible; you: Eligible }
/** What is worked out once for a role and kept on it. */
export interface Cached { _tl?: WorldwideLabel; _e?: { l: WorldwideLabel; pf: Profile; v: Elig }; _cats?: number[] }
export type Candidate = OpenRole & Cached & { url?: string | null; cats?: string[] };

// ---------- line icons (one 24px grid, 1.5 stroke) ----------
const ICON = {
  pulse: 'M3 12h4l2.5-6 4 12 2.5-6H21',
  person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5c.6-4 3.6-6 7.5-6s6.9 2 7.5 6',
  matrix: 'M4 4h16v16H4zM4 9.33h16M4 14.66h16M9.33 4v16M14.66 4v16',
  matches: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 12h.01',
  star: 'M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 13.5l1.6 1.2-2 3.4-1.9-.8a7.5 7.5 0 0 1-2 1.2L14.8 21h-4l-.3-2.5a7.5 7.5 0 0 1-2-1.2l-1.9.8-2-3.4 1.6-1.2a7.6 7.6 0 0 1 0-2.4L4.6 9.9l2-3.4 1.9.8a7.5 7.5 0 0 1 2-1.2L10.8 3h4l.3 2.5a7.5 7.5 0 0 1 2 1.2l1.9-.8 2 3.4-1.6 1.2a7.6 7.6 0 0 1 0 2.4z',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5L20 20',
  filter: 'M4 6h16M7 12h10M10 18h4',
  back: 'M15 5l-7 7 7 7',
  chev: 'M9 5l7 7-7 7',
  ext: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  check: 'M5 12.5l4.5 4.5L19 7',
  eye: 'M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  hide: 'M4 4l16 16M10 5.6A9.7 9.7 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.6 3.4M6.6 6.6A17 17 0 0 0 2.5 12s3.5 6.5 9.5 6.5c1.6 0 3-.4 4.3-1.1',
  doc: 'M7 3h7l4 4v14H7zM14 3v4h4M9.5 12h6M9.5 15.5h6',
  warn: 'M12 4l9 16H3zM12 10v4M12 17h.01',
  close: 'M6 6l12 12M18 6L6 18',
  apps: 'M4 8h16v11H4zM9 8V5h6v3M4 13h16',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01',
};
export type IconName = keyof typeof ICON;
const svgNS = 'http://www.w3.org/2000/svg';
export function icon(name: IconName, filled = false) {
  const s = document.createElementNS(svgNS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'i'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(svgNS, 'path'); p.setAttribute('d', ICON[name]);
  if (filled) p.setAttribute('fill', 'currentColor');
  s.append(p);
  return s;
}

/** Where roles can be done from, for you. */
export function createPlaces(ai: Pick<AI, 'labelOf' | 'profile'>) {
  // A Claude or owner label when there is one; otherwise only what the location text says,
  // shown dashed and never counted as checked.
  function eligOf(p: PlacedJob & Cached & { id: number }): Elig {
    const real = ai.labelOf(p.id);
    const l = real ?? (p._tl ??= textLabel(p));
    const pf = ai.profile;
    if (p._e && p._e.l === l && p._e.pf === pf) return p._e.v;
    const v = { l, ww: eligibility(l, null, p) === 'yes' ? 'yes' : l.scope === 'unclear' && !p.limit ? 'maybe' : 'no', here: eligibility(l, { ...pf, where: { ...pf.where, us: false } }, p), you: eligibility(l, pf, p) } as Elig; // null only without a label
    p._e = { l, pf, v };
    return v;
  }
  const E_TXT = { yes: '✓', maybe: '?', no: '✕' };
  function eligBadges(e: Elig, compact = false) {
    const pf = ai.profile;
    const src = e.l.src === 'text' ? ' txt' : '';
    const where = e.l.scope === 'worldwide' ? 'Worldwide' : e.l.scope === 'unclear' ? 'Location not stated' : e.l.scope === 'onsite_or_hybrid' ? 'Office or hybrid' : (e.l.regions ?? []).join(', ');
    const tip = (e.l.src === 'text' ? 'Read from the location text only; not verified. ' : e.l.source === 'owner' ? 'Checked by the owner. ' : 'Checked by Claude. ') + `Location: ${where}` + (e.l.evidence ? `\n“${e.l.evidence}”` : '');
    const cit = citizenOf(pf).map(countryLabel)[0], home = pf.livesIn || cit;
    const place = home ? (home.length > 11 ? home.slice(0, 2).toUpperCase() : home) : 'You';
    return h('div', { class: 'elig' },
      h('span', { class: `eb ${e.ww}${src}`, title: tip }, E_TXT[e.ww], ' Worldwide'),
      home ? h('span', { class: `eb ${e.here}${src}`, title: tip }, E_TXT[e.here], ` ${place}`) : h('span', { class: `eb ${e.you}${src}`, title: tip + '\nSet your citizenship in settings.' }, E_TXT[e.you], ' You'),
      e.you === 'maybe' && e.here === 'no' ? h('span', { class: 'eb maybe' + src, title: 'US-only remote role: counts for you because you have US work rights (settings)' }, '? US work rights') : null,
      compact ? null : (e.l.scope === 'unclear' ? h('span', { class: 'eb maybe' + src }, 'Verify before applying') : null));
  }
  return { eligOf, eligBadges };
}
