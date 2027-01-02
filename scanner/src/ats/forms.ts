// What an employer's application form asks (#415), for Quick apply: the fields, which are required, and
// the choices of each select. Read only where the hiring system shows it to anyone: Greenhouse in its
// public job feed, Lever on its public application page. The others show their questions only on
// their own page, and that is said instead of guessed (docs/QUICK-APPLY.md).
//
// Only reading: nothing is ever sent to an application form from here. Sending an application takes
// the employer's own key on every one of these systems, and a person's details never reach this server.

import { getJson, getHtml } from '../http.ts';
import { itemAt } from '../sure.ts';
import { htmlToText, decodeEntities } from '../text.ts';
import { TooBusy, turns } from '../turns.ts';
import type { ApplyForm, Day, FormField, NoForm, PostingForm } from '../../../web/types.ts';

/** A posting as the database has it: where it is, and on which board. */
export interface FormRef { id: number; url: string; externalId: string; platform: string; token: string; closed: boolean; trackedUntil?: Day | null }
/** How one hiring system's form is read. */
export interface FormReader {
  from: ApplyForm['from'];
  /** The page a person fills in. */
  applyUrl(ref: FormRef): string;
  read(ref: FormRef): Promise<FormField[]>;
}

const MAX_FIELDS = 200, MAX_OPTIONS = 400;
const plain = (v: unknown, n: number) => htmlToText(decodeEntities(String(v ?? ''))).replace(/\s+/g, ' ').trim().slice(0, n);
const TYPES: Record<string, FormField['type']> = { input_text: 'text', textarea: 'textarea', input_file: 'file', multi_value_single_select: 'select', multi_value_multi_select: 'multiselect' };

interface GhField { name?: string | null; type?: string | null; values?: { label?: string | null }[] | null }
interface GhQuestion { required?: boolean | null; label?: string | null; description?: string | null; fields?: GhField[] | null }
interface GhConsent { requires_consent?: boolean; requires_processing_consent?: boolean; requires_retention_consent?: boolean }
interface GhJob {
  questions?: GhQuestion[] | null; location_questions?: GhQuestion[] | null; demographic_questions?: { questions?: unknown[] | null } | null;
  compliance?: { questions?: GhQuestion[] | null }[] | null; data_compliance?: GhConsent[] | null;
}

/** The fields of a Greenhouse job, from its feed with ?questions=true. Pure. */
export function greenhouseFields(job: GhJob): FormField[] {
  const out: FormField[] = [];
  const add = (q: GhQuestion, group: FormField['group']) => {
    // "Resume/CV" comes as a file and a box to paste into: the file is the one to fill.
    const fields = (q.fields ?? []).flatMap((f) => { const type = TYPES[f?.type ?? '']; return f?.name && type ? [{ name: String(f.name), type, values: f.values }] : []; });
    const f = fields.find((x) => x.type === 'file') ?? fields[0];
    if (!f) return;
    const options = (f.values ?? []).map((v) => plain(v?.label, 200)).filter(Boolean).slice(0, MAX_OPTIONS);
    const help = plain(q.description, 600);
    out.push({ name: f.name, label: plain(q.label, 400) || f.name, type: f.type, required: !!q.required, ...(options.length ? { options } : {}), ...(help ? { help } : {}), group });
  };
  for (const q of [...(job.questions ?? []), ...(job.location_questions ?? [])]) add(q, 'main');
  for (const c of job.compliance ?? []) for (const q of c?.questions ?? []) add({ ...q, required: false }, 'voluntary');
  if (job.demographic_questions?.questions?.length) out.push({ name: 'demographic_questions', label: 'Voluntary questions about you', type: 'select', required: false, group: 'voluntary' });
  if ((job.data_compliance ?? []).some((c) => c?.requires_consent || c?.requires_processing_consent || c?.requires_retention_consent)) {
    out.push({ name: 'data_compliance', label: 'Consent to the employer keeping and using your data', type: 'select', required: true, options: ['I agree'], group: 'main' });
  }
  return out.slice(0, MAX_FIELDS);
}

