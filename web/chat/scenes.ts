// The picture of a job in Chat (#418): one of 16 drawings, by the kind of work, and among those that suit it
// always the same one for the same employer. They show a mood, not the employer.

import { itemAt } from '../sure.ts';

const DIR = '/chat/scenes/';
export const SCENES = ['train', 'pitch', 'hills', 'ghost', 'door', 'planet', 'book', 'peaks', 'projector', 'whale', 'savanna', 'hammock', 'safe', 'stadium', 'lighthouse', 'balloons'] as const;
export type Scene = typeof SCENES[number];

const KINDS: [cats: string, scenes: Scene[]][] = [
  ['swe qa test uat webadm rnd', ['train', 'peaks', 'whale', 'ghost', 'door', 'planet']],
  ['sysadmin cloudadm itm sa impl', ['whale', 'train', 'door', 'peaks']],
  ['cs csup tsup help psup mod', ['lighthouse', 'hammock', 'whale']],
  ['csm tam am onb comm', ['savanna', 'hammock', 'balloons']],
  ['sales tsales se bd', ['stadium', 'pitch', 'balloons']],
  ['pm proj prog opsm bizops sdm tpc wfm tcons', ['pitch', 'train', 'savanna']],
  ['tw docs td ctrain id teach', ['book', 'hills', 'projector']],
  ['dm seo ecom devrel devadv', ['projector', 'balloons', 'stadium']],
  ['aitrain aieval aiqa annot prompt ra da ba opsa entry', ['planet', 'hills', 'peaks', 'book']],
  ['va ea admin recr ta trec', ['hammock', 'savanna', 'balloons', 'hills']],
  ['tns fraud', ['safe', 'door', 'lighthouse']],
];
const ANY: Scene[] = ['balloons', 'hills', 'savanna', 'peaks', 'whale', 'lighthouse'];

/** cats: the kinds of work read from the title. who: the employer's id or name. */
export function sceneOf(cats: string[] | null | undefined, who: string): Scene {
  const own = (cats ?? []).map((c) => KINDS.find(([k]) => k.split(' ').includes(c))?.[1]).find(Boolean) ?? ANY;
  let n = 0;
  for (const ch of who) n = (n * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return itemAt(own, n % own.length);
}
export const sceneUrl = (s: Scene) => `${DIR}${s}.svg`;
