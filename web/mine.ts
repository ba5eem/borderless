// What you keep here: the companies you watch, your notes, the roles you hid, and your applications (tracker.ts). It stays in
// this browser's IndexedDB and is never sent to the server.

import { createKeeper } from './keeper.ts';
import { mergeMine } from './merged.ts';
import { ai } from './parts.ts';
import { startingWatch } from './setup-start.ts';
import { render } from './shell.ts';
import * as store from './store.ts';
import { createTracker } from './tracker.ts';
import type { LegacyMine, Mine } from './types.ts';

const LEGACY = 'borderless.pulse.v1'; // milestone 4 kept these in localStorage
// Maps without a prototype, so a company id like "constructor" is never found by accident.
const dict = <T>(o: Record<string, T> = {}): Record<string, T> => Object.assign(Object.create(null), o);
// Nothing is watched for you: sample employers are suggestions until chosen (setup.ts, #148).
export const mine: Mine = { watch: dict(), notes: dict(), hidden: dict() };
// Your applications are in the tracker and your skills in the profile, and nowhere else (#553). What an older version
// or a backup kept of them here stays stored until it is safely over there.
let legacy: LegacyMine = {};
// An unread store is no empty one: nothing is written over it, and a failed write is tried again (#459, #460).
// Another tab's stars, notes and hidden roles are kept and shown here as well (#535).
const mineKeeper = createKeeper('mine', { take: takeMine, value: () => ({ ...mine, ...legacy }), sync: { depth: 2, adopt: adoptMine } });
function adoptMine(now: Partial<Mine> & LegacyMine) {
  mine.watch = dict(now.watch); mine.notes = dict(now.notes); mine.hidden = dict(now.hidden);
  legacy = { ...(now.applied && { applied: now.applied }), ...(now.stack && { stack: now.stack }) };
  render();
}
async function takeMine(saved: (Partial<Mine> & LegacyMine) | null | undefined) {
  if (!saved) {
    try { saved = JSON.parse(localStorage.getItem(LEGACY) ?? 'null'); } catch { saved = null; }
    if (saved) mineKeeper.save().then(() => { if (!mineKeeper.dirty) try { localStorage.removeItem(LEGACY); } catch { /* the old copy stays; what is saved counts */ } });
  }
  if (!saved) {
    // Before #148 a first visit watched three examples without saving them; keep them for anyone who came before.
    const returning = !!((await store.get('kv', 'lastVisit').catch(() => null)) || (await store.get('kv', 'tourSeen').catch(() => null)));
    const ids = startingWatch({ returning });
    if (ids.length) { mine.watch = dict({ ...Object.fromEntries(ids.map((id) => [id, true as boolean])), ...mine.watch }); mineKeeper.save(); }
  }
  if (saved && typeof saved === 'object') {
    // What you did before a slow store answered goes on top of what it holds (#394).
    if (saved.watch && typeof saved.watch === 'object') mine.watch = dict({ ...saved.watch, ...mine.watch });
    if (saved.applied && typeof saved.applied === 'object') legacy.applied = dict(saved.applied);
    if (saved.notes && typeof saved.notes === 'object') mine.notes = dict({ ...saved.notes, ...mine.notes });
    if (saved.hidden && typeof saved.hidden === 'object') mine.hidden = dict({ ...saved.hidden, ...mine.hidden });
    if (Array.isArray(saved.stack)) legacy.stack = saved.stack;
    mergeMine(mine);
  }
}
async function loadMine() {
  await mineKeeper.load();
  const old = legacy.stack ?? [];
  try {
    firstStack = (await store.get('kv', 'profile'))?.stack ?? [];
    if (!firstStack.length && old.length) { firstStack = old; await store.update('kv', 'profile', (p) => (p?.stack?.length ? p : { ...p, stack: old })); }
    delete legacy.stack;
    if (old.length) void mineKeeper.save(); // or skills you clear later would come back from here
  } catch { if (!firstStack.length) firstStack = old; } // tried again on the next visit
}
/** Your skills as they were when the page opened. */
let firstStack: string[] = [];
/** Your skills, from the profile; until the AI layer has read that, as they were when the page opened (#394). */
export const stack = () => ai?.stack ?? firstStack;
export const tracker = createTracker();
/** The applied marks kept here before the tracker: let go once the tracker has stored them, so none comes back after you remove it there (#553). */
export async function moveApplied() {
  if (!legacy.applied || !tracker.ready()) return;
  const some = Object.values(legacy.applied).some(Boolean);
  if (some) { await tracker.flush(); if (!tracker.stored()) return; }
  delete legacy.applied;
  if (some) await mineKeeper.save();
}
/** What this browser keeps: read once at the start, before the first company is chosen (#394). */
let localReady: Promise<unknown> = Promise.resolve();
export const loadLocal = () => (localReady = loadMine().catch(() => {}).then(() => tracker.load(legacy.applied)).catch(() => {}).then(moveApplied).catch(() => {}));
let saveTimer: ReturnType<typeof setTimeout> | null = null;
// Never before the saved copy is read: an almost empty one would go over it.
export const writeMine = () => { if (saveTimer) clearTimeout(saveTimer); saveTimer = null; return localReady.then(() => mineKeeper.save()); };
/** Saves `mine` after 300 ms (typing a note), or at once with { now: true } (Watch), so a reload right after a click keeps it. */
export const save = (opts?: { now?: boolean }) => { if (opts?.now) { writeMine(); return; } if (saveTimer) clearTimeout(saveTimer); saveTimer = setTimeout(writeMine, 300); };
addEventListener('pagehide', () => { if (saveTimer) writeMine(); });
