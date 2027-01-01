// Breaks worth taking (#413): what to do in one, which comes next, and what you did, so a habit can grow.
// When a break is due is decided in focus.ts; the break itself is drawn by breaks-ui.ts.
//
//   kv 'habits' { done: { day: { activity: times } }, recent: activities shown last, newest first,
//                 off: activities not for you, offCats: kinds not for you,
//                 mine: [{ id, title, every: minutes of searching, 0 = now and then }],
//                 marks: { own habit: { day, s } active seconds when it was last shown } }
//
// Nothing is held against anyone: a day without a search does not end a row, and a break not taken is not counted.

import * as store from './store.ts';
import { keep } from './keeper.ts';
import type { Day } from './types.ts';

export const BREAK_CATS = {
  body: 'Body and posture',
  people: 'People you care about',
  mind: 'A clear head',
  space: 'Your space and your day',
  mine: 'Your own',
} as const;
export type BreakCat = keyof typeof BREAK_CATS;
export interface Activity {
  id: string; cat: BreakCat; icon: string; title: string; text: string;
  /** Seconds to count down, where that helps. */
  secs?: number;
  /** The circle grows and shrinks with the breath. */
  breathe?: boolean;
}
export const ACTIVITIES: Activity[] = [
  { id: 'posture', cat: 'body', icon: '🪑', title: 'Where are your shoulders?', text: 'Let them drop, sit back, and put both feet on the floor. That is the whole exercise.' },
  { id: 'chin', cat: 'body', icon: '🐢', title: 'Be a turtle in reverse', text: 'Look straight ahead and slide your chin gently back, as if making a double chin. Hold, let go, and do it again a few times.', secs: 30 },
  { id: 'shoulders', cat: 'body', icon: '🔄', title: 'Roll it off', text: 'Roll your shoulders slowly backwards, then tilt your head to one side and the other. Nothing should hurt.', secs: 45 },
  { id: 'stand', cat: 'body', icon: '🧍', title: 'Up you get', text: 'Stand up and walk somewhere, even if it is only to the window and back.', secs: 120 },
  { id: 'hips', cat: 'body', icon: '🤸', title: 'Undo the chair', text: 'Take a long step forward, sink a little, and feel the front of your hip stretch. Then the other side.', secs: 60 },
  { id: 'eyes', cat: 'body', icon: '👀', title: 'Look at something far away', text: 'The 20-20-20 rule: every 20 minutes, something 20 feet (6 metres) away, for 20 seconds.', secs: 20 },
  { id: 'dance', cat: 'body', icon: '🕺', title: 'One song, no witnesses', text: 'Put on something you like and move however you want until it ends.' },
  { id: 'hug', cat: 'people', icon: '💛', title: 'Go and hug someone you love', text: 'A kiss counts double. If they are far away, tell them you thought of them.' },
  { id: 'play', cat: 'people', icon: '🧸', title: 'Five minutes of play', text: 'If there are children around, let them choose the game. They will remember it longer than you remember this tab.', secs: 300 },
  { id: 'checkin', cat: 'people', icon: '📱', title: 'Who have you not heard from?', text: 'Send one short message to someone you have not spoken to in a while. Not about jobs.' },
  { id: 'compliment', cat: 'people', icon: '💬', title: 'Say something nice', text: 'Tell someone one thing they do well. Be specific.' },
  { id: 'family', cat: 'people', icon: '🏡', title: 'Be in the other room', text: 'Spend a few minutes with the people at home, and leave the phone here.', secs: 300 },
  { id: 'pet', cat: 'people', icon: '🐕', title: 'Somebody wants a walk', text: 'If you have a dog, you know who. If not, take yourself.' },
  { id: 'breathe', cat: 'mind', icon: '🌬️', title: 'Five slow breaths', text: 'In as the circle grows, out as it shrinks.', secs: 50, breathe: true },
  { id: 'air', cat: 'mind', icon: '🌤️', title: 'Get some fresh air', text: 'Open a window or step outside. See what the weather is doing.' },
  { id: 'close', cat: 'mind', icon: '😌', title: 'Close your eyes', text: 'For one minute, nothing needs you.', secs: 60 },
  { id: 'water', cat: 'mind', icon: '💧', title: 'Drink a glass of water', text: 'All of it. Coffee does not count, but nobody is checking.' },
  { id: 'grateful', cat: 'mind', icon: '🌱', title: 'One good thing', text: 'Think of one thing you are glad about today. Small ones are fine.' },
  { id: 'away', cat: 'mind', icon: '🚪', title: 'Leave the search here', text: 'Walk away from the screen for a bit. The jobs will still be here when you come back.', secs: 180 },
  { id: 'tidy', cat: 'space', icon: '🧹', title: 'Clear one corner', text: 'Put away three things on your desk. Only three.' },
  { id: 'refill', cat: 'space', icon: '🫗', title: 'Fill it up again', text: 'Refill your water and bring it back with you.' },
  { id: 'room', cat: 'space', icon: '👣', title: 'Once around the room', text: 'A slow lap. Touch every wall if you like.' },
  { id: 'lunch', cat: 'space', icon: '🍲', title: 'Have you eaten?', text: 'If it is anywhere near a meal, have a proper one, away from the screen.' },
  { id: 'proud', cat: 'space', icon: '📝', title: 'What did you get done?', text: 'Say one thing you finished today, out loud. Reading and deciding count too.' },
];

