// The Report button of a role, and whether this page has it: only the signed-in owner does (#199). The dialog behind it
// (report.ts) loads when it is first pressed (#530).

import { h } from './dom.ts';
import { onDemand } from './ondemand.ts';
import type { Tracker } from './tracker.ts';
import type { Job } from './types.ts';

export interface ReportContext {
  tracker: Tracker;
  onChange?: () => unknown;
  /** The reason the dialog starts with. */
  reason?: string | null;
}

// Keep in step with REASONS in scanner/src/reports.ts.
export const REASONS: [key: string, label: string, hint: string][] = [
  ['hybrid', 'Hybrid', 'It asks for days in an office'],
  ['onsite', 'Office or on-site', 'Not remote at all'],
  ['country_limited', 'Remote, but one country or region only', 'And it was not flagged as limited'],
  ['closed', 'Closed or dead link', 'The posting is gone'],
  ['duplicate', 'Duplicate', 'The same role is listed more than once'],
  ['not_a_job', 'Not a real job', 'A talent pool, a general application, spam'],
  ['wrong_category', 'Wrong role type', 'Filed under the wrong kind of role'],
  ['other', 'Something else', 'Say what in the note'],
];
export const LABEL: Record<string, string> = Object.fromEntries(REASONS.map(([k, l]) => [k, l]));

/** The report dialog on its own, for layouts with their own buttons (the phone, #149). */
export const { open: openReport } = onDemand(async () => ({ open: (await import('./report.ts')).openReport }));

// Reporting is for signed-in users only (#199): services.ts says when that changes.
let signedIn = false;
export function setReportsAllowed(on: unknown) { signedIn = !!on; }
export const reportsAllowed = () => signedIn;

/** The Report button of a job row. Shows as pressed once you have reported the role. */
export function reportButton(job: Job, ctx: ReportContext) {
  if (!signedIn) return null;
  const rep = ctx.tracker.get(job)?.reported;
  return h('button', { class: 'jb rep', type: 'button', 'aria-pressed': String(!!rep),
    title: rep ? `You reported this as “${LABEL[rep.reason] ?? rep.reason}”. Click for the issue.` : 'Should this role not be here? Report it (hybrid, office, dead link…) and an issue is opened for it.',
    onclick: () => openReport(job, ctx) }, rep ? '⚑ Reported' : '⚑ Report');
}
