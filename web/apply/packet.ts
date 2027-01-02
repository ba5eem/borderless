// What Quick apply hands to the Borderless browser extension (extension/, docs/QUICK-APPLY.md): one
// approved application, to be put into the employer's form in this same browser. Only what you
// approved is in it. It never goes to a server: the page gives it to the extension, and the extension
// to the form. The extension fills; pressing the form's own button stays with you.
//
// Pure, and shared by the page (web/apply/ui.ts) and the extension (extension/src/).

import type { FormField } from '../types.ts';
import type { Filled } from './fill.ts';
import type { Prepared } from './types.ts';

/** The name both sides put on their window messages. */
export const CHANNEL = 'borderless-quick-apply';
/** Forms the extension fills. Every other one is filled by hand. */
export const FILLS = ['greenhouse', 'lever'] as const;
export type FillSystem = typeof FILLS[number];
/** A file larger than this is left for you to attach: the packet, with a résumé and a letter, must fit in the 10 MB a browser gives an extension in memory. */
export const MAX_FILE = 3_000_000;
/** How long the extension keeps an application it was handed, when no form of it is filled. Filled, it lets go at once. */
export const KEEP_MS = 30 * 60_000;
/** How long it waits, given back by a filled form that went away, for that form to load again (#580). Less than the 30 seconds a browser lets the extension's background part sit idle, so that its timer still runs. */
export const AGAIN_MS = 20_000;

export interface PacketFile { name: string; type: string; /** base64 */ data: string }
export interface PacketField { name: string; label: string; type: FormField['type']; value?: string | string[]; file?: PacketFile }
export interface Packet {
  v: 1; key: string; title: string; system: FillSystem;
  /** The employer's board and the job on it, as the hiring system names them: the form must be this one. */
  board: string; job: string;
  /** The page to open. */
  url: string;
  fields: PacketField[];
  /** What is not filled here, in words: voluntary questions, consent, and what you left empty. */
  left: string[];
}
export interface FillReport { key: string; filled: string[]; failed: { label: string; why: string }[]; left: string[]; at: string }

/** Page to extension, and back. */
export type FromPage = { channel: typeof CHANNEL; from: 'page' } & ({ type: 'hello' } | { type: 'fill'; packet: Packet });
export type FromExtension = { channel: typeof CHANNEL; from: 'extension' } & ({ type: 'here'; version: string } | { type: 'opened'; key: string } | { type: 'refused'; key: string; why: string } | { type: 'filled'; report: FillReport });

// The .eu hosts are for employers whose data is kept in Europe (#534). extension/manifest.json names the same hosts.
const GREENHOUSE = new Set(['job-boards.greenhouse.io', 'boards.greenhouse.io', 'job-boards.eu.greenhouse.io', 'boards.eu.greenhouse.io']), LEVER = new Set(['jobs.lever.co', 'jobs.eu.lever.co']);
/**
 * Which form an address is: the hiring system, the employer's board and the job. Null for any other
 * page, also for another page of the same site. Pure.
 */
