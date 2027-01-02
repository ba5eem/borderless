// Everything the two layouts share beside the data (#538): the AI layer, the owner's tools, Opportunities, Applications, the
// popups and what starts by itself after the page is up. desktop.ts and mobile.ts each make them once, with createServices().
// What a part asks of the page goes through the shell (shell.ts), so no part knows which layout it is in.

import { createAhead } from './season.ts';
import { createAI } from './ai-ui.ts';
import { createIntel } from './intel.ts';
import { createIssueMenu } from './issue-menu.ts';
import { createNewJobs } from './newjobs.ts';
import { createOwner } from './sign-in.ts';
import { createSearches } from './searches.ts';
import { atResume, modeOn, typing, underWay } from './attention.ts';
import { beforeDrawing, drawn, render, shell } from './shell.ts';
import { beginsInChat } from './chat/host.ts';
import { addNotices, build, handoff, restoreFilters, watchLayout } from './layout-switch.ts';
import { C, companyName, companyOf, details, inTime, keptOrNot, loadDetail, P, rederive, reloadPulse, startWith, whenIdle } from './data.ts';
import { chat, showAsk } from './talk.ts';
import { chooser, claudeKey, closeness, cover, docs, drafts, insightsStore, openRoles, prep, quickApply, search, work, addSpend } from './popups.ts';
import { effort, filtered, filterLabel, FILTERS, S } from './companies.ts';
import { hiringNote, identify, sharedBefore } from './platforms.ts';
import { keepNotice } from './keep-notice.ts';
import { later } from './later.ts';
import { landing, START_PAGES } from './start-page.ts';
import { loadPrefs, viewFor } from './nav.ts';
import { mountDialog } from './dom.ts';
import { mine, moveApplied, save, tracker } from './mine.ts';
import { motivationLine } from './motivation.ts';
import { onDemand } from './ondemand.ts';
import { openResearch, ownerTools } from './research-host.ts';
import { PLATFORM } from './jobui.ts';
import { have, layout, need } from './parts.ts';
import { pastedPosting, postingWords } from './kept-postings.ts';
import { seenEl, watchSeen } from './seen.ts';
import { setReportsAllowed } from './report-button.ts';
import { shouldOffer } from './setup-start.ts';
import { startBaby } from './baby-host.ts';
import * as store from './store.ts';
import type { Nudge } from './nudge.ts';
import type { Pulse } from './types.ts';
import type { Shell } from './shell.ts';

/** What boot.ts hands to the layout it loaded. */
export interface Boot {
  app: HTMLElement;
  pulse: Pulse;
  /** What this browser keeps, being read. */
  local: Promise<unknown>;
  /** Draws what the server answered, when the page was drawn from the copy kept here. */
  catchUp: () => void;
}
/** The tour of the desktop (tour.ts). */
interface Tour { start(): unknown; maybeAutoStart(): Promise<boolean> }

/** The line under the page. */
export const motive = motivationLine();

/** The state the page opens on: your watchlist, skills and hidden employers decide which company is first (#394). The shell is in use by now. */
export async function openState({ pulse, local }: Boot) {
  await inTime(local);
  startWith(pulse);
  need('searches').restore(); // the filters in use when the page was last left (#151)
  restoreFilters();
  // Desktop opens on employer data, in the Discover view you used last (#147).
  S.view = viewFor('discover', loadPrefs());
  watchLayout();
}

/** Saved searches and applied-filter chips (searches.ts, #151): first, because the filters they restore decide what is shown. */
export function createFilters(shell: Shell) {
  const searches = createSearches({ S, FILTERS, set: shell.set, filtered, companies: () => C, labelOf: filterLabel as (key: string, value: unknown) => string, layout: () => layout });
  have({ searches });
  return searches;
}

