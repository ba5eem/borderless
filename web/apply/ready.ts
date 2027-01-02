// Whether an application is ready to send (#415), which résumé goes with it, and whether you applied
// to the role before. Fixed rules, no AI. Each role ends in one of four lists:
//
//   ready        every required field has a value, and there is a résumé
//   input        the form was read, and something in it still needs you
//   manual       the hiring system shows its questions only on its own page: your details and files are ready, the rest is done there
//   unsupported  no link, a closed role, or an application page Borderless cannot tell anything about

import { notOpen } from '../links.ts';
import { skillsIn } from '../skillwords.ts';
import { sameRoles } from '../tracker.ts';
import { NEEDED, detailsMissing } from './details.ts';
import { WORK, blocks, fill, markOf, type Filled } from './fill.ts';
import { SYSTEMS } from './systems.ts';
import type { Doc, JobRecord } from '../types.ts';
import type { Details, NoFormWhy, Prepared, SavedAnswer } from './types.ts';

export type Status = 'ready' | 'input' | 'manual' | 'unsupported' | 'submitted';
export const STATUS: [Status, label: string, what: string][] = [
  ['ready', 'Ready to send', 'Everything the form requires is there. Read it, then open the form and send it on the employer’s page.'],
  ['input', 'Needs your input', 'The form was read, and something in it is still yours to answer.'],
  ['manual', 'Finish on the employer’s page', 'Your details and files are ready. Its questions show only on its own page.'],
  ['unsupported', 'Cannot be prepared here', 'No link to apply, a closed role, or an application page Borderless knows nothing about.'],
  ['submitted', 'Sent', 'You sent these and said so here.'],
];
/** ok: done. todo: stands in the way. note: worth knowing, and not in the way. */
export interface Check { key: 'details' | 'resume' | 'cover' | 'questions' | 'work' | 'form' | 'applied'; state: 'ok' | 'todo' | 'note'; text: string }
export interface Readiness { status: Status; checks: Check[]; filled: Filled[]; mark: string; /** You approved it, and nothing changed since. */ approved: boolean }
export interface ReadyContext {
  details: Partial<Details>;
  /** Which of the details were read from your résumé or profile, and where (details.ts knownDetails). */
  found?: Partial<Record<keyof Details, string>>;
  answers: Record<string, SavedAnswer>;
  doc(id: string | null | undefined): Doc | null;
  /** The application you already made for this role, if any. */
  applied?: JobRecord | null;
}

/** Why there is no form, in words. */
export function noFormText(p: Pick<Prepared, 'noForm' | 'system'>): string {
  const s = p.system && Object.hasOwn(SYSTEMS, p.system) ? SYSTEMS[p.system] : null;
  const why: Record<NoFormWhy, string> = {
    unsupported: s && s.reads === 'details' ? `${s.name}: ${s.readsFrom}` : `${s?.name ?? 'Its hiring system'} shows the questions of this role only on its own page.`,
    'not-followed': `This role was not read from the employer’s own board, so its form cannot be read here${s ? `. It is on ${s.name}` : ''}.`,
    failed: `${s?.name ?? 'The hiring system'} did not answer just now. Try again in a few minutes.`,
    closed: 'This role is closed.',
    'no-link': 'There is no link to its application page.',
    'unknown-system': 'The employer takes applications on a page Borderless knows nothing about.',
  };
  return why[p.noForm ?? 'unknown-system'];
}

