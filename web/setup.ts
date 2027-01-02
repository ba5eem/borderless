// First-visit setup (#148, #256): four short, optional steps instead of a long tour. Where you
// can be hired (citizenship and languages), the kind of role and your skills, your level and how
// far below it you would go, and an employer to watch. Each can be skipped, and Skip goes
// straight to the results; nothing needs an account or a Claude key. The full tour stays one
// click away under Help (tour.ts), and the setup can be run again from there.
//
// Sample employers are suggestions until you choose one: nothing is saved for you. Earlier
// versions saved three examples on every first visit; people who visited before keep them.

import { h, num } from './dom.ts';
import { keepFocus } from './keepfocus.ts';
import * as store from './store.ts';
import { CATEGORIES } from './categories.ts';
import { LEVELS, URGENCY } from './seeker.ts';
import { choice, languageList } from './prefs.ts';
import type { Attrs, Kid } from './dom.ts';
import type { PrefsOpen } from './prefs.ts';
import type { AppState, Company, IsoTime, Level, Mine, Profile, SomeProfile, Urgency } from './types.ts';

declare module './store.ts' {
  interface KvSchema {
    setup: { at: IsoTime; how?: string; steps?: string[] };
    tourSeen: IsoTime;
  }
}

export interface SetupContext {
  companies: () => Company[];
  profile?: () => SomeProfile | null | undefined;
  updateProfile: (patch: Partial<Profile>) => Promise<unknown>;
  mine: Mine;
  save: (opts?: { now?: boolean }) => void;
  set: (patch: Partial<AppState>) => void;
  select: (id: string) => void;
  /** Left out on a phone, which has no tour. */
  startTour?: () => void;
  openPrefs: (opts?: PrefsOpen) => void;
  /** The simple way to use the page (#418). */
  openChat: () => void;
}
export type Setup = ReturnType<typeof createSetup>;

/** Employers offered as examples. Never saved unless you choose them. */
export const SAMPLE_EMPLOYERS = ['gitlab', 'automattic', 'zapier'];
const SETUP_KEY = 'setup';

/**
 * The watchlist to start with when this browser has no saved one. Before #148 the samples were
 * watched for everyone and only written once something else changed, so a returning visitor
 * (one with a last visit or a finished tour) keeps them as real saves; a new one starts empty.
 */
export const startingWatch = ({ returning }: { returning: boolean }) => (returning ? [...SAMPLE_EMPLOYERS] : []);

/** Whether to offer the setup: never after it was done or skipped, or after the old tour. */
export const offerSetup = ({ setup, tourSeen, params = '', hash = '' }: { setup?: unknown; tourSeen?: unknown; params?: string; hash?: string }) => !setup && !tourSeen && !/(^|[?&])tour\b/.test(params) && hash !== '#owner';

/**
 * ctx: { companies(), profile(), updateProfile(patch), mine, save(), set(patch), select(id),
 * startTour(), openPrefs() }. Returns { shouldOffer(), open(), dialog, helpButton, help, suggest() }.
 */
