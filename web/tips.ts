// One styled tooltip for the whole page (issue #53). Any element with a `title`, or a part of a drawing with a <title>, gets it:
// when the pointer rests on it, on keyboard focus and on tap (touch screens have no hover), and it hides on leave, blur, Escape
// or scroll. While the pointer is in an element, its title and those around it are kept in data-tip, so that the browser's own
// tooltip never shows: not on top of ours, and not at all with hover tips off (#565).
//
// With hover tips off nothing shows by itself. What says something only here (ASK: the matrix's month squares and the parts of a
// DISC bar) is then shown on a click or a tap, or when the keyboard gets to it.

/** How long the pointer rests on something before its tip shows, so that crossing the page brings up nothing (#565). */
const REST = 500;
/** From one part of a row or a chart to the next, while a tip shows. */
const NEXT = 120;
const KEY = 'borderless.tips';
const ASK = 'td.mc, [data-tip-ask]';

/** Where nothing can be stored the choice holds until the page is left. */
let unsaved: boolean | null = null;
/** Hover tips can be turned off in Preferences once you know the app (#191). Asked each time: another tab may have changed it. */
export function tipsOn() { if (unsaved !== null) return unsaved; try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } }
export function setTips(on: boolean) { try { if (on) localStorage.removeItem(KEY); else localStorage.setItem(KEY, 'off'); unsaved = null; } catch { unsaved = on; } }

type Tipped = HTMLElement | SVGElement;
const isTipped = (x: unknown): x is Tipped => x instanceof HTMLElement || x instanceof SVGElement;
const drawnTitle = (el: Tipped) => (el instanceof SVGElement ? [...el.children].find((x) => x.localName === 'title') : undefined);

/**
 * Takes the titles off what the pointer is in, and puts them back once it has left. Around it too: without its own title the
 * browser shows the one of the row or the box it is in. when: whether to, asked each time the pointer moves on.
 */
export function liftTitles(root: Document | ShadowRoot, when = () => true) {
  /** What has lost its title, with the <title> of a part of a drawing. */
  const taken = new Map<Tipped, Element | undefined>();
  let under: Tipped[] = [], also: Tipped | null = null;
  // The page may give it a new one meanwhile.
  const given = new MutationObserver(() => sync());
  function sync() {
    const want = new Set(when() ? under : []);
    if (also) want.add(also);
    for (const [el, title] of taken) {
      if (want.has(el)) continue;
      if (title) el.prepend(title); else if (!el.hasAttribute('title')) el.setAttribute('title', el.dataset.tip ?? '');
      delete el.dataset.tip;
      taken.delete(el);
    }
    for (const el of want) {
      const own = el.getAttribute('title'), title = own === null ? drawnTitle(el) : undefined;
      if (own === null && !title) continue;
      el.dataset.tip = own ?? title?.textContent ?? '';
      el.removeAttribute('title'); title?.remove();
      taken.set(el, title);
    }
    given.disconnect();
    for (const el of taken.keys()) given.observe(el, { attributes: true, attributeFilter: ['title'] });
  }
  const opts = { capture: true, passive: true };
  root.addEventListener('pointerover', (e) => { if ((e as PointerEvent).pointerType === 'touch') return; under = e.composedPath().filter(isTipped); sync(); }, opts);
  root.addEventListener('pointerout', (e) => { if (!(e as PointerEvent).relatedTarget) { under = []; sync(); } }, opts);
  return {
    /** This one's title too, wherever the pointer is. */
    hold(el: Tipped | null) { also = el; sync(); },
  };
}

