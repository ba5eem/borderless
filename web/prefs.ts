// Your preferences (#148, #255, #256): citizenship, languages, the roles and level you want, how
// far you would go below it, title words and your skills.
// They need no account and no Claude key: the free filters, the “open to you” checks, the
// Your stack column and Opportunities use them, and Claude reads them too if you add a key.
// They live in the profile (kv `profile`) in this browser only, so backups carry them.

import { h } from './dom.ts';
import { CATEGORIES } from './categories.ts';
import { placesOf } from './filters.ts';
import { edited } from './keeper.ts';
import { tipsOn, setTips } from './tips.ts';
import { BABY_SHORTCUT, setStartsInBabyMode, startsInBabyMode } from './babymode.ts';
import { whereControl } from './where.ts';
import { LEVELS, URGENCY, LANGUAGES } from './seeker.ts';
import type { Kid } from './dom.ts';
import type { Level, Profile, SomeProfile, Urgency } from './types.ts';

/** What the form holds, as typed: lists are comma separated. */
export interface PrefsForm { citizenship?: string; languages?: string; level?: string; urgency?: string; livesIn?: string; regions?: string; categories?: string[]; include?: string; exclude?: string; stack?: string }
export interface PrefsContext {
  profile: () => SomeProfile | null | undefined;
  update: (patch: Partial<Profile>) => Promise<unknown>;
  /** The start page field, shown under Display. */
  startField?: () => Kid;
}
/** Where Preferences was opened from. */
export interface BackTo { label: string; go: () => void }
export interface PrefsOpen { back?: BackTo | null }
export type Prefs = ReturnType<typeof createPrefs>;

const list = (v: string[] | null | undefined) => (v ?? []).join(', ');
const parse = (v: string) => v.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);

/** The preference fields of a profile, from what a form holds. Pure, for tests. */
export function readPrefs({ citizenship = '', languages = '', level = '', urgency = '', livesIn = '', regions = '', categories = [], include = '', exclude = '', stack = '' }: PrefsForm): Partial<Profile> {
  return { citizenship: String(citizenship).trim(), languages: parse(String(languages)), level: LEVELS.some(([k]) => k === level) ? level as Level : '', urgency: URGENCY.some(([k]) => k === urgency) ? urgency as Urgency : '',
    livesIn: String(livesIn).trim(), regions: parse(String(regions)), categories: [...categories], include: parse(String(include)), exclude: parse(String(exclude)), stack: parse(String(stack)) };
}

/** A row of choices where one, or none, is picked: a radio group that can be cleared. */
export function choice<K extends string>(id: string, label: string, options: [key: K, label: string, tip: string][], value: K | '' | null | undefined, onchange: ((k: K | '') => void) | null = null) {
  const el = h('div', { class: 'choice', role: 'radiogroup', id, 'aria-label': label },
    ([['', 'No preference', ''], ...options] as [K | '', string, string][]).map(([k, t, tip]) => h('label', { class: 'chk', title: tip || null },
      h('input', { type: 'radio', name: id, value: k, checked: (value ?? '') === k, onchange: () => onchange?.(k) }), h('span', null, t, tip ? h('span', { class: 'mut hint' }, ` · ${tip}`) : null))));
  return Object.assign(el, { read: (): K | '' => el.querySelector<HTMLInputElement & { value: K }>('input:checked')?.value ?? '' });
}
/** Suggestions for the languages field. */
export const languageList = (id: string) => h('datalist', { id }, LANGUAGES.map((l) => h('option', { value: l })));

/**
 * ctx: { profile() (the current profile), update(patch) (ai-ui.ts updateProfile: saves, then
 * re-plans) }. Returns { section(), open(), dialog, button }: section() is a fresh form each call,
 * for a settings page; open() shows it in its own dialog.
 */
