// Where a posting has to be pasted, the way to it (#567): a link beside the box that opens it in a new tab, so that
// nothing here has to be closed to go and copy its words.

import { h, safeUrl } from './dom.ts';
import type { Job } from './types.ts';

/** The posting's own page; else the page where the employer lists its roles; null when neither is known. Pure. */
export function postingAt(job: Pick<Job, 'url' | 'sharedUrl'>, careers?: string | null): { href: string; own: boolean } | null {
  const url = safeUrl(job.url), list = safeUrl(careers);
  return url && !job.sharedUrl ? { href: url, own: true } : url || list ? { href: url ?? list ?? '', own: false } : null;
}
/** The line beside a box that asks for a posting's words; null when there is nowhere to send you. */
export function besidePaste(job: Pick<Job, 'url' | 'sharedUrl'>, careers?: string | null): HTMLElement | null {
  const at = postingAt(job, careers);
  return at && h('div', { class: 'row paste-row' }, h('a', { class: 'sg sm', href: safeUrl(at.href), target: '_blank', rel: 'noopener noreferrer' }, at.own ? 'Open the posting ↗' : 'Open their careers page ↗'),
    h('span', { class: 'mut hint' }, `It opens in a new tab: ${at.own ? '' : 'find the role there, '}copy the words, then come back and paste them here. What is here stays.`));
}