export function installTips(root = document) {
  const tip = document.createElement('div');
  tip.className = 'tip';
  tip.setAttribute('role', 'tooltip');
  tip.id = 'tip';
  tip.hidden = true;
  // A popover sits in the browser's top layer, like an open dialog. Without it the tooltip of
  // anything inside a dialog is drawn under that dialog, whatever its z-index (#280).
  const layered = typeof tip.showPopover === 'function';
  if (layered) tip.popover = 'manual';
  document.body.append(tip);
  const titles = liftTitles(root);
  let owner: Tipped | null = null, timer: ReturnType<typeof setTimeout> | undefined, touchAt = 0;

  // The page re-renders often; drop a tip whose element went away. Looked for only while a tip has an element (#556).
  const gone = new MutationObserver(() => {
    if (!owner || owner.isConnected) return;
    const now = tipsOn() ? null : again(owner); // what you clicked may be drawn anew: a click on a square opens its company
    if (now) show(now); else hide();
  });

  const textOf = (el: Tipped) => el.getAttribute('title') || el.dataset.tip || drawnTitle(el)?.textContent || '';
  const target = (node: EventTarget | null): Tipped | null => {
    for (let el = node instanceof Element ? node : node instanceof Node ? node.parentElement : null; el && el !== document.body; el = el.parentElement) {
      if (isTipped(el) && (el.hasAttribute('title') || el.dataset.tip || drawnTitle(el))) return el;
    }
    return null;
  };
  /** The same square in the row as it is drawn now. */
  function again(el: Tipped): Tipped | null {
    if (el.isConnected) return el;
    const row = el.closest<HTMLElement>('[data-co]');
    if (!row) return null;
    const now = root.querySelector(`${row.localName}[data-co="${CSS.escape(row.dataset.co ?? '')}"]`);
    return now?.querySelectorAll<HTMLElement>(ASK)[[...row.querySelectorAll(ASK)].indexOf(el)] ?? null;
  }

  /** Puts the tooltip above everything open now: the last one shown is on top. */
  function raise() {
    tip.hidden = false;
    if (!layered) return;
    if (tip.matches(':popover-open')) tip.hidePopover();
    tip.showPopover();
  }
  function lower() {
    if (layered && tip.matches(':popover-open')) tip.hidePopover();
    tip.hidden = true;
  }

  function place() {
    if (!owner?.isConnected) { hide(); return; }
    const r = owner.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    const gap = 8, vw = document.documentElement.clientWidth;
    let top = r.top - t.height - gap;
    let below = false;
    if (top < 4) { top = r.bottom + gap; below = true; }
    const left = Math.max(6, Math.min(vw - t.width - 6, r.left + r.width / 2 - t.width / 2));
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
    tip.classList.toggle('below', below);
  }

  function show(el: Tipped) {
    clearTimeout(timer);
    const text = textOf(el);
    if (!text) return;
    if (owner !== el) release();
    if (!owner) gone.observe(document.body, { childList: true, subtree: true });
    owner = el;
    titles.hold(el);
    tip.textContent = text;
    raise();
    el.setAttribute('aria-describedby', 'tip');
    place();
  }

  function release() {
    if (owner?.getAttribute('aria-describedby') === 'tip') owner.removeAttribute('aria-describedby');
    owner = null;
    titles.hold(null);
    gone.disconnect();
  }

  function hide() {
    clearTimeout(timer);
    lower();
    if (owner) release();
  }

  const soon = (el: Tipped | null) => {
    clearTimeout(timer);
    if (el && el === owner) return;
    const next = !!el && !!owner && el.parentElement === owner.parentElement;
    if (!next || !tipsOn()) hide();
    // Asked again when it is time: the choice may have been made meanwhile.
    if (el && tipsOn()) timer = setTimeout(() => { if (tipsOn() && el.isConnected) show(el); else hide(); }, next ? NEXT : REST);
  };

  root.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch' || Date.now() - touchAt < 600) return;
    // Asked of the place, not of the event: after a redraw Chrome first says that the pointer is over what was drawn anew.
    soon(target(document.elementFromPoint(e.clientX, e.clientY) ?? e.target));
  });
  root.addEventListener('pointerout', (e) => {
    if (e.pointerType !== 'touch' && !e.relatedTarget) soon(null);
  });
  root.addEventListener('focusin', (e) => {
    const el = target(e.target);
    if (el && e.target === el && el.matches(':focus-visible') && (tipsOn() || el.matches(ASK))) show(el);
  });
  root.addEventListener('focusout', () => hide());
  // Touch: a tap shows the tip of what was tapped (and still does what the tap does);
  // tapping elsewhere hides it.
  root.addEventListener('touchstart', () => { touchAt = Date.now(); }, { passive: true });
  root.addEventListener('click', (e) => {
    const el = target(e.target);
    if (!tipsOn()) {
      // After what the click does, which may draw the list anew. Not with `timer`: the redraw moves the pointer, as far as the browser says.
      const asked = el?.matches(ASK) ? el : null;
      hide();
      if (asked) setTimeout(() => { const now = again(asked); if (now) show(now); });
      return;
    }
    if (Date.now() - touchAt > 800) return;
    if (el && el !== owner) show(el); else hide();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  // Only what moves it: a click also takes the panel beside the list to its top.
  window.addEventListener('scroll', (e) => { if (!owner || (e.target instanceof Node && e.target.contains(owner))) hide(); }, { capture: true, passive: true });
  window.addEventListener('resize', () => hide());
}
