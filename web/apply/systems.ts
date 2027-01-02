// Quick apply (#415): one entry per hiring system, saying what Borderless can do with its application
// form. Every system here takes an application only from the person, on its own page, or from the
// employer's own software with the employer's key. So Borderless prepares and you send: it never
// posts an application, and it never works around a CAPTCHA or a sign-in. What was read to find
// that out is in `sources`; read them again before changing a line, and change `checked` with it.
//
// A new system is one more entry. To read its questions too, give the server a reader for it
// (scanner/src/ats/forms.ts) and set `reads` to 'form'.

import { PLATFORM, atsFromUrl } from '../jobui.ts';
import type { Job } from '../types.ts';

export interface Source { label: string; url: string; checked: string }
export interface ApplySystem {
  key: string;
  name: string;
  /**
   * form: every question is read here before you open the page (/api/postings/:id/form).
   * details: the system shows its questions only on its own page, so only your details and files are made ready.
   */
  reads: 'form' | 'details';
  /** Where its public form is read from, in words. */
  readsFrom: string;
  /** The page a person fills in, from the posting's link. */
  applyUrl(url: string): string;
  /** Why you are the one who sends the application. */
  sends: string;
  sources: Source[];
}

const on = (label: string, url: string): Source => ({ label, url, checked: '2027-01-01' });
const bare = (u: string) => u.replace(/[?#].*$/, '').replace(/\/+$/, '');
const same = (url: string) => url;

/** The systems looked into so far. Any other one Borderless knows by name is a `details` system with no sources read. */
const LOOKED_INTO: ApplySystem[] = [
  { key: 'greenhouse', name: 'Greenhouse', reads: 'form', readsFrom: 'Its public job feed lists every question of a posting, with its choices.', applyUrl: same,
    sends: 'Greenhouse takes an application through its API only with the employer’s own secret key, and tells employers never to give that key to a page.',
    sources: [on('Greenhouse Job Board API, Submit an application', 'https://developers.greenhouse.io/job-board.html#submit-an-application')] },
  { key: 'lever', name: 'Lever', reads: 'form', readsFrom: 'Its public job feed has no questions, so they are read off its public application page.', applyUrl: (u) => (/\/apply$/.test(bare(u)) ? bare(u) : `${bare(u)}/apply`),
    sends: 'Lever takes an application through its API only with a key made by the employer’s administrator, and its own page asks you to pass a CAPTCHA.',
    sources: [on('Lever Postings API, Apply to a job posting', 'https://github.com/lever/postings-api#apply-to-a-job-posting')] },
  { key: 'ashby', name: 'Ashby', reads: 'details', readsFrom: 'Its public job feed lists roles only. The questions of a form are given to the employer’s own key.', applyUrl: (u) => (/\/application$/.test(bare(u)) ? bare(u) : `${bare(u)}/application`),
    sends: 'Ashby takes an application through its API only with the employer’s key and the permission to write candidates.',
    sources: [on('Ashby API, applicationForm.submit', 'https://developers.ashbyhq.com/reference/applicationformsubmit'), on('Ashby public job posting API', 'https://developers.ashbyhq.com/docs/public-job-posting-api')] },
  { key: 'workable', name: 'Workable', reads: 'details', readsFrom: 'Its public job feed lists roles only. The questions of a form are given to the employer’s own access token.', applyUrl: same,
    sends: 'Workable takes a candidate through its API only with an access token made in the employer’s account.',
    sources: [on('Workable API, Create a candidate', 'https://workable.readme.io/reference/job-candidates-create'), on('Workable API, Generate an access token', 'https://workable.readme.io/reference/generate-an-access-token')] },
];

export const SYSTEMS: Record<string, ApplySystem> = Object.fromEntries([
  ...Object.entries(PLATFORM).filter(([k]) => k !== 'hiringcafe').map(([key, name]): [string, ApplySystem] => [key, { key, name, reads: 'details', readsFrom: 'Not looked into yet: its questions are seen on its own page.', applyUrl: same, sends: 'Its page is where an application is sent.', sources: [] }]),
  ...LOOKED_INTO.map((s): [string, ApplySystem] => [s.key, s]),
]);

/** The hiring system a role is applied to through: the board it came from, else what its link shows. None known: null. Pure. */
export function systemOf(job: Pick<Job, 'platform' | 'url'>): ApplySystem | null {
  for (const k of [job.platform, atsFromUrl(job.url)]) { const s = k && Object.hasOwn(SYSTEMS, k) ? SYSTEMS[k] : null; if (s) return s; }
  return null;
}
