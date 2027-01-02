// The shapes Quick apply keeps in this browser (#415). Types only.

import type { ApplyForm, Day, IsoTime, Job, NoForm } from '../types.ts';

/** What you told Borderless once, to put into application forms. Every one is optional, and yours: typed or confirmed by you. */
export interface Details {
  firstName: string;
  lastName: string;
  /** The name you go by, where a form asks for one. */
  preferredName: string;
  email: string;
  phone: string;
  city: string;
  country: string;
  linkedin: string;
  github: string;
  website: string;
  /** Where you work now. */
  company: string;
  /** Countries where you may work without a visa or sponsorship, separated by commas. */
  workIn: string;
  relocate: '' | 'yes' | 'no';
  salary: string;
  /** Your notice period, or when you can start. */
  notice: string;
}
/** An answer you approved for a question, to use again where a form asks the same one in the same words. */
export interface SavedAnswer { q: string; a: string | string[]; at: IsoTime }

/** Why a role has no form to fill in here. */
export type NoFormWhy = NoForm | 'no-link' | 'unknown-system' | 'not-followed';
/** What you did, and when: the trail of one application. */
export interface LogEntry { at: IsoTime; what: string }
/** One application made ready here. What goes into each field is worked out again from your details every time it is shown (fill.ts). */
export interface Prepared {
  key: string;
  job: Pick<Job, 'id' | 'key' | 'title' | 'company' | 'companyName' | 'url' | 'platform' | 'source' | 'sourceName' | 'sourceLabel' | 'location' | 'cats'>;
  /** The hiring system's key (systems.ts), or null when it is not one Borderless knows. */
  system: string | null;
  /** The page to fill in. */
  url: string | null;
  form: ApplyForm | null;
  noForm?: NoFormWhy;
  /** The last day the role was seen, when its board was not read any more as this was made ready (#487). */
  trackedUntil?: Day;
  /** The résumé and letter that go with it (documents.ts ids), and why this résumé. */
  resume: string | null;
  resumeWhy: string;
  /** When you chose the résumé yourself: one made for the role before that does not take its place. */
  resumeAt?: IsoTime;
  cover: string | null;
  /** What you answered or confirmed for this application, by the form's field name. once: not to be kept for the same question elsewhere. */
  answers: Record<string, { value: string | string[]; at: IsoTime; once?: boolean }>;
  preparedAt: IsoTime;
  /** Your go-ahead, and a mark of what it covered: it lapses when anything in the application changes. */
  approved?: { at: IsoTime; mark: string };
  /** You sent it on the employer's page and said so here. */
  submitted?: { at: IsoTime; method: 'on-the-employers-page'; confirmation?: string };
  log: LogEntry[];
}
export interface QuickApplyData { details: Partial<Details>; answers: Record<string, SavedAnswer>; prepared: Record<string, Prepared>; /** Roles you took out of Quick apply, by key, and when: not offered there again until you ask (#430). */ out: Record<string, IsoTime>; /** The steps you asked not to see again before a form opens (#506). */ quiet?: HowTo[] }
/** Who puts your answers into the form: the extension, or you. */
export type HowTo = 'fill' | 'hand';