export type Services = Awaited<ReturnType<typeof createServices>>;
export async function createServices(shell: Shell, { tour }: { tour?: Tour } = {}) {
  const searches = need('searches'), openCompany = (id: string) => shell.open(id);
  // The parts that load when they are opened (#530). Each names what it needs; none of it is there before that.
  const prefs = onDemand(async () => (await import('./prefs.ts')).createPrefs({ profile: () => ai.profile, update: (p) => ai.updateProfile(p), startField: () => landing.field(START_PAGES) }));
  // "How is this worked out?" (#175): ? then click any chart.
  const helpMode = onDemand(async () => (await import('./helpmode.ts')).createHelpMode({ view: shell.view, roots: shell.roots, guide: () => help.open() }));
  // New issue (#176): only while signed in; filed by the server.
  const issueForm = onDemand(async () => (await import('./issue.ts')).createIssueForm({ signedIn: () => owner.signedIn, page: () => shell.view() + (shell.company() ? ` · ${shell.company()}` : ''), getKey: () => ai.claudeKey, addSpend }));
  const issueMenu = createIssueMenu({ signedIn: () => owner.signedIn, form: issueForm });
  const owner = createOwner({ companyName, selectCompany: openCompany, reloadPulse, uploadLabels: () => ai.uploadLabels(), onChange: () => { render(); ownerTools(); }, openResearch });
  have({ owner, prefs, chat });
  const ai = createAI({ closeness, companyName, selectCompany: openCompany, onChange: render, owner, tracker, openPrefs: (o) => prefs.open(o), openWork: (job) => work.open(job), sharedHiring, shown: () => filtered({ hiring: false }), trackingSince: () => P.trackingSince });
  // For ✦ Matches every employer the filters show, hiring or not: a role it lists is open, also where only an AI could read the careers page.
  ai.setPageHashLookup((id) => companyOf(id)?.page?.hash);
  have({ ai });
  const opps = later(async () => (await import('./opportunities.ts')).createOpportunities({
    closeness, choose: () => chooser.open(), search: { of: search, ui: () => import('./search/ui.ts'), openPrefs: () => prefs.open() },
    ai, tracker, mine, save, companies: () => C, allowed: () => filtered(), companyName, outside: () => newJobs.found(), outsideRow: (p) => newJobs.row(p), openResearch, getCat: () => S.fCat, setCat: (k) => shell.set({ fCat: k, lim: 60 }), getAge: () => S.fAge, setAge: (k) => shell.set({ fAge: k, lim: 60 }),
    openCompany: (id, cat) => shell.open(id, cat), openPosting: (id) => ai.openPosting(id), onTracked: shell.onTracked,
  }), render);
  /** Look ahead (#262): over the employers the filters show, open roles now or not. */
  const ahead = createAhead({ companies: () => C, pulse: () => P, pool: () => filtered({ hiring: false }), select: openCompany,
    watched: (id) => !!mine.watch[id], toggleWatch: (id) => { if (mine.watch[id]) delete mine.watch[id]; else mine.watch[id] = true; save({ now: true }); }, seen: seenEl, rerender: render });
  const quickSetup = async () => (await import('./setup.ts')).createSetup({ companies: () => C, profile: () => ai.profile, updateProfile: (p) => ai.updateProfile(p), mine, save, set: shell.set, select: openCompany, startTour: tour && (() => { void tour.start(); }), openPrefs: (o) => prefs.open(o), openChat: () => chat.enter() });
  let oneSetup: ReturnType<typeof quickSetup> | null = null;
  const getSetup = () => (oneSetup ??= quickSetup().catch((err) => { oneSetup = null; throw err; }));
  const setup = onDemand(getSetup), help = onDemand(() => getSetup().then((x) => ({ dialog: x.help, open: x.openHelp })));
  const newJobs = createNewJobs({
    busy: () => build?.stale || chat.isOpen || modeOn() || [...document.querySelectorAll('dialog[open]')].some((d) => d !== newJobs.dialog),
    typing, companyName, selectCompany: openCompany, isWatched: (id) => !!mine.watch[id],
    openPosting: (id) => ai.openPosting(id), tracker, profile: () => ai.profile, labelOf: (id) => ai.labelOf(id) ?? null, updateProfile: (p) => ai.updateProfile(p), onChange: shell.redrawCompany,
  });
  const stats = onDemand(async () => (await import('./stats.ts')).createStats({ tracker, companyName, selectCompany: openCompany, companyOf }));
  // Applications (#154) is its own area (#147); its reminders open it there.
  let nudge: Nudge | null = null;
  // It loads once the page is up, or for the first drawing when the page opens on it; its reminders and the timer begin after that.
  let begin = () => {};
  const begun = new Promise<void>((ok) => { begin = ok; });
  const area = later(async () => {
    const x = (await import('./apps-area.ts')).createAppsArea({ tracker, motive, busy: underWay, editing: atResume, hint: () => nudge?.el() ?? null },
      { companyName, selectCompany: openCompany, openPosting: (id) => ai.openPosting(id), openView: () => { if (drawn) shell.show('applications'); return drawn; }, docs, openWork: (job) => work.open(job), openPrep: (job) => prep.open(job), openCover: (job) => cover.open(job), companies: () => C, publishCompany: () => (owner.signedIn ? owner.addCompany : null), postingOf: pastedPosting, ai: { getKey: claudeKey, addSpend, openKey: () => ai.openSettings('key') }, quick: quickApply });
    mountDialog(x.apps.dialog, x.focus.dialog);
    addNotices(x.apps.banner, x.focus.banner);
    void begun.then(() => {
      x.focus.init().then(startNudge).catch((err) => { if (!store.isReset(err)) console.warn('Suggestions:', err); });
      x.apps.init().catch(() => {});
    });
    return x;
  }, render);
  const apps = {
    asking: () => area.now?.apps.banner.hidden === false,
    open: onDemand(() => area.load().then((x) => ({ open: x.apps.open }))).open,
    openQuick: onDemand(() => area.load().then((x) => ({ open: x.apps.openQuick }))).open,
  };
  const intel = startIntel();
  have({ opps, ahead, help, newJobs, apps, intel });
  await inTime(intel.load());

  beforeDrawing(() => {
    searches.track();
    issueMenu.sync();
    setReportsAllowed(owner.signedIn);
    showAsk();
    if (chat.isOpen) chat.refresh();
    return chat.isOpen;
  });
  // What this browser keeps could be read after all: the page is drawn again with it.
  keepNotice(() => { void moveApplied(); if (aiFailed) startAI(); rederive(); render(); });

  /** Watchlist, Compare, Trends, Skills and the panel's evidence and consistency (intel.ts). */
  function startIntel() {
    const x = createIntel({ companies: () => C, pulse: () => P, mine, save, details, loadDetail, tracker, profile: () => ai.profile, select: openCompany, seen: seenEl, rerender: render, keptOrNot,
      careerView: (redraw) => Promise.all([import('./career-ui.ts'), import('./career.ts'), import('./disc-store.ts'), insightsStore()]).then(([m, { career }, { disc }, insights]) => m.createCareerView({ career, disc, insights, drafts, choose: () => chooser.open(), docs, tracker, getKey: claudeKey, addSpend, openKey: () => ai.openSettings('key'), postingOf: postingWords, rerender: redraw,
        side: { companyName, openApps: (tab) => apps.open(tab), openRoles } })) });
    // A shared comparison link carries public company ids only (#159); it opens Compare.
    const q = new URLSearchParams(location.search);
    if (q.has('compare')) {
      if (x.compare.fromLink(q.get('compare'))) S.view = 'compare';
      q.delete('compare');
      const rest = q.toString();
      history.replaceState(null, '', location.pathname + (rest ? `?${rest}` : '') + location.hash);
    }
    return x;
  }
  /** Reads your settings and results. When the store failed, it is done again once that works (#460). */
  let aiFailed = false;
  function startAI() { aiFailed = false; ai.init(mine, save, rederive).catch((e) => { aiFailed = true; if (!store.isReset(e)) console.error(e); }); }
  /** After the page is up: nothing here is needed to show it. */
  async function startNudge() {
    const [m, insights] = await Promise.all([import('./nudge.ts'), insightsStore()]);
    nudge = m.createNudge({ insights, tracker, drafts, asking: () => apps.asking(), covered: () => !!document.querySelector('dialog[open]') || chat.isOpen || modeOn(),
      choose: () => chooser.open(), stand: (job) => chooser.open(job), work: (job) => work.open(job), saved: () => apps.open('saved'),
      // The part of Career that shows and sets what is noticed.
      settings: () => { intel.focusCareer('hw-ctl'); shell.show('profile'); }, changed: () => area.now?.focus.look() });
    nudge.init();
  }
  /** The first-visit setup, once no one is typing and nothing else is open. */
  async function offerSetup() {
    if (chat.isOpen || !await shouldOffer()) return;
    const go = () => { if (typing() || document.querySelector('dialog[open]')) { setTimeout(go, 1000); return; } if (!chat.isOpen) void setup.open({ ways: true }); };
    go();
  }

  /** The code of a view that is not in the first download. */
  const load = (view: string): Promise<unknown> => (view === 'opportunities' ? opps.load() : view === 'matches' ? ai.matches.load() : view === 'applications' ? area.load() : intel.ready(view));
  /** The other views, once the page has nothing else to do, so that opening one shows it at once. Not for who asked for little data. */
  const warm = () => { if (!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData) for (const v of ['opportunities', 'matches', 'compare', 'skills']) load(v).catch(() => {}); };

  return {
    searches, prefs, helpMode, issueMenu, owner, ai, opps, ahead, help, newJobs, stats, area, intel,
    /** What lies over the page, of the parts that are here from the start. */
    dialogs: () => [newJobs.dialog, ai.postingDialog, searches.dialog, issueMenu.keys, docs.dialog],
    /** What the view the page opens on needs, before it is drawn: nothing moves when it comes (#530). */
    ready: (view: string) => inTime(Promise.all([load(view), S.q.trim() && !shell.phone ? opps.load() : null])),
    /** Right after startDrawing(): what covers the page from the start. */
    opened() {
      watchSeen();
      startBaby(handoff?.baby);
      if (beginsInChat) chat.enter({ push: false });
    },
    /** The page is on screen: what reads, asks or opens by itself, in this order. */
    async settle() {
      await owner.init().catch(() => {});
      begin();
      area.load().catch((err) => console.warn('Applications:', err)); // opening the area tries again, and says so
      render();
      startAI();
      searches.load().catch(() => {});
      void effort.load();
      void whenIdle().then(warm);
      // /?tour starts the tour; a first visit gets the short setup (#148). The new-jobs popup waits until they end.
      setTimeout(async () => { if (!(await tour?.maybeAutoStart().catch(() => false))) await offerSetup(); await newJobs.init().catch(() => {}); ownerTools(); }, 400);
    },
  };
}

/** The hiring system's tips (#442), with the note that you applied to another employer through it (#330), or null. */
export function sharedHiring(id: string, platform: string | null = null) {
  const c = companyOf(id);
  if (!c) return null;
  const name = platform && platform !== 'hiringcafe' && PLATFORM[platform], systems = platform ? (name ? [{ key: platform, name }] : []) : identify(c);
  return hiringNote(systems, sharedBefore(c, tracker.data.jobs, companyOf, platform), () => {
    document.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach((d) => d.close());
    shell?.show('platforms');
  });
}
