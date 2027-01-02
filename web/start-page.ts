// The desktop's views by name, and the one it opens on (landing.ts, #181), for the prompt and Preferences.

import { INTEL_VIEWS } from './intel.ts';
import { createLanding } from './landing.ts';
import { AREA_VIEWS } from './nav.ts';
import { VIEWS } from './views.ts';

const viewName = (v: string): string => (({ watchlist: 'Watchlist', opportunities: 'Opportunities', matches: '✦ Matches', applications: 'Applications' } as Record<string, string>)[v]
  ?? [...VIEWS, ...INTEL_VIEWS].find(([k]) => k === v)?.[1] ?? v);
export const START_PAGES = Object.values(AREA_VIEWS).flat().map((v): [view: string, name: string] => [v, viewName(v)]);
export const landing = createLanding({ kind: 'desktop', label: viewName, valid: (v) => START_PAGES.some(([k]) => k === v) });
