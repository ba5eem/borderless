// Making applications ready (#415), one role or many: which hiring system it is, what its form asks,
// and which résumé and letter go with it. A few at a time, each saved as soon as it is done, so a
// page that closes half-way loses nothing and the rest can be prepared later. Nothing about you is
// sent: the only requests are for the posting and its public form, by the posting's number.

import { safeUrl } from '../dom.ts';
import { jobKey } from '../tracker.ts';
import { pickCover, pickResume } from './ready.ts';
import { logged } from './store.ts';
import { SYSTEMS, systemOf } from './systems.ts';
import type { Doc, DocKind, Job, JobRecord, PostingForm } from '../types.ts';
import type { NoFormWhy, Prepared } from './types.ts';

export interface PrepareContext {
  /** What the server knows of a posting's form; null when it could not be asked. */
  formOf(id: number): Promise<PostingForm | null>;
  /** The posting's words, or '' when they are not known. Asked only when there is a résumé to choose. */
  postingOf(job: Job): Promise<string>;
  docs: { list(kind?: DocKind): Doc[] };
  record(job: Job): JobRecord | null | undefined;
  /** The application as it was prepared before: your answers to it are kept. */
  old(key: string): Prepared | null | undefined;
  now?: () => string;
}

/** Whether a role is one Borderless reads from the employer's own board, so that its form can be asked for. */
export const followed = (job: Job): job is Job & { id: number } => job.id !== null && job.id !== undefined && !job.source;

/** One role, made ready as far as it can be here. It never throws: what could not be found out is said in `noForm`. */
export async function prepareOne(job: Job, ctx: PrepareContext): Promise<Prepared> {
  const key = jobKey(job), now = ctx.now ?? (() => new Date().toISOString()), old = ctx.old(key);
  let system = systemOf(job), url = safeUrl(job.url), form: Prepared['form'] = null, noForm: NoFormWhy | undefined, trackedUntil: Prepared['trackedUntil'];
  if (followed(job)) {
    const a = await ctx.formOf(job.id).catch(() => null);
    if (!a) noForm = 'failed';
    else {
      system = (Object.hasOwn(SYSTEMS, a.platform) ? SYSTEMS[a.platform] : null) ?? systemOf({ platform: null, url: a.url });
      url = safeUrl(a.form?.applyUrl) ?? safeUrl(a.url) ?? url;
      form = a.form;
      trackedUntil = a.trackedUntil;
      if (!form) noForm = a.why ?? 'unsupported';
    }
  } else noForm = !url ? 'no-link' : system ? 'not-followed' : 'unknown-system';
  if (url && system && !form) url = system.applyUrl(url);
  if (!system && !form && url && noForm !== 'closed' && noForm !== 'failed') noForm = 'unknown-system';

  const rec = ctx.record(job), resumes = ctx.docs.list('resume');
  // The posting is only read where there is a choice to make.
  const choice = !resumes.some((d) => d.id === (old?.resume ?? rec?.docs?.resume) || d.forJob === key) && resumes.filter((d) => d.text && !d.forJob && !d.off).length > 1;
  const text = job.jd || (choice ? await ctx.postingOf(job).catch(() => '') : '');
  const resume = pickResume(key, old?.resume ?? rec?.docs?.resume, resumes, { title: job.title, text });
  const cover = pickCover(key, old?.cover ?? rec?.docs?.cover, ctx.docs.list('cover'));
  const names = new Set(form?.fields.map((f) => f.name));
  const answers = Object.fromEntries(Object.entries(old?.answers ?? {}).filter(([name]) => !form || names.has(name)));
  const what = form ? `Prepared: ${form.fields.length} fields read from ${system?.name ?? form.platform}.` : `Prepared without its form: ${noForm}.`;
  return logged({
    key, job: { id: job.id ?? null, key, title: job.title ?? null, company: job.company ?? null, companyName: job.companyName ?? null, url: job.url ?? url, platform: job.platform ?? system?.key ?? null, source: job.source ?? null, sourceName: job.sourceName ?? null, sourceLabel: job.sourceLabel ?? null, location: job.location ?? rec?.location ?? null, cats: job.cats ?? [] },
    system: system?.key ?? null, url, form, ...(noForm ? { noForm } : {}), ...(trackedUntil ? { trackedUntil } : {}),
    resume: resume.id, resumeWhy: resume.why, ...(old?.resumeAt ? { resumeAt: old.resumeAt } : {}), cover, answers, preparedAt: now(),
    ...(old?.approved ? { approved: old.approved } : {}), ...(old?.submitted ? { submitted: old.submitted } : {}), log: old?.log ?? [],
  }, what, now());
}

export interface Progress { done: number; of: number; job: Job }
/**
 * Many roles, `limit` at a time. Each is handed to `save` as soon as it is ready, and a role that
 * cannot be saved does not stop the others. → how many were prepared.
 */
export async function prepareMany(jobs: Job[], ctx: PrepareContext, { limit = 3, save, onStep = () => {}, stopped = () => false }: { limit?: number; save(p: Prepared): Promise<unknown>; onStep?(p: Progress): void; stopped?(): boolean }): Promise<number> {
  let next = 0, done = 0, ok = 0;
  const worker = async () => {
    while (next < jobs.length && !stopped()) {
      const job = jobs[next++];
      if (!job) break;
      try { await save(await prepareOne(job, ctx)); ok++; } catch (err) { console.warn('Quick apply:', err); }
      onStep({ done: ++done, of: jobs.length, job });
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, jobs.length)) }, worker));
  return ok;
}
