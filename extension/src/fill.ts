// Puts an approved application into a form, and says of every box whether it took. How each kind of
// control is worked was tried on real forms on 2027-01-01 (docs/QUICK-APPLY.md, The extension):
//
//   Greenhouse  a page made with React. A box is found by its id, which is the name its public feed
//               gives. Text is set through the input's own setter with an `input` event, or React
//               puts the old value back. A choice is a react-select: focus, the Down key opens it,
//               a click on the option chooses. Several choices are checkboxes beside their words.
//   Lever       a plain form. A box is found by its name. A choice is radio buttons or checkboxes.
//   Both        "Location" only takes a place from a list the form looks up as you type, so that stays yours.
//
// A file is given to the page's own file input, and the page uploads it as if you had picked it.
// Nothing here presses a button that sends, touches a CAPTCHA, or answers what the packet leaves out.

import { sameValue, type FillReport, type Packet, type PacketField, type PacketFile } from '../../web/apply/packet.ts';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
type Box = HTMLInputElement | HTMLTextAreaElement;
/** The page's own way of taking a value: its setter, then the events a person's typing makes. */
function type(el: Box, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}
function attach(input: HTMLInputElement, f: PacketFile): boolean {
  const list = new DataTransfer();
  list.items.add(new File([Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))], f.name, { type: f.type }));
  input.files = list.files;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  return input.files?.length === 1;
}
const key = (el: Element, k: string) => { for (const t of ['keydown', 'keyup']) el.dispatchEvent(new KeyboardEvent(t, { key: k, code: k, bubbles: true, cancelable: true })); };
const mouse = (el: Element, t: string) => el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window, button: 0 }));
const words = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const list = (v: string | string[] | undefined) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const isPhone = (f: PacketField) => /(^|[^a-z])phone|telephone|mobile/i.test(`${f.name} ${f.label}`);

/** null: it took. Else why not, in words. */
type Took = string | null;
const NOT_THERE = 'This box is not on the page', NO_CHOICE = 'The page does not offer this choice', DID_NOT_TAKE = 'The page did not keep it';
/** Both forms take where you live only as a place chosen from a list they look up as you type. Which place is yours to choose. */
const PLACE = 'The form takes a place only from its own list: pick it on the page';

// ---------- Greenhouse ----------
async function ghChoose(input: HTMLInputElement, want: string): Promise<Took> {
  const wrap = input.closest('.select');
  if (!wrap) return NOT_THERE;
  const shown = () => [...wrap.querySelectorAll('.select__single-value, .select__multi-value__label')].map(words);
  if (shown().includes(want)) return null;
  input.focus(); await sleep(150);
  key(input, 'ArrowDown'); await sleep(350);
  const hit = [...document.querySelectorAll('.select__menu .select__option')].find((o) => words(o) === want);
  if (hit) { hit.scrollIntoView({ block: 'nearest' }); for (const t of ['mousemove', 'mousedown', 'mouseup', 'click']) mouse(hit, t); await sleep(300); }
  if (document.querySelector('.select__menu')) { key(input, 'Escape'); await sleep(150); }
  input.blur();
  return shown().includes(want) ? null : hit ? DID_NOT_TAKE : NO_CHOICE;
}
async function ghBoxes(set: Element, want: string[]): Promise<Took> {
  const boxes = [...set.querySelectorAll<HTMLInputElement>('input[type=checkbox], input[type=radio]')];
  const of = (b: HTMLInputElement) => words(set.querySelector(`label[for="${CSS.escape(b.id)}"]`) ?? b.closest('label') ?? b.parentElement?.parentElement);
  for (const w of want) { const b = boxes.find((x) => of(x) === w); if (!b) return NO_CHOICE; if (!b.checked) b.click(); }
  await sleep(200);
  return want.every((w) => boxes.find((x) => of(x) === w)?.checked) ? null : DID_NOT_TAKE;
}
async function greenhouseField(f: PacketField): Promise<Took> {
  if (f.name === 'location') return PLACE;
  const el = document.getElementById(f.name) ?? document.getElementById(`${f.name}[]`);
  if (!el) return NOT_THERE;
  if (f.file) return el instanceof HTMLInputElement && el.type === 'file' ? (attach(el, f.file) ? null : DID_NOT_TAKE) : NOT_THERE;
  if (el instanceof HTMLFieldSetElement) return ghBoxes(el, list(f.value));
  if (el instanceof HTMLInputElement && el.getAttribute('role') === 'combobox') { for (const w of list(f.value)) { const r = await ghChoose(el, w); if (r) return r; } return null; }
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) || Array.isArray(f.value)) return NOT_THERE;
  type(el, f.value ?? '');
  return null;
}
/** After the page has drawn again: is what was typed still there? */
function greenhouseKept(f: PacketField): Took {
  const el = document.getElementById(f.name);
  if (f.file || !(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) || el.getAttribute('role') === 'combobox' || typeof f.value !== 'string') return null;
  return sameValue(el.value, f.value, isPhone(f)) ? null : DID_NOT_TAKE;
}

