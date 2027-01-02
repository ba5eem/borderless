// What goes to an AI from the free scanners, and what of its answer is shown. Pure.

import { namedIn, skillsIn } from './skillwords.ts';

/** The text without email addresses, web links and phone numbers: an AI needs none of them to judge the words. */
export const withoutContact = (text: string) => text
  .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]')
  .replace(/\bhttps?:\/\/\S+|\bwww\.\S+|\b(?:linkedin|github|gitlab)\.com\/\S+/gi, '[link]')
  .replace(/(?<![\w/])(?:\+|\(?\d)[\d(). \t-]{7,}\d(?!\w)/g, (m) => { const n = m.replace(/\D/g, ''); return n.length < 9 || n.length > 15 || /^(?:19|20)\d\d\D*(?:19|20)\d\d$/.test(m) ? m : '[phone]'; });

const flat = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
const bare = (s: string) => flat(s).replace(/^[•▪◦‣·*–-]\s*/, '');
const numbers = (s: string) => (s.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/,/g, ''));

/** Only the rewrites of a line that is there, and that bring in no number and no skill Borderless knows that the text does not have. */
export function honest<T extends { before: string; after: string }>(text: string, rewrites: T[]): T[] {
  const all = flat(text), known = new Set(numbers(text)), named = namedIn(text);
  return rewrites.filter(({ before, after }) => {
    const b = bare(before), a = bare(after);
    return b.length > 3 && a.length > 3 && a !== b && all.includes(b) && numbers(after).every((n) => known.has(n)) && skillsIn('', after).every(([k]) => named.has(k));
  });
}
