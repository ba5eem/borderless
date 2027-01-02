// The bar of the desktop: the area tabs, the views inside an area, the buttons at its end and the More menu (nav.ts, #147).

import { arcade, docs } from './popups.ts';
import { askBtn, chatBtn } from './talk.ts';
import { babyMode } from './baby-host.ts';
import { BABY_SHORTCUT } from './babymode.ts';
import { createLast } from './last.ts';
import { createNav } from './nav.ts';
import { goView } from './moves.ts';
import { h } from './dom.ts';
import { INTEL_VIEWS } from './intel.ts';
import { localDay } from './browser-safe.ts';
import { ownerSlot, researchBtn } from './research-host.ts';
import { render } from './shell.ts';
import { S } from './companies.ts';
import { tracker } from './mine.ts';
import { VIEWS } from './views.ts';
import { workspace } from './applications.ts';
import type { createLayout } from './layout.ts';
import type { createThemes } from './themes.ts';
import type { Services } from './services.ts';

export function createDesktopNav({ focus, helpMode, issueMenu, newJobs, owner, prefs, help, stats, ai, intel }: Services, layout: ReturnType<typeof createLayout>, themes: ReturnType<typeof createThemes>) {
  const dueNow = createLast<number>();
  const chartsBtn = h('button', { class: 'sg sm charts-btn', type: 'button', title: 'Show or fold the charts above the list. Folding them keeps your saved layout.', onclick: () => { n.setCharts(!n.prefs.charts); render(); } });
  const item = (label: string, title: string, onclick: () => void) => h('button', { class: 'sg sm', type: 'button', title, onclick }, label);
  const statsBtn = item('▤ Analytics', 'Analytics: how you use Borderless, what you look at, your applications, prep time and what came back (this browser only)', () => stats.open());
  const helpBtn = h('button', { class: 'sg sm helpmode-btn', type: 'button', 'aria-pressed': 'false', title: 'How is this worked out? Click, then click any chart', 'aria-label': 'Explain a chart', onclick: () => helpMode.open() }, '?');
  const n = createNav({
    view: () => S.view,
    go: (v) => goView(v),
    redraw: render,
    subs: {
      ...Object.fromEntries(VIEWS.map(([k, t, tip]): [string, [string, string]] => [k, [t, tip]])),
      ...Object.fromEntries(INTEL_VIEWS.map(([k, t, tip]): [string, [string, string]] => [k, [t, tip]])),
      opportunities: ['Search roles', 'Search open roles by title across every employer. No key needed.'],
      matches: ['✦ Matches', 'Roles that fit your profile, with why: free filters, and Claude scores with your API key'],
    },
    label: (area) => {
      if (area === 'watchlist') return intel.watchlist.count() || null;
      if (area === 'applications') { const due = dueNow([tracker.data, tracker.revision, localDay()], () => workspace(tracker.data).due.length); return due ? `${due} due` : null; }
      return null;
    },
    tools: (area) => {
      if (area === 'discover') {
        // With every chart removed from the layout there is nothing to fold (#204).
        if (!layout.hasTop()) return null;
        chartsBtn.textContent = `${n.prefs.charts ? '▾' : '▸'} Charts`;
        chartsBtn.setAttribute('aria-expanded', String(!!n.prefs.charts));
        return chartsBtn;
      }
      if (area === 'applications') return [docs.button, statsBtn, focus.button];
      if (area === 'career') return docs.button;
      if (area === 'opportunities') return researchBtn;
      return ai.data.status === 'running' ? ai.bar : null;
    },
    notify: [chatBtn, askBtn, helpBtn, newJobs.button],
    menu: [
      item('⚙ Preferences', 'Your skills and stack, your level, the roles you want and where you can be hired. No key needed.', () => prefs.open()),
      item('✦ AI (optional)', 'Optional: add your own Claude, OpenAI, Gemini, OpenRouter or Ollama key so it reads postings for where they can be done from and scores them against you. Also what it cost.', () => ai.openSettings()),
      item('⇅ Your data', 'Export everything to one file, import it again, or erase everything. All of it is kept in this browser only.', () => ai.openData()),
      item('🍼 Baby mode', `Control Borderless by voice when your hands are full: say “open job 3”, “open company 2” or the name on a button. Works with any dictation app. ${BABY_SHORTCUT} turns it on and off.`, () => babyMode()),
      item('☕ Take a break', 'Articles by the employers here, and seven small games. Best scores stay in this browser.', () => arcade.open()),
      item('▤ Analytics', 'How you use Borderless, what you look at, your applications and prep time. Kept in this browser only.', () => stats.open()),
      themes.button, layout.button,
      h('button', { class: 'sg sm tour-btn', type: 'button', title: 'The tour and quick setup', 'aria-haspopup': 'dialog', onclick: () => help.open() }, '? Help'),
      issueMenu.menuItem, issueMenu.keysItem,
      ownerSlot, owner.button,
    ],
  });
  return n;
}
