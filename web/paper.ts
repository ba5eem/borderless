// A résumé or a letter as the page it will be (#332), and the same page to change by hand (#335):
// click a line and type. No AI in it: what you type is what the Word file and the PDF say, in the
// order resume-file.ts gives them. Used by Customize résumé, the cover letter box and Résumés & letters.

import { h } from './dom.ts';
import { confirmAction } from './ask.ts';
import { linksIn, ownLink } from './resume-file.ts';
import { sure } from './sure.ts';
import type { Kid } from './dom.ts';
import type { Documents } from './documents.ts';
import type { Doc, LetterParts, ResumeLink, ResumeParts } from './types.ts';
import type { LineKind } from './resume-file.ts';

export interface Parts { resume?: ResumeParts; letter?: LetterParts }
/** One piece of a line you can type in. sep: what the page shows before it, when there is something on both sides. */
interface Bit { label: string; text: string; set(t: string): void; sep?: string; bold?: boolean; /** Words in it that are a link (#566). */ links?: ResumeLink[] }
/** A line of the page. list: the lines it is one of, so that Enter can add one after it and an emptied one can go. */
export interface Row { kind: LineKind; bits: Bit[]; list?: { all: string[]; i: number } }

const trim = (x: string) => x.replace(/\s+/g, ' ').trim();
const split = (t: string, by: RegExp) => t.split(by).map(trim).filter(Boolean);

/** The page as rows, each tied to the part it shows. With `empty`, also the ones with nothing in them yet. Pure. */
export function rowsOf(d: Parts, empty = false): Row[] {
  const out: Row[] = [], bit = <T, K extends keyof T & string>(o: T, k: K, label: string, more: Partial<Bit> = {}): Bit => ({ label, text: String(o[k] ?? ''), set: (t) => { (o as Record<string, unknown>)[k] = t; }, ...more });
  const row = (kind: LineKind, ...bits: Bit[]) => out.push({ kind, bits });
  const list = (kind: LineKind, all: string[], label: string, own: (text: string) => ResumeLink[] | undefined = () => undefined) => all.forEach((text, i) => out.push({ kind, bits: [{ label, text, set: (t) => { all[i] = t; }, ...((links) => (links ? { links } : {}))(own(text)) }], list: { all, i } }));
  const head = (text: string) => row('h', { label: '', text, set() {} });
  const contact = (o: { contact: string[] }) => row('contact', { label: 'Contact details, with | between them', text: o.contact.join(' | '), set: (t) => { o.contact = split(t, /\|/); } });
  if (d.letter) {
    const l = d.letter;
    row('name', bit(l, 'name', 'Your name')); contact(l); row('para', bit(l, 'date', 'Date'));
    list('p', l.to, 'Who it is for'); row('para', bit(l, 'greeting', 'Greeting')); list('para', l.body, 'Paragraph');
    row('para', bit(l, 'closing', 'Closing')); row('p', { label: '', text: l.name, set() {} });
  } else if (d.resume) {
    const r = d.resume;
    row('name', bit(r, 'name', 'Your name')); row('headline', bit(r, 'headline', 'Headline')); contact(r);
    if (r.summary || empty) { head('Summary'); row('p', bit(r, 'summary', 'Summary')); }
    if (r.experience.length) head('Work Experience');
    for (const e of r.experience) {
      row('role', bit(e, 'role', 'Job title'), bit(e, 'company', 'Employer', { sep: ', ' }), bit(e, 'dates', 'Dates', { sep: ' | ' }));
      row('meta', bit(e, 'location', 'Where')); list('li', e.bullets, 'What you did');
    }
    if (r.skills.length) head('Skills');
    for (const g of r.skills) row('skill', bit(g, 'group', 'Kind of skill', { bold: true }), { label: 'Skills, with commas between them', text: g.items.join(', '), set: (t) => { g.items = split(t, /,/); }, sep: ': ' });
    if (r.education.length) { head('Education'); list('p', r.education, 'Education'); }
    for (const s of r.other) if (s.items.length) { row('h', bit(s, 'title', 'Heading')); list('li', s.items, 'Line', (x) => ownLink(s.title, x, r.links)); }
  }
  return empty ? out : out.filter((x) => x.bits.some((b) => b.text.trim()));
}

/** Without the lines you emptied. Pure. */
export function tidyParts(d: Parts): Parts {
  const c = structuredClone(d), full = (xs: string[]) => xs.map(trim).filter(Boolean);
  if (c.letter) { c.letter.to = full(c.letter.to); c.letter.body = full(c.letter.body); }
  if (c.resume) {
    const r = c.resume;
    r.education = full(r.education);
    for (const e of r.experience) e.bullets = full(e.bullets);
    r.experience = r.experience.filter((e) => e.role || e.company || e.bullets.length);
    r.skills = r.skills.filter((g) => g.items.length);
    for (const s of r.other) s.items = full(s.items);
    r.other = r.other.filter((s) => s.items.length);
  }
  return c;
}

