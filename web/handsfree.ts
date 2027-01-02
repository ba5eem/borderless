// Baby mode (#447), called Hands-free until 1.21: say a number or a name instead of pressing, with a baby on your arm.
//
// Numbers come in steps (#500), so that a page of jobs stays readable: each job has one, in a gutter of its own, and its
// buttons are numbered once you choose it. Companies count on their own, as C1, C2. “Show actions” numbers everything else,
// and so does a page with neither. What has a number keeps it until you hide the numbers: choosing a job only writes
// the others as J1, J2, because a number alone is then one of its buttons.
//
// Words come in two ways, and neither sends anything anywhere from here:
//   - any dictation app (Handy, the one in macOS or Windows) writes into the box at the bottom;
//   - the browser listens itself, only if it can turn speech into text on this computer. Most
//     browsers send speech to their maker; that is never used, and the page says so instead.
// docs/BABY-MODE.md has the plan, what was weighed, and what it cannot do.

import { h } from './dom.ts';
import { activeEl } from './keepfocus.ts';
import { sure } from './sure.ts';
import { AT_EMPLOYER, EMPLOYER_PAGE, bestGuess, hintsFor, jobAction, keepNumbers, matchNames, needsYes, parseCommand } from './voice.ts';
import type { Command } from './voice.ts';

/** A job listing, or a company in a list, on the screen. `key` finds it again after it was drawn anew. */
interface JobRow { el: HTMLElement; name: string; key: string }
/** Something that can be pressed, and the job it belongs to. */
interface Target { el: HTMLElement; name: string; job: JobRow | null; /** It opens this company. */ co: CompanyRow | null; /** The box lies over it. */ under: boolean; n?: number }
interface CompanyRow extends JobRow { opens: HTMLElement }
interface Spot { x: number; y: number; w: number }
export interface HandsFreeContext {
  /** Shadow roots that hold the page on a phone. */
  roots?: () => ShadowRoot[];
  onToggle?: (on: boolean) => void;
}
export type HandsFree = ReturnType<typeof createHandsFree>;

// ---------- the browser's own listening, on this computer only ----------
interface SpeechEvent { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }
interface Recognizer {
  lang: string; continuous: boolean; interimResults: boolean; processLocally: boolean; maxAlternatives: number; phrases?: object[];
  onspeechstart: (() => void) | null; onspeechend: (() => void) | null;
  onresult: ((e: SpeechEvent) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null;
  start(): void; abort(): void;
}
interface SpeechApi {
  new (): Recognizer;
  available?(o: { langs: string[]; processLocally: boolean }): Promise<'available' | 'downloadable' | 'downloading' | 'unavailable'>;
  install?(o: { langs: string[]; processLocally: boolean }): Promise<boolean>;
}
/** What a browser that listens adds to its window. */
const speech = (): Window & { SpeechRecognition?: SpeechApi; webkitSpeechRecognition?: SpeechApi; SpeechRecognitionPhrase?: new (phrase: string, boost: number) => object } => window;
const speechApi = () => speech().SpeechRecognition ?? speech().webkitSpeechRecognition ?? null;
/** Chrome takes hints on what may be said. Not every browser that listens here does. */
const phraseApi = () => speech().SpeechRecognitionPhrase ?? null;
const lang = () => (/^en\b/i.test(navigator.language) ? navigator.language : 'en-US');
const LOCAL = () => ({ langs: [lang()], processLocally: true });
/** Whether this browser has a way to listen here at all. */
const knows = (api: SpeechApi | null): api is SpeechApi & Required<Pick<SpeechApi, 'available'>> => !!api?.available && 'processLocally' in api.prototype;
/** Asked only once you press Listen: a Chromium without a speech service ends the page when it is asked. Whether this browser can listen without sending sound away. */
async function canListen(): Promise<'available' | 'downloadable' | 'downloading' | 'unavailable'> {
  const api = speechApi();
  return knows(api) ? api.available(LOCAL()).catch(() => 'unavailable' as const) : 'unavailable';
}

// ---------- what can be pressed ----------
const PRESS = 'a[href], button, summary, select, input:not([type=hidden]), textarea, [role=button], [role=tab], [role=link], [role=option], [role=menuitem], [contenteditable=true]';
const nameOf = (el: HTMLElement) => {
  const label = el.getAttribute('aria-label') ?? (el as HTMLInputElement).labels?.[0]?.textContent ?? (el instanceof HTMLSelectElement ? el.title : el.textContent?.trim() || el.title || el.getAttribute('placeholder'));
  return (label ?? '').replace(/\s+/g, ' ').trim();
};
const isText = (el: Element): el is HTMLInputElement | HTMLTextAreaElement => el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && !/^(checkbox|radio|range|button|submit|reset|file|color|image)$/.test(el.type));

/**
 * What the lists say about themselves, so that a class can be renamed without breaking this. Each job listing has data-job,
 * and data-job-title={its title} on the title. Each company in a list has data-co, data-co-open on what opens it (the row
 * itself, or the name in it) and data-co-name={its name} on the name. What scrolls has data-pane. app.css and mobile.css
 * give the same rows a gutter for their number.
 */
const JOB = '[data-job]', JOB_TITLE = '[data-job-title]', COMPANY = '[data-co]', COMPANY_OPENS = '[data-co-open]', COMPANY_NAME = '[data-co-name]';
const PARTS = 'aside, dialog, [role=dialog]';
/** Words go on after the ones that are there. A number or a date has one value, and a new one takes its place. */
const goesOn = (el: HTMLInputElement | HTMLTextAreaElement) => el instanceof HTMLTextAreaElement || /^(?:text|search|url|email|tel)$/.test(el.type);
const BADGE_H = 16, badgeW = (text: string) => (text.length > 2 ? 30 : 23);
const usable = (el: HTMLElement) => !(el as HTMLButtonElement).disabled && el.getAttribute('aria-disabled') !== 'true';

