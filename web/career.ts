// What you have told Borderless about yourself that your résumés do not say yet (#333), and the skills
// profile it adds up to. Customize résumé asks about the things a posting wants and your résumés do not
// show; a yes, with where you did it, counts as one more source from then on, and a no is not asked again.
// Kept in this browser only. What the numbers add up to: career-stats.ts; the page: career-ui.ts.
//
//   kv 'career' { skills: { [key]: { name, cat, have, where?, at } }, facts: { [key]: { about, text, at } }, ideas?: { … } }

import * as store from './store.ts';
import { keep } from './keeper.ts';
import { SKILLS, skillsIn } from './skillwords.ts';
import type { IsoTime } from './types.ts';

declare module './store.ts' {
  interface KvSchema { career: Career; }
}

/** have: false for "No, I have not", kept so that it is not asked again. where: what you did with it, in your words. */
export interface MySkill { name: string; cat: SkillCat; have: boolean; where?: string; at: IsoTime }
/** Something a résumé leaves out, like the year of a course. */
export interface Fact { about: string; text: string; at: IsoTime }
/** One of the AI's guesses about your search, and how you could test it. based_on: the facts it read. */
export interface Idea { kind: 'strength' | 'gap' | 'opportunity'; text: string; based_on: string[]; test: string }
export interface Career { skills: Record<string, MySkill>; facts: Record<string, Fact>; ideas?: { at: IsoTime; list: Idea[] } }

export const CATS = { code: 'Programming languages', web: 'Frameworks and web', data: 'Data and databases', cloud: 'Cloud and operations', ai: 'AI and machine learning', hardware: 'Hardware and embedded', tool: 'Tools and software', method: 'Skills and methods', language: 'Languages', cert: 'Certificates and training' } as const;
export type SkillCat = keyof typeof CATS;

