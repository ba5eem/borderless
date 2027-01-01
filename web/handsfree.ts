// Hands-free (#447): everything you can press gets a number, and you say the number or the name.
//
// Words come in two ways, and neither sends anything anywhere from here:
//   - any dictation app (Handy, the one in macOS or Windows) writes into the box at the bottom;
//   - the browser listens itself, only if it can turn speech into text on this computer. Most
//     browsers send speech to their maker; that is never used, and the page says so instead.
// docs/HANDS-FREE.md has the plan, what was weighed, and what it cannot do.

import { h } from './dom.ts';
import { matchNames, needsYes, parseCommand } from './voice.ts';
import type { Command } from './voice.ts';

interface Target { el: HTMLElement; name: string; n: number; x: number; y: number }
export interface HandsFreeContext {
  /** Shadow roots that hold the page on a phone. */
  roots?: () => ShadowRoot[];
  onToggle?: (on: boolean) => void;
}
export type HandsFree = ReturnType<typeof createHandsFree>;

// ---------- the browser's own listening, on this computer only ----------
interface SpeechEvent { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }
interface Recognizer {
  lang: string; continuous: boolean; interimResults: boolean; processLocally: boolean;
  onresult: ((e: SpeechEvent) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null;
  start(): void; abort(): void;
}
interface SpeechApi {
  new (): Recognizer;
  available?(o: { langs: string[]; processLocally: boolean }): Promise<'available' | 'downloadable' | 'downloading' | 'unavailable'>;
  install?(o: { langs: string[]; processLocally: boolean }): Promise<boolean>;
}
const speechApi = () => { const w = window as unknown as { SpeechRecognition?: SpeechApi; webkitSpeechRecognition?: SpeechApi }; return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null; };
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

const HELP: [say: string, does: string][] = [
  ['“twelve”, “open twelve”', 'presses what has that number'],
  ['“read”, “quick apply two”, “applications”', 'presses it by its name; “two” is the second one'],
  ['“down”, “up”, “top”, “panel down”', 'scrolls'],
  ['“type remote support”', 'writes into the field you chose; “done” leaves it'],
  ['“back”, “close”', 'goes back, closes what is open'],
  ['“numbers”', 'hides the numbers, or shows them again'],
  ['“stop”', 'turns hands-free off'],
];
/** Dictation arrives in one piece and is carried out after this pause; what you type by hand waits for Enter. */
const PIECE_MS = 350, LETTERS_MS = 1500;

export function createHandsFree(ctx: HandsFreeContext = {}) {
  let on = false, showing = true, targets: Target[] = [], field: HTMLElement | null = null, fieldName = '', lastPressed: HTMLElement | null = null;
  let asking: HTMLElement | null = null, options: { text: string; run: () => void }[] | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined, drawn = 0, ears: Recognizer | null = null, listening = false, quickEnds = 0;

  const say = h('span', { class: 'hf-say', role: 'status' });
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
  const bar = h('div', { class: 'hf-bar', role: 'region', 'aria-label': 'Hands-free' }, list,
    h('div', { class: 'hf-row' }, input, mic, h('button', { class: 'sg sm', type: 'button', onclick: () => run({ kind: 'help' }) }, 'What can I say?'), h('button', { class: 'sg sm', type: 'button', onclick: () => toggle(false) }, 'Turn off')), say);
  const marks = h('div', { class: 'hf-marks', 'aria-hidden': 'true' });
  const layer = h('div', { class: 'hf', popover: 'manual' }, marks, bar);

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
  const mine = (el: Node) => layer.contains(el);
  function find(): Target[] {
    const d = front(), scopes: (HTMLElement | ShadowRoot | Document)[] = d ? [d] : [document, ...(ctx.roots?.() ?? [])], out: Target[] = [], seen = new Set<Element>();
    for (const scope of scopes) for (const el of scope.querySelectorAll<HTMLElement>(PRESS)) {
      if (mine(el) || seen.has(el) || (el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') continue;
      const r = el.getClientRects()[0];
      if (!r || r.width < 4 || r.height < 4 || r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) continue;
      // What is covered, scrolled out of its box or folded away cannot be pressed by hand either.
      const x = Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), y = Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2));
      const at = (el.getRootNode() as Document | ShadowRoot).elementsFromPoint(x, y).find((e) => !mine(e));
      if (!at || !(el.contains(at) || at.contains(el) && at.closest(PRESS) === el || (el as HTMLInputElement).labels && [...(el as HTMLInputElement).labels!].some((l) => l.contains(at)))) continue;
      const name = nameOf(el);
      if (!name) continue;
      seen.add(el);
      out.push({ el, name, n: out.length + 1, x: Math.max(7, r.left), y: Math.max(7, r.top) });
    }
    return out;
  }
  function draw() {
    drawn = performance.now();
    if (!on) return;
    attach();
    targets = find();
    marks.replaceChildren(...(showing && !options ? targets.map((t) => h('b', { style: { left: `${Math.round(t.x)}px`, top: `${Math.round(t.y)}px` } }, String(t.n))) : []));
  }
  let due = 0;
  /** Draws again soon, and not more than five times a second. */
  const soon = () => { if (on && !due) due = window.setTimeout(() => { due = 0; draw(); }, Math.max(0, 200 - (performance.now() - drawn))); };
  /** The box goes where it can be used: into the dialog in front, which makes everything outside it dead. */
  function attach() {
    const home = front() ?? document.body;
    if (layer.parentNode === home && layer.matches(':popover-open')) return;
    const held = document.activeElement === input || !layer.isConnected || document.activeElement === document.body;
    home.append(layer);
    layer.showPopover();
    if (held) input.focus({ preventScroll: true });
  }
  const watcher = new MutationObserver((all) => {
    // A dialog that draws itself again drops the box. It goes back at once, or what is said meanwhile is lost.
    if (on && (!layer.isConnected || all.some((m) => m.attributeName === 'open' && m.target instanceof HTMLDialogElement))) attach();
    if (all.some((m) => !mine(m.target) && ![...m.addedNodes, ...m.removedNodes].every((n) => n === layer) || !layer.isConnected)) soon();
  });

