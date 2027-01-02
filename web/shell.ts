// The layout on screen, desktop or phone, as the parts that both share see it (#538): what they ask of it, and nothing of how
// it looks. desktop.ts and mobile.ts each give one to services.ts.

import { markDrawn } from './pulse.ts';
import type { AppState } from './types.ts';
import type { Handoff } from './nav.ts';

export interface Shell {
  phone: boolean;
  /** Draws the page for the state as it is. */
  draw(): void;
  /** Changes filters or the view, and draws. */
  set(patch: Partial<AppState>): void;
  /** Opens a company; cat: the kind of role you were looking at, which it lists first (#150). */
  open(id: string, cat?: string): void;
  /** Goes to a view, by its name on the desktop (nav.ts). */
  show(view: string): void;
  /** The view, the area and the company on screen. */
  view(): string;
  area(): string;
  company(): string | null;
  /** Roots beside the document that hold part of the page. */
  roots(): ShadowRoot[];
  /** A sheet of the phone is over the page. */
  sheetOpen(): boolean;
  /** Draws the company again. */
  redrawCompany(): void;
  /** A role was marked in a list that keeps its own rows. */
  onTracked(): void;
  /** A company's roles came, or did not. */
  onDetail(id: string): void;
  /** Other hiring data is in use. start: the page was drawn from an older copy, and nobody has picked anything yet. */
  onPulse(start: boolean): void;
  /** What to carry to the other layout, or over a reload. */
  handoff(): Partial<Handoff>;
}
export let shell: Shell | null = null;
export const useShell = (s: Shell) => { shell = s; };

/** What every drawing does first, whatever the layout. It may take the drawing over, as Chat does: then it says true. */
let before: () => boolean = () => false;
export const beforeDrawing = (fn: typeof before) => { before = fn; };
/** The page is up: from here on render() draws it. */
export let drawn = false;
export const startDrawing = () => { drawn = true; markDrawn(); };
export function render() { if (drawn && shell && !before()) shell.draw(); }