export function formAt(address: string): { system: FillSystem; board: string; job: string } | null {
  let u: URL;
  try { u = new URL(address); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const parts = u.pathname.split('/').filter(Boolean), [board, second, third] = parts;
  if (GREENHOUSE.has(u.hostname)) {
    if (parts[0] === 'embed' && parts[1] === 'job_app') { const board = u.searchParams.get('for'), job = u.searchParams.get('token'); return board && job ? { system: 'greenhouse', board, job } : null; }
    return parts.length === 3 && board && second === 'jobs' && third && /^\d+$/.test(third) ? { system: 'greenhouse', board, job: third } : null;
  }
  if (LEVER.has(u.hostname)) return board && second && (parts.length === 2 || (parts.length === 3 && third === 'apply')) && /^[\w-]{1,80}$/.test(second) ? { system: 'lever', board, job: second } : null;
  return null;
}
const lower = (s: string) => s.toLowerCase();
/** Is this the form the packet was made for? Pure. */
export const sameForm = (p: Pick<Packet, 'system' | 'board' | 'job'>, at: ReturnType<typeof formAt>) => !!at && at.system === p.system && lower(at.board) === lower(p.board) && at.job === p.job;

/**
 * The page the extension opens: the packet's own address when that is the form itself, else the
 * hiring system's own page of the same form (an employer may show the form inside its own site,
 * where the extension does not run). So it only ever opens a form of a system it fills. An address at
 * a European host keeps to it, since an application sent there stays there. Pure.
 */
export function formUrl(p: Pick<Packet, 'system' | 'board' | 'job' | 'url'>): string {
  if (sameForm(p, formAt(p.url))) return p.url;
  const board = encodeURIComponent(p.board), job = encodeURIComponent(p.job);
  let host = ''; try { host = new URL(p.url).hostname; } catch { /* no address: the usual host */ }
  const eu = (GREENHOUSE.has(host) || LEVER.has(host)) && host.includes('.eu.') ? 'eu.' : '';
  return p.system === 'greenhouse' ? `https://job-boards.${eu}greenhouse.io/embed/job_app?for=${board}&token=${job}` : `https://jobs.${eu}lever.co/${board}/${job}/apply`;
}

/** A phone number is the same when its digits are: forms write it their own way. Pure. */
export const sameValue = (a: string, b: string, phone = false) => (phone ? a.replace(/\D/g, '') === b.replace(/\D/g, '') && /\d/.test(a) : a.replace(/\r\n/g, '\n').trim() === b.replace(/\r\n/g, '\n').trim());

/** Why an application cannot be handed over, in words; null when it can. Pure. */
export function cannotFill(p: Prepared, approved: boolean): string | null {
  if (p.submitted) return 'It is marked as sent.';
  if (!approved) return 'Read it first and press “Looks right”: only what you approved is filled in.';
  if (!p.form) return p.system && !(FILLS as readonly string[]).includes(p.system) ? 'The extension does not fill this hiring system’s form.' : 'Its questions are not read here, so there is nothing to match to its boxes.';
  if (!(FILLS as readonly string[]).includes(p.form.platform)) return 'The extension does not fill this hiring system’s form.';
  if (!boardOf(p)) return 'Prepare it again: it was prepared before Borderless kept which form it is.';
  return null;
}
const boardOf = (p: Prepared) => (p.form?.board && p.form.job ? { board: p.form.board, job: p.form.job } : formAt(p.form?.applyUrl ?? ''));

/**
 * The packet of an approved application: what goes into a box and is yours, read from your own
 * résumé, or written here from your files. What only waits as a suggestion, what is empty and what belongs on the employer's
 * page are named in `left`, never filled. files: the bytes of the résumé and the letter, by document.
 */
export function packetOf(p: Prepared, filled: Filled[], approved: boolean, files: Record<string, PacketFile | null>): Packet | null {
  const at = boardOf(p);
  if (cannotFill(p, approved) || !p.form || !at || !p.url) return null;
  const fields: PacketField[] = [], left: string[] = [];
  for (const x of filled) {
    const f = x.field, value = x.value, sure = value !== null && (x.from === 'verified' || x.from === 'generated' || x.from === 'found');
    if (!sure) { left.push(x.held === undefined ? f.label : `${f.label} (you left it empty)`.slice(0, 600)); continue; }
    if (f.type === 'file') {
      const file = x.doc ? files[x.doc] : null;
      if (file && file.data.length * 0.75 <= MAX_FILE) fields.push({ name: f.name, label: f.label, type: f.type, file }); else left.push(f.label);
    } else fields.push({ name: f.name, label: f.label, type: f.type, value });
  }
  return { v: 1, key: p.key, title: p.job.title ?? 'A role', system: p.form.platform as FillSystem, board: at.board, job: at.job, url: p.form.applyUrl || p.url, fields, left };
}
