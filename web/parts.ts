// The parts of the page that services.ts makes, for the modules they are made of: those must not import services.ts back.
// Until a part is made it is null, and whoever reads it earlier says what it does without it.

import type { createChatHost } from './chat/host.ts';
import type { createAhead } from './season.ts';
import type { createApplications } from './applications.ts';
import type { createFocus } from './focus.ts';
import type { createLayout } from './layout.ts';
import type { createNewJobs } from './newjobs.ts';
import type { createOpportunities } from './opportunities.ts';
import type { createOwner } from './admin.ts';
import type { createNav } from './nav.ts';
import type { Prefs } from './prefs.ts';
import type { createSearches } from './searches.ts';
import type { createSetup } from './setup.ts';
import type { createStats } from './stats.ts';
import type { createThemes } from './themes.ts';
import type { AI } from './ai-ui.ts';
import type { Intel } from './intel.ts';

export interface Parts {
  ai: AI;
  owner: ReturnType<typeof createOwner>;
  intel: Intel;
  opps: ReturnType<typeof createOpportunities>;
  apps: ReturnType<typeof createApplications>;
  setup: ReturnType<typeof createSetup>;
  stats: ReturnType<typeof createStats>;
  focus: ReturnType<typeof createFocus>;
  newJobs: ReturnType<typeof createNewJobs>;
  prefs: Pick<Prefs, 'open'>;
  ahead: ReturnType<typeof createAhead>;
  chat: ReturnType<typeof createChatHost>;
  searches: ReturnType<typeof createSearches>;
  /** Of the desktop alone. */
  layout: ReturnType<typeof createLayout>;
  themes: ReturnType<typeof createThemes>;
  nav: ReturnType<typeof createNav>;
}
export let ai: Parts['ai'] | null = null, owner: Parts['owner'] | null = null, intel: Parts['intel'] | null = null, apps: Parts['apps'] | null = null, newJobs: Parts['newJobs'] | null = null, chat: Parts['chat'] | null = null,
  layout: Parts['layout'] | null = null, themes: Parts['themes'] | null = null, nav: Parts['nav'] | null = null;
const all: Partial<Parts> = {};
/** services.ts and desktop.ts say what they made. */
export function have(made: Partial<Parts>) {
  Object.assign(all, made);
  ai = all.ai ?? null; owner = all.owner ?? null; intel = all.intel ?? null; apps = all.apps ?? null; newJobs = all.newJobs ?? null; chat = all.chat ?? null; layout = all.layout ?? null; themes = all.themes ?? null; nav = all.nav ?? null;
}
/** A part that is there by the time anyone can press something. */
export function need<K extends keyof Parts>(name: K): Parts[K] {
  const x = all[name];
  if (!x) throw new Error(`${name} is not made yet`);
  return x;
}
