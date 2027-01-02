// Keeps the keyboard where it was while the page is drawn again (#473, #474). Most actions build the
// header, the list or the panel anew, and the control you just used goes with the old one: without this
// the focus falls back to the page, and the next Tab starts from its top. The control is found again by
// what it is (its id, its data-act, or its name) and by the row or section it is in, so a button whose
// words change when it is pressed ("☆ Save" to "★ Saved") needs a data-act.

/** Where drawing happens: an element, or the phone's shadow root. */
type Root = Element | ShadowRoot;
/** A control that had the focus, followed through redraws until it is given back. */
interface Held { el: HTMLElement | null; opener?: boolean }

const SCOPES = '[data-job], [data-co], [data-sec], [data-scope]';
const CONTROLS = 'a[href], button, input, select, textarea, summary, [tabindex]';
const TEXT = /^(?:text|search|url|tel|password|)$/;

/** What has the focus, inside the phone's shadow root too. */
export function activeEl(doc: Document = document): HTMLElement | null {
  let a = doc.activeElement;
  while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
  return a && a !== doc.body && a !== doc.documentElement ? a as HTMLElement : null;
}

/** Counts and arrows change from one drawing to the next, so they are not part of a name. */
const plain = (s: string | null | undefined) => (s ?? '').replace(/[^\p{L}+]+/gu, ' ').trim();
function nameOf(el: HTMLElement): string {
  if (el.id) return `#${el.id}`;
  const k = el.dataset.act ?? el.dataset.area ?? el.dataset.view;
  if (k) return `@${k}`;
  return plain(el.getAttribute('aria-label') ?? (el as Partial<HTMLInputElement>).labels?.[0]?.textContent ?? el.textContent);
}
/** The rows and sections around it, innermost first. */
function scopeOf(el: Element, root: Root): string {
  const out: string[] = [];
  for (let s = el.closest<HTMLElement>(SCOPES); s && s !== root && root.contains(s); s = s.parentElement?.closest<HTMLElement>(SCOPES) ?? null) {
    out.push(s.dataset.job ?? s.dataset.co ?? s.dataset.sec ?? s.dataset.scope ?? '');
  }
  return out.join('<');
}
const usable = (el: HTMLElement) => !(el as Partial<HTMLButtonElement>).disabled && !el.closest('[inert]') && ((el as Partial<HTMLElement>).checkVisibility?.({ visibilityProperty: true }) ?? true);
const controls = (root: Root) => [...root.querySelectorAll<HTMLElement>(CONTROLS)];

interface Place { root: Root; el: HTMLElement; tag: string; name: string; scope: string; nth: number; at: number; text: [number | null, number | null] | null }
function placeOf(el: HTMLElement, root: Root): Place {
  const tag = el.localName, name = nameOf(el), scope = scopeOf(el, root), all = controls(root);
  const same = el.id ? [el] : all.filter((x) => x.localName === tag && nameOf(x) === name && scopeOf(x, root) === scope);
  const field = el as HTMLInputElement;
  return { root, el, tag, name, scope, nth: same.indexOf(el), at: all.indexOf(el),
    text: tag === 'textarea' || (tag === 'input' && TEXT.test(field.type)) ? [field.selectionStart, field.selectionEnd] : null };
}
/** The control that stands where `p` was: itself, its new copy, or what came in its place. `ok`: which will do. */
function find(p: Place, roots: Root[], ok: (el: HTMLElement) => boolean = usable): HTMLElement | null {
  if (p.el.isConnected && ok(p.el)) return p.el;
  const all = controls(p.root);
  const byScope = all.filter((x) => x.localName === p.tag && nameOf(x) === p.name && scopeOf(x, p.root) === p.scope && ok(x));
  if (byScope.length) return byScope[Math.min(Math.max(p.nth, 0), byScope.length - 1)] ?? null;
  // It is gone (the last "Show more", a role you hid): the next control, or the one before it.
  return all.slice(Math.max(p.at, 0)).find(ok) ?? all.slice(0, Math.max(p.at, 0)).findLast(ok)
    ?? roots.filter((r) => r !== p.root).flatMap(controls).find(ok) ?? null;
}
function focusAt(el: HTMLElement, text: Place['text']) {
  el.focus({ preventScroll: true });
  if (text && text[0] !== null) try { (el as HTMLInputElement).setSelectionRange(text[0], text[1]); } catch { /* not a text field any more */ }
}

/** The controls to go back to when a dialog closes: followed through what is drawn behind it. */
const held = new Set<Held>();

/**
 * Runs draw() and puts the focus back on the control that had it, when it was in one of `roots`
 * and nothing else took it. A text field keeps its caret.
 */
export function keepFocus<T>(roots: (Root | null | undefined)[], draw: () => T): T {
  const live = roots.filter((r): r is Root => !!r), rootOf = (el: HTMLElement | null) => (el ? live.find((r) => r.contains(el)) : undefined);
  const was = activeEl(), r0 = rootOf(was), place = was && r0 ? placeOf(was, r0) : null;
  // What opened a dialog matters only while one is open.
  const waiting = [...held].flatMap((x) => { if (x.el === was || (x.opener && !document.querySelector('dialog[open]'))) return []; const { el } = x, r = rootOf(el); return el && r ? [{ x, p: placeOf(el, r) }] : []; });
  const out = draw();
  // Behind a dialog or a sheet: whether it can take the focus is asked when it gets it back.
  for (const { x, p } of waiting) if (!x.el?.isConnected) x.el = find(p, live, () => true);
  if (place && !activeEl()) {
    const el = find(place, live);
    if (el) focusAt(el, place.text);
    for (const x of held) if (x.el === was) x.el = el;
  }
  return out;
}

/** Remembers what has the focus now. Call what it returns to give it back, if it is still to be had. */
export function holdFocus(): () => void {
  const x: Held = { el: activeEl() };
  held.add(x);
  return () => { held.delete(x); if (x.el?.isConnected && usable(x.el)) x.el.focus({ preventScroll: true }); };
}

/**
 * replaceChildren for a panel drawn again while someone writes in it: a child that is among the new
 * ones and holds the focus is never taken out, so a text being typed, its caret and its undo stay.
 */
export function putChildren(parent: Element, kids: (Node | string)[]) {
  const a = activeEl(), stays = kids.find((k): k is Node => k instanceof Node && k.parentNode === parent && k.contains(a));
  if (!a || !stays) { parent.replaceChildren(...kids); return; }
  for (const old of [...parent.childNodes]) if (old !== stays) old.remove();
  const i = kids.indexOf(stays);
  (stays as ChildNode).before(...kids.slice(0, i));
  (stays as ChildNode).after(...kids.slice(i + 1));
}

/**
 * A dialog gives the focus back to what opened it. The browser does that by itself, but not when that was drawn again
 * meanwhile. Once for the page.
 */
export function returnFromDialogs() {
  const x: Held = { el: null, opener: true };
  held.add(x);
  document.addEventListener('focusin', (e) => { const el = e.composedPath()[0]; if (el instanceof HTMLElement && !el.closest('dialog')) x.el = el; });
  document.addEventListener('close', () => { if (!activeEl() && !document.querySelector('dialog[open]') && x.el?.isConnected && usable(x.el)) x.el.focus({ preventScroll: true }); }, true);
}
