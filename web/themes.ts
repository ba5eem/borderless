// Themes: Night Shift (the default) and six others, picked in ◐ Theme. The choice is kept in
// localStorage in this browser (read by theme.js before the first paint) and is cleared by
// Settings → Erase everything. The colours themselves are in app.css and themes.css.

import { h } from './dom.ts';

const KEY = 'borderless.theme';
export const THEMES: [id: string, name: string, desc: string][] = [
  ['night', 'Night Shift', 'The original: deep navy, built for long sessions'],
  ['departures', 'Departures', 'An airport board at night: black and flap-board amber'],
  ['blueprint', 'Blueprint', 'Cobalt drafting paper with chalk-white lines'],
  ['dusk', 'Island Dusk', 'Plum sky, coral and mango, the hour after sunset'],
  ['terminal', 'Terminal', 'Green phosphor, monospace everything'],
  ['paper', 'Paper', 'Light. Warm newsprint and black ink'],
  ['glacier', 'Glacier', 'Light. White ice, slate ink, deep-water blue'],
];
const IDS = new Set(THEMES.map(([id]) => id));

export function currentTheme(): string {
  const t = document.documentElement.getAttribute('data-theme') ?? '';
  return IDS.has(t) ? t : 'night';
}
const show = (id: string) => { if (id === 'night') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', id); };
export function setTheme(id: string) {
  if (!IDS.has(id)) return;
  show(id);
  try { localStorage.setItem(KEY, id); } catch { /* storage blocked: lasts until reload */ }
}

export function createThemes({ onChange }: { onChange?: (id: string) => void } = {}) {
  const dialog = h('dialog', { class: 'settings themes', 'aria-label': 'Theme' });
  const open = () => { render(); if (!dialog.open) dialog.showModal(); };
  const button = h('button', { class: 'sg sm', type: 'button', title: 'Change the colours of the whole site', onclick: open }, '◐ Theme');

  function render() {
    const cur = currentTheme();
    dialog.replaceChildren(
      h('div', { class: 'shead' }, h('h2', null, 'Theme'), h('button', { class: 'jb', type: 'button', onclick: () => dialog.close() }, 'Close')),
      h('div', { class: 'tgrid' }, THEMES.map(([id, name, desc]) => h('button', { class: 'tcardt', type: 'button', 'data-theme': id, 'aria-pressed': String(cur === id),
        onclick: () => { setTheme(id); render(); dialog.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus(); onChange?.(id); } },
      h('span', { class: 'tprev', 'aria-hidden': 'true' },
        h('span', { class: 'tb' }, 'BORDERLESS ', h('i', null, 'PULSE')),
        h('span', { class: 'th' }, [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => h('i', { class: `r${i}` }))),
        h('span', { class: 'tl' }, 'Senior Engineer · posted today'),
        h('span', { class: 'tm' }, h('span', { class: 'a' }, 'new'), h('span', { class: 'b' }, 'reopened'), h('span', { class: 'c' }, 'closed'))),
      h('span', { class: 'tname' }, name, cur === id ? ' ✓' : ''),
      h('span', { class: 'tdesc' }, desc)))));
  }
  // Picked in another tab: one choice for the whole site (#553). Erased there: the page reloads by itself (store.ts).
  addEventListener('storage', (e) => { const id = e.newValue ?? ''; if (e.key !== KEY || !IDS.has(id)) return; show(id); if (dialog.open) render(); onChange?.(id); });
  return { button, dialog, open };
}