  // ---------- doing it ----------
  function choose(title: string, rows: { text: string; run: () => void }[]) {
    options = rows;
    list.hidden = false;
    list.replaceChildren(h('p', null, title), h('ol', null, rows.map((r, i) => h('li', null, h('b', null, String(i + 1)), h('button', { class: 'lk', type: 'button', onclick: () => { close(); r.run(); } }, r.text)))));
    draw();
  }
  const close = () => { options = null; list.hidden = true; list.replaceChildren(); };
  function press(el: HTMLElement, sure = false) {
    const name = nameOf(el);
    if (!el.isConnected) { tell('That is no longer on the page. Look at the numbers again.'); soon(); return; }
    if (!sure && needsYes(name)) { asking = el; tell(`Press “${name}”? Say yes or no.`); return; }
    lastPressed = el;
    if (el instanceof HTMLSelectElement) {
      choose(`${name}: say a number`, [...el.options].filter((o) => !o.disabled).map((o) => ({ text: o.label, run: () => { el.value = o.value; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); tell(`${name}: ${o.label}`); } })));
      return;
    }
    if (isText(el) || el.isContentEditable) { field = el; fieldName = name; tell(`Writing in “${name}”: say what goes there, then “done”.`); return; }
    el.click();
    tell(el instanceof HTMLAnchorElement && el.target === '_blank' ? `Opened “${name}” in a new tab. If none came, allow pop-ups for this site.` : `Pressed “${name}”.`);
  }
  /** The field you chose, also after the page drew it again, as Quick apply does when it saves what you said (#470): by its id, else the only one with its name. */
  function same(el: HTMLElement): HTMLElement | null {
    if (el.isConnected) return el;
    const d = front(), scopes = d ? [d] : [document, ...(ctx.roots?.() ?? [])], all = scopes.flatMap((s) => [...s.querySelectorAll<HTMLElement>('input, textarea, [contenteditable=true]')]).filter((e) => !mine(e) && e.tagName === el.tagName);
    const hits = all.filter((e) => (el.id ? e.id === el.id : fieldName && nameOf(e) === fieldName));
    return hits.length === 1 ? hits[0] : null;
  }
  function write(text: string) {
    const el = field = same(field!);
    if (!el) { tell('That field is gone. Choose one again.'); return; }
    if (isText(el)) {
      if (el.readOnly || el.disabled) { tell('That field cannot be changed.'); return; }
      el.value = el instanceof HTMLTextAreaElement && el.value ? `${el.value.trimEnd()} ${text}` : text;
    } else el.textContent = `${el.textContent ?? ''} ${text}`.trim();
    el.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    tell(`Wrote “${text}”. Say more, or “done”.`);
  }
  /** What scrolls: what was named, else the dialog in front, else what holds the thing you pressed last. */
  function scroller(where: 'list' | 'panel' | null): Element {
    const roll = (e: Element | null): Element | null => { for (; e; e = e.parentElement ?? ((e.getRootNode() as ShadowRoot).host ?? null)) if (e.scrollHeight > e.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(e).overflowY)) return e; return null; };
    const d = front(), main = document.querySelector('section.main'), side = document.querySelector('aside');
    if (d) return roll(lastPressed && d.contains(lastPressed) ? lastPressed : null) ?? [d, ...d.querySelectorAll('*')].find((e) => roll(e) === e) ?? d;
    return (where ? roll(where === 'list' ? main : side) : roll(lastPressed?.isConnected ? lastPressed : null)) ?? roll(main) ?? document.scrollingElement!;
  }

  function run(c: Command) {
    if (asking) {
      const el = asking; asking = null;
      if (c.kind === 'yes') return press(el, true);
      if (c.kind === 'no') return tell('Not pressed.');
    }
    if (options && c.kind === 'number') { const o = options[c.n - 1]; if (!o) return tell(`There is no ${c.n} in the list.`); close(); return o.run(); }
    if (options && (c.kind === 'close' || c.kind === 'no' || c.kind === 'back')) { close(); return tell('Closed.'); }
    if (options) close();
    switch (c.kind) {
      case 'number': { const t = targets.find((x) => x.n === c.n); return t ? press(t.el) : tell(`There is no ${c.n} on the screen.`); }
      case 'name': {
        // A list shows its choice and not its name, so it can be called by either.
        const shown = targets.map(({ el, name }) => (el instanceof HTMLSelectElement ? el.selectedOptions[0]?.label ?? name : name));
        const names = matchNames(targets.map((t) => t.name), c.words).length ? targets.map((t) => t.name) : shown;
        // A name that ends in a number ("Level 2") comes before "the second Level".
        const whole = c.n === null ? [] : matchNames(names, `${c.words} ${c.n}`), hit = whole.length ? whole : matchNames(names, c.words);
        const one = !whole.length && c.n !== null ? hit[c.n - 1] : hit.length === 1 ? hit[0] : undefined;
        if (one !== undefined) return press(targets[one].el);
        if (!hit.length) return tell(`Nothing on the screen is called “${c.words}”.`);
        if (c.n !== null && !whole.length) return tell(`There ${hit.length === 1 ? 'is' : 'are'} only ${hit.length} called “${c.words}”.`);
        return tell(`${hit.length} are called “${c.words}”: say ${hit.slice(0, 8).map((i) => targets[i].n).join(', ')}${hit.length > 8 ? '…' : ''}, or “${c.words} two” for the second.`);
      }
      case 'scroll': {
        const el = scroller(c.where), page = el.clientHeight * 0.8;
        el.scrollTo({ top: c.to === 'top' ? 0 : c.to === 'bottom' ? el.scrollHeight : el.scrollTop + (c.to === 'down' ? page : -page) });
        return tell(`Scrolled ${c.to === 'top' || c.to === 'bottom' ? `to the ${c.to}` : c.to}.`);
      }
      case 'type': {
        field &&= same(field);
        if (!field) { const only = targets.filter((t) => isText(t.el)); if (only.length !== 1) return tell('Choose a field first: say its number.'); field = only[0].el; fieldName = only[0].name; }
        return write(c.text);
      }
      case 'done': field = null; return tell('Done. Say a number or a name.');
      case 'back': { const d = front(); if (d) { d.close(); return tell('Closed.'); } history.back(); return tell('Went back.'); }
      case 'close': {
        const d = front();
        if (d) { d.close(); return tell('Closed.'); }
        const [i] = matchNames(targets.map((t) => t.name), 'close'); // the page itself can have one, as on a phone
        return i === undefined ? tell('Nothing is open.') : press(targets[i].el);
      }
      case 'numbers': showing = !showing; return tell(showing ? 'Numbers shown.' : 'Numbers hidden. Names still work.');
      case 'help': return choose('What you can say', HELP.map(([a, b]) => ({ text: `${a}: ${b}`, run: () => {} })));
      case 'stop': return toggle(false);
      default: return tell('There is nothing to answer.');
    }
  }
  /** One thing that was said, from the box or the microphone. */
  function hearing(text: string) {
    const c = parseCommand(text);
    // While a field is chosen, words go into it; only the few that leave it are commands.
    if (field && c && !['done', 'stop', 'close', 'type'].includes(c.kind)) write(text);
    else if (c) { if (c.kind === 'close') field = null; draw(); run(c); }
    if (!on) return;
    input.focus({ preventScroll: true });
    soon();
    setTimeout(soon, 500); // once more when what opened has slid into place
  }

  // ---------- listening ----------
  function deaf(text?: string) { listening = false; const e = ears; ears = null; e?.abort(); mic.textContent = 'Listen'; mic.setAttribute('aria-pressed', 'false'); if (text) tell(text); }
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
    const e = ears = new api();
    e.lang = lang(); e.continuous = true; e.interimResults = false; e.processLocally = true;
    let began = 0;
    const begin = () => { began = Date.now(); try { e.start(); } catch { deaf('The microphone could not be started.'); } };
    e.onresult = (ev) => { for (let i = ev.resultIndex; i < ev.results.length; i++) if (ev.results[i].isFinal) hearing(ev.results[i][0].transcript); };
    e.onerror = (ev) => { if (ev.error !== 'no-speech' && ev.error !== 'aborted') deaf(ev.error === 'not-allowed' ? 'The browser did not allow the microphone.' : 'Listening stopped. Press Listen to try again.'); };
    // It ends by itself after a silence: go on, unless it keeps ending at once.
    e.onend = () => { if (ears !== e) return; quickEnds = Date.now() - began < 1000 ? quickEnds + 1 : 0; if (quickEnds > 3) deaf('Listening stopped. Press Listen to try again.'); else begin(); };
    listening = true; quickEnds = 0;
    mic.textContent = '● Listening'; mic.setAttribute('aria-pressed', 'true');
    tell('Listening on this computer. Say a number or a name.');
    begin();
  }

  function toggle(next = !on) {
    if (next === on) return;
    on = next;
    const add = on ? 'addEventListener' : 'removeEventListener';
    window[add]('scroll', soon, true); window[add]('resize', soon); window[add]('focus', refocus); window[add]('toggle', soon, true);
    if (on) {
      attach();
      for (const r of [document.body, ...(ctx.roots?.() ?? [])]) watcher.observe(r, { childList: true, subtree: true, attributes: true, attributeFilter: ['open', 'hidden', 'class', 'disabled', 'aria-expanded'] });
      tell('Say a number or a name. “Help” lists the rest.');
      draw();
      input.focus({ preventScroll: true });
      mic.hidden = !knows(speechApi());
    } else {
      watcher.disconnect(); deaf(); clearTimeout(timer); close();
      field = asking = lastPressed = null; input.value = ''; was = 0;
      layer.remove();
    }
    ctx.onToggle?.(on);
  }
  const refocus = () => { if (on) input.focus({ preventScroll: true }); };

  return { toggle, hearing, on: () => on };
}
