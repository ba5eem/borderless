// The parts of filling a form that need no form: which box a value is for, which choice is meant, and
// what is said at the end. Pure, so they are tested without a browser (fill.ts works the page with them).

import { sameValue, type FillReport, type Packet, type PacketField } from '../../web/apply/packet.ts';

/** null: it took. Else why not, in words. */
export type Took = string | null;
export const NOT_THERE = 'This box is not on the page', NO_CHOICE = 'The page does not offer this choice', DID_NOT_TAKE = 'The page did not keep it';

/** Text as a person reads it: a page breaks and indents its lines as it likes. */
export const tidy = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
/** The answers of a field: none, one or several. */
export const answers = (v: PacketField['value']): string[] => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
export const isPhone = (f: Pick<PacketField, 'name' | 'label'>) => /(^|[^a-z])phone|telephone|mobile/i.test(`${f.name} ${f.label}`);
/** The choice that is meant, by its words or by the value the form sends for it. Nothing that only looks alike: a near match would be an answer you did not give. */
export const choiceOf = <T extends { text: string; value?: string }>(choices: T[], want: string | undefined): T | undefined => (want === undefined ? undefined : choices.find((c) => c.text === want || c.value === want));
/** Files first: a form may read a résumé and write into the other boxes, and your own values must be the last word. */
export const fillOrder = (fields: PacketField[]) => [...fields.filter((f) => f.file), ...fields.filter((f) => !f.file)];
/** Is what the box holds now what was typed into it? */
export const stillThere = (now: string, f: PacketField): Took => (typeof f.value !== 'string' || sameValue(now, f.value, isPhone(f)) ? null : DID_NOT_TAKE);

/** What is said of the form. A field nobody looked at is never counted as filled. */
export function reportOf(p: Packet, why: Map<PacketField, Took>, at: string): FillReport {
  const of = (f: PacketField): Took => { const took = why.get(f); return took === undefined ? DID_NOT_TAKE : took; };
  return { key: p.key, at, left: p.left, filled: p.fields.filter((f) => of(f) === null).map((f) => f.label),
    failed: p.fields.flatMap((f) => { const w = of(f); return w === null ? [] : [{ label: f.label, why: w }]; }) };
}
