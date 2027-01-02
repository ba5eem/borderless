// "How is this worked out?" mode (#175). Press ?, the pointer turns into a question mark, the
// chart under it is outlined, and a click on it explains what it shows, where the numbers come
// from and how they are calculated. Esc, the ? again or Done leaves the mode.
//
// Works in the desktop page and in the phone layout's shadow root: the click is caught on the
// way down (capture), so the chart's own click (opening a company, a sort) does not run.
// Explanations live here, next to nothing else, so they are easy to keep in step with the code
// they describe (web/matrix.ts, web/charts.ts, web/company-panel.ts, web/views.ts, web/mobile.ts, web/trends.ts, scanner/src/api.ts).

import { h, mountDialog } from './dom.ts';
import { MODE_UI, modes } from './modes.ts';

export interface HelpEntry { key: string; title: string; body: string[] }
/** What an event path holds: elements, but also the document, shadow roots and the window. */
type Target = Partial<Element> | null | undefined;
export interface HelpModeContext { view?: () => string | null; roots?: () => ShadowRoot[]; guide?: () => void }
export type HelpMode = ReturnType<typeof createHelpMode>;

/** [key, selectors, title, paragraphs]. The first entry whose selector matches wins: specific first. */
export const HELP: [key: string, selectors: string, title: string, body: string[]][] = [
  ['matrix', '[aria-label="Company hiring matrix"], .mxh, .mfoot', 'The hiring matrix', [
    'One row per company the filters show, one column per month for the last 12 months.',
    'Each square counts the roles the company posted that month on its own job board (Greenhouse, Lever, Ashby and the like). A role’s month is the date the employer gives; if the board only says “3 days ago” it is counted back from the day it was seen; otherwise it is the day Borderless first saw it. A role that closed and came back counts once.',
    'Colour is a step scale, brighter = more: 0, 1, 2, 3–4, 5–8, 9–16, 17–32, 33–64, 65+. Before the month tracking began only roles still open on the first scan are known, so older months look quieter than they were. Hatched squares mean no readable job board: the months are unknown, not zero.',
    'Open = roles open on the board at the last hourly scan (dimmer when read off a careers page instead). Evidence = how recent the public proof that the company hires worldwide is. Size = employee band. Your stack = how many of your skills (Preferences) appear in the company’s tech tags, up to 4.',
    'Difficulty = how much applying asks of you, from 1 (easy) to 100 (hard), the middle of the company’s roles listed for you. Sort by another estimate and the column shows that one.',
    'Sort “by stack fit” uses 30 + 25 per shared skill + 15 if fully remote, capped at 100.',
  ]],
  ['demand', '[data-sec="demand"]', 'Roles posted per month · by department', [
    'The matrix squares added up across the companies shown (or only your watchlist), split by department.',
    'Each role is put in a department from its job title first, then from the department the board files it under. Faded months are before tracking began and only include roles that were still open on the first scan.',
  ]],
  ['days', '[data-sec="days"]', 'Daily changes · 14 days', [
    'For each of the last 14 days: roles that appeared (up) and roles that were taken down (down), across the companies shown.',
    'The first day a board was read is inventory, not news, so those roles are never counted as new. Days before tracking began are blank.',
  ]],
  ['watch', '[data-sec="watch"]', 'Watchlist · open roles now', [
    'The companies you starred, with their open roles at the last scan. Sorted by roles new in the last 7 days, then by open roles.',
  ]],
  ['activity', '[data-sec="activity"]', 'Last 30 days · new vs closed', [
    'Each bar is a day: green up = roles that opened or reopened that day, red down = roles taken down. Heights are relative to the busiest day.',
    'The department mix splits the roles open right now by department (title first, then the board’s own department).',
  ]],
  ['effort', '[data-sec="effort"]', 'Is it worth applying?', [
    'Six estimates from 0 to 100 (time in minutes), made with fixed rules in this browser. Each is the weighted mean of what is known about a role: what its posting asks, its title, where it is open, its dates, the company’s size and your Preferences. Open one to see each factor, its points and where it comes from.',
    'What a posting does not mention is left out. It moves the score neither up nor down, and lowers the confidence. The points and weights are Borderless’s own judgement, not measured chances of being hired or read.',
    'For the company it is the middle of the roles listed for you; for the match and the overall opportunity it is the best role. A role you cannot be hired for gets no overall score. Choose what counts more under “What counts in Overall opportunity”.',
  ]],
  ['project', '[data-sec="project"]', 'A project to show them', [
    'One thing to build for the newest open role that is of a kind you look for. What to build comes from fixed rules: the kind of role, the tools its title names and the ones you share with the company’s stack.',
    'The days come from the roles this company took down in the last 30 days: how long the middle one had been open, less the days yours has been open already, between 3 and 14. With fewer than 5 closed roles it says 14 is a guess.',
  ]],
  ['note', '[data-sec="note"]', 'Private note', ['What you write about this company, kept in this browser only.']],
  ['signals', '[data-sec="signals"]', 'Signals and hiring consistency', [
    'Open roles now and New roles (30 days) come straight from the job board. Their bars use a log scale so 5 and 50 both read clearly (full at 64 open or 32 new).',
    'Stack fit compares the company’s tech tags with your skills. Consistency counts the observed months in which the company opened at least one role; months nobody could read are left out rather than counted as quiet.',
  ]],
  ['prepare', '[data-sec="prepare"]', 'When they hire, and what to prepare', [
    'The bars are roles posted each month, by the date on each posting. A month is marked when the company posted clearly more than is usual for that month across every employer. It is one year of data: something that happened once, not a forecast.',
    'The ideas are made with fixed rules from what the company hires for, its stack and news, and your Preferences. Claude is asked only if you press its button.',
  ]],
  ['evidence', '[data-sec="evidence"]', 'Evidence', [
    'Where the claim that this company hires worldwide comes from, with the source’s own date. Sourced = the source says worldwide; Unproven = needs checking; Regional = probably limited to some countries.',
    'Confidence reflects how direct and how recent the source is. It is not a check of the live careers page unless it says so.',
  ]],
  ['profile', '[data-sec="profile"]', 'Company profile', [
    'Size band, remote model and tech tags from the company list, plus the overlap with the skills in your Preferences.',
  ]],
  ['roles', '[data-sec="roles"]', 'Open roles', [
    'Every role open on the company’s board at the last scan. Each one says where it can be done from, read from the posting itself (its location and text), because a company that hires worldwide can still post a role for one country.',
  ]],
  ['news', '[data-sec="news"]', 'News and releases', ['From the company’s own blog, news or release feeds, read every hour. Undated items use the day they were first seen.']],
  ['rank', '.rank:not(.types)', 'Ranking', ['Companies as bars, longest = most open roles now; the brighter part is roles new in the last 30 days. Same filters and sort as the matrix.']],
  ['types', '.rank.types', 'Role types', ['Open roles grouped by role type (read from job titles, no AI), with how many companies have each. Expand one to see the companies.']],
  ['cards', '.cards', 'Cards', ['One card per company with a 12-month sparkline of roles posted per month — the same numbers as the matrix row.']],
  ['geo', '[data-help="geo"]', 'Geographic eligibility', [
    'The company’s open roles split by where they can be done from: Open to you (worldwide, or a place in your Preferences), Uncertain (the posting doesn’t say clearly) and Elsewhere (limited to places you didn’t list).',
    'Read from each posting’s location and text with fixed rules; with a Claude key, Claude reads unclear ones too.',
  ]],
  ['dept', '[data-help="dept"], [data-sec="dept"]', 'Open roles by department', ['Roles open now, split by department: from the job title first, then the department the board files it under.']],
];

