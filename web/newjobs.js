// "New jobs" popup: roles that opened since this browser last looked, so you can apply right away.
// The scan runs hourly; this checks /api/postings/new on load and every few minutes while the tab
// is visible. The "seen up to" mark is a posting id kept in this browser only (IndexedDB kv).

import { h, safeUrl, fmtDay, num } from './dom.js';
import * as store from './store.js';

const KEY = 'newJobsSeen';
const POLL_MS = 5 * 60_000;

export function createNewJobs({ busy = () => false, companyName, selectCompany, isWatched, isApplied, toggleApplied, openPosting }) {
  const N = { seen: null, latest: null, total: 0, postings: [], timer: null };
  const dialog = h('dialog', { class: 'settings newjobs', 'aria-label': 'New jobs' });
  const button = h('button', { class: 'sg sm newjobs-btn', type: 'button', hidden: true, title: 'Roles that opened since you last looked', onclick: () => show() });

  // Only closing it yourself marks the jobs seen; another dialog (the tour) closing it does not.
  let dismissed = false;
  const dismiss = () => { dismissed = true; dialog.close(); };
  dialog.addEventListener('cancel', () => { dismissed = true; });
  dialog.addEventListener('close', () => { if (dismissed) markSeen(); dismissed = false; });

  async function markSeen() {
    if (N.latest === null || N.latest === N.seen) return;
    N.seen = N.latest; N.total = 0; N.postings = [];
    renderButton();
    await store.put('kv', KEY, N.seen).catch(() => {});
  }

  async function check({ popup = true } = {}) {
    try {
      const q = N.seen === null ? '' : `?after=${N.seen}`;
      const r = await fetch('/api/postings/new' + q);
      if (!r.ok) return;
      const d = await r.json();
      N.latest = d.latest;
      if (N.seen === null) {
        // First visit: start counting from now rather than showing every open role.
        N.seen = d.latest;
        await store.put('kv', KEY, N.seen).catch(() => {});
        return;
      }
      const grew = d.total > N.total;
      N.total = d.total; N.postings = d.postings;
      renderButton();
      if (dialog.open) render();
      else if (popup && grew && N.total > 0) show();
    } catch { /* offline or server restarting: try again next time */ }
  }

  function renderButton() {
    button.hidden = !N.total;
    button.textContent = `● ${num(N.total)} new`;
  }

  function show() {
    // Wait for the guided tour to finish rather than stacking on top of it.
    if (busy()) { setTimeout(show, 3000); return; }
    render();
    if (!dialog.open) dialog.showModal();
  }

  function row(p) {
    const ap = isApplied(p.id);
    const cos = p.companies ?? [];
    return h('div', { class: 'nrow' + (cos.some(isWatched) ? ' w' : '') },
      h('div', { class: 'nmain' },
        h('div', { class: 'ntitle' }, cos.some(isWatched) ? h('span', { class: 'star', title: 'On your watchlist' }, '★ ') : null, p.title),
        h('div', { class: 'mut nmeta' },
          cos.map((id, i) => [i ? ' / ' : '', h('button', { class: 'co', type: 'button', onclick: () => { dismiss(); selectCompany(id); } }, companyName(id))]),
          p.location ? ` · ${p.location}` : '', p.workplace ? ` · ${p.workplace}` : '', ` · seen ${fmtDay(p.first_seen)}`)),
      h('div', { class: 'nact' },
        safeUrl(p.url) && h('a', { class: 'jb apply', href: safeUrl(p.url), target: '_blank', rel: 'noopener noreferrer', onclick: () => { if (!isApplied(p.id)) { toggleApplied(p.id); render(); } } }, 'Apply ↗'),
        h('button', { class: 'jb', type: 'button', onclick: () => openPosting(p.id) }, 'Read'),
        h('button', { class: 'jb', type: 'button', 'aria-pressed': String(ap), title: 'Remember that you applied (this browser only)', onclick: () => { toggleApplied(p.id); render(); } }, ap ? 'Applied ✓' : 'Mark applied')));
  }

  function render() {
    // Watchlist companies first, then newest first.
    const list = [...N.postings].sort((a, b) => ((b.companies ?? []).some(isWatched) - (a.companies ?? []).some(isWatched)) || b.id - a.id);
    dialog.replaceChildren(
      h('div', { class: 'shead' },
        h('h2', null, N.total ? `${num(N.total)} new ${N.total === 1 ? 'job' : 'jobs'} since you last looked` : 'No new jobs'),
        h('button', { class: 'jb', type: 'button', onclick: () => dismiss() }, 'Done')),
      h('p', { class: 'mut nnote' }, 'Boards are scanned every hour. Closing this marks them as seen. Apply opens the posting and marks it applied.'),
      h('div', { class: 'nlist' }, list.map(row)),
      N.total > N.postings.length ? h('p', { class: 'mut nnote' }, `Showing the newest ${num(N.postings.length)}.`) : null,
    );
  }

  async function init() {
    const saved = await store.get('kv', KEY).catch(() => undefined);
    N.seen = Number.isSafeInteger(saved) ? saved : null;
    await check();
    N.timer = setInterval(() => { if (document.visibilityState === 'visible') check(); }, POLL_MS);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  }

  return { button, dialog, init, show };
}