/** A reminder of your own: shown after so many minutes of searching, or now and then among the others. */
export interface OwnHabit { id: string; title: string; every: number }
export interface HabitData {
  done: Record<Day, Record<string, number>>;
  recent: string[];
  off: string[];
  offCats: BreakCat[];
  mine: OwnHabit[];
  marks: Record<string, { day: Day; s: number }>;
}
export const EVERY = [0, 20, 30, 45, 60, 90, 120];
export const MAX_OWN = 20;
const KEEP_DAYS = 400;

const isObj = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v);
const texts = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
/** What was saved, with anything damaged left out. Pure. */
export function cleanHabits(x: unknown): HabitData {
  const d = isObj(x) ? x : {}, done: HabitData['done'] = {}, marks: HabitData['marks'] = {};
  for (const [day, by] of Object.entries(isObj(d.done) ? d.done : {})) {
    const ok = Object.entries(isObj(by) ? by : {}).filter((e): e is [string, number] => Number.isFinite(e[1]) && (e[1] as number) > 0);
    if (/^\d{4}-\d{2}-\d{2}$/.test(day) && ok.length) done[day] = Object.fromEntries(ok);
  }
  for (const [id, m] of Object.entries(isObj(d.marks) ? d.marks : {})) if (isObj(m) && typeof m.day === 'string' && Number.isFinite(m.s)) marks[id] = { day: m.day, s: m.s };
  const mine = (Array.isArray(d.mine) ? d.mine : []).filter((h) => isObj(h) && typeof h.id === 'string' && typeof h.title === 'string' && h.title.trim())
    .map((h): OwnHabit => ({ id: h.id, title: h.title, every: EVERY.includes(h.every) ? h.every : 0 })).slice(0, MAX_OWN);
  return { done, recent: texts(d.recent), off: texts(d.off), offCats: texts(d.offCats).filter((c): c is BreakCat => c in BREAK_CATS), mine, marks };
}

const asActivity = (h: OwnHabit): Activity => ({ id: h.id, cat: 'mine', icon: '⭐', title: h.title, text: 'You asked to be reminded of this.' });
/** The activities you have not turned off, your own included. Pure. */
export const choices = (H: HabitData): Activity[] => [...ACTIVITIES, ...H.mine.map(asActivity)].filter((a) => !H.off.includes(a.id) && !H.offCats.includes(a.cat));

/**
 * The next activity: none of those shown lately (half of all there are), and another kind than the last one
 * where there is a choice. `id` asks for one of your own by name. Null when everything is turned off. Pure.
 */
export function nextActivity(H: HabitData, { id = null, random = Math.random }: { id?: string | null; random?: () => number } = {}): Activity | null {
  const all = choices(H), asked = id && all.find((a) => a.id === id);
  if (asked) return asked;
  const lately = H.recent.filter((r) => all.some((a) => a.id === r)).slice(0, Math.floor(all.length / 2));
  const fresh = all.filter((a) => !lately.includes(a.id)), last = all.find((a) => a.id === lately[0])?.cat;
  const other = fresh.filter((a) => a.cat !== last), pool = other.length ? other : fresh;
  return pool[Math.floor(random() * pool.length)] ?? null;
}