export const keyOf = (s: unknown) => String(s ?? '').normalize('NFKD').toLowerCase().replace(/\([^)]*\)/g, '').replace(/[^\p{L}\p{N}+#]/gu, '');

// By name, for the ones skillwords.ts knows and the ones it does not.
const GUESS: [cat: SkillCat, re: RegExp][] = [
  ['cert', /\b(?:certifi\w+|certificate|licen[cs]e|degree|diploma|cpa|cfa|pmp|cissp|ccna|itil|bootcamp)\b/i],
  ['hardware', /\b(?:yocto|embedded|firmware|device tree|board|bring-up|driver|drivers|fpga|rtos|arduino|raspberry|iot|uart|i2c|spi|ble|bluetooth|sensor\w*|hardware|robotics|kernel)\b/i],
  ['ai', /\b(?:machine learning|deep learning|llms?|gpt|claude|ai|rag|pytorch|tensorflow|nlp|prompt\w*|agents?)\b/i],
  ['data', /\b(?:sql|postgres\w*|mysql|mongo\w*|redis|kafka|spark|airflow|dbt|snowflake|bigquery|data\w*|etl|warehous\w*|tableau|looker|power ?bi|analytics|elasticsearch)\b/i],
  ['cloud', /\b(?:aws|azure|gcp|google cloud|cloud|kubernetes|k8s|docker|terraform|ansible|linux|ci\/?cd|jenkins|github actions|devops|sre|monitoring|grafana|prometheus|nginx|networking|security|deploy\w*)\b/i],
  ['web', /\b(?:react\w*|vue|angular|svelte|next\.?js|node\.?js|express|django|rails|laravel|spring|graphql|rest|apis?|html|css|tailwind|front-?end|back-?end|web)\b/i],
  ['code', /\b(?:python|javascript|typescript|java|kotlin|swift|ruby|php|rust|go|golang|scala|elixir|bash|shell|perl|matlab|solidity|r|c)\b|c\+\+|c#/i],
];
const SPOKEN = /^(?:english|spanish|french|german|portuguese|italian|dutch|polish|russian|ukrainian|arabic|hebrew|hindi|urdu|farsi|persian|turkish|mandarin|cantonese|chinese|japanese|korean|thai|vietnamese|indonesian|malay|tagalog|filipino|cebuano|swedish|danish|norwegian|finnish|greek|czech|hungarian|romanian)\b/i;
/** Which part of the profile a skill goes in. A first guess: you can move it. Pure. */
export function catOf(name: string): SkillCat {
  if (SPOKEN.test(name.trim())) return 'language';
  const found = GUESS.find(([, re]) => re.test(name));
  if (found) return found[0];
  const known = SKILLS.find(([, label]) => label.toLowerCase() === name.trim().toLowerCase())?.[2];
  return known === 'cert' || known === 'language' || known === 'tool' ? known : 'method';
}

const isObj = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** What was saved, with anything damaged left out. Pure. */
export function cleanCareer(x: unknown): Career {
  const c = isObj(x) ? x : {}, skills: Career['skills'] = {}, facts: Career['facts'] = {};
  for (const [k, s] of Object.entries(isObj(c.skills) ? c.skills : {})) if (isObj(s) && typeof s.name === 'string' && s.name.trim()) skills[k] = { name: s.name, cat: s.cat in CATS ? s.cat as SkillCat : catOf(s.name), have: s.have !== false, ...(typeof s.where === 'string' && s.where.trim() ? { where: s.where } : {}), at: String(s.at ?? '') };
  for (const [k, f] of Object.entries(isObj(c.facts) ? c.facts : {})) if (isObj(f) && typeof f.text === 'string' && typeof f.about === 'string') facts[k] = { about: f.about, text: f.text, at: String(f.at ?? '') };
  const ideas = isObj(c.ideas) && Array.isArray(c.ideas.list) ? { at: String(c.ideas.at ?? ''), list: c.ideas.list.filter((i: unknown) => isObj(i) && typeof i.text === 'string') as Idea[] } : undefined;
  return { skills, facts, ...(ideas ? { ideas } : {}) };
}

/** What you answered about a requirement: yes, no, or not asked yet. Another wording of a known skill is the same one. Pure. */
export function answerFor(c: Career, name: string): MySkill | null {
  const k = keyOf(name);
  if (!k) return null;
  if (c.skills[k]) return c.skills[k];
  const known = new Set(skillsIn('', `${name}, `).map(([x]) => x));
  if (known.size !== 1) return null;
  return Object.values(c.skills).find((s) => { const [first, ...more] = skillsIn('', `${s.name}, `); return !!first && !more.length && known.has(first[0]); }) ?? null;
}

/** The name Claude sees on what you confirmed here, beside your résumés. */
export const CONFIRMED = 'Confirmed by them in Borderless';
/** What you confirmed, as the text of one more source for a résumé or a letter; '' when there is nothing. Pure. */
export function confirmedText(c: Career): string {
  const yes = Object.values(c.skills).filter((s) => s.have);
  return [...yes.filter((s) => s.where).map((s) => `${s.name}: ${s.where}`), yes.some((s) => !s.where) ? `Skills: ${yes.filter((s) => !s.where).map((s) => s.name).join(', ')}` : '', ...Object.values(c.facts).map((f) => f.text)].filter(Boolean).join('\n');
}

export type CareerStore = ReturnType<typeof createCareer>;
/** The saved answers. Read again before each write, so that two tabs keep each other's. */
export function createCareer() {
  let C: Career = { skills: {}, facts: {} }, loaded: Promise<Career> | null = null;
  const listeners = new Set<() => void>(), now = () => new Date().toISOString();
  const load = () => (loaded ??= store.get('kv', 'career').then((x) => (C = cleanCareer(x))).catch(() => C));
  let writing: Promise<unknown> = Promise.resolve();
  function write(fn: (c: Career) => void): Promise<void> {
    const done = load().then(() => keep('career', () => store.update('kv', 'career', (x) => { C = cleanCareer(x); fn(C); return C; }).then(() => queueMicrotask(() => { for (const f of listeners) f(); }))));
    writing = done.catch(() => {});
    return done;
  }
  return {
    load,
    /** Once the last answer is saved: a button can be pressed while the box beside it is still saving. */
    saved: () => writing,
    get data() { return C; },
    /** A yes or a no. An empty `where` keeps what was there. */
    setSkill: (name: string, s: { have: boolean; where?: string; cat?: SkillCat }) => write((c) => {
      const n = name.replace(/\s+/g, ' ').trim().slice(0, 160), k = keyOf(n);
      if (!k) return;
      const where = (s.where ?? c.skills[k]?.where ?? '').replace(/\s+/g, ' ').trim().slice(0, 600);
      c.skills[k] = { name: n, cat: s.cat ?? c.skills[k]?.cat ?? catOf(n), have: s.have, ...(s.have && where ? { where } : {}), at: now() };
    }),
    removeSkill: (name: string) => write((c) => { delete c.skills[keyOf(name)]; }),
    setFact: (about: string, text: string) => write((c) => { c.facts[keyOf(about)] = { about, text: text.trim().slice(0, 300), at: now() }; }),
    removeFact: (about: string) => write((c) => { delete c.facts[keyOf(about)]; }),
    setIdeas: (list: Idea[] | null) => write((c) => { if (list) c.ideas = { at: now(), list }; else delete c.ideas; }),
    onChange: (fn: () => void) => { listeners.add(fn); return () => listeners.delete(fn); },
  };
}
/** The one the page uses. */
export const career = createCareer();