export function createPrefs(ctx: PrefsContext) {
  let note = '', back: BackTo | null = null;
  const dialog = h('dialog', { class: 'settings prefs', 'aria-label': 'Your preferences' });
  dialog.addEventListener('close', () => { note = ''; back = null; });

  function section() {
    const pf = ctx.profile() ?? {};
    const field = (id: string, label: string, input: Kid, hint?: string) => h('label', { class: 'fld', for: id }, h('span', { class: 'lbl' }, label), input, hint ? h('span', { class: 'mut hint' }, hint) : null);
    const f = {
      citizenship: h('input', { id: 'pr-cit', class: 'inp', value: pf.citizenship ?? '', placeholder: 'e.g. United States, or US, Ireland', autocomplete: 'off' }),
      languages: h('input', { id: 'pr-lang', class: 'inp', value: list(pf.languages), placeholder: 'e.g. english, spanish', autocomplete: 'off' }),
      level: choice('pr-level', 'Your level', LEVELS, pf.level),
      urgency: choice('pr-urgency', 'How far below your level', URGENCY, pf.urgency),
      livesIn: h('input', { id: 'pr-lives', class: 'inp', value: pf.livesIn ?? '', placeholder: 'Leave empty if you move around', autocomplete: 'country-name' }),
      regions: h('input', { id: 'pr-regions', class: 'inp', value: list(pf.regions), placeholder: 'e.g. emea, latam' }),
      categories: h('div', { class: 'catpick', id: 'pr-cats', role: 'group', 'aria-label': 'Role types you want' },
        CATEGORIES.map((c) => h('label', { class: 'chk' }, h('input', { type: 'checkbox', value: c.key, checked: (pf.categories ?? []).includes(c.key) }), ' ', c.label))),
      include: h('input', { id: 'pr-inc', class: 'inp', value: list(pf.include) }),
      exclude: h('input', { id: 'pr-exc', class: 'inp', value: list(pf.exclude) }),
      stack: h('input', { id: 'pr-stack', class: 'inp', value: list(pf.stack), placeholder: 'e.g. zendesk, salesforce, react' }),
    };
    const places = placesOf(pf);
    const read = () => readPrefs({ citizenship: f.citizenship.value, languages: f.languages.value, level: f.level.read(), urgency: f.urgency.read(), livesIn: f.livesIn.value, regions: f.regions.value, categories: [...f.categories.querySelectorAll<HTMLInputElement>('input:checked')].map((i) => i.value), include: f.include.value, exclude: f.exclude.value, stack: f.stack.value });
    let shown = read();
    const status = h('p', { class: 'snote', role: 'status', hidden: !note }, note);
    const save = async () => {
      const now = read();
      try { await ctx.update(edited(now, shown)); shown = now; note = 'Saved in this browser. Lists and “open to you” checks use them now.'; } catch (err) { note = `Could not save: ${(err as Error | undefined)?.message ?? err}`; }
      if (dialog.open) draw(); else { status.hidden = false; status.textContent = note; }
    };
    return h('form', { class: 'sform prefs-form', onsubmit: (e: SubmitEvent) => { e.preventDefault(); save(); } },
      status,
      h('section', null, h('h3', { class: 'h' }, 'Display'),
          h('label', { class: 'chk' }, h('input', { type: 'checkbox', id: 'pr-tips', checked: tipsOn(), onchange: (e: Event & { target: HTMLInputElement }) => setTips(e.target.checked) }),
            ' Show explanations when hovering over things (turn off once you know the app)'),
          h('label', { class: 'chk' }, h('input', { type: 'checkbox', id: 'pr-baby', checked: startsInBabyMode(), onchange: (e: Event & { target: HTMLInputElement }) => setStartsInBabyMode(e.target.checked) }),
            ` Start in 🍼 Baby mode, to use it by voice (${BABY_SHORTCUT} turns it on and off)`),
          ctx.startField ? ctx.startField() : null),
      h('section', null,
        h('h3', { class: 'h' }, 'Where you can be hired'),
        h('p', { class: 'mut hint' }, 'Used to tell which remote roles are open to you, and for the + button that adds roles limited to your own countries.'),
        h('div', { class: 'two' }, field('pr-cit', 'Citizenship', f.citizenship, 'The countries you are a citizen of, comma separated.'),
          field('pr-lang', 'Languages you work in', f.languages, 'Comma separated. Roles whose title asks for another language (“German-speaking…”) are left out.')),
        h('div', { class: 'two' }, field('pr-lives', 'Country you are based in (optional)', f.livesIn, 'Only if you stay in one. Some roles ask you to live where they hire.'),
          field('pr-regions', 'More regions you can be hired in', f.regions, 'Your countries’ own regions are added for you (Germany: Europe and EMEA).')),
        places.length ? h('p', { class: 'mut hint' }, 'Counts as open to you now: ', places.join(', ')) : null,
        h('div', { class: 'fld' }, h('span', { class: 'lbl' }, 'Which roles to list'),
          whereControl(pf, async (patch: Partial<Profile>) => { await ctx.update(patch); if (dialog.open) draw(); }),
          h('span', { class: 'mut hint' }, 'Worldwide only lists roles open from anywhere. The + buttons add US-only roles, roles limited to your country and roles that do not say where. Saved as soon as you click; Opportunities, Matches and New jobs use it, and a company’s own page starts with it.')),
        h('p', { class: 'mut hint' }, 'Borderless lists remote roles only; office and hybrid roles are always left out of matches.')),
      h('section', null,
        h('h3', { class: 'h' }, 'Roles you want'),
        h('div', { class: 'two' },
          h('div', { class: 'fld' }, h('span', { class: 'lbl' }, 'Your level'), f.level),
          h('div', { class: 'fld' }, h('span', { class: 'lbl' }, 'How far would you go below it?'), f.urgency, h('span', { class: 'mut hint' }, 'Needs a level. Read from what the title says; a title that names no level always stays.'))),
        h('div', { class: 'fld' }, f.categories, h('span', { class: 'mut hint' }, 'Leave all unticked for every kind of role. Read from job titles, no AI.')),
        h('div', { class: 'two' }, field('pr-inc', 'Title must contain one of', f.include, 'Optional, comma separated.'), field('pr-exc', 'Title must not contain', f.exclude))),
      h('section', null,
        h('h3', { class: 'h' }, 'Your skills and tools'),
        field('pr-stack', 'Skills and tools', f.stack, 'Comma separated. Used for the “Your stack” column and the stack-fit sort.')),
      h('div', { class: 'prefs-save' }, h('div', { class: 'row' }, h('button', { class: 'sg on', type: 'submit' }, 'Save preferences'),
          h('span', { class: 'mut hint' }, 'Kept in this browser only. No key or account needed.'))));
  }

  function draw() {
    dialog.replaceChildren(
      h('div', { class: 'shead' },
        back ? h('button', { class: 'jb', type: 'button', onclick: () => { const b = back!; dialog.close(); b.go(); } }, `← ${back.label}`) : null,
        h('h2', { class: 'h', style: back ? { flex: '1', marginLeft: '10px' } : null }, 'Your preferences'),
        h('button', { class: 'jb', type: 'button', onclick: () => dialog.close() }, back ? 'Done' : 'Close')),
      section());
  }
  /** opts.back: { label, go } — a way back to where Preferences was opened from (#198). */
  function open(opts: PrefsOpen = {}) {
    back = opts.back ?? null;
    draw();
    if (!dialog.open) dialog.showModal();
    // On a touch screen focusing a field opens the keyboard and the browser scrolls the page under
    // the popup to make room (#202): only a mouse-and-keyboard screen starts in the first field.
    if (!matchMedia('(pointer: coarse)').matches) dialog.querySelector<HTMLElement>('#pr-cit')?.focus({ preventScroll: true });
  }
  const button = h('button', { class: 'sg sm prefs-btn', type: 'button', title: 'Your citizenship, languages, level and skills, and the roles you want: used for matches, “Your stack” and “open to you”. No key needed.', onclick: () => open() }, '⚙ Preferences');
  return { section, open, dialog, button };
}