/** Your own habit that is due: the one waiting longest past its time. Counted in active seconds of today. Pure. */
export function ownDue(H: HabitData, day: Day, active: number): OwnHabit | null {
  const late = (h: OwnHabit) => active - (H.marks[h.id]?.day === day ? H.marks[h.id].s : 0) - h.every * 60;
  if (H.offCats.includes('mine')) return null;
  return H.mine.filter((h) => h.every > 0 && !H.off.includes(h.id) && late(h) >= 0).sort((a, b) => late(b) - late(a))[0] ?? null;
}

const catOf = (id: string): BreakCat | undefined => (id.startsWith('my:') ? 'mine' : ACTIVITIES.find((a) => a.id === id)?.cat);
export interface Progress { /** Days in a row you searched and did one. */ row: number; /** Times in the last 30 days. */ times: number }
/**
 * How a kind of break is going. `searched` are the days you used Borderless: a day off is no gap, and today is none
 * until it is over. Pure.
 */
export function progress(H: HabitData, cat: BreakCat | null, searched: Iterable<Day>, today: Day): Progress {
  const did = (d: Day) => Object.entries(H.done[d] ?? {}).reduce((n, [id, x]) => n + (!cat || catOf(id) === cat ? x : 0), 0);
  const from = new Date(Date.parse(`${today}T12:00:00Z`) - 29 * 86400000).toISOString().slice(0, 10);
  const times = Object.keys(H.done).filter((d) => d >= from && d <= today).reduce((n, d) => n + did(d), 0);
  let row = 0;
  for (const d of [...new Set([...searched, ...Object.keys(H.done)])].filter((x) => x <= today).sort().reverse()) {
    if (did(d)) row++; else if (d !== today) break;
  }
  return { row, times };
}

export type Habits = ReturnType<typeof createHabits>;
/** What is saved. Each change is made to what the database holds then, so two open tabs do not undo each other. */
export function createHabits() {
  let H = cleanHabits(null);
  const load = async () => { H = cleanHabits(await store.get('kv', 'habits').catch(() => null)); return H; };
  const write = (fn: (h: HabitData) => void) => { fn(H); return keep('habits', () => store.update('kv', 'habits', (x) => { const h = cleanHabits(x); fn(h); H = h; return h; })); };
  const flip = <T>(list: T[], x: T, on: boolean) => { const i = list.indexOf(x); if (on && i >= 0) list.splice(i, 1); else if (!on && i < 0) list.push(x); };
  return {
    load,
    get data() { return H; },
    /** It was on the screen: others come first for a while, and its own clock starts again. */
    shown: (id: string, at: { day: Day; s: number }) => write((h) => {
      h.recent = [id, ...h.recent.filter((x) => x !== id)].slice(0, ACTIVITIES.length + MAX_OWN);
      if (h.mine.some((m) => m.id === id)) h.marks[id] = { ...at };
    }),
    did: (id: string, day: Day) => write((h) => {
      (h.done[day] ??= {})[id] = (h.done[day][id] ?? 0) + 1;
      for (const d of Object.keys(h.done).sort().slice(0, -KEEP_DAYS)) delete h.done[d];
    }),
    setOn: (id: string, on: boolean) => write((h) => flip(h.off, id, on)),
    setCat: (cat: BreakCat, on: boolean) => write((h) => flip(h.offCats, cat, on)),
    add(title: string, every: number, at: { day: Day; s: number }) {
      const t = title.replace(/\s+/g, ' ').trim().slice(0, 120), id = `my:${crypto.randomUUID()}`;
      return t ? write((h) => { if (h.mine.length < MAX_OWN) { h.mine.push({ id, title: t, every: EVERY.includes(every) ? every : 0 }); h.marks[id] = { ...at }; } }) : Promise.resolve();
    },
    remove: (id: string) => write((h) => { h.mine = h.mine.filter((m) => m.id !== id); delete h.marks[id]; flip(h.off, id, true); }),
  };
}
