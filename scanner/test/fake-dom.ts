// A small page for the tests that run without a browser: elements with their text, attributes, focus and events, enough
// for what web/ builds with h() (dom.ts) and for keepfocus.ts. It lays nothing out and paints nothing: what depends on
// that is tested in a real browser (scanner/browser/). What it does not know it refuses, so a test never passes on a guess.

type Listener = (e: FakeEvent) => unknown;
export interface FakeEvent { type: string; target: FakeElement; currentTarget: unknown; defaultPrevented: boolean; preventDefault(): void; stopPropagation(): void; composedPath(): unknown[]; [more: string]: unknown }

/** Listeners, and an event's way down to where it happened and up again. */
class Target {
  private heard: { type: string; fn: Listener; capture: boolean }[] = [];
  addEventListener(type: string, fn: Listener, opts: boolean | { capture?: boolean } = false) { this.heard.push({ type, fn, capture: typeof opts === 'object' ? !!opts.capture : opts }); }
  removeEventListener(type: string, fn: Listener) { this.heard = this.heard.filter((l) => l.type !== type || l.fn !== fn); }
  hear(e: FakeEvent, capture: boolean) { for (const l of [...this.heard]) if (l.type === e.type && l.capture === capture) { e.currentTarget = this; l.fn.call(this, e); } }
}

export class FakeNode extends Target {
  parentNode: FakeElement | null = null;
  get parentElement(): FakeElement | null { return this.parentNode; }
  get isConnected(): boolean { return this.getRootNode() === (document as unknown as FakeDocument); }
  getRootNode(): FakeNode | FakeDocument {
    if (this.parentNode) return this.parentNode.getRootNode();
    const d = document as unknown as FakeDocument;
    return d.documentElement === (this as FakeNode) ? d : this;
  }
  get textContent(): string { return ''; }
  private beside(kids: (FakeNode | string)[], after: number) { const p = this.parentNode; if (p) p.insert(p.childNodes.indexOf(this) + after, kids); }
  before(...kids: (FakeNode | string)[]) { this.beside(kids, 0); }
  after(...kids: (FakeNode | string)[]) { this.beside(kids, 1); }
  remove() { const p = this.parentNode; if (p) p.childNodes = p.childNodes.filter((k) => k !== this); this.parentNode = null; }
  replaceWith(...kids: (FakeNode | string)[]) { this.before(...kids); this.remove(); }
  contains(x: unknown): boolean { for (let n = x as FakeNode | null; n; n = n.parentNode) if (n === this) return true; return false; }
}
export class FakeText extends FakeNode {
  private text: string;
  constructor(text: string) { super(); this.text = text; }
  override get textContent() { return this.text; }
}