const attr = (tag: string, name: string) => new RegExp(`\\s${name}=(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag)?.slice(1).find((x) => x !== undefined);
/**
 * The fields of a Lever application page. Each question is an `application-question` block with its
 * label and its control; the employer's own questions are `cards[…][fieldN]`. Pure.
 */
export function leverFields(html: string): FormField[] {
  const at = html.indexOf('id="application-form"');
  const form = (at < 0 ? '' : html.slice(at, html.indexOf('</form>', at) > 0 ? html.indexOf('</form>', at) : undefined)).replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/gi, ' ');
  const eeo = form.search(/class="[^"]*\beeo-section\b/);
  const out: FormField[] = [], seen = new Set<string>();
  let pos = 0;
  for (const block of form.split(/<(?:li|div)\s+class="application-question\b/).slice(1)) {
    const start = form.indexOf(block, pos);
    pos = start < 0 ? pos : start;
    const field = block.search(/class="application-field\b/);
    if (field < 0) continue;
    const head = block.slice(0, block.lastIndexOf('<', field)).replace(/<a\b[\s\S]*?<\/a>/gi, ' '), body = block.slice(field);
    const controls = [...body.matchAll(/<(input|textarea|select)\b[^>]*>/gi)].flatMap((m) => {
      const name = attr(m[0], 'name'), type = (attr(m[0], 'type') ?? '').toLowerCase();
      return name && type !== 'hidden' ? [{ tag: itemAt(m, 1).toLowerCase(), name, type, value: attr(m[0], 'value'), at: m.index }] : [];
    });
    const first = controls[0];
    if (!first || seen.has(first.name)) continue;
    seen.add(first.name);
    const same = controls.filter((c) => c.name === first.name);
    let type: FormField['type'] = 'text', options: string[] = [];
    if (first.tag === 'textarea') type = 'textarea';
    else if (first.tag === 'select') {
      type = 'select';
      const end = body.indexOf('</select>', first.at);
      options = [...body.slice(first.at, end < 0 ? undefined : end).matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/gi)].filter((m) => attr(`<o${m[1]}>`, 'value') !== '').map((m) => plain(m[2], 200));
    } else if (first.type === 'file') type = 'file';
    else if (first.type === 'radio' || first.type === 'checkbox') { type = first.type === 'radio' ? 'select' : 'multiselect'; options = same.map((c) => plain(c.value, 200)); }
    const label = plain(head.slice(head.indexOf('>') + 1).replace(/<span class="required">[\s\S]*?<\/span>/i, ' '), 400);
    options = options.filter(Boolean).slice(0, MAX_OPTIONS);
    const voluntary = (eeo >= 0 && pos > eeo) || /^eeo\[/.test(first.name) || first.name === 'pronouns';
    out.push({ name: first.name, label: label || first.name, type, required: !voluntary && (/class="required"/.test(head) || /\brequired\b/.test(itemAt(body.slice(first.at, first.at + 400).split('>'), 0))), ...(options.length ? { options } : {}), group: voluntary ? 'voluntary' : 'main' });
    if (out.length >= MAX_FIELDS) break;
  }
  return out;
}

const leverApplyUrl = (ref: FormRef) => `${ref.url.replace(/\/+$/, '')}/apply`;
const LEVER_PAGE = /^https:\/\/jobs\.(?:eu\.)?lever\.co\/[\w.-]+\/[\w-]+\/apply$/;
export const FORM_READERS: Record<string, FormReader> = {
  greenhouse: {
    from: 'feed',
    applyUrl: (ref) => ref.url,
    read: async (ref) => greenhouseFields(await getJson(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(ref.token)}/jobs/${encodeURIComponent(ref.externalId)}?questions=true`)),
  },
  lever: {
    from: 'page',
    applyUrl: leverApplyUrl,
    read: async (ref) => {
      // Only Lever's own pages are read: the link comes from its feed, and nothing else is ever followed from here.
      const page = leverApplyUrl(ref);
      if (!LEVER_PAGE.test(page)) throw new Error('Not a Lever application page');
      const { html, cut } = await getHtml(page);
      if (cut) throw new Error('The application page is longer than is read'); // part of a form is not the form (#455)
      const fields = leverFields(html);
      if (!fields.length) throw new Error('No application form on the page');
      return fields;
    },
  },
};

const KEEP_MS = 6 * 3600_000, RETRY_MS = 5 * 60_000, MAX_KEPT = 2000, MAX_AT_ONCE = 4, MAX_WAITING = 20;

/**
 * The forms, kept in memory: one read serves everyone who prepares the same role, for six hours, and
 * a board that did not answer is not asked again for five minutes. At most four are read at a time,
 * so that many visitors here never become many requests there, and twenty more wait. One above that fails with
 * TooBusy and is not kept: nothing was asked, so it says nothing about the form (#549).
 */
export function formAnswers({ readers = FORM_READERS, keepMs = KEEP_MS, retryMs = RETRY_MS, max = MAX_KEPT, now = () => Date.now() }: { readers?: Record<string, FormReader>; keepMs?: number; retryMs?: number; max?: number; now?: () => number } = {}) {
  const kept = new Map<number, { at: number; ok: boolean; made: Promise<PostingForm> }>();
  const turn = turns(MAX_AT_ONCE, MAX_WAITING);
  return (ref: FormRef): Promise<PostingForm> => {
    const base = { id: ref.id, platform: ref.platform, url: ref.url, closed: ref.closed, ...(ref.trackedUntil ? { trackedUntil: ref.trackedUntil } : {}) };
    const none = (why: NoForm): PostingForm => ({ ...base, form: null, why });
    if (ref.closed) return Promise.resolve(none('closed'));
    const reader = Object.hasOwn(readers, ref.platform) ? readers[ref.platform] : null;
    if (!reader) return Promise.resolve(none('unsupported'));
    const old = kept.get(ref.id);
    if (old && now() - old.at < (old.ok ? keepMs : retryMs)) return old.made;
    const mine = { at: now(), ok: true, made: Promise.resolve(none('failed')) };
    mine.made = turn(() => reader.read(ref)).then(
      (fields): PostingForm => ({ ...base, form: { platform: ref.platform, applyUrl: reader.applyUrl(ref), from: reader.from, fields, readAt: new Date(now()).toISOString(), board: ref.token, job: ref.externalId }, why: null }),
      (err) => {
        if (err instanceof TooBusy) { if (kept.get(ref.id) === mine) kept.delete(ref.id); throw err; }
        mine.ok = false; mine.at = now(); console.warn(`Application form of posting ${ref.id}:`, (err as Error).message); return none('failed');
      });
    kept.delete(ref.id);
    kept.set(ref.id, mine);
    for (const id of kept.keys()) { if (kept.size <= max) break; kept.delete(id); }
    return mine.made;
  };
}
export type FormAnswers = ReturnType<typeof formAnswers>;
