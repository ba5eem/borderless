// Your own layout (issues #61, #78): show or hide sections, reorder them (drag and drop, or the
// ↑ ↓ buttons), size the charts and the side panel, make the matrix compact, and save the
// arrangement as named views. "Edit layout" does all of that on the page itself: drag a
// section by its bar, close it with ×, add it back from "+ Add", drag the bottom edge of the
// charts to resize them, then save the view. Kept in this browser's IndexedDB.

import { h } from './dom.ts';
import { createKeeper, merge3 } from './keeper.ts';

declare module './store.ts' {
  interface KvSchema {
    layout: LayoutPrefs;
    layoutViews: Record<string, LayoutPrefs>;
  }
}

export type Group = 'top' | 'aside';
/** An arrangement of the page: what is shown, in which order, and the sizes in px. */
export interface LayoutPrefs { order: Record<Group, string[]>; hidden: Record<string, boolean>; chartH: number; asideW: number; compact: boolean }
export interface LayoutOptions {
  onChange: () => void;
  /** Called when the charts should be seen: unfolds them. */
  onShowTop?: () => void;
}
export type Layout = ReturnType<typeof createLayout>;
type Drag = DragEvent & { dataTransfer: DataTransfer; currentTarget: HTMLElement };

export const GROUPS: Record<Group, { label: string; items: Record<string, string> }> = {
  top: { label: 'Top charts', items: { demand: 'Roles posted per month', watch: 'Watchlist', days: 'Daily changes' } },
  aside: { label: 'Company panel', items: { roles: 'Open roles', effort: 'Is it worth applying?', project: 'A project to show them', profile: 'Profile', activity: 'Hiring activity', news: 'News and releases', signals: 'Signals', prepare: 'When they hire, and what to prepare', evidence: 'Evidence', note: 'Private note' } },
};
const DEFAULT = (): LayoutPrefs => ({
  order: { top: Object.keys(GROUPS.top.items), aside: Object.keys(GROUPS.aside.items) },
  hidden: {},
  chartH: 104,
  asideW: 400,
  compact: false,
});
/** The order the panel came in before the roles went first (#439). Any change to a layout, a wider panel too, saved it with the rest: nobody chose it. */
const OLD_ASIDE = 'profile,activity,roles,news,signals,prepare,evidence';
const clamp = (v: unknown, lo: number, hi: number, d: number) => (Number.isFinite(+(v as number)) ? Math.max(lo, Math.min(hi, Math.round(+(v as number)))) : d);

// The company panel may be as wide as the window but for a strip of the list (#423). The width you chose is kept
// as it is; a window too small for it only shows less of it (--aside-w in app.css).
export const PANEL_MIN = 280, LIST_MIN = 326; // a phone's width, and the handle
const PANEL_KEPT = 6000;
/** The widest the company panel can be in a window this wide. */
export const panelMax = (windowW: number) => Math.max(PANEL_MIN, Math.floor(windowW) - LIST_MIN);

/** Follows the pointer until it is released, cancelled or loses capture (issue #100). */
function drag(el: HTMLElement, e: PointerEvent, onMove: (e: PointerEvent) => void) {
  el.setPointerCapture(e.pointerId);
  const end = () => {
    el.removeEventListener('pointermove', onMove);
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) el.removeEventListener(t, end);
  };
  el.addEventListener('pointermove', onMove);
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(t, end);
}

/** A saved layout with anything unknown or missing put right. */
export function cleanLayout(x: { [K in keyof LayoutPrefs]?: any } | null | undefined): LayoutPrefs {
  const d = DEFAULT();
  if (!x || typeof x !== 'object') return d;
  const order = {} as LayoutPrefs['order'];
  for (const g of Object.keys(GROUPS) as Group[]) {
    const known = Object.keys(GROUPS[g].items);
    const saved: string[] = Array.isArray(x.order?.[g]) ? x.order[g].filter((id: string) => known.includes(id)) : [];
    order[g] = [...new Set([...(g === 'aside' && saved.join() === OLD_ASIDE ? [] : saved), ...known])];
  }
  const hidden: LayoutPrefs['hidden'] = {};
  for (const [k, v] of Object.entries(x.hidden ?? {})) if (v && Object.values(GROUPS).some((g) => k in g.items)) hidden[k] = true;
  // The note was part of Evidence: who put that away had put the note away too.
  if (hidden.evidence && Array.isArray(x.order?.aside) && !x.order.aside.includes('note')) hidden.note = true;
  return { order, hidden, chartH: clamp(x.chartH, 40, 220, d.chartH), asideW: clamp(x.asideW, PANEL_MIN, PANEL_KEPT, d.asideW), compact: !!x.compact };
}