// ---------- Lever ----------
const named = (name: string) => [...document.getElementsByName(name)];
/** Lever reads a résumé as soon as it is attached and writes what it finds into the boxes. Wait for that, so that your own values come after it. */
async function leverRead(ms = 8000) {
  const end = Date.now() + ms, id = () => (named('resumeStorageId')[0] as HTMLInputElement | undefined)?.value;
  while (Date.now() < end && !id() && !document.querySelector('.resume-upload-success, .resume-upload-failure')) await sleep(250);
  await sleep(400);
}
async function leverField(f: PacketField): Promise<Took> {
  const els = named(f.name), el = els[0];
  if (!el) return NOT_THERE;
  if (f.file) { if (!(el instanceof HTMLInputElement) || el.type !== 'file') return NOT_THERE; if (!attach(el, f.file)) return DID_NOT_TAKE; await leverRead(); return null; }
  if (f.name === 'location') return PLACE;
  if (el instanceof HTMLInputElement && (el.type === 'radio' || el.type === 'checkbox')) {
    const boxes = els.filter((x): x is HTMLInputElement => x instanceof HTMLInputElement), of = (w: string) => boxes.find((b) => b.value === w || words(b.closest('label')) === w);
    for (const w of list(f.value)) { const b = of(w); if (!b) return NO_CHOICE; if (!b.checked) b.click(); }
    return list(f.value).every((w) => of(w)?.checked) ? null : DID_NOT_TAKE;
  }
  if (Array.isArray(f.value)) return NOT_THERE;
  if (el instanceof HTMLSelectElement) {
    const o = [...el.options].find((x) => words(x) === f.value || x.value === f.value);
    if (!o) return NO_CHOICE;
    el.value = o.value; el.dispatchEvent(new Event('change', { bubbles: true }));
    return null;
  }
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) || el.type === 'hidden') return NOT_THERE;
  el.focus(); type(el, f.value ?? ''); el.blur();
  return null;
}
function leverKept(f: PacketField): Took {
  const el = named(f.name)[0];
  if (f.file || f.name === 'location' || !(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) || ['radio', 'checkbox', 'file'].includes(el.type) || typeof f.value !== 'string') return null;
  return sameValue(el.value, f.value, isPhone(f)) ? null : DID_NOT_TAKE;
}

/** Is the form of this hiring system on the page yet? */
export const formIsThere = (system: Packet['system']) => (system === 'greenhouse' ? !!document.getElementById('first_name') : !!document.querySelector('form input[name="name"], form input[name="email"]'));

/**
 * Fills what the packet holds and reads each box back. Files go first: a form may read a résumé and
 * write into the other boxes, and your own values must be the last word. A box that throws is said
 * to have failed, and the others go on.
 */
export async function fillForm(p: Packet): Promise<FillReport> {
  const [one, kept] = p.system === 'greenhouse' ? [greenhouseField, greenhouseKept] : [leverField, leverKept];
  const order = [...p.fields.filter((f) => f.file), ...p.fields.filter((f) => !f.file)], why = new Map<PacketField, Took>();
  for (const f of order) { try { why.set(f, await one(f)); } catch (err) { console.warn(err); why.set(f, DID_NOT_TAKE); } }
  await sleep(700);
  for (const f of order) if (why.get(f) === null) why.set(f, kept(f));
  return { key: p.key, at: new Date().toISOString(), left: p.left,
    filled: p.fields.filter((f) => why.get(f) === null).map((f) => f.label),
    failed: p.fields.filter((f) => why.get(f)).map((f) => ({ label: f.label, why: why.get(f)! })) };
}
