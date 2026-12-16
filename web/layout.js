// Your own layout (issue #61): show or hide sections, reorder them (drag and drop, or the
// ↑ ↓ buttons), size the charts and the side panel, make the matrix compact, and save the
// arrangement as named views. Kept in this browser's IndexedDB like the rest of your data.

import { h } from './dom.js';
import * as store from './store.js';

export const GROUPS = {
  top: { label: 'Top charts', items: { demand: 'Roles posted per month', watch: 'Watchlist', days: 'Daily changes' } },
  aside: { label: 'Company panel', items: { profile: 'Profile', activity: 'Hiring activity', roles: 'Roles', news: 'News and releases', signals: 'Signals', evidence: 'Evidence and private note' } },
};
const DEFAULT = () => ({
  order: { top: Object.keys(GROUPS.top.items), aside: Object.keys(GROUPS.aside.items) },
  hidden: {},
  chartH: 104,
  asideW: 400,
  compact: false,
});
const clamp = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.max(lo, Math.min(hi, Math.round(+v))) : d);

/** A saved layout with anything unknown or missing put right. */
function clean(x) {
  const d = DEFAULT();
  if (!x || typeof x !== 'object') return d;
  const order = {};
  for (const g of Object.keys(GROUPS)) {
    const known = Object.keys(GROUPS[g].items);
    const saved = Array.isArray(x.order?.[g]) ? x.order[g].filter((id) => known.includes(id)) : [];
    order[g] = [...new Set([...saved, ...known])];
  }
  const hidden = {};
  for (const [k, v] of Object.entries(x.hidden ?? {})) if (v && Object.values(GROUPS).some((g) => k in g.items)) hidden[k] = true;
  return { order, hidden, chartH: clamp(x.chartH, 40, 220, d.chartH), asideW: clamp(x.asideW, 280, 760, d.asideW), compact: !!x.compact };
}