const HELP: [say: string, does: string][] = [
  ['“open job two”, “open the second job”', 'opens the posting here; “open employer page” goes to the employer’s site'],
  ['“open company two”', 'opens the company with C2 beside it'],
  ['“job two”, “two”', 'chooses that job and numbers its buttons; “go back” returns to the jobs'],
  ['“save job three”, “quick apply to job two”, “read job one”', 'does it at once; also customize, hide, report, mark applied'],
  ['“check requirements for job three”', 'opens the posting here, to read what it asks'],
  ['“show actions”, “hide actions”', 'numbers everything else you can press, or only the jobs and companies again'],
  ['“twelve”, “open twelve”', 'presses what has that number'],
  ['“applications”, “watch”', 'presses it by its name; “watch two” is the second one'],
  ['“down”, “up”, “top”, “panel down”', 'scrolls'],
  ['“type remote support”', 'writes into the field you chose, after what is there; “done” leaves it'],
  ['“clear”, “replace it with remote”, “undo”', 'in a field: empties it, writes something else, takes back the last change'],
  ['“back”, “close”', 'goes back, closes what is open'],
  ['“hide numbers”, “show numbers”', 'takes the numbers away, or brings them back; names still work'],
  ['“baby mode off”, “stop”', 'turns Baby mode off'],
];
/** Dictation arrives in one piece and is carried out after this pause; what you type by hand waits for Enter. */
const PIECE_MS = 350, LETTERS_MS = 1500;