/** Help for a whole view when nothing more specific is under the pointer. */
export const VIEW_HELP: Record<string, [title: string, body: string[]]> = {
  ahead: ['Look ahead', [
    'For a month to come, the employers that posted the most in the same month last year, for them: each month’s share of a company’s year is compared with the usual share of that month across every employer. “Busy month” means at least 1.4 times the usual, and two roles or more.',
    'There is one year of data, so this shows what happened once. Months before tracking began count only roles still open. Use it to decide what to prepare for, not as a promise that they will hire.',
  ]],
  trends: ['Trends', [
    'Openings, reopenings and closures Borderless saw on each company’s own job board, month by month. The first read of a board is inventory, never openings.',
    'Each month says whether it was fully observed, partly observed, not scanned, or before tracking: a quiet month and a month nobody looked are different things. Listing counts are not hires or company growth.',
  ]],
  compare: ['Compare', ['Two or three employers side by side, each fact with its dated source. Unknown is never shown as zero: a company without a readable job board has unknown activity, not none.']],
  skills: ['Skills', ['Skills, tools and certifications named in your watched employers’ postings. Each counts distinct requisitions (a role reposted with the same title and location counts once), with the sentence it came from. Below a minimum sample it says the evidence is insufficient instead of drawing a pattern.']],
  platforms: ['Hiring systems', ['The product each employer takes applications through, such as Greenhouse or Workday. Confirmed means Borderless reads the employer’s own job board there; likely means only a link points there, or the board stopped answering. What is said about a vendor has its source and the day it was read.', 'Two employers on the same system does not mean that they share anything about you.']],
  profile: ['Career profile', ['The panel at the side is your next steps: follow-ups due, applications with no answer yet, and what your postings ask for that your résumés do not show. Open a company and it shows there instead, with a way back.', 'How your words come across is a DISC reading: which of four ways of working the words in your résumés and LinkedIn text point to. Each trait opens to the lines it rests on, and with too few lines it says so. It is an estimate from the words, not a test of you, and no mix is better than another.', 'Your skills, read from your résumés and added by you, and what your own search says so far. A fact is counted or read from your data. A pattern compares results with your own average and shows only once at least 8 applications of that kind were answered. An AI guess is a hypothesis you asked for, with the statements it rests on.', 'How you work counts the hours you use Borderless, how far roles get and where applications stop, each once there is enough to say. Below it you set what Borderless notices to offer a next step, or turn it off.', 'A rejection is a signal, not proof: most come without a reason.']],
  watchlist: ['Watchlist', ['What changed at each employer you watch since you last marked it read: new and reopened roles, changes in its hiring evidence, news, gaps in coverage and follow-ups. Worked out in this browser from the public data.']],
  opportunities: ['Opportunities', ['Open roles across every employer, searchable by title. Only remote roles are listed; where each can be done from is read from the posting.']],
  matches: ['✦ Matches', ['Roles filtered by your Preferences (role types, title words, citizenship, languages, level). With a Claude key, Claude also reads each posting and scores it against your profile, with the reasons.']],
  applications: ['Applications', ['Roles you saved, are preparing, applied to and need to follow up on. Kept in this browser only.']],
};