/** A document and what is in it: editing one by hand keeps its id (#483). Its score is not part of it, nor is the text beside an uploaded file, which does not change the file. Pure. */
const markOfDoc = (id: string | null, d: Doc | null) => (d ? JSON.stringify([id, d.name, d.letter ?? d.resume ?? (d.size ? d.size : d.text)]) : id);
/** An approval given in 1.18.0 or earlier covered the documents by id only: it stands unless one of them was written again since. Pure. */
const writtenSince = (d: Doc | null, at: string) => !!d && (!!d.edited || !d.size) && d.updatedAt > at;
/** The state of one prepared application, worked out from what is saved now. Pure. */
export function readiness(p: Prepared, ctx: ReadyContext): Readiness {
  const resume = ctx.doc(p.resume), cover = ctx.doc(p.cover);
  const filled = p.form ? fill(p.form, { details: ctx.details, found: ctx.found, answers: ctx.answers, given: p.answers, resume, cover, job: p.job }) : [];
  const checks: Check[] = [], lack = detailsMissing(ctx.details);
  checks.push(resume ? { key: 'resume', state: 'ok', text: `Résumé: ${resume.name}. ${p.resumeWhy}`.trim() } : { key: 'resume', state: 'todo', text: 'No résumé to send yet. Add one in Résumés & letters.' });
  const asksCover = filled.find((x) => x.kind === 'cover');
  if (cover) checks.push({ key: 'cover', state: 'ok', text: `Cover letter: ${cover.name}.` });
  else if (asksCover?.field.required) checks.push({ key: 'cover', state: 'todo', text: 'This form requires a cover letter, and there is none for this role yet.' });
  else checks.push({ key: 'cover', state: 'note', text: p.form && !asksCover ? 'This form has no place for a cover letter.' : 'No cover letter for this role yet. It is optional here.' });
  // With a form, its own boxes say what is missing: typing a name there is enough (#429).
  const read = p.form ? filled.filter((x) => x.from === 'found').length : NEEDED.some((k) => ctx.found?.[k]);
  if (!p.form && lack.length) checks.push({ key: 'details', state: 'todo', text: `Your details lack: ${lack.join(', ')}.` });
  else if (read) checks.push({ key: 'details', state: 'note', text: p.form ? `${read} ${read === 1 ? 'box was' : 'boxes were'} filled in from your résumé and profile. Check ${read === 1 ? 'it' : 'them'}.` : 'Your name and email were read from your résumé. Check them.' });
  else if (!p.form) checks.push({ key: 'details', state: 'ok', text: 'Your name and email are in your details.' });
  if (p.form) {
    const asked = filled.filter((x) => x.field.required && x.from !== 'yours' && x.kind !== 'resume' && x.kind !== 'cover'), open = asked.filter(blocks);
    const confirm = open.filter((x) => x.from === 'inferred').length, need = open.length - confirm;
    checks.push(open.length ? { key: 'questions', state: 'todo', text: [need ? `${need} required ${need === 1 ? 'field needs' : 'fields need'} your answer` : '', confirm ? `${confirm} ${confirm === 1 ? 'suggestion waits' : 'suggestions wait'} for your yes` : ''].filter(Boolean).join(', and ') + '.' }
      : { key: 'questions', state: 'ok', text: `All ${asked.length} required fields are filled in.` });
    const work = filled.filter((x) => WORK.has(x.kind) && x.field.type !== 'text' && x.field.type !== 'textarea');
    if (work.length) checks.push(work.some((x) => x.from === 'missing' || x.from === 'inferred') ? { key: 'work', state: work.some(blocks) ? 'todo' : 'note', text: 'It asks about your right to work. That answer is only ever yours.' } : { key: 'work', state: 'ok', text: 'Your right to work: answered by you.' });
    const theirs = filled.filter((x) => x.from === 'yours').length;
    if (theirs) checks.push({ key: 'form', state: 'note', text: `${theirs} ${theirs === 1 ? 'question is' : 'questions are'} left for you on the employer’s page: consent, and voluntary ones about who you are.` });
  } else checks.push({ key: 'form', state: 'note', text: noFormText(p) });
  if (p.trackedUntil && !p.submitted) checks.push({ key: 'form', state: 'note', text: `${notOpen(null, p.trackedUntil)}. Check on the employer’s page first.` });
  if (ctx.applied && !p.submitted) checks.push({ key: 'applied', state: 'todo', text: 'You already applied to this role.' });
  const mark = markOf(p.url, filled, markOfDoc(p.resume, resume), markOfDoc(p.cover, cover)), ok = p.approved;
  const approved = !!ok && (ok.mark === mark || (ok.mark === markOf(p.url, filled, p.resume, p.cover) && !writtenSince(resume, ok.at) && !writtenSince(cover, ok.at)));
  const gone = !p.url || p.noForm === 'closed' || p.noForm === 'no-link' || p.noForm === 'unknown-system';
  const status: Status = p.submitted ? 'submitted' : gone ? 'unsupported' : !p.form ? 'manual' : checks.some((c) => c.state === 'todo' && c.key !== 'applied') ? 'input' : 'ready';
  return { status, checks, filled, mark, approved };
}