/** Text with its addresses as links, as in the files (#505). */
function withLinks(text: string, named?: ResumeLink[]): Kid[] {
  const out: Kid[] = [];
  let i = 0;
  for (const l of linksIn(text, named)) { out.push(text.slice(i, l.at), h('a', { href: l.href, target: '_blank', rel: 'noopener noreferrer' }, l.text)); i = l.at + l.text.length; }
  return [...out, text.slice(i)];
}

const TAG: Record<LineKind, 'h3' | 'h4' | 'p' | 'div'> = { name: 'h3', headline: 'p', contact: 'p', h: 'h4', role: 'p', meta: 'p', p: 'p', para: 'p', skill: 'p', li: 'div' };
/** The page. With `edit`, its lines are changed in `d` as you type; `edit` is called each time. */
export function paper(d: Parts, edit?: () => void): HTMLElement {
  const el = h('article', { class: `paper${edit ? ' edit' : ''}`, 'aria-label': d.letter ? 'Your letter' : 'Your résumé', tabindex: edit ? null : '0' });
  const draw = (focus?: { all: string[]; i: number }) => {
    let at: HTMLElement | null = null;
    el.replaceChildren(...rowsOf(d, !!edit).map((r) => {
      let shown = false;
      const kids = r.bits.flatMap((b): Kid[] => {
        const sep = b.sep && shown && (b.text || edit) ? b.sep : null;
        shown ||= !!b.text || !!edit;
        if (!b.text && !edit) return [];
        if (!edit || !b.label) return [sep, b.bold ? h('b', null, b.text) : h('span', null, withLinks(b.text, b.links))];
        const box = h('span', { class: `pe${b.bold ? ' b' : ''}`, role: 'textbox', 'aria-label': b.label, 'data-empty': b.label, spellcheck: 'true',
          oninput: () => { b.set(trim(box.textContent ?? '')); edit(); },
          onpaste: (e: ClipboardEvent) => { e.preventDefault(); document.execCommand('insertText', false, trim(e.clipboardData?.getData('text/plain') ?? '')); },
          onkeydown: (e: KeyboardEvent) => {
            if (e.key === 'Enter') { e.preventDefault(); if (r.list && !e.isComposing) { r.list.all.splice(r.list.i + 1, 0, ''); edit(); draw({ all: r.list.all, i: r.list.i + 1 }); } }
            else if (e.key === 'Backspace' && r.list && r.list.all.length > 1 && !(box.textContent ?? '').trim()) { e.preventDefault(); r.list.all.splice(r.list.i, 1); edit(); draw({ all: r.list.all, i: Math.max(0, r.list.i - 1) }); }
          } }, b.text);
        box.contentEditable = 'true';
        if (focus && r.list?.all === focus.all && r.list.i === focus.i) at = box;
        return [sep, box];
      });
      return h(TAG[r.kind], { class: `p-${r.kind}` }, kids);
    }));
    const box = at as HTMLElement | null;
    if (box) { box.focus(); const s = getSelection(); s?.selectAllChildren(box); s?.collapseToEnd(); }
  };
  draw();
  return el;
}

export interface PaperBoxOptions { docs: Pick<Documents, 'saveParts' | 'get'>; /** After your changes were saved. */ onSaved?(d: Doc): void; /** Open for typing at once. */ editing?: boolean }
/** The page of a document with “Edit by hand” above it. Saving writes the Word file again; the PDF is made from it when you ask. */
export function paperBox(doc: Doc, { docs, onSaved = () => {}, editing = false }: PaperBoxOptions): HTMLElement {
  const el = h('div', { class: 'paperbox' });
  let work: Parts | null = null, dirty = false;
  const partsOf = (d: Doc): Parts => structuredClone(d.letter ? { letter: d.letter } : { resume: sure(d.resume, 'what is in this document') });
  const now = () => docs.get(doc.id) ?? doc;
  const warn = h('span', { class: 'mut hint', role: 'status' });
  const button = (text: string, onclick: () => unknown, cls = 'sg sm') => h('button', { class: cls, type: 'button', onclick }, text);
  function draw() {
    if (!work) { el.replaceChildren(h('div', { class: 'row' }, button('✎ Edit by hand', () => { work = partsOf(now()); dirty = false; warn.textContent = ''; draw(); el.querySelector<HTMLElement>('.pe')?.focus(); }), h('span', { class: 'mut hint' }, 'This is how it will look. Word may use a slightly different font.')), paper(partsOf(now()))); return; }
    el.replaceChildren(h('div', { class: 'row paper-bar' },
      button('Save changes', async () => {
        if (!work) return;
        try { const d = await docs.saveParts(doc.id, tidyParts(work)); work = null; draw(); onSaved(d); }
        catch (err) { warn.textContent = `Could not save: ${(err as Error).message}`; }
      }, 'sg sm on'),
      button('Cancel', async () => { if (!dirty || await confirmAction('Leave without your changes?', { yes: 'Leave', no: 'Keep editing', danger: true })) { work = null; draw(); } }), warn,
      h('span', { class: 'mut hint' }, 'Click any line and type. Enter adds a line after a bullet or paragraph; an emptied line goes.')),
    paper(work, () => { dirty = true; }));
  }
  if (editing) work = partsOf(now());
  draw();
  return el;
}