export function createSetup(ctx: SetupContext) {
  const dialog = h('dialog', { class: 'settings setup', 'aria-labelledby': 'setup-title' });
  let step = 0, returnTo: HTMLElement | null = null, done: string[] = [], query = '';
  const STEPS = 4;
  const draft: { citizenship: string; languages: string; cats: string[]; stack: string; level: Level | ''; urgency: Urgency | '' } = { citizenship: '', languages: '', cats: [], stack: '', level: '', urgency: '' };
  const words = (v: string) => v.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);

  // ---------- watching, saved at once so the first watch survives a reload ----------
  const watched = (id: string) => !!ctx.mine.watch[id];
  function toggleWatch(id: string) {
    if (watched(id)) delete ctx.mine.watch[id]; else ctx.mine.watch[id] = true;
    ctx.save({ now: true });
    ctx.set({});
  }

  /** Suggestions for an empty watchlist, labelled as such. */
  function suggest() {
    const C = ctx.companies();
    const list = SAMPLE_EMPLOYERS.map((id) => C.find((c) => c.id === id)).filter(Boolean) as Company[];
    if (!list.length) return h('p', { class: 'mut note' }, 'Star a company (★ Watch) to follow it here.');
    return h('div', { class: 'mut note suggest' },
      h('span', { class: 'tag unk', title: 'Examples only: nothing is on your watchlist until you choose it' }, 'Suggestions'), ' ',
      list.map((c) => h('button', { class: 'jb', type: 'button', title: `Watch ${c.name}: adds it to your watchlist in this browser`, onclick: () => toggleWatch(c.id) }, '☆ ', c.name)),
      ' or star any company (★ Watch).');
  }

  // ---------- the steps ----------
  const close = (how: string) => {
    store.put('kv', SETUP_KEY, { at: new Date().toISOString(), how, steps: done }).catch(() => {});
    if (dialog.open) dialog.close();
  };
  dialog.addEventListener('close', () => {
    if (dialog.returnValue !== 'kept') store.get('kv', SETUP_KEY).then((x) => { if (!x) store.put('kv', SETUP_KEY, { at: new Date().toISOString(), how: 'skipped', steps: done }); }).catch(() => {});
    const t = returnTo; returnTo = null;
    if (t?.isConnected) t.focus({ preventScroll: true });
  });

  async function saveStep() {
    const pf = ctx.profile?.() ?? {};
    // A step saves what it shows when it has something, or when it clears something saved before.
    if (step === 0 && (draft.citizenship.trim() || draft.languages.trim() || pf.citizenship || pf.languages?.length)) {
      await ctx.updateProfile({ citizenship: draft.citizenship.trim(), languages: words(draft.languages) }); done.push('where');
    }
    if (step === 1 && (draft.stack.trim() || pf.stack?.length)) { await ctx.updateProfile({ stack: words(draft.stack) }); done.push('skills'); }
    if (step === 2 && (draft.level || draft.urgency || pf.level || pf.urgency)) { await ctx.updateProfile({ level: draft.level, urgency: draft.urgency }); done.push('level'); }
    if (step === 1 && draft.cats.length) {
      await ctx.updateProfile({ categories: [...draft.cats] });
      // One role type chosen: show those employers now. Several: Matches and Opportunities use them.
      if (draft.cats.length === 1) ctx.set({ fCat: draft.cats[0], lim: 60 });
      done.push('role');
    }
  }
  async function next() {
    await saveStep().catch(() => {});
    if (step < STEPS - 1) { step++; draw(); dialog.querySelector<HTMLInputElement>('.setup-body input')?.focus({ preventScroll: true }); } else close('done');
  }

  function draw() {
    const C = ctx.companies();
    const head = h('div', { class: 'shead' }, h('h2', { class: 'h', id: 'setup-title' }, `Get started · ${step + 1} of ${STEPS}`),
      h('button', { class: 'jb', type: 'button', title: 'Skip the setup and go to the results', onclick: () => close('skipped') }, 'Skip'));
    const text = (id: string, key: 'citizenship' | 'languages' | 'stack', placeholder: string, attrs: Attrs<HTMLInputElement> = {}) => h('input', { class: 'inp', id, value: draft[key], placeholder, autocomplete: 'off', ...attrs,
      oninput: (e: Event & { target: HTMLInputElement }) => { draft[key] = e.target.value; }, onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); next(); } } });
    let body: Kid;
    if (step < 0) {
      // Two ways over the same data (#418): chosen once, changed any time with one button.
      const way = (id: string, name: string, line: string, fn: () => void) => h('button', { class: 'su-way', id, type: 'button', onclick: fn }, h('strong', null, name), h('span', null, line));
      dialog.replaceChildren(h('div', { class: 'sform' }, h('div', { class: 'shead' }, h('h2', { class: 'h', id: 'setup-title' }, 'How do you want to look for jobs?'), h('button', { class: 'jb', type: 'button', onclick: () => close('skipped') }, 'Skip')),
        h('section', { class: 'setup-body' }, h('div', { class: 'su-ways' },
          way('su-chat', 'Chat', 'Every job is a conversation. Ask what you want to know, then keep it, pass, or apply.', () => { close('chat'); ctx.openChat(); }),
          way('su-adv', 'Advanced', 'Everything on one page: employers month by month, filters, charts, and your applications.', () => { step = 0; draw(); dialog.querySelector<HTMLInputElement>('#su-where')?.focus(); })),
        h('p', { class: 'mut hint' }, 'You can change at any time. What you keep and send shows in both.'))));
      return;
    }
    if (step === 0) {
      body = [h('h3', null, 'Where can you be hired?'),
        h('p', { class: 'mut' }, 'Your citizenship says more than where you happen to be. Roles limited to other countries are marked as not open to you. Leave it empty and nothing is ruled out.'),
        h('label', { class: 'fld', for: 'su-where' }, h('span', { class: 'lbl' }, 'Citizenship'), text('su-where', 'citizenship', 'e.g. United States, or US, Ireland')),
        h('label', { class: 'fld', for: 'su-lang' }, h('span', { class: 'lbl' }, 'Languages you work in'), text('su-lang', 'languages', 'e.g. english, spanish', { list: 'su-langs' }), languageList('su-langs'))];
    } else if (step === 1) {
      const count: Record<string, number> = {};
      for (const c of C) for (const k of Object.keys(c.cats ?? {})) count[k] = (count[k] ?? 0) + 1;
      const top = CATEGORIES.filter((c) => count[c.key] || draft.cats.includes(c.key)).sort((a, b) => (count[b.key] ?? 0) - (count[a.key] ?? 0)).slice(0, 18);
      body = [h('h3', null, 'What kind of role?'),
        h('p', { class: 'mut' }, 'Pick one or more. Read from job titles, no AI. Pick none for every kind of role.'),
        h('div', { class: 'su-chips', role: 'group', 'aria-label': 'Role types' }, top.map((c) => h('button', { class: 'sg sm' + (draft.cats.includes(c.key) ? ' on' : ''), type: 'button', 'aria-pressed': String(draft.cats.includes(c.key)),
          onclick: () => { draft.cats = draft.cats.includes(c.key) ? draft.cats.filter((k) => k !== c.key) : [...draft.cats, c.key]; draw(); dialog.querySelector<HTMLElement>(`[data-k="${c.key}"]`)?.focus(); }, 'data-k': c.key },
        c.label, ' ', h('span', { class: 'm n' }, num(count[c.key] ?? 0))))),
        h('label', { class: 'fld', for: 'su-stack' }, h('span', { class: 'lbl' }, 'Your skills and tools'), text('su-stack', 'stack', 'e.g. react, postgres, zendesk'))];
    } else if (step === 2) {
      body = [h('h3', null, 'Your level, and how far you would go'),
        h('p', { class: 'mut' }, 'Read from what a job title says; a title that names no level always stays.'),
        h('div', { class: 'two' },
          h('div', { class: 'fld' }, h('span', { class: 'lbl' }, 'Your level'), choice('su-level', 'Your level', LEVELS, draft.level, (v) => { draft.level = v; })),
          h('div', { class: 'fld' }, h('span', { class: 'lbl' }, 'How badly do you need a job?'), choice('su-urgency', 'How badly do you need a job', URGENCY, draft.urgency, (v) => { draft.urgency = v; })))];
    } else {
      const samples = SAMPLE_EMPLOYERS.map((id) => C.find((c) => c.id === id)).filter(Boolean) as Company[];
      const row = (c: Company, sample: boolean) => h('li', { 'data-scope': c.id },
        h('span', { class: 'nm' }, c.name, sample ? h('span', { class: 'tag unk', title: 'An example, not saved until you watch it' }, 'Suggestion') : null),
        h('span', { class: 'mut m' }, c.open === null ? 'openings unknown' : c.open === 0 ? 'no openings now' : `${num(c.open)} open`),
        h('button', { class: 'jb', type: 'button', 'data-act': 'watch', 'aria-pressed': String(watched(c.id)), onclick: () => { toggleWatch(c.id); if (watched(c.id) && !done.includes('watch')) done.push('watch'); results(); } }, watched(c.id) ? '★ Watching' : '☆ Watch'));
      const search = h('input', { class: 'inp', id: 'su-find', type: 'search', value: query, placeholder: `Find any of ${num(C.length)} employers`,
        oninput: (e: Event & { target: HTMLInputElement }) => { query = e.target.value; results(); } });
      // Only what was found is drawn again as you type: the field stays, with its caret, its undo and a word half composed (#558).
      const list = h('div'), count = h('p', { class: 'mut', role: 'status' });
      const results = () => keepFocus([list], () => {
        const q = query.trim().toLowerCase(), found = q ? C.filter((c) => c.name.toLowerCase().includes(q)).slice(0, 6) : [], n = Object.keys(ctx.mine.watch).length;
        list.replaceChildren(...[
          found.length ? h('ul', { class: 'su-list' }, found.map((c) => row(c, false))) : q ? h('p', { class: 'mut' }, 'No employer by that name.') : null,
          ...(samples.length ? [h('p', { class: 'lbl', style: { marginTop: '10px' } }, 'Suggestions'), h('ul', { class: 'su-list' }, samples.map((c) => row(c, true)))] : [])].filter((x) => x !== null));
        count.textContent = n ? `${n} on your watchlist.` : 'Nothing on your watchlist yet.';
      });
      results();
      body = [h('h3', null, 'Watch an employer'),
        h('p', { class: 'mut' }, 'Watched employers show at the top with their open roles, including those with no openings right now. Saved in this browser only.'),
        h('label', { class: 'fld', for: 'su-find' }, h('span', { class: 'lbl' }, 'Find an employer'), search),
        list, count];
    }
    dialog.replaceChildren(h('div', { class: 'sform' }, head,
      h('section', { class: 'setup-body' }, body,
        h('div', { class: 'row su-nav' },
          step ? h('button', { class: 'sg', type: 'button', onclick: () => { step--; draw(); } }, 'Back') : null,
          h('button', { class: 'sg on', type: 'button', id: 'su-next', onclick: next }, step < STEPS - 1 ? 'Next' : 'Show results'),
          h('span', { class: 'mut hint' }, 'Change any of this later in Preferences. The full tour is under ? Help.')))));
  }

  async function shouldOffer() {
    const [setup, tourSeen] = await Promise.all([store.get('kv', SETUP_KEY).catch(() => 'unknown'), store.get('kv', 'tourSeen').catch(() => 'unknown')]);
    return offerSetup({ setup, tourSeen, params: location.search, hash: location.hash });
  }
  /** ways: first asks which of the two ways to use the page you want. */
  function open({ ways = false } = {}) {
    const pf = ctx.profile?.() ?? {};
    step = ways ? -1 : 0; done = []; query = '';
    Object.assign(draft, { citizenship: pf.citizenship ?? '', languages: (pf.languages ?? []).join(', '), cats: [...(pf.categories ?? [])], stack: (pf.stack ?? []).join(', '), level: pf.level ?? '', urgency: pf.urgency ?? '' });
    returnTo = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    draw();
    if (!dialog.open) dialog.showModal();
    dialog.querySelector<HTMLElement>(ways ? '#su-chat' : '#su-where')?.focus();
  }

  // ---------- Help: the tour, the setup again, preferences ----------
  const help = h('dialog', { class: 'settings help-dlg', 'aria-label': 'Help' });
  let helpReturn: Element | null = null;
  help.addEventListener('close', () => { const t = helpReturn; helpReturn = null; if (t?.isConnected && !document.querySelector('dialog[open]') && !document.querySelector('.tour:not([hidden])')) (t as HTMLElement).focus({ preventScroll: true }); });
  const item = (label: string, text: string, fn: () => void) => h('li', null, h('button', { class: 'sg', type: 'button', onclick: () => { help.close(); fn(); } }, label), h('span', { class: 'mut' }, text));
  function openHelp() {
    helpReturn = document.activeElement;
    help.replaceChildren(h('div', { class: 'sform' },
      h('div', { class: 'shead' }, h('h2', { class: 'h' }, '? Help'), h('button', { class: 'jb', type: 'button', onclick: () => help.close() }, 'Close')),
      h('section', null, h('ul', { class: 'help-list' },
        ctx.startTour ? item('Take the tour', 'About 90 seconds on the real data. Esc leaves it any time.', () => ctx.startTour!()) : null,
        item('Open Chat', 'The simple way: every job is a conversation.', () => ctx.openChat()),
        item('Quick setup', 'Citizenship, languages, the role and level you want, and an employer to watch.', () => open())),
      h('p', { class: 'mut hint' }, 'Borderless checks each employer’s own job board about every hour. More in ', h('a', { href: '/about' }, 'About'), ' and ', h('a', { href: '/privacy' }, 'Privacy'), '.'))));
    help.showModal();
  }
  const helpButton = h('button', { class: 'sg sm tour-btn', type: 'button', title: 'The tour and quick setup', 'aria-haspopup': 'dialog', onclick: openHelp }, '? Help');

  return { shouldOffer, open, dialog, help, helpButton, openHelp, suggest, get isOpen() { return dialog.open; } };
}
