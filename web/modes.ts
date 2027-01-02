// Modes that take over the page (#545): explaining a chart, picking parts for an issue, the tour, and Chat. Two of them
// at once would fight over the same clicks and keys, so starting one ends those it cannot run beside. Baby mode is none
// of these: it works along with all of them, and nothing turns it off but the person who uses it.

export type Mode = 'help' | 'pick' | 'tour' | 'chat';
/** What cannot run together. Parts of Chat can be picked for an issue, so those two can. */
const CLASHES: [Mode, Mode][] = [['help', 'pick'], ['help', 'tour'], ['help', 'chat'], ['pick', 'tour'], ['tour', 'chat']];
const clash = (a: Mode, b: Mode) => CLASHES.some(([x, y]) => (x === a && y === b) || (x === b && y === a));

export function createModes() {
  const on = new Map<Mode, { leave: () => void }>();
  return {
    /** Call it when a mode starts, with how to leave it. What it cannot run beside is left first. → call this when it ends. */
    enter(mode: Mode, leave: () => void): () => void {
      for (const [other, x] of [...on]) if (clash(mode, other) && on.get(other) === x) { on.delete(other); x.leave(); }
      const mine = { leave };
      on.set(mode, mine);
      return () => { if (on.get(mode) === mine) on.delete(mode); };
    },
    /** Whether one of these is on. */
    on: (...which: Mode[]) => which.some((m) => on.has(m)),
  };
}
/** The one for the page. */
export const modes = createModes();
/** The parts of these modes that stay usable while charts are explained: their bars and cards, and Baby mode's box. */
export const MODE_UI = '.hf, .picker, .tour, .build-bar';

const held = new Set<symbol>();
/** A reload would cut this off: an AI at work, or a conversation kept nowhere else (#544). → call it when that is over. */
export function hold(): () => void {
  const x = Symbol();
  held.add(x);
  return () => { held.delete(x); };
}
export const underHold = () => held.size > 0;
