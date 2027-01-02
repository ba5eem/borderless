// Borderless Pulse: company × month hiring matrix on real job-board data. This is the page's first file (index.html), and
// all it does is ask for the hiring data, read what this browser keeps, and load the layout for this screen: the desktop
// (desktop.ts) or the phone (mobile.ts), never both. Public data comes from this server's read-only API. Personal things
// (watchlist, applied marks, notes, profile, API key, AI results) stay in this browser's IndexedDB and are never sent to
// the server.

import { askOnceMore } from './build.ts';
import { fetchPulse, keptPulse } from './pulse.ts';
import { fmtDay, h } from './dom.ts';
import { loadLocal } from './mine.ts';
import { MOBILE_Q } from './breakpoint.ts';
import { returnFromDialogs } from './keepfocus.ts';
import { toast } from './toast.ts';
import { usePulse } from './data.ts';
import type { Boot } from './services.ts';

const layoutFor = (phone: boolean): Promise<{ start(boot: Boot): Promise<void> }> => (phone ? import('./mobile.ts') : import('./desktop.ts'));

async function start(app: HTMLElement) {
  returnFromDialogs();
  const local = loadLocal(); // while Pulse is on its way
  // Coming back to the app draws from the copy this browser kept, and the server's answer replaces it (#405).
  const fresh = fetchPulse();
  fresh.catch(() => {}); // looked at below
  // The layout's code is asked for at the same time.
  let phone = MOBILE_Q.matches, code = layoutFor(phone);
  code.catch(() => {}); // waited for below, which says so if it failed
  const kept = await keptPulse();
  let pulse, layout;
  try {
    pulse = (kept ?? await fresh).pulse;
    if (MOBILE_Q.matches !== phone) { phone = !phone; code = layoutFor(phone); } // the window changed its size while Pulse loaded
    layout = await code;
  } catch (e) {
    if (pulse && askOnceMore()) return;
    app.replaceChildren(h('div', { class: 'boot' }, h('p', null, 'Could not load hiring data.'), h('p', { class: 'mut' }, e instanceof Error && e.message ? e.message : String(e)), h('button', { class: 'sg', onclick: () => location.reload() }, 'Try again')));
    return;
  }
  const asOf = pulse.asOf;
  // Meanwhile a thin bar at the top says that newer data is on its way (#432).
  const getting = h('div', { class: 'getting', role: 'progressbar', 'aria-label': 'Checking for newer hiring data' });
  function catchUp() {
    if (!kept) return;
    document.body.append(getting);
    fresh.finally(() => getting.remove()).then((d) => { if (d.text !== kept.text) usePulse(d.pulse, { start: true }); }, () => toast(`Could not check for newer hiring data. This is from ${fmtDay(asOf)}.`, { ms: 6000 }));
  }
  await layout.start({ app, pulse, local, catchUp });
}

const app = document.getElementById('app');
if (app) void start(app);