export function createLayout({ onChange }) {
  let L = DEFAULT(), views = {}, saveTimer = null;
  const persist = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => store.put('kv', 'layout', L).catch(() => {}), 250);
  };
  function apply() {
    const root = document.documentElement.style;
    root.setProperty('--chart-h', `${L.chartH}px`);
    root.setProperty('--days-h', `${Math.round(L.chartH * 112 / 104)}px`);
    root.setProperty('--aside-w', `${L.asideW}px`);
    document.body.classList.toggle('compact', L.compact);
  }
  function change(patch, { quiet = false } = {}) {
    L = clean({ ...L, ...patch });
    apply();
    persist();
    if (!quiet) onChange();
    if (dialog.open) renderDialog();
  }

  async function load() {
    const [saved, savedViews] = await Promise.all([store.get('kv', 'layout').catch(() => null), store.get('kv', 'layoutViews').catch(() => null)]);
    L = clean(saved);
    views = savedViews && typeof savedViews === 'object' ? Object.fromEntries(Object.entries(savedViews).map(([k, v]) => [k, clean(v)])) : {};
    apply();
  }

  /** The visible sections of a group, in your order: [id, element] pairs. */
  function arrange(group, els) {
    return L.order[group].filter((id) => !L.hidden[id] && els[id]).map((id) => [id, els[id]]);
  }
  const visible = (id) => !L.hidden[id];

  // ---------- side panel width ----------
  const splitter = h('div', {
    class: 'split', role: 'separator', tabindex: '0', 'aria-orientation': 'vertical', 'aria-label': 'Resize the company panel',
    title: 'Drag to resize the company panel (or use ← →)',
    onkeydown: (e) => {
      const d = e.key === 'ArrowLeft' ? 24 : e.key === 'ArrowRight' ? -24 : 0;
      if (d) { e.preventDefault(); change({ asideW: L.asideW + d }, { quiet: true }); }
    },
    onpointerdown: (e) => {
      e.preventDefault();
      splitter.setPointerCapture(e.pointerId);
      const x0 = e.clientX, w0 = L.asideW;
      const move = (ev) => change({ asideW: w0 + (x0 - ev.clientX) }, { quiet: true });
      const up = () => { splitter.removeEventListener('pointermove', move); splitter.removeEventListener('pointerup', up); };
      splitter.addEventListener('pointermove', move);
      splitter.addEventListener('pointerup', up);
    },
  });

  // ---------- dialog ----------
  const dialog = h('dialog', { class: 'dlg layout-dlg', 'aria-label': 'Layout' });
  let dragId = null, viewName = '';
  function move(group, id, by) {
    const o = [...L.order[group]], i = o.indexOf(id), j = i + by;
    if (j < 0 || j >= o.length) return;
    [o[i], o[j]] = [o[j], o[i]];
    change({ order: { ...L.order, [group]: o } });
    requestAnimationFrame(() => dialog.querySelector(`[data-id="${id}"] .${by < 0 ? 'up' : 'dn'}`)?.focus());
  }
  function dropOn(group, id) {
    if (!dragId || dragId === id || !L.order[group].includes(dragId)) return;
    const o = L.order[group].filter((x) => x !== dragId);
    o.splice(o.indexOf(id), 0, dragId);
    change({ order: { ...L.order, [group]: o } });
  }
  function renderDialog() {
    const groups = Object.entries(GROUPS).map(([g, def]) => h('fieldset', null, h('legend', null, def.label),
      h('ol', { class: 'lo' }, L.order[g].map((id, i) => h('li', {
        'data-id': id, draggable: 'true', class: L.hidden[id] ? 'off' : '',
        ondragstart: (e) => { dragId = id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', id); },
        ondragover: (e) => { if (dragId && L.order[g].includes(dragId)) { e.preventDefault(); e.currentTarget.classList.add('over'); } },
        ondragleave: (e) => e.currentTarget.classList.remove('over'),
        ondrop: (e) => { e.preventDefault(); dropOn(g, id); dragId = null; },
        ondragend: () => { dragId = null; },
      },
      h('span', { class: 'grip', 'aria-hidden': 'true', title: 'Drag to reorder' }, '⋮⋮'),
      h('label', null, h('input', { type: 'checkbox', checked: !L.hidden[id], onchange: (e) => change({ hidden: { ...L.hidden, [id]: !e.target.checked } }) }), ' ', def.items[id]),
      h('button', { class: 'jb up', type: 'button', disabled: i === 0, 'aria-label': `Move ${def.items[id]} up`, title: 'Move up', onclick: () => move(g, id, -1) }, '↑'),
      h('button', { class: 'jb dn', type: 'button', disabled: i === L.order[g].length - 1, 'aria-label': `Move ${def.items[id]} down`, title: 'Move down', onclick: () => move(g, id, 1) }, '↓'))))));

    const range = (label, key, min, max, step, unit) => h('label', { class: 'rng' }, h('span', null, label),
      h('input', { type: 'range', min, max, step, value: L[key], oninput: (e) => change({ [key]: +e.target.value }, { quiet: key === 'asideW' }) }),
      h('span', { class: 'm' }, `${L[key]}${unit}`));

    const viewList = Object.keys(views).sort((a, b) => a.localeCompare(b));
    dialog.replaceChildren(
      h('div', { class: 'dh' }, h('h2', { class: 'h' }, 'Layout'), h('button', { class: 'jb', type: 'button', onclick: () => dialog.close(), 'aria-label': 'Close' }, '✕')),
      h('p', { class: 'mut note' }, 'Show, hide and reorder sections (drag them, or use ↑ ↓), size the charts and the company panel, and save the arrangement as a view. Saved in this browser only.'),
      h('div', { class: 'two' }, groups),
      h('fieldset', null, h('legend', null, 'Size'),
        range('Chart height', 'chartH', 40, 220, 4, 'px'),
        range('Company panel width', 'asideW', 280, 760, 10, 'px'),
        h('label', null, h('input', { type: 'checkbox', checked: L.compact, onchange: (e) => change({ compact: e.target.checked }) }), ' Compact matrix rows')),
      h('fieldset', null, h('legend', null, 'Saved views'),
        viewList.length ? h('ul', { class: 'views' }, viewList.map((name) => h('li', null,
          h('span', null, name),
          h('button', { class: 'jb', type: 'button', onclick: () => change(structuredClone(views[name])) }, 'Use'),
          h('button', { class: 'jb', type: 'button', 'aria-label': `Delete view ${name}`, onclick: () => { delete views[name]; store.put('kv', 'layoutViews', views).catch(() => {}); renderDialog(); } }, 'Delete')))) : h('p', { class: 'mut note' }, 'No saved views yet.'),
        h('form', { class: 'vsave', onsubmit: (e) => {
          e.preventDefault();
          const name = viewName.trim().slice(0, 40);
          if (!name) return;
          views[name] = structuredClone(L);
          viewName = '';
          store.put('kv', 'layoutViews', views).catch(() => {});
          renderDialog();
        } },
        h('input', { type: 'text', placeholder: 'Name this layout, e.g. “Focus”', 'aria-label': 'View name', value: viewName, maxlength: '40', oninput: (e) => { viewName = e.target.value; } }),
        h('button', { class: 'sg', type: 'submit' }, 'Save view'))),
      h('div', { class: 'acts' }, h('button', { class: 'sg', type: 'button', onclick: () => change(DEFAULT()) }, 'Reset layout'), h('button', { class: 'sg on', type: 'button', onclick: () => dialog.close() }, 'Done')));
  }
  function open() { renderDialog(); dialog.showModal(); }

  const button = h('button', { class: 'sg sm layout-btn', type: 'button', title: 'Show, hide, reorder and resize sections; save views', onclick: open }, '▦ Layout');
  return { load, apply, arrange, visible, splitter, dialog, button, open, get: () => L };
}