export function createLayout({ onChange, onShowTop = () => {} }: LayoutOptions) {
  let L = DEFAULT(), views: Record<string, LayoutPrefs> = {}, saveTimer: ReturnType<typeof setTimeout> | undefined;
  const cleanViews = (x: unknown): typeof views => (x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, cleanLayout(v)])) : {});
  const redraw = () => { onChange(); if (dialog.open) renderDialog(); renderEditBar(); };
  // Not written before the saved one is read, and what another tab changed stays (#535). An order is one thing: two cannot be mixed.
  const keeper = createKeeper('layout', { take: (saved) => { L = cleanLayout(merge3(DEFAULT(), L, saved, 2)); }, value: () => L, sync: { depth: 2, adopt: (now) => { L = cleanLayout(now); apply(); redraw(); } } });
  const viewKeeper = createKeeper('layoutViews', { take: (saved) => { views = { ...cleanViews(saved), ...views }; }, value: () => views, sync: { depth: 1, adopt: (now) => { views = cleanViews(now); redraw(); } } });
  const persist = () => { clearTimeout(saveTimer); saveTimer = setTimeout(keeper.save, 250); };
  /** The panel's width as this window shows it. Dragging starts from it, so the handle moves at once. */
  const shownW = () => Math.min(L.asideW, panelMax(innerWidth));
  const setW = (w: number) => change({ asideW: Math.min(w, panelMax(innerWidth)) }, { quiet: true });
  function apply() {
    const root = document.documentElement.style;
    root.setProperty('--chart-h', `${L.chartH}px`);
    root.setProperty('--days-h', `${Math.round(L.chartH * 112 / 104)}px`);
    root.setProperty('--aside-w', `${L.asideW}px`);
    // How far each handle is dragged, for screen readers.
    splitter.setAttribute('aria-valuenow', String(shownW()));
    splitter.setAttribute('aria-valuemax', String(panelMax(innerWidth)));
    for (const el of document.querySelectorAll('.resize-h')) el.setAttribute('aria-valuenow', String(L.chartH));
    document.body.classList.toggle('compact', L.compact);
  }
  const topShown = () => L.order.top.filter((id) => !L.hidden[id]);
  /** opts.show: the change should be seen, so folded charts unfold (Reset, Use a view: #204). */
  function change(patch: Partial<LayoutPrefs>, { quiet = false, redraw = true, show = false } = {}) {
    const before = new Set(topShown());
    L = cleanLayout({ ...L, ...patch });
    // A chart you just turned on, or a reset, unfolds the charts so you see what changed (#204).
    if (topShown().length && (show || topShown().some((id) => !before.has(id)))) onShowTop();
    apply();
    persist();
    if (!quiet) onChange();
    if (dialog.open && redraw) renderDialog();
  }

  async function load() {
    await Promise.all([keeper.load(), viewKeeper.load()]);
    apply();
  }

  /** The visible sections of a group, in your order: [id, element] pairs. */
  function arrange<T>(group: Group, els: Record<string, T | null>): [id: string, el: T][] {
    return L.order[group].flatMap((id): [string, T][] => { const el = els[id]; return el && !L.hidden[id] ? [[id, el]] : []; });
  }
  const visible = (id: string) => !L.hidden[id];

  // ---------- side panel width ----------
  const splitter: HTMLElement = h('div', {
    class: 'split', role: 'separator', tabindex: '0', 'aria-orientation': 'vertical', 'aria-label': 'Resize the company panel',
    'aria-valuemin': String(PANEL_MIN), 'aria-valuemax': String(panelMax(innerWidth)), 'aria-valuenow': String(L.asideW),
    title: 'Drag to resize the company panel (or use ← →)',
    onkeydown: (e: KeyboardEvent) => {
      const d = e.key === 'ArrowLeft' ? 24 : e.key === 'ArrowRight' ? -24 : 0;
      if (d) { e.preventDefault(); setW(shownW() + d); }
    },
    onpointerdown: (e: PointerEvent) => {
      e.preventDefault();
      const x0 = e.clientX, w0 = shownW();
      drag(splitter, e, (ev) => setW(w0 + (x0 - ev.clientX)));
    },
  });
  // Dragging a window's edge sends many of these: once a frame is enough (#556).
  let due = 0;
  addEventListener('resize', () => { due ||= requestAnimationFrame(() => { due = 0; apply(); }); }, { passive: true });

  // ---------- dialog ----------
  const dialog = h('dialog', { class: 'dlg layout-dlg', 'aria-label': 'Layout' });
  let dragId: string | null = null, viewName = '';
  // On the page only the shown sections are there to swap with, so hidden ones are skipped
  // (issue #100); the dialog lists every section and swaps with the next one.
  function move(group: Group, id: string, by: number, { skipHidden = false } = {}) {
    const o = [...L.order[group]], i = o.indexOf(id);
    let j = i + by;
    while (skipHidden && L.hidden[o[j] ?? '']) j += by;
    const other = o[j];
    if (i < 0 || other === undefined) return;
    [o[i], o[j]] = [other, id];
    change({ order: { ...L.order, [group]: o } });
    requestAnimationFrame(() => dialog.querySelector<HTMLElement>(`[data-id="${id}"] .${by < 0 ? 'up' : 'dn'}`)?.focus());
  }
  function dropOn(group: Group, id: string) {
    if (!dragId || dragId === id || !L.order[group].includes(dragId)) return;
    const o = L.order[group].filter((x) => x !== dragId);
    o.splice(o.indexOf(id), 0, dragId);
    change({ order: { ...L.order, [group]: o } });
  }
  function renderDialog() {
    const groups = (Object.entries(GROUPS) as [Group, typeof GROUPS[Group]][]).map(([g, def]) => h('fieldset', null, h('legend', null, def.label),
      h('ol', { class: 'lo' }, L.order[g].map((id, i) => h('li', {
        'data-id': id, draggable: 'true', class: L.hidden[id] ? 'off' : '',
        ondragstart: (e: Drag) => { dragId = id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', id); },
        ondragover: (e: Drag) => { if (dragId && L.order[g].includes(dragId)) { e.preventDefault(); e.currentTarget.classList.add('over'); } },
        ondragleave: (e: Drag) => e.currentTarget.classList.remove('over'),
        ondrop: (e: Drag) => { e.preventDefault(); dropOn(g, id); dragId = null; },
        ondragend: () => { dragId = null; },
      },
      h('span', { class: 'grip', 'aria-hidden': 'true', title: 'Drag to reorder' }, '⋮⋮'),
      h('label', null, h('input', { type: 'checkbox', checked: !L.hidden[id], onchange: (e: Event & { target: HTMLInputElement }) => change({ hidden: { ...L.hidden, [id]: !e.target.checked } }) }), ' ', def.items[id]),
      h('button', { class: 'jb up', type: 'button', disabled: i === 0, 'aria-label': `Move ${def.items[id]} up`, title: 'Move up', onclick: () => move(g, id, -1) }, '↑'),
      h('button', { class: 'jb dn', type: 'button', disabled: i === L.order[g].length - 1, 'aria-label': `Move ${def.items[id]} down`, title: 'Move down', onclick: () => move(g, id, 1) }, '↓'))))));

    // Redrawing the dialog while a slider is dragged would replace the slider under the
    // pointer and end the drag after one step (issue #84), so only its number is updated.
    const range = (label: string, key: 'chartH' | 'asideW', min: number, max: number, step: number, unit: string) => {
      const out = h('span', { class: 'm' }, `${L[key]}${unit}`);
      return h('label', { class: 'rng' }, h('span', null, label),
        h('input', { type: 'range', min, max, step, value: L[key], oninput: (e: Event & { target: HTMLInputElement }) => { change({ [key]: +e.target.value }, { quiet: key === 'asideW', redraw: false }); out.textContent = `${L[key]}${unit}`; } }),
        out);
    };

    const viewList = Object.keys(views).sort((a, b) => a.localeCompare(b));
    dialog.replaceChildren(
      h('div', { class: 'dh' }, h('h2', { class: 'h' }, 'Layout'), h('button', { class: 'jb', type: 'button', onclick: () => dialog.close(), 'aria-label': 'Close' }, '✕')),
      h('p', { class: 'mut note' }, 'Show, hide and reorder sections (drag them, or use ↑ ↓), size the charts and the company panel, and save the arrangement as a view. Saved in this browser only.'),
      h('div', { class: 'two' }, groups),
      h('fieldset', null, h('legend', null, 'Size'),
        range('Chart height', 'chartH', 40, 220, 4, 'px'),
        range('Company panel width', 'asideW', PANEL_MIN, panelMax(innerWidth), 10, 'px'),
        h('label', null, h('input', { type: 'checkbox', checked: L.compact, onchange: (e: Event & { target: HTMLInputElement }) => change({ compact: e.target.checked }) }), ' Compact matrix rows')),
      h('fieldset', null, h('legend', null, 'Saved views'),
        viewList.length ? h('ul', { class: 'views' }, viewList.map((name) => h('li', null,
          h('span', null, name),
          h('button', { class: 'jb', type: 'button', onclick: () => useView(name, true) }, 'Use'),
          h('button', { class: 'jb', type: 'button', 'aria-label': `Delete view ${name}`, onclick: () => { delete views[name]; void viewKeeper.save(); renderDialog(); } }, 'Delete')))) : h('p', { class: 'mut note' }, 'No saved views yet.'),
        h('form', { class: 'vsave', onsubmit: (e: SubmitEvent) => {
          e.preventDefault();
          const name = viewName.trim().slice(0, 40);
          if (!name) return;
          views[name] = structuredClone(L);
          viewName = '';
          void viewKeeper.save();
          renderDialog();
        } },
        h('input', { type: 'text', placeholder: 'Name this layout, e.g. “Focus”', 'aria-label': 'View name', value: viewName, maxlength: '40', oninput: (e: Event & { target: HTMLInputElement }) => { viewName = e.target.value; } }),
        h('button', { class: 'sg', type: 'submit' }, 'Save view'))),
      h('div', { class: 'acts' }, h('button', { class: 'sg', type: 'button', onclick: () => change(DEFAULT(), { show: true }) }, 'Reset layout'), h('button', { class: 'sg on', type: 'button', onclick: () => dialog.close() }, 'Done')));
  }
  function open() { renderDialog(); dialog.showModal(); }

  // ---------- editing on the page (issue #78) ----------
  let editing = false, pageDrag: { group: Group; id: string } | null = null;
  const editBar = h('div', { class: 'editbar', role: 'toolbar', 'aria-label': 'Edit layout', hidden: true });
  function setEditing(on: boolean) {
    // The charts are shown while you edit; leaving with charts in the layout keeps them shown,
    // so Done never folds away what you just arranged (#204).
    if (editing && !on && topShown().length) onShowTop();
    editing = on;
    document.body.classList.toggle('editing', on);
    editBar.hidden = !on;
    button.textContent = on ? '✓ Done editing' : '▦ Layout';
    button.classList.toggle('on', on);
    renderEditBar();
    onChange();
  }
  function renderEditBar() {
    if (!editing) return;
    const hidden = (Object.entries(GROUPS) as [Group, typeof GROUPS[Group]][]).flatMap(([g, def]) => L.order[g].flatMap((id): [Group, string, string][] => { const label = def.items[id]; return label && L.hidden[id] ? [[g, id, label]] : []; }));
    const viewList = Object.keys(views).sort((a, b) => a.localeCompare(b));
    const name = h('input', { type: 'text', class: 'inp sm', placeholder: 'View name', 'aria-label': 'View name', maxlength: '40' });
    editBar.replaceChildren(...[
      h('strong', null, 'Editing layout'),
      h('span', { class: 'mut' }, 'Drag a section by its bar · × closes it · drag the line under the charts to resize'),
      hidden.length ? h('select', { class: 'se sm', 'aria-label': 'Add a section back', onchange: (e: Event & { target: HTMLInputElement }) => { const id = e.target.value; if (id) change({ hidden: { ...L.hidden, [id]: false } }); renderEditBar(); } },
        h('option', { value: '' }, `+ Add (${hidden.length})`), hidden.map(([g, id, label]) => h('option', { value: id }, `${GROUPS[g].label}: ${label}`))) : null,
      viewList.length ? h('select', { class: 'se sm', 'aria-label': 'Use a saved view', onchange: (e: Event & { target: HTMLInputElement }) => { if (e.target.value) useView(e.target.value, true); renderEditBar(); } },
        h('option', { value: '' }, 'Saved views…'), viewList.map((v) => h('option', { value: v }, v))) : null,
      h('form', { class: 'vsave', onsubmit: (e: SubmitEvent) => {
        e.preventDefault();
        const n = name.value.trim().slice(0, 40);
        if (!n) { name.focus(); return; }
        views[n] = structuredClone(L);
        void viewKeeper.save();
        renderEditBar();
      } }, name, h('button', { class: 'sg sm', type: 'submit' }, 'Save view')),
      h('button', { class: 'sg sm', type: 'button', onclick: () => { change(DEFAULT(), { show: true }); renderEditBar(); } }, 'Reset'),
      h('button', { class: 'sg sm', type: 'button', onclick: open }, 'More…'),
      h('button', { class: 'sg sm on', type: 'button', onclick: () => setEditing(false) }, 'Done')].filter(Boolean) as Node[]);
  }
  /** Adds the editing handles to the sections of a group already on the page. */
  function decorate(container: HTMLElement | null | undefined, group: Group) {
    if (!editing || !container) return;
    const def = GROUPS[group];
    for (const sec of container.querySelectorAll<HTMLElement>(':scope > [data-sec]')) {
      const id = sec.dataset.sec;
      if (!id || !def.items[id]) continue;
      sec.classList.add('editable');
      sec.prepend(h('div', { class: 'edh', draggable: 'true', title: 'Drag to move',
        ondragstart: (e: Drag) => { pageDrag = { group, id }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', id); sec.classList.add('dragging'); },
        ondragend: () => { pageDrag = null; sec.classList.remove('dragging'); } },
      h('span', { class: 'grip', 'aria-hidden': 'true' }, '⋮⋮'), h('span', null, def.items[id]),
      h('button', { class: 'jb', type: 'button', 'aria-label': `Move ${def.items[id]} earlier`, onclick: () => move(group, id, -1, { skipHidden: true }) }, group === 'top' ? '←' : '↑'),
      h('button', { class: 'jb', type: 'button', 'aria-label': `Move ${def.items[id]} later`, onclick: () => move(group, id, 1, { skipHidden: true }) }, group === 'top' ? '→' : '↓'),
      h('button', { class: 'jb', type: 'button', 'aria-label': `Close ${def.items[id]}`, title: 'Close (add it back from + Add)', onclick: () => { change({ hidden: { ...L.hidden, [id]: true } }); renderEditBar(); } }, '×')));
      sec.addEventListener('dragover', (e) => { if (pageDrag?.group === group && pageDrag.id !== id) { e.preventDefault(); sec.classList.add('over'); } });
      sec.addEventListener('dragleave', () => sec.classList.remove('over'));
      sec.addEventListener('drop', (e) => {
        e.preventDefault(); sec.classList.remove('over');
        const moved = pageDrag?.id;
        if (moved === undefined || pageDrag?.group !== group || moved === id) return;
        const o = L.order[group].filter((x) => x !== moved);
        o.splice(o.indexOf(id), 0, moved);
        pageDrag = null;
        change({ order: { ...L.order, [group]: o } });
      });
    }
    if (group === 'top') {
      container.append(h('div', { class: 'resize-h', role: 'separator', 'aria-orientation': 'horizontal', tabindex: '0', 'aria-label': 'Chart height', 'aria-valuemin': '40', 'aria-valuemax': '220', 'aria-valuenow': String(L.chartH), title: 'Drag to change the chart height (or use ↑ ↓)',
        onkeydown: (e: KeyboardEvent) => { const d = e.key === 'ArrowUp' ? -8 : e.key === 'ArrowDown' ? 8 : 0; if (d) { e.preventDefault(); change({ chartH: L.chartH + d }, { quiet: true }); } },
        onpointerdown: (e: PointerEvent & { currentTarget: HTMLElement }) => {
          e.preventDefault();
          const y0 = e.clientY, h0 = L.chartH;
          drag(e.currentTarget, e, (ev) => change({ chartH: h0 + (ev.clientY - y0) }, { quiet: true }));
        } }));
    }
  }

  const button: HTMLButtonElement = h('button', { class: 'sg sm layout-btn', type: 'button', title: 'Edit the layout on the page: drag sections, close them, add them back, resize, save views', onclick: () => setEditing(!editing) }, '▦ Layout');
  // For saved searches (searches.ts, #151): a search may name a view; using it changes the layout only.
  const viewNames = () => Object.keys(views).sort((a, b) => a.localeCompare(b));
  const useView = (name: string, show = false) => {
    const view = Object.hasOwn(views, name) ? views[name] : undefined;
    if (view) change(structuredClone(view), { show });
    return !!view;
  };
  /** True if the layout shows any top chart: with none, the Charts button has nothing to fold. */
  const hasTop = () => topShown().length > 0;
  return { load, apply, arrange, visible, hasTop, splitter, dialog, button, open, decorate, editBar, viewNames, useView, get editing() { return editing; }, get: () => L };
}