/** `dataset` and the like: properties that are really attributes. */
const camel = (k: string) => `data-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;

export class FakeElement extends FakeNode {
  nodeType = 1;
  localName: string;
  childNodes: FakeNode[] = [];
  style: Record<string, unknown> = {};
  tabIndex = 0;
  selectionStart: number | null = null;
  selectionEnd: number | null = null;
  private attrs = new Map<string, string>();
  private typed: string | null = null;
  private ticked: boolean | null = null;
  dataset: Record<string, string | undefined>;
  constructor(tag: string) {
    super();
    this.localName = tag.toLowerCase();
    this.dataset = new Proxy({}, { get: (_, k) => this.attrs.get(camel(String(k))), set: (_, k, v) => { this.attrs.set(camel(String(k)), String(v)); return true; }, has: (_, k) => this.attrs.has(camel(String(k))) });
  }
  get tagName() { return this.localName.toUpperCase(); }

  // ---------- attributes ----------
  getAttribute(k: string) { return this.attrs.get(k) ?? null; }
  hasAttribute(k: string) { return this.attrs.has(k); }
  setAttribute(k: string, v: unknown) { this.attrs.set(k, String(v)); }
  removeAttribute(k: string) { this.attrs.delete(k); }
  toggleAttribute(k: string, on = !this.attrs.has(k)) { if (on) this.attrs.set(k, ''); else this.attrs.delete(k); return on; }
  get id() { return this.attrs.get('id') ?? ''; } set id(v: string) { this.attrs.set('id', v); }
  get className() { return this.attrs.get('class') ?? ''; } set className(v: string) { this.attrs.set('class', v); }
  get title() { return this.attrs.get('title') ?? ''; } set title(v: string) { this.attrs.set('title', v); }
  get type() { return this.attrs.get('type') ?? (this.localName === 'input' ? 'text' : ''); } set type(v: string) { this.attrs.set('type', v); }
  get hidden() { return this.attrs.has('hidden'); } set hidden(on: boolean) { this.toggleAttribute('hidden', on); }
  get disabled() { return this.attrs.has('disabled'); } set disabled(on: boolean) { this.toggleAttribute('disabled', on); }
  get open() { return this.attrs.has('open'); } set open(on: boolean) { this.toggleAttribute('open', on); }
  get checked() { return this.ticked ?? this.attrs.has('checked'); } set checked(on: boolean) { this.ticked = on; }
  /** A select has the value of its chosen option. */
  get value(): string {
    if (this.typed !== null || this.localName !== 'select') return this.typed ?? this.attrs.get('value') ?? '';
    const options = this.querySelectorAll('option');
    return (options.find((o) => o.hasAttribute('selected')) ?? options[0])?.value ?? '';
  }
  set value(v: string) { this.typed = String(v); }
  get classList() {
    const all = () => this.className.split(/\s+/).filter(Boolean), put = (l: string[]) => { this.className = l.join(' '); };
    return { [Symbol.iterator]: () => all()[Symbol.iterator](), contains: (c: string) => all().includes(c), add: (...c: string[]) => put([...new Set([...all(), ...c])]), remove: (...c: string[]) => put(all().filter((x) => !c.includes(x))),
      toggle: (c: string, on = !all().includes(c)) => { put(on ? [...new Set([...all(), c])] : all().filter((x) => x !== c)); return on; } };
  }

  // ---------- what is in it ----------
  get children() { return this.childNodes.filter((k) => k instanceof FakeElement); }
  get firstElementChild() { return this.children[0] ?? null; }
  override get textContent(): string { return this.childNodes.map((k) => k.textContent).join(''); }
  override set textContent(t: string) { this.replaceChildren(...(t ? [t] : [])); }
  insert(at: number, kids: (FakeNode | string)[]) {
    const nodes = kids.map((k) => (typeof k === 'string' ? new FakeText(k) : k)), next = this.childNodes.slice(at).find((n) => !nodes.includes(n));
    for (const n of nodes) { if (n.contains(this)) throw new Error('an element cannot be put in itself'); n.remove(); n.parentNode = this; }
    const i = next ? this.childNodes.indexOf(next) : this.childNodes.length;
    this.childNodes = [...this.childNodes.slice(0, i), ...nodes, ...this.childNodes.slice(i)];
  }
  append(...kids: (FakeNode | string)[]) { this.insert(this.childNodes.length, kids); }
  prepend(...kids: (FakeNode | string)[]) { this.insert(0, kids); }
  replaceChildren(...kids: (FakeNode | string)[]) { for (const k of [...this.childNodes]) k.remove(); this.append(...kids); }

  // ---------- finding ----------
  matches(selector: string) { return selector.split(',').some((s) => fits(this, s.trim())); }
  closest(selector: string): FakeElement | null { return this.matches(selector) ? this : this.parentNode?.closest(selector) ?? null; }
  querySelectorAll(selector: string): FakeElement[] { return this.children.flatMap((k) => [...(k.matches(selector) ? [k] : []), ...k.querySelectorAll(selector)]); }
  querySelector(selector: string) { return this.querySelectorAll(selector)[0] ?? null; }
  /** The one element like this; fails when there is none. */
  get(selector: string): FakeElement { const e = this.querySelector(selector); if (!e) throw new Error(`no ${selector} in “${this.textContent}”`); return e; }
  /** The button with this name: its label, or else its words. */
  button(name: string): FakeElement {
    const all = this.querySelectorAll('button'), e = all.find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name) ?? all.find((b) => b.textContent === name);
    if (!e) throw new Error(`no button “${name}” among ${all.map((b) => `“${b.textContent}”`).join(', ')}`);
    return e;
  }

  // ---------- what a person does ----------
  fire(type: string, more: Record<string, unknown> = {}, bubbles = true): FakeEvent {
    let stopped = false;
    const path: Target[] = [this];
    for (let up = this.parentNode; up; up = up.parentNode) path.push(up);
    if (this.isConnected) path.push(document as unknown as FakeDocument);
    const e: FakeEvent = { type, target: this, currentTarget: null, defaultPrevented: false, preventDefault() { e.defaultPrevented = true; }, stopPropagation() { stopped = true; }, composedPath: () => path, ...more };
    for (const t of [...path].reverse()) if (!stopped) t.hear(e, true);
    for (const t of bubbles ? path : [this]) if (!stopped) t.hear(e, false);
    return e;
  }
  /** A press; on the summary of a fold it opens or closes the fold, as in a browser. */
  click() {
    if (this.disabled || this.fire('click').defaultPrevented) return;
    const fold = this.localName === 'summary' && this.parentNode instanceof FakeElement ? this.parentNode : null;
    if (fold?.localName === 'details') { fold.open = !fold.open; fold.fire('toggle', {}, false); }
  }
  /** Types or picks a value, and says so as a browser does. */
  enter(v: string) { this.value = v; this.fire('input'); this.fire('change'); }
  tick(on: boolean) { this.checked = on; this.fire('change'); }
  focus() { if (this.disabled || !this.isConnected) return; (document as unknown as FakeDocument).focused = this; this.fire('focusin'); }
  blur() { const d = document as unknown as FakeDocument; if (d.focused === this) d.focused = null; }
  setSelectionRange(from: number, to: number) { this.selectionStart = from; this.selectionEnd = to; }
  scrollIntoView() {}
  show() { this.open = true; }
  showModal() { this.open = true; }
  close() { if (!this.open) return; this.open = false; this.fire('close', {}, false); }
}

/** One part of a selector, and the parts before it: `dialog[open] .x`. */
function fits(e: FakeElement, selector: string): boolean {
  const parts = selector.split(/\s+(?![^[]*\])/), last = parts.pop()!;
  if (!one(e, last)) return false;
  if (!parts.length) return true;
  for (let up = e.parentNode; up; up = up.parentNode) if (fits(up, parts.join(' '))) return true;
  return false;
}
const PIECE = /^(?:([a-z][\w-]*|\*)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:(\^?=)"?([^"\]]*)"?)?\])/;
function one(e: FakeElement, s: string): boolean {
  for (let rest = s; rest;) {
    const m = PIECE.exec(rest);
    if (!m) throw new Error(`fake-dom.ts does not know this selector: ${s}`);
    const [all, tag, id, cls, attr, op, v] = m;
    if (tag && tag !== '*' && e.localName !== tag) return false;
    if (id && e.id !== id) return false;
    if (cls && !e.classList.contains(cls)) return false;
    if (attr && !(op === '=' ? e.getAttribute(attr) === v : op ? e.getAttribute(attr)?.startsWith(v) : e.hasAttribute(attr))) return false;
    rest = rest.slice(all.length);
  }
  return true;
}

export class FakeDocument extends Target {
  documentElement = new FakeElement('html');
  body = new FakeElement('body');
  focused: FakeElement | null = null;
  visibilityState: 'visible' | 'hidden' = 'visible';
  constructor() { super(); this.documentElement.append(this.body); }
  /** What leaves the page takes the focus with it. */
  get activeElement() { return this.focused?.isConnected ? this.focused : this.body; }
  hasFocus() { return this.visibilityState === 'visible'; }
  createElement(tag: string) { return new FakeElement(tag); }
  createElementNS(_: string, tag: string) { return new FakeElement(tag); }
  createTextNode(text: string) { return new FakeText(text); }
  querySelector(s: string) { return this.documentElement.querySelector(s); }
  querySelectorAll(s: string) { return this.documentElement.querySelectorAll(s); }
  getElementById(id: string) { return this.querySelector(`#${id}`); }
}

/** An empty page in place of the last one. Call it before loading a module of web/ that builds something as it loads. */
export function page({ visible = true } = {}): FakeDocument {
  const d = new FakeDocument();
  if (!visible) d.visibilityState = 'hidden';
  globalThis.addEventListener ??= () => {};
  Object.assign(globalThis, { document: d, Node: FakeNode, Element: FakeElement, HTMLElement: FakeElement, CSS: { escape: (s: string) => s }, requestAnimationFrame: (fn: (t: number) => void) => setImmediate(() => fn(0)) });
  return d;
}
/** What web/ built, as the element of this page it really is. */
export function seen(el: unknown): FakeElement { if (!(el instanceof FakeElement)) throw new Error('not an element of this page'); return el; }

/** Answers the question the page is asking (web/ask.ts), and fails when it asks none. */
export function answer(yes: boolean) {
  const q = (document as unknown as FakeDocument).body.get('dialog.ask-dlg');
  if (yes) q.get('form').fire('submit'); else q.get('[data-answer="no"]').click();
}

/** localStorage and sessionStorage, empty. */
export function storage(): Storage {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, clear: () => m.clear(), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } };
}
