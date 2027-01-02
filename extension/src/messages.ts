// What the parts of the extension say to each other. The page never sees these: it talks to the
// bridge with window messages (web/apply/packet.ts).

import type { FillReport, FillSystem, Packet } from '../../web/apply/packet.ts';

export type ToBackground = { type: 'awake' } | { type: 'fill'; packet: Packet } | { type: 'take' } | { type: 'done'; report: FillReport } | { type: 'back'; packet: Packet };
export type FillAnswer = { ok: true } | { ok: false; why: string };
export type TakeAnswer = { packet: Packet } | { none: true };
export type ToBridge = { type: 'filled'; report: FillReport };

/** From the toolbar popup to the page in front, and what the extension's part there says. Any other page has no such part and does not answer. */
export type ToPage = { type: 'where' } | { type: 'again' };
export type WhereAnswer = { at: 'borderless' } | { at: 'form'; system: FillSystem; title: string | null };

const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
/** Is this a packet as the page makes it? Checked where it arrives: a message is only what it can be shown to be. */
export function isPacket(v: unknown): v is Packet {
  if (!obj(v) || v.v !== 1 || !str(v.key, 400) || !str(v.title, 600) || !str(v.board, 200) || !str(v.job, 200) || !str(v.url, 2000)) return false;
  if (v.system !== 'greenhouse' && v.system !== 'lever') return false;
  if (!/^https:\/\//.test(v.url) || !Array.isArray(v.fields) || v.fields.length > 300 || !Array.isArray(v.left) || v.left.length > 300 || !v.left.every((x) => str(x, 600))) return false;
  return v.fields.every((f) => obj(f) && str(f.name, 400) && str(f.label, 600) && ['text', 'textarea', 'file', 'select', 'multiselect'].includes(String(f.type))
    && (f.value === undefined || str(f.value, 20_000) || (Array.isArray(f.value) && f.value.length <= 400 && f.value.every((x) => str(x, 2000))))
    && (f.file === undefined || (obj(f.file) && str(f.file.name, 300) && str(f.file.type, 200) && str(f.file.data, 6_000_000))));
}
export function isReport(v: unknown): v is FillReport {
  return obj(v) && str(v.key, 400) && str(v.at, 40) && Array.isArray(v.filled) && v.filled.length <= 300 && v.filled.every((x) => str(x, 600)) && Array.isArray(v.left) && v.left.length <= 300 && v.left.every((x) => str(x, 600))
    && Array.isArray(v.failed) && v.failed.length <= 300 && v.failed.every((x) => obj(x) && str(x.label, 600) && str(x.why, 600));
}
