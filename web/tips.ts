// One styled tooltip for the whole page (issue #53). Any element with a `title` gets it:
// it shows quickly on hover, on keyboard focus and on tap (touch screens have no hover),
// and hides on leave, blur, Escape or scroll. The native title is moved to data-tip while
// the tooltip is up so the browser's own slow tooltip does not show on top of it.

const DELAY = 120;
const KEY = 'borderless.tips';
const ALWAYS = 'td.mc, [data-tip-always]';

/** Hover tips can be turned off in Preferences once you know the app (#191). */
export function tipsOn() { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } }
export function setTips(on: boolean) { try { if (on) localStorage.removeItem(KEY); else localStorage.setItem(KEY, 'off'); } catch { /* private mode */ } }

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
  let owner: HTMLElement | null = null, timer: ReturnType<typeof setTimeout> | undefined | null = null, touchAt = 0;

  // The page re-renders often; drop a tip whose element went away. Looked for only while a tip has an element (#556).
  const gone = new MutationObserver(() => { if (owner && !owner.isConnected) hide(); });

  const textOf = (el: HTMLElement) => el.getAttribute('title') || el.dataset.tip || '';
  const target = (node: EventTarget | null): HTMLElement | null => {
    for (let el: HTMLElement | null | undefined = node instanceof Element ? node as HTMLElement : (node as Node | null)?.parentElement; el && el !== document.body; el = el.parentElement) {
      if (el.hasAttribute('title') || el.dataset.tip) return el;
    }
    return null;
  };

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

  function show(el: HTMLElement) {
    const text = textOf(el);
    if (!text) return;
    if (owner && owner !== el) restore();
    if (!owner) gone.observe(document.body, { childList: true, subtree: true });
    owner = el;
    const own = el.getAttribute('title');
    if (own !== null) {
      el.dataset.tip = own;
      el.removeAttribute('title');
    }
    // Off: the title is still lifted off the element (so the browser's own tooltip stays away), but nothing shows.
    // The matrix's month squares say nothing without theirs, so those always show (#263).
    if (!tipsOn() && !el.matches(ALWAYS)) { lower(); return; }
    tip.textContent = text;
    raise();
    el.setAttribute('aria-describedby', 'tip');
    place();
  }

  function restore() {
    if (!owner) return;
    // Put the title back unless the page replaced it meanwhile.
    if (owner.dataset.tip && !owner.hasAttribute('title')) owner.setAttribute('title', owner.dataset.tip);
    delete owner.dataset.tip;
    if (owner.getAttribute('aria-describedby') === 'tip') owner.removeAttribute('aria-describedby');
    owner = null;
    gone.disconnect();
  }

  function hide() {
    clearTimeout(timer ?? undefined);
    lower();
    restore();
  }

  const soon = (el: HTMLElement | null) => {
    clearTimeout(timer ?? undefined);
    if (!el) { hide(); return; }
    if (el === owner) return;
    timer = setTimeout(() => show(el), DELAY);
  };

  root.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch' || Date.now() - touchAt < 600) return;
    soon(target(e.target));
  });
  root.addEventListener('pointerout', (e) => {
    if (e.pointerType === 'touch') return;
    const to = target(e.relatedTarget);
    if (to !== owner) soon(to);
  });
  root.addEventListener('focusin', (e) => {
    const el = target(e.target);
    if (el && e.target === el && (e.target as Element).matches(':focus-visible')) { clearTimeout(timer ?? undefined); show(el); }
  });
  root.addEventListener('focusout', () => hide());
  // Touch: a tap shows the tip of what was tapped (and still does what the tap does);
  // tapping elsewhere hides it.
  root.addEventListener('touchstart', () => { touchAt = Date.now(); }, { passive: true });
  root.addEventListener('click', (e) => {
    if (Date.now() - touchAt > 800) return;
    const el = target(e.target);
    if (el && el !== owner) { clearTimeout(timer ?? undefined); show(el); } else hide();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  window.addEventListener('scroll', () => hide(), { capture: true, passive: true });
  window.addEventListener('resize', () => hide());
}