/** What to do now for one application: one thing at a time, in the order of the page (#429). */
export interface NextStep { do: 'resume' | 'cover' | 'details' | 'field' | 'send' | 'none'; /** 1 the résumé, 2 the form, 3 sending it. */ step: 1 | 2 | 3; text: string; /** The field to answer, by its name in the form. */ field?: string; /** How many things are still yours to do before it can be sent. */ left: number }
export function nextStep(p: Prepared, s: Readiness): NextStep {
  const todo = (k: Check['key']) => s.checks.some((c) => c.key === k && c.state === 'todo');
  const open = s.filled.filter((x) => blocks(x) && x.kind !== 'resume' && x.kind !== 'cover'), left = open.length + ['resume', 'cover', 'details'].filter((k) => todo(k as Check['key'])).length;
  if (p.submitted || !p.url || p.noForm === 'closed' || p.noForm === 'no-link') return { do: 'none', step: 3, text: '', left: 0 };
  if (todo('resume')) return { do: 'resume', step: 1, text: 'Next: choose a résumé', left };
  if (todo('cover')) return { do: 'cover', step: 1, text: 'Next: write the cover letter', left };
  if (todo('details')) return { do: 'details', step: 2, text: 'Next: add your name and email', left };
  const f = open[0], label = f?.field.label.trim() ?? '';
  if (f) return { do: 'field', step: 2, text: `Next: ${f.from === 'inferred' ? 'confirm' : 'answer'} “${label.length > 60 ? `${label.slice(0, 57).trim()}…` : label}”`, field: f.field.name, left };
  return { do: 'send', step: 3, text: 'Looks right: open the employer’s form ↗', left: 0 };
}

type Resume = Pick<Doc, 'id' | 'name' | 'text' | 'forJob' | 'off' | 'general' | 'addedAt' | 'updatedAt'>;
/**
 * The résumé for one role, and why that one: the one already on the application, else one made for
 * this role, else the one of yours that names the most of the skills the posting asks for. Pure.
 */
export function pickResume(key: string, attached: string | null | undefined, resumes: Resume[], posting: { title?: string | null; text?: string | null }): { id: string | null; why: string } {
  const on = resumes.find((d) => d.id === attached);
  if (on) return { id: on.id, why: 'The one you attached to this application.' };
  const made = resumes.filter((d) => d.forJob === key).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))[0];
  if (made) return { id: made.id, why: 'Made for this role.' };
  const own = resumes.filter((d) => d.text && !d.forJob && !d.off);
  const [only] = own;
  if (!only) return { id: null, why: '' };
  if (own.length === 1) return { id: only.id, why: 'Your only résumé.' };
  const asked = new Set(skillsIn(posting.title ?? '', posting.text ?? '').map(([k]) => k));
  const rank = own.map((d) => ({ d, n: asked.size ? skillsIn('', d.text).filter(([k]) => asked.has(k)).length : 0 }))
    .sort((a, b) => b.n - a.n || Number(!!b.d.general) - Number(!!a.d.general) || String(b.d.addedAt).localeCompare(String(a.d.addedAt)));
  const [best, next] = rank;
  if (!best) return { id: null, why: '' };
  if (asked.size && next && best.n > next.n) return { id: best.d.id, why: `It names ${best.n} of the ${asked.size} skills this posting asks for, the most of your ${own.length} résumés.` };
  return { id: best.d.id, why: best.d.general ? 'Your main résumé.' : 'Your newest résumé.' };
}
/** The cover letter for one role: the one on the application, else one written for this role. A letter to another employer is never used. Pure. */
export function pickCover(key: string, attached: string | null | undefined, covers: Pick<Doc, 'id' | 'forJob' | 'updatedAt'>[]): string | null {
  return covers.find((d) => d.id === attached)?.id ?? covers.filter((d) => d.forJob === key).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))[0]?.id ?? null;
}

/** The application you already made for this role, under this record or another one that is the same role (tracker.ts sameRoles). Pure. */
export function alreadyApplied(key: string, jobs: Record<string, JobRecord> | undefined): JobRecord | null {
  const all = Object.values(jobs ?? {}), me = all.find((r) => r.key === key);
  if (!me) return null;
  if (me.appliedAt) return me;
  const group = sameRoles(all.filter((r) => r.key === key || r.appliedAt)).find((g) => g.some((r) => r.key === key));
  return group?.find((r) => r.appliedAt) ?? null;
}