/** The help entry for an event path (composedPath, so it works through shadow roots). Pure enough to test with fake elements. */
export function helpFor(path: readonly unknown[], view: string | null | undefined): HelpEntry | null {
  for (const [key, sel, title, body] of HELP) {
    if ((path as Target[]).some((el) => el?.matches?.(sel))) return { key, title, body };
  }
  const v = VIEW_HELP[view!];
  return v ? { key: view!, title: v[0], body: v[1] } : null;
}

/**
 * ctx: { view() → current view key, roots: [document, shadowRoot…] }.
 * Returns { button, toggle(), on() }.
 */
export function createHelpMode(ctx: HelpModeContext = {}) {
  let active = false, lit: Element | null = null, out: (() => void) | null = null;
  const dialog = h('dialog', { class: 'settings helpmode-dlg', 'aria-label': 'How this is worked out' });
  const banner = h('div', { class: 'helpmode-banner', role: 'status', hidden: true },
    h('span', null, 'Tap or click any chart to see how it is worked out.'),
    ctx.guide ? h('button', { class: 'lk sm', type: 'button', onclick: () => { toggle(false); ctx.guide!(); } }, 'How to use Borderless') : null,
    h('button', { class: 'sg sm', type: 'button', onclick: () => toggle(false) }, 'Done'));
  const button = h('button', { class: 'sg sm helpmode-btn', type: 'button', 'aria-pressed': 'false', title: 'How is this worked out? Click, then click any chart', 'aria-label': 'Explain a chart', onclick: () => toggle() }, '?');
  document.body.append(banner);
  mountDialog(dialog);

  const roots = () => [document, ...(ctx.roots?.() ?? [])];
  const light = (el: Element | null) => { lit?.classList.remove('helpmode-lit'); lit = el; el?.classList.add('helpmode-lit'); };
  const targetOf = (path: EventTarget[]) => {
    for (const [, sel] of HELP) { const el = (path as Target[]).find((x) => x?.matches?.(sel)); if (el) return el as Element; }
    return null;
  };

  /** Another mode's own bar or card, and Baby mode's box: what is pressed there is meant for it (#545). */
  const others = (path: EventTarget[]) => (path as Target[]).some((x) => x?.matches?.(MODE_UI));
  function onMove(e: Event) { const path = e.composedPath(); light(others(path) ? null : targetOf(path)); }
  function onClick(e: Event) {
    const path = e.composedPath();
    if (path.includes(banner) || path.includes(button) || path.includes(dialog) || (path as Target[]).some((x) => x?.classList?.contains?.('helpmode-btn')) || others(path)) return;
    e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation();
    const found = helpFor(path, ctx.view?.());
    show(found ?? { title: 'Nothing to explain here', body: ['Point at a chart, the matrix or a section of a company’s profile.'] });
  }
  function onKey(e: KeyboardEvent) { if (e.key === 'Escape' && active && !dialog.open) toggle(false); }

  function show({ title, body }: Omit<HelpEntry, 'key'>) {
    dialog.replaceChildren(
      h('div', { class: 'shead' }, h('h2', { class: 'h' }, title), h('button', { class: 'jb', type: 'button', onclick: () => dialog.close() }, 'Got it')),
      h('div', { class: 'helpmode-body' }, body.map((p) => h('p', null, p))));
    dialog.showModal();
  }

  function toggle(on = !active) {
    if (on === active) return;
    active = on;
    if (on) out = modes.enter('help', () => toggle(false)); else { out?.(); out = null; }
    document.documentElement.classList.toggle('helpmode', on);
    for (const r of roots()) ((r as ShadowRoot).host ?? (r as Document).documentElement)?.classList?.toggle('helpmode', on);
    document.querySelectorAll('.helpmode-btn').forEach((b) => b.setAttribute('aria-pressed', String(on)));
    for (const r of ctx.roots?.() ?? []) r.querySelectorAll?.('.helpmode-btn').forEach((b) => b.setAttribute('aria-pressed', String(on)));
    banner.hidden = !on;
    const add = on ? 'addEventListener' : 'removeEventListener';
    window[add]('click', onClick, true);
    window[add]('pointermove', onMove, true);
    window[add]('keydown', onKey as EventListener, true);
    if (!on) light(null);
  }

  return { button, toggle, on: () => active, dialog };
}
