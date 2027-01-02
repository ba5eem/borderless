// The mark for startups: a small sprout after the name, and one line in the company panel saying
// what is known and where it was read. `c.startup` comes from the API (startupFacts in
// scanner/src/api.ts), from data/startups.csv. A company without it is not known to be a startup,
// which is not the same as knowing that it is not one.

import { h, ext } from './dom.ts';
import type { CompanyFacts } from './types.ts';

type MaybeStartup = Partial<Pick<CompanyFacts, 'startup'>> | null | undefined;

export const STARTUP_LABEL = 'Startups';
export const STARTUP_TIP = 'Only employers marked as startups: young, still-growing companies from Borderless’s startup research, with the year founded and funding when known.';

/** "Startup · founded 2021 · Series B · team of about 254", leaving out what is not known. */
export function startupText(c: MaybeStartup): string {
  const s = c?.startup;
  if (!s) return '';
  const team = s.team ? String(s.team).replace(/[(;].*$/s, '').trim() : '';
  return ['Startup', s.founded ? `founded ${s.founded}` : null, s.stage, team ? `team of ${team}` : null].filter(Boolean).join(' · ');
}

const NS = 'http://www.w3.org/2000/svg';
/** A sprout: a stem with two leaves, in the text's size. */
function sprout() {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of ['M8 15V7.5', 'M8 9C8 5.5 5.5 3.6 1.5 3.6 1.5 7.2 4 9 8 9Z', 'M8 7C8 3.4 10.4 1.4 14.5 1.4 14.5 5.2 12 7 8 7Z']) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}

/** The sprout that follows a startup's name, or null. */
export function startupEl(c: MaybeStartup) {
  if (!c?.startup) return null;
  return h('span', { class: 'startup-mk', role: 'img', 'aria-label': 'Startup', title: startupText(c) }, sprout());
}

/** The panel's line, with the funding in words and its source, or null. */
export function startupLine(c: MaybeStartup) {
  const s = c?.startup;
  if (!s) return null;
  return h('div', { class: 'startup-line', title: `From Borderless’s startup research${s.on ? `, checked ${s.on}` : ''}. Team size and funding are as the source gives them.` },
    sprout(), h('span', null, h('b', null, 'Startup'), startupText(c).slice('Startup'.length),
      s.detail ? h('span', { class: 'mut' }, ` · ${s.detail}`) : null, s.source ? [' · ', ext(s.source, 'Source')] : null));
}