export function createHandsFree(ctx: HandsFreeContext = {}) {
  let on = false, showing = true, targets: Target[] = [], jobs: JobRow[] = [], companies: CompanyRow[] = [], field: HTMLElement | null = null, fieldName = '', fieldHad: string | null = null, lastPressed: HTMLElement | null = null;
  let asking: { el: HTMLElement; of: string } | null = null, options: { text: string; run: () => void }[] | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined, drawn = 0, ears: Recognizer | null = null, listening = false, quickEnds = 0;
  // What the listener was told to expect, whether it takes that, and when it was last told.
  let told = '', takesHints = true, talking = false, toldAt = 0, retell: ReturnType<typeof setTimeout> | undefined;

  // Which numbers are out: the jobs', those of the chosen job's buttons, or (`all`, or no job in sight) those of everything.
  let all = false, picked: { key: string; front: HTMLDialogElement | null; seen: number } | null = null, lit: { key: string; until: number } | null = null, view = '';
  let numbers = new Map<string, number>(), companyNumbers = new Map<string, number>(), actionNumbers = new Map<string, number>(), byNumber = new Map<number, Target | JobRow | CompanyRow>();
  const keys = new WeakMap<Element, string>(), roomy = new Set<HTMLElement>();

  const say = h('span', { class: 'hf-say', role: 'status' }), heard = h('span', { class: 'hf-heard', 'aria-hidden': 'true' });
  const input: HTMLInputElement = h('input', { class: 'inp hf-in', type: 'text', 'aria-label': 'Say or type a command', placeholder: 'Dictate here: a number or a name', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
    oninput: () => {
      clearTimeout(timer);
      const grew = input.value.length - was; was = input.value.length;
      if (input.value.trim()) timer = setTimeout(take, grew > 1 ? PIECE_MS : LETTERS_MS);
    },
    onkeydown: (e: KeyboardEvent) => { e.stopPropagation(); if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); take(); } else if (e.key === 'Escape') { e.preventDefault(); toggle(false); } } });
  let was = 0;
  const mic = h('button', { class: 'sg sm hf-mic', type: 'button', hidden: true, onclick: () => hear() }, 'Listen');
  const list = h('div', { class: 'hf-list', hidden: true });
  const bar = h('div', { class: 'hf-bar', role: 'region', 'aria-label': 'Baby mode' }, list,
    h('div', { class: 'hf-row' }, h('span', { class: 'hf-dot', 'aria-hidden': 'true' }), input, mic, h('button', { class: 'sg sm', type: 'button', onclick: () => run({ kind: 'help' }) }, 'What can I say?'), h('button', { class: 'sg sm', type: 'button', onclick: () => toggle(false) }, 'Turn off')), heard, say);
  // Two layers, both above open dialogs. The numbers are only looked at, so they stay outside the dialogs.
  const marks = h('div', { class: 'hf hf-marks', 'aria-hidden': 'true', popover: 'manual' });
  const layer = h('div', { class: 'hf', popover: 'manual' }, bar);

  const tell = (text: string) => { say.textContent = text; };
  function take() {
    clearTimeout(timer);
    const text = input.value.trim();
    input.value = ''; was = 0;
    if (text) hearing(text);
  }

  // ---------- where things are ----------
  /** The open dialog in front, or null. Only it can be used while it is open. */
  const front = () => {
    const open = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].filter((d) => d.matches(':modal'));
    // Of two, the one behind is dead, and a dead one is not found at its own place.
    return (open.length > 1 ? open.find((d) => { const r = d.getBoundingClientRect(); return document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2).includes(d); }) : null) ?? open.at(-1) ?? null;
  };
  /** The buttons of a question the page is asking (ask.ts, #541). It is the question, so its buttons are not asked about again. */
  const question = () => {
    const d = front(), yes = d?.querySelector<HTMLButtonElement>('[data-answer="yes"]'), no = d?.querySelector<HTMLButtonElement>('[data-answer="no"]'), asks = d?.querySelector('h2');
    return yes && no ? { yes, no, text: asks ? nameOf(asks) : '' } : null;
  };
  const mine = (el: Node) => layer.contains(el) || marks.contains(el);
  /** Where the box begins, on the screen. What you can say lies over the page only for a moment, and is not counted. */
  const edge = () => { const r = bar.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.bottom - (bar.offsetHeight - list.offsetHeight) }; };
  /** What stays the same about something on the page when it is drawn again: what it is, and which one of those. */
  function keyOf(el: Element, what: string, used: Set<string>): string {
    let key = keys.get(el);
    for (let i = 0; !key || used.has(key); i++) key = `${what}#${i}`;
    used.add(key); keys.set(el, key);
    return key;
  }
  const partOf = (el: Element) => { const p = el.closest(PARTS); return p ? `${p.localName}.${p.getAttribute('aria-label') ?? ''}` : ''; };
  /** What a row says it is called, else its words. The row itself can be what has the name. */
  const titleOf = (row: HTMLElement, title = JOB_TITLE) => { const t = row.matches(title) ? row : row.querySelector<HTMLElement>(title); return (t?.dataset.jobTitle || t?.dataset.coName || (t ?? row).textContent || '').replace(/\s+/g, ' ').trim(); };
  function find(): Target[] {
    const d = front(), scopes: (HTMLElement | ShadowRoot | Document)[] = d ? [d] : [document, ...(ctx.roots?.() ?? [])], out: Target[] = [], seen = new Set<Element>();
    const rows = new Map<HTMLElement, JobRow>(), cos = new Map<HTMLElement, CompanyRow>(), used = new Set<string>(), box = edge();
    for (const scope of scopes) for (const el of scope.querySelectorAll<HTMLElement>(PRESS)) {
      if (mine(el) || seen.has(el) || !usable(el)) continue;
      const r = el.getClientRects()[0];
      if (!r || r.width < 4 || r.height < 4 || r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) continue;
      // What is covered, scrolled out of its box or folded away cannot be pressed by hand either.
      const x = Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), y = Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2));
      const at = (el.getRootNode() as Document | ShadowRoot).elementsFromPoint(x, y).find((e) => !mine(e));
      if (!at || !(el.contains(at) || at.contains(el) && at.closest(PRESS) === el || [...((el as HTMLInputElement).labels ?? [])].some((l) => l.contains(at)))) continue;
      const name = nameOf(el);
      if (!name) continue;
      seen.add(el);
      const row = el.closest<HTMLElement>(JOB);
      let job = row ? rows.get(row) ?? null : null;
      if (row && !job) { const title = titleOf(row); rows.set(row, job = { el: row, name: title, key: keyOf(row, `job|${partOf(row)}|${row.dataset.job ?? ''}|${title}`, used) }); }
      const at2 = row ? null : el.closest<HTMLElement>(COMPANY), opens = at2 && (at2.matches(COMPANY_OPENS) ? at2 : at2.querySelector<HTMLElement>(COMPANY_OPENS));
      let co: CompanyRow | null = null;
      if (at2 && opens === el) { const title = titleOf(at2, COMPANY_NAME); cos.set(at2, co = { el: at2, name: title, key: keyOf(at2, `co|${partOf(at2)}|${title}`, used), opens }); }
      out.push({ el, name, job, co, under: y >= box.top && x >= box.left && x <= box.right });
    }
    // What is under the box still has its name, but no number could be seen there. Counted, it would keep the rest from having one (#542).
    const seenRow = (r: JobRow | CompanyRow, title?: string) => { const { left } = r.el.getBoundingClientRect(); return left < box.left - 30 || left > box.right || besideFrom(r.el, title) + BADGE_H <= box.top; };
    jobs = [...rows.values()].filter((j) => j.key === picked?.key || seenRow(j)); companies = [...cos.values()].filter((c) => seenRow(c, COMPANY_NAME));
    return out;
  }

  // ---------- where a number fits ----------
  /** What is in front at a point, inside the phone's shadow root too. */
  function topAt(x: number, y: number): Element | null {
    let e = document.elementFromPoint(x, y);
    for (let inner = e?.shadowRoot?.elementFromPoint(x, y); inner && inner !== e; inner = e.shadowRoot?.elementFromPoint(x, y)) e = inner;
    return e;
  }
  /** What is known of an element while nothing moves: where its text is, or that no number may lie on it. */
  type Seen = Map<Element, DOMRect[] | 'full'>;
  function look(e: Element, seen: Seen): DOMRect[] | 'full' {
    let at = seen.get(e);
    if (at) return at;
    if (mine(e) || e instanceof SVGElement || /^(IMG|CANVAS|VIDEO|IFRAME)$/.test(e.tagName) || e.closest(PRESS)) at = 'full';
    else {
      at = [];
      for (const n of e.childNodes) if (n.nodeType === Node.TEXT_NODE && n.textContent?.trim()) {
        const range = document.createRange();
        range.selectNodeContents(n);
        at.push(...range.getClientRects());
      }
    }
    seen.set(e, at);
    return at;
  }
  /** Whether nothing of the page would be under a number there: no text, no picture, nothing to press. */
  function free({ x, y, w }: Spot, taken: Spot[], within: { left: number; top: number; right: number; bottom: number }, seen: Seen): boolean {
    if (x < within.left || y < within.top || x + w > within.right || y + BADGE_H > within.bottom) return false;
    if (taken.some((t) => x < t.x + t.w && t.x < x + w && y < t.y + BADGE_H && t.y < y + BADGE_H)) return false;
    const looked = new Set<Element>();
    for (const fx of [0.05, 0.35, 0.65, 0.95]) for (const fy of [0.1, 0.5, 0.9]) {
      const e = topAt(x + w * fx, y + BADGE_H * fy);
      if (!e || looked.has(e)) continue;
      looked.add(e);
      const at = look(e, seen);
      if (at === 'full' || at.some((r) => x < r.right && r.left < x + w && y < r.bottom && r.top < y + BADGE_H)) return false;
    }
    return true;
  }
  /** How far down the number of a job or a company goes at the earliest: beside its title. */
  const besideFrom = (row: HTMLElement, title = JOB_TITLE) => { const r = row.getBoundingClientRect(); return Math.max(2, r.top, Math.min(r.bottom - BADGE_H, row.querySelector(title)?.getBoundingClientRect().top ?? r.top + 6)); };
  /** In the gutter of a job or a company, beside its title, or further down where the top is covered. */
  function besideRow(row: HTMLElement, w: number, title = JOB_TITLE): Spot | null {
    const r = row.getBoundingClientRect(), x = Math.max(0, r.left) + (w > 23 ? 3 : 6);
    for (let y = besideFrom(row, title); y + BADGE_H <= Math.min(r.bottom, innerHeight); y += 8) {
      if ([y, y + BADGE_H - 1].every((at) => { const e = topAt(x + w / 2, at); return !!e && row.contains(e); })) return { x, y, w };
    }
    return null;
  }
  /** Left of it or above its corner. `tight`: what has neither free, and was not moved over yet. Reads only. */
  function placeAll(list: { el: HTMLElement; n: number }[], taken: Spot[]): { spots: Map<number, Spot>; tight: HTMLElement[] } {
    const d = front()?.getBoundingClientRect(), within = { left: Math.max(0, d?.left ?? 0), top: Math.max(0, d?.top ?? 0), right: Math.min(innerWidth, d?.right ?? innerWidth), bottom: Math.min(innerHeight, d?.bottom ?? innerHeight) };
    const spots = new Map<number, Spot>(), full = [...taken], tight: HTMLElement[] = [], seen: Seen = new Map();
    for (const { el, n } of list) {
      const r = el.getClientRects()[0], w = badgeW(String(n));
      const spot = r && [{ x: r.left - w - 2, y: r.top + Math.min(r.height, 34) / 2 - BADGE_H / 2, w }, { x: r.left, y: r.top - BADGE_H - 1, w }].find((s) => free(s, full, within, seen));
      if (spot) { spots.set(n, spot); full.push(spot); } else if (!roomy.has(el)) tight.push(el);
    }
    return { spots, tight };
  }
  const noRoom = () => { for (const el of roomy) el.removeAttribute('data-hf-room'); roomy.clear(); };
  /** The gutter of the job and company lists, only while there are numbers to put into it. */
  const gutter = (yes: boolean) => { for (const el of [document.documentElement, ...(ctx.roots?.() ?? []).map((r) => r.host)]) el.toggleAttribute('data-hands', yes); };

  const current = () => { const p = picked; return p && p.front === front() ? jobs.find((j) => j.key === p.key) ?? null : null; };
  /** Gives what can be pressed the numbers of its keys. */
  const give = (ts: Target[], ks: string[], from: Map<string, number>) => ts.flatMap((t, i) => { const n = from.get(ks[i] ?? ''); if (n === undefined) return []; t.n = n; byNumber.set(n, t); return [{ el: t.el, n }]; });
  function draw() {
    drawn = performance.now();
    if (!on) return;
    if (listening) tellSoon();
    attach();
    gutter(showing);
    targets = find();
    const now = drawn, f = front();
    let row = current();
    if (picked) {
      if (row || (picked.front !== f && picked.front?.open !== false)) picked.seen = now;
      // Gone for a moment is the list being drawn again; gone for longer, and you are somewhere else.
      else if (now - picked.seen > 1000) picked = null;
    }
    const everything = !jobs.length && !companies.length || all, others = everything ? targets.filter((t) => !t.job && !t.co && !t.under) : [], used = new Set<string>();
    const otherKeys = others.map((t) => keyOf(t.el, `${partOf(t.el)}|${t.name}`, used));
    numbers = keepNumbers(numbers, [...jobs.map((j) => j.key), ...otherKeys], Math.max(99, 2 * (jobs.length + others.length)));
    companyNumbers = keepNumbers(companyNumbers, companies.map((c) => c.key), Math.max(99, 2 * companies.length));
    byNumber = new Map();
    let list: { el: HTMLElement; n: number }[] = [];
    if (row) {
      const own = buttonsOf(row), names = new Set<string>(), ks = own.map((t) => keyOf(t.el, t.el.dataset.act ?? t.name, names));
      actionNumbers = keepNumbers(actionNumbers, ks);
      list = give(own, ks, actionNumbers);
    } else {
      // Alone on the screen, a company needs no more than its number either.
      if (!jobs.length && !others.length) for (const c of companies) { const n = companyNumbers.get(c.key); if (n !== undefined) byNumber.set(n, c); }
      for (const j of jobs) { const n = numbers.get(j.key); if (n !== undefined) byNumber.set(n, j); }
      list = give(others, otherKeys, numbers);
    }
    // Room made for one set of numbers is given back before the next.
    const next = `${showing && !options}|${row ? row.key : everything}|${f ? partOf(f) : ''}`;
    if (next !== view) { view = next; noRoom(); }
    if (!showing || options) { marks.replaceChildren(); return; }
    const badge = (n: number | string, s: Spot, name: string, cls = '') => h('b', { class: cls, 'data-name': name, style: { left: `${Math.round(s.x)}px`, top: `${Math.round(s.y)}px`, width: `${s.w}px` } }, String(n));
    /** Where everything goes, on the page as it is now. Everything is read before anything is written. */
    const measure = () => { const beside = [
      ...jobs.map((j) => ({ of: j, text: `${row ? 'J' : ''}${numbers.get(j.key)}`, title: JOB_TITLE, cls: row ? 'hf-job hf-far' : 'hf-job' })),
      ...companies.map((c) => ({ of: c, text: `C${companyNumbers.get(c.key)}`, title: COMPANY_NAME, cls: 'hf-co' })),
    ].flatMap((b) => { const s = besideRow(b.of.el, badgeW(b.text), b.title); return s ? [{ ...b, s }] : []; });
    return { beside, ...placeAll(list, beside.map((b) => b.s)) }; };
    let { beside, spots, tight } = measure();
    if (tight.length) {
      // All that need it move over in one go, and the page is measured once more. What only that made tight waits for the next drawing.
      for (const el of tight) { el.setAttribute('data-hf-room', ''); roomy.add(el); }
      ({ beside, spots, tight } = measure());
      if (tight.length) soon();
    }
    if (lit && lit.until < now) lit = null;
    const key = lit?.key, glow = row ?? (key ? jobs.find((j) => j.key === key) : null), box = glow?.el.getBoundingClientRect();
    marks.replaceChildren(
      ...(box ? [h('i', { class: 'hf-pick', style: { left: `${Math.round(box.left)}px`, top: `${Math.round(box.top)}px`, width: `${Math.round(box.width)}px`, height: `${Math.round(box.height)}px` } })] : []),
      ...beside.map(({ of, text, s, cls }) => badge(text, s, of.name, cls)),
      ...targets.flatMap((t) => { const { n } = t, s = n === undefined ? undefined : spots.get(n); return n !== undefined && s ? [badge(n, s, t.name)] : []; }));
  }
  let due = 0;
  /** Draws again soon, and not more than five times a second. */
  const soon = () => { if (on && !due) due = window.setTimeout(() => { due = 0; draw(); }, Math.max(0, 200 - (performance.now() - drawn))); };
  /** Whether the person put the focus somewhere else, by pointer or Tab. What the page moves by itself, as a dialog that opens does, is no choice of theirs. */
  let theirs = false, byHand = -Infinity, over: HTMLDialogElement | null = null;
  const onHand = (e: Event) => { if (e.type === 'pointerdown' || (e as KeyboardEvent).key === 'Tab') byHand = performance.now(); };
  const onFocus = (e: FocusEvent) => { if (mine(e.composedPath()[0] as Node)) theirs = false; else if (performance.now() - byHand < 500) theirs = true; };
  /** The box gets the keys back, unless you put them somewhere yourself. */
  const refocus = () => { if (on && (!theirs || !activeEl())) input.focus({ preventScroll: true }); };
  /**
   * A dialog makes everything outside it dead, also what is painted above it. So the box goes into the one in front, where it
   * can be written in and pressed. The numbers stay on the page, and are only shown again to be on top.
   */
  function attach() {
    const f = front(), home = f ?? document.body, up = marks.matches(':popover-open');
    if (layer.parentNode === home && layer.matches(':popover-open') && up && over === f) return;
    if (!up || over !== f) {
      if (up) marks.hidePopover();
      if (!marks.isConnected) document.body.append(marks);
      marks.showPopover();
      over = f;
    }
    home.append(layer); // also when it is there: shown again, it is above the numbers
    layer.showPopover();
    refocus();
  }
  /** The room the box takes at the bottom, for the dialogs to stay above it (app.css). What you can say is a list you asked for, and lies over them. */
  const room = new ResizeObserver(() => document.documentElement.style.setProperty('--hf-room', `${Math.ceil(bar.offsetHeight - list.offsetHeight + 20)}px`));
  const ours = (n: Node) => n === layer || n === marks;
  const watcher = new MutationObserver((all) => {
    // A dialog that draws itself again drops the box. It goes back at once, or what is said meanwhile is lost.
    if (on && (!layer.isConnected || !marks.isConnected || all.some((m) => m.attributeName === 'open' && m.target instanceof HTMLDialogElement))) attach();
    if (all.some((m) => !mine(m.target) && (m.type === 'attributes' || ![...m.addedNodes, ...m.removedNodes].every(ours)))) soon();
  });

  // ---------- doing it ----------
  function choose(title: string, rows: { text: string; run: () => void }[]) {
    options = rows;
    list.hidden = false;
    list.replaceChildren(h('p', null, title), h('ol', null, rows.map((r, i) => h('li', null, h('b', null, String(i + 1)), h('button', { class: 'lk', type: 'button', onclick: () => { close(); r.run(); } }, r.text)))));
    draw();
  }
  const close = () => { options = null; list.hidden = true; list.replaceChildren(); };
  /** Shows for a moment which job something was done to. */
  function light(j: JobRow) { lit = { key: j.key, until: performance.now() + 1500 }; setTimeout(soon, 1600); }
  /** What gets a number in the job you chose. Its title only repeats a button beside it. */
  const buttonsOf = (j: JobRow) => { const own = targets.filter((t) => t.job?.key === j.key), rest = own.filter((t) => !t.el.closest(JOB_TITLE)); return rest.length ? rest : own; };
  const companyNumber = (n: number) => companies.find((c) => companyNumbers.get(c.key) === n);
  const openCompany = (c: CompanyRow) => press(c.opens, false, `Company ${companyNumbers.get(c.key)}: `);
  const jobNumber = (n: number) => jobs.find((j) => numbers.get(j.key) === n);
  /** Chooses a job: only its buttons have numbers then. */
  function pick(j: JobRow) {
    const n = sure(numbers.get(j.key), 'the number of a job'), r = j.el.getBoundingClientRect();
    if (r.top < 70 || r.bottom > bar.getBoundingClientRect().top - 8) j.el.scrollIntoView({ block: 'center' });
    picked = { key: j.key, front: front(), seen: performance.now() }; actionNumbers = new Map(); lastPressed = j.el;
    draw();
    const own = buttonsOf(j);
    tell(`Job ${n}, ${j.name}: ${own.map((t) => `${t.n} ${t.name}`).join(', ')}. Say one, or “go back”.`);
  }
  const unpick = () => { picked = null; tell('Back to the jobs.'); };
  /** What a job has to press, also what a narrow screen keeps behind ⋯. */
  const controlsOf = (j: JobRow) => [...j.el.querySelectorAll<HTMLElement>(PRESS)].filter((el) => usable(el) && nameOf(el));
  function act(j: JobRow, words: string) {
    const n = sure(numbers.get(j.key), 'the number of a job'), own = controlsOf(j), names = own.map(nameOf), hit = jobAction(names, words).flatMap((i) => own[i] ?? []), [only] = hit;
    if (only && hit.length === 1) { light(j); return press(only, false, `Job ${n}: `); }
    if (hit.length) return pick(j);
    const already = words === 'save' ? 'saved' : words === 'mark applied' ? 'applied' : null;
    if (already && jobAction(names, already).length) return tell(`Job ${n} is ${already} already.`);
    tell(`Job ${n} has no “${words}”. It has: ${names.filter((x) => x !== j.name).join(', ')}.`);
  }
  function press(el: HTMLElement, said = false, of = '') {
    const name = nameOf(el);
    if (!el.isConnected) { tell('That is no longer on the page. Look at the numbers again.'); soon(); return; }
    if (!said && !el.matches('[data-answer]') && needsYes(name)) { asking = { el, of }; tell(`${of}Press “${name}”? Say yes or no.`); return; }
    lastPressed = el;
    if (el instanceof HTMLSelectElement) {
      choose(`${name}: say a number`, [...el.options].filter((o) => !o.disabled).map((o) => ({ text: o.label, run: () => { el.value = o.value; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); tell(`${name}: ${o.label}`); } })));
      return;
    }
    if (isText(el) || el.isContentEditable) {
      field = el; fieldName = name; fieldHad = null;
      tell(`Writing in “${name}”: say what goes there, then “done”.${(!isText(el) || goesOn(el)) && textOf(el).trim() ? ' It goes after what is there; “clear” empties it first.' : ''}`);
      return;
    }
    el.click();
    const q = question();
    if (q && !q.yes.contains(el)) { field = null; draw(); return tell(`${q.text} Say yes or no.`); }
    tell(of + (el instanceof HTMLAnchorElement && el.target === '_blank' ? `Opened “${name}” in a new tab. If none came, allow pop-ups for this site.` : `Pressed “${name}”.`));
  }
  /** The field you chose, also after the page drew it again, as Quick apply does when it saves what you said (#470): by its id, else the only one with its name. */
  function same(el: HTMLElement): HTMLElement | null {
    if (el.isConnected) return el;
    const d = front(), scopes = d ? [d] : [document, ...(ctx.roots?.() ?? [])], all = scopes.flatMap((s) => [...s.querySelectorAll<HTMLElement>('input, textarea, [contenteditable=true]')]).filter((e) => !mine(e) && e.tagName === el.tagName);
    const hits = all.filter((e) => (el.id ? e.id === el.id : fieldName && nameOf(e) === fieldName));
    return hits.length === 1 ? hits[0] ?? null : null;
  }
  const textOf = (el: HTMLElement) => (isText(el) ? el.value : el.textContent ?? '');
  /** Changes what is in the field you chose. `next` gets what is there. */
  function fill(next: (had: string, el: HTMLElement) => string, said: string, data: string | null = null) {
    const el = field &&= same(field);
    if (!el) { tell('That field is gone. Choose one again.'); return; }
    if (isText(el) && (el.readOnly || el.disabled)) { tell('That field cannot be changed.'); return; }
    const had = textOf(el), to = next(had, el);
    if (isText(el)) el.value = to; else el.textContent = to;
    fieldHad = had;
    el.dispatchEvent(new InputEvent('input', { bubbles: true, data, inputType: data === null ? 'deleteContentBackward' : 'insertText' }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    tell(said);
  }
  const write = (text: string) => fill((had, el) => {
    if (isText(el) && !goesOn(el) || !had.trim()) return text;
    // An address or a phone number has no spaces in it.
    return `${had.trimEnd()}${/^(?:url|email|tel)$/.test((el as HTMLInputElement).type) ? '' : ' '}${text}`;
  }, `Wrote “${text}”. ${field && isText(field) && !goesOn(field) ? 'Say another to put in its place, or' : 'Say more, “undo”, or'} “done”.`, text);
  /** The sheet that lies over the page on a phone, as a company does there. It is no <dialog>; a closed one is inert. */
  const sheet = () => (ctx.roots?.() ?? []).flatMap((r) => [...r.querySelectorAll<HTMLElement>('[role="dialog"]:not([inert])')]).filter((e) => e.getClientRects().length).at(-1) ?? null;
  /** What scrolls: what was named, else the dialog or sheet in front, else what holds the thing you pressed last. */
  function scroller(where: 'list' | 'panel' | null): Element {
    const roll = (e: Element | null): Element | null => { for (; e; e = e.parentElement ?? ((e.getRootNode() as ShadowRoot).host ?? null)) if (e.scrollHeight > e.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(e).overflowY)) return e; return null; };
    const d = front(), main = document.querySelector('[data-pane="list"]'), side = document.querySelector('[data-pane="panel"]');
    const within = (d: Element) => roll(lastPressed && d.contains(lastPressed) ? lastPressed : null) ?? [d, ...d.querySelectorAll('*')].find((e) => roll(e) === e);
    if (d) return within(d) ?? d;
    const over = sheet();
    if (over) return within(over) ?? over;
    return (where ? roll(where === 'list' ? main : side) : roll(lastPressed?.isConnected ? lastPressed : null)) ?? roll(main) ?? document.scrollingElement ?? document.documentElement;
  }

  function run(c: Command) {
    if (asking) {
      const { el, of } = asking; asking = null;
      if (c.kind === 'yes') return press(el, true, of);
      if (c.kind === 'no') return tell('Not pressed.');
    }
    if (options && c.kind === 'number') { const o = options[c.n - 1]; if (!o) return tell(`There is no ${c.n} in the list.`); close(); return o.run(); }
    if (options && (c.kind === 'close' || c.kind === 'no' || c.kind === 'back')) { close(); return tell('Closed.'); }
    if (options) close();
    switch (c.kind) {
      case 'number': {
        const t = byNumber.get(c.n);
        if (!t) return tell(current() && jobNumber(c.n) ? `The job you chose has no ${c.n}. For the other one, say “job ${c.n}”.` : `There is no ${c.n} on the screen.`);
        return 'job' in t ? press(t.el) : 'opens' in t ? openCompany(t) : c.open ? act(t, 'open') : pick(t);
      }
      case 'job': {
        const j = jobNumber(c.n);
        if (!j) return tell(jobs.length ? `There is no job ${c.n} on the screen.` : 'There are no jobs on the screen.');
        return c.words ? act(j, c.words) : pick(j);
      }
      case 'company': {
        const co = companyNumber(c.n);
        if (!co) return tell(companies.length ? `There is no company ${c.n} on the screen.` : 'There is no list of companies on the screen.');
        if (!c.words || /^(?:open|view|read)$/.test(c.words)) return openCompany(co);
        const own = controlsOf(co), [at, more] = jobAction(own.map(nameOf), c.words), only = at === undefined || more !== undefined ? undefined : own[at];
        return only ? press(only, false, `Company ${c.n}: `) : tell(`Company ${c.n} has no “${c.words}” here. Say “open company ${c.n}” first.`);
      }
      case 'name': {
        const chosen = current(), own = chosen ? controlsOf(chosen) : [];
        if (chosen && c.n === null && jobAction(own.map(nameOf), c.words).length) return act(chosen, c.words);
        // A list shows its choice and not its name, so it can be called by either.
        const shown = targets.map(({ el, name }) => (el instanceof HTMLSelectElement ? el.selectedOptions[0]?.label ?? name : name));
        const names = matchNames(targets.map((t) => t.name), c.words).length ? targets.map((t) => t.name) : shown;
        if (c.n === null && EMPLOYER_PAGE.test(c.words) && !matchNames(names, c.words).length) c = { ...c, words: AT_EMPLOYER.find((w) => matchNames(names, w).length) ?? c.words };
        // A name that ends in a number ("Level 2") comes before "the second Level".
        const whole = c.n === null ? [] : matchNames(names, `${c.words} ${c.n}`), hit = (whole.length ? whole : matchNames(names, c.words)).flatMap((i) => targets[i] ?? []);
        // “Read two” is Read of job 2, wherever in the list that is.
        const j = !whole.length && c.n !== null ? jobNumber(c.n) : undefined;
        if (j && jobAction(controlsOf(j).map(nameOf), c.words).length) return act(j, c.words);
        const one = !whole.length && c.n !== null ? hit[c.n - 1] : hit.length === 1 ? hit[0] : undefined;
        if (one) return press(one.el);
        if (!hit.length) return tell(`Nothing on the screen is called “${c.words}”.`);
        if (c.n !== null && !whole.length) return tell(`There ${hit.length === 1 ? 'is' : 'are'} only ${hit.length} called “${c.words}”.`);
        const first = hit[0]?.job;
        if (first && hit.every((t) => t.job)) return tell(`${hit.length} jobs have “${c.words}”: say “${c.words} job ${numbers.get(first.key)}”, with the number of the job.`);
        const ns = hit.map((t) => t.n).filter((n) => n !== undefined);
        return tell(`${hit.length} are called “${c.words}”: say ${ns.length ? `${ns.slice(0, 8).join(', ')}${ns.length > 8 ? '…' : ''}` : '“show actions” for their numbers'}, or “${c.words} two” for the second.`);
      }
      case 'scroll': {
        // Never further than what is seen above the box, or some of it would be passed by.
        const el = scroller(c.where), r = el.getBoundingClientRect(), page = Math.max(40, Math.min(el.clientHeight * 0.8, (Math.min(r.bottom, edge().top) - Math.max(0, r.top)) * 0.9));
        const up = c.to === 'top' || c.to === 'up';
        if (up ? el.scrollTop < 1 : el.scrollTop + el.clientHeight > el.scrollHeight - 1) return tell(`This is the ${up ? 'top' : 'bottom'} already.`);
        el.scrollTo({ top: c.to === 'top' ? 0 : c.to === 'bottom' ? el.scrollHeight : el.scrollTop + (c.to === 'down' ? page : -page) });
        return tell(`Scrolled ${c.to === 'top' || c.to === 'bottom' ? `to the ${c.to}` : c.to}.`);
      }
      case 'type': {
        field &&= same(field);
        if (!field) { const [only, more] = targets.filter((t) => isText(t.el)); if (!only || more) return tell('Choose a field first: say its number.'); field = only.el; fieldName = only.name; fieldHad = null; }
        return write(c.text);
      }
      case 'clear': return fill(() => '', 'Empty now. Say what goes there, “undo”, or “done”.');
      case 'replace': { const { text } = c; return fill(() => text, `Now it says “${text}”. Say more, “undo”, or “done”.`, text); }
      case 'undo': { const had = fieldHad; return had === null ? tell('There is nothing to take back in this field.') : fill(() => had, had ? `Back to “${had.length > 80 ? `…${had.slice(-80)}` : had}”.` : 'Empty again. Say what goes there, or “done”.'); }
      case 'done': field = null; return tell('Done. Say a number or a name.');
      case 'back': {
        if (current()) return unpick();
        if (all && (jobs.length || companies.length)) { onlyJobs(); return tell('Only the jobs and companies have numbers again.'); }
        const d = front(); if (d) { d.close(); return tell('Closed.'); } history.back(); return tell('Went back.'); }
      case 'close': {
        const d = front();
        if (d) { d.close(); return tell('Closed.'); }
        if (current()) return unpick();
        const [i] = matchNames(targets.map((t) => t.name), 'close'); // the page itself can have one, as on a phone
        const shut = i === undefined ? undefined : targets[i];
        return shut ? press(shut.el) : tell('Nothing is open.');
      }
      case 'numbers':
        showing = c.show ?? !showing;
        if (c.show) { picked = null; if (all) onlyJobs(); }
        return tell(showing ? 'Numbers shown.' : 'Numbers hidden. Names still work.');
      case 'actions': {
        if (!c.show) { picked = null; onlyJobs(); return tell(jobs.length || companies.length ? 'Only the jobs and companies have numbers again.' : 'There are no jobs or companies on the screen, so everything keeps its number.'); }
        showing = true;
        const j = current();
        if (j) return pick(j);
        all = true;
        return tell(`Everything you can press has a number${jobs.length ? ', and a job’s own buttons get theirs when you say its number. “Hide actions” leaves only the jobs and companies' : ''}.`);
      }
      case 'help': return choose('What you can say', HELP.map(([a, b]) => ({ text: `${a}: ${b}`, run: () => {} })));
      case 'stop': return toggle(false);
      default: {
        const q = question();
        if (!q) return tell('There is nothing to answer.');
        return press(c.kind === 'yes' ? q.yes : q.no, true);
      }
    }
  }
  /** Counts again from the first job, which keeps its numbers small. */
  const onlyJobs = () => { all = false; numbers = new Map(); };
  /** Whether a command has something to act on now. Changes nothing. */
  function works(c: Command): boolean {
    if ((asking || question()) && (c.kind === 'yes' || c.kind === 'no')) return true;
    if (options && c.kind === 'number') return !!options[c.n - 1];
    switch (c.kind) {
      case 'number': return byNumber.has(c.n);
      case 'job': { const j = jobNumber(c.n); return !!j && (!c.words || jobAction(controlsOf(j).map(nameOf), c.words).length > 0); }
      case 'company': return !!companyNumber(c.n);
      case 'name': {
        const names = targets.map((t) => t.name), chosen = current(), j = c.n === null ? undefined : jobNumber(c.n);
        return [chosen, j].some((x) => !!x && jobAction(controlsOf(x).map(nameOf), c.words).length > 0)
          || (c.n === null || !j) && matchNames(names, c.n === null ? c.words : `${c.words} ${c.n}`).length > 0
          || c.n === null && EMPLOYER_PAGE.test(c.words) && AT_EMPLOYER.some((w) => matchNames(names, w).length);
      }
      case 'yes': case 'no': case 'done': return false;
      default: return true;
    }
  }
  /** What the browser heard, its likeliest guess first. Into a field goes the likeliest, whatever else it could be. */
  function guessed(guesses: string[]) {
    const [first] = guesses;
    if (first === undefined) return;
    draw();
    const text = field ? first : bestGuess(guesses, works);
    // A yes that was only a later guess presses nothing.
    const q = question();
    if ((asking || q) && text !== first && parseCommand(text)?.kind === 'yes') { heard.textContent = `“${first}”`; return tell(`${asking ? `Press “${nameOf(asking.el)}”?` : q?.text} Say yes or no again.`); }
    hearing(text);
    if (on && text !== first) heard.textContent = `“${text}” · first heard as “${first}”`;
  }
  /** One thing that was said, from the box or the microphone. */
  function hearing(text: string) {
    byHand = -Infinity; // what gets the focus now got it by what was said
    const c = parseCommand(text, { exact: !!field });
    heard.textContent = `“${text}”`;
    // While a field is chosen, words go into it; only the few that leave it are commands.
    if (field && c && !['done', 'stop', 'close', 'type', 'clear', 'replace', 'undo'].includes(c.kind)) write(text);
    else if (c) { if (c.kind === 'close') field = null; draw(); run(c); }
    if (!on) return;
    // A field you are typing in by hand keeps the keys, whatever the microphone hears meanwhile.
    const a = activeEl();
    if (!(theirs && a && isText(a))) { theirs = false; input.focus({ preventScroll: true }); }
    soon();
    setTimeout(soon, 500); // once more when what opened has slid into place
  }

  // ---------- listening ----------
  const hints = () => hintsFor({ jobs: jobs.flatMap((j) => numbers.get(j.key) ?? []), companies: companies.flatMap((c) => companyNumbers.get(c.key) ?? []), writing: !!field, asking: !!asking || !!question(),
    names: [...companies.map((c) => c.name), ...jobs.map((j) => j.name), ...targets.filter((t) => !t.co).map((t) => t.name)] });
  const canHint = (e: Recognizer) => takesHints && 'phrases' in e && !!phraseApi();
  /** Hints count from the start of listening, so a page with other names on it starts it again: in a pause, and not all the time. */
  function tellSoon() {
    clearTimeout(retell);
    retell = setTimeout(() => {
      const e = ears;
      if (!e || !canHint(e) || JSON.stringify(hints()) === told) return;
      if (talking) return tellSoon();
      e.abort(); // its end begins it again
    }, Math.max(600, 3000 - (Date.now() - toldAt)));
  }
  function deaf(text?: string) { listening = talking = false; clearTimeout(retell); delete bar.dataset.ears; const e = ears; ears = null; e?.abort(); mic.textContent = 'Listen'; mic.setAttribute('aria-pressed', 'false'); if (text) tell(text); }
  async function hear() {
    if (listening) return deaf('Not listening any more.');
    const api = speechApi();
    let can = await canListen();
    if (can === 'downloadable' || can === 'downloading') {
      mic.disabled = true; tell('Your browser is getting its speech pack…');
      const ok = await api?.install?.(LOCAL()).catch(() => false);
      mic.disabled = false;
      can = ok ? await canListen() : 'unavailable';
    }
    if (!on) return;
    if (!api || can !== 'available') { mic.hidden = true; return tell('This browser cannot turn speech into text on your computer. Use a dictation app with the box.'); }
    listen(api);
  }
  function listen(api: SpeechApi) {
    const e = ears = new api();
    e.lang = lang(); e.continuous = true; e.interimResults = false; e.processLocally = true; e.maxAlternatives = 5;
    let began = 0;
    const begin = () => {
      began = toldAt = Date.now(); talking = false;
      const Phrase = phraseApi();
      if (Phrase && canHint(e)) { const list = hints(); told = JSON.stringify(list); try { e.phrases = list.map((x) => new Phrase(x.phrase, x.boost)); } catch { takesHints = false; } }
      try { e.start(); } catch { deaf('The microphone could not be started.'); }
    };
    e.onspeechstart = () => { talking = true; }; e.onspeechend = () => { talking = false; };
    e.onresult = (ev) => { for (let i = ev.resultIndex; i < ev.results.length; i++) { const r = ev.results[i]; if (r?.isFinal) guessed(Array.from(r, (x) => x.transcript.trim())); } };
    e.onerror = (ev) => {
      if (ears !== e) return;
      // It listens, but takes no hints: once more without them.
      if (ev.error === 'phrases-not-supported' && takesHints) { takesHints = false; return listen(api); }
      if (ev.error !== 'no-speech' && ev.error !== 'aborted') deaf(ev.error === 'not-allowed' ? 'The browser did not allow the microphone.' : 'Listening stopped. Press Listen to try again.');
    };
    // It ends by itself after a silence: go on, unless it keeps ending at once.
    e.onend = () => { if (ears !== e) return; quickEnds = Date.now() - began < 1000 ? quickEnds + 1 : 0; if (quickEnds > 3) deaf('Listening stopped. Press Listen to try again.'); else begin(); };
    listening = true; quickEnds = 0; bar.dataset.ears = '';
    mic.textContent = '● Listening'; mic.setAttribute('aria-pressed', 'true');
    tell('Listening on this computer. Say a number or a name.');
    begin();
  }

  function toggle(next = !on) {
    if (next === on) return;
    on = next;
    const add = on ? 'addEventListener' : 'removeEventListener';
    window[add]('scroll', soon, true); window[add]('resize', soon); window[add]('focus', refocus); window[add]('toggle', soon, true);
    document[add]('pointerdown', onHand, true); document[add]('keydown', onHand as EventListener, true); document[add]('focusin', onFocus as EventListener, true);
    if (on) {
      theirs = false; byHand = -Infinity; mic.hidden = !knows(speechApi());
      document.documentElement.toggleAttribute('data-hf', true); room.observe(bar);
      attach();
      for (const r of [document.body, ...(ctx.roots?.() ?? [])]) watcher.observe(r, { childList: true, subtree: true, attributes: true, attributeFilter: ['open', 'hidden'] });
      draw();
      tell(jobs.length ? 'Say a job’s number, or for example “open job 2”. “Show actions” numbers everything else. “Help” lists the rest.' : companies.length ? 'Say a company’s number, or for example “open company 2”. “Show actions” numbers everything else. “Help” lists the rest.' : 'Say a number or a name. “Help” lists the rest.');
      input.focus({ preventScroll: true });
    } else {
      watcher.disconnect(); deaf(); clearTimeout(timer); close();
      field = lastPressed = null; asking = picked = lit = null; all = false; showing = true; numbers = new Map(); companyNumbers = new Map(); heard.textContent = '';
      noRoom(); gutter(false); marks.replaceChildren(); input.value = ''; was = 0;
      layer.remove(); marks.remove(); over = null;
      room.disconnect(); document.documentElement.removeAttribute('data-hf'); document.documentElement.style.removeProperty('--hf-room');
    }
    ctx.onToggle?.(on);
  }
  return { toggle, hearing, on: () => on, listening: () => listening, listen: () => { if (on && !listening) void hear(); } };
}
