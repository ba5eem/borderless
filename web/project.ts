// "A project to show them" (#443): one thing to build for an employer while its role is open, close
// to what that role does, with the days there are for it. Fixed rules and no AI: the newest role
// that fits what you look for, the tools its title and the employer's stack name, and how long the
// roles this employer took down had been open. With your own key, an AI plans one from the posting.

import { h, fmtDay, usd as money } from './dom.ts';
import { CATEGORIES } from './categories.ts';
import { skillsIn, SKILLS, SKILL_BY_KEY } from './skillwords.ts';
import { projectText } from './prepare.ts';
import { aiName, sentTo } from './llm/providers.ts';
import { redact } from './redact.ts';
import { toast } from './issue.ts';
import type { PaidError, ProjectAsk, ProjectPlan } from './claude.ts';
import type { PrepCompany } from './prepare.ts';
import type { CompanyDetail, Day, DetailPosting, PostingDetail, Profile, SomeProfile } from './types.ts';

const CAT_LABEL: Record<string, string> = Object.fromEntries(CATEGORIES.map((c) => [c.key, c.label]));
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
const s = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Fewer closed roles than this say nothing about how long one stays open. */
export const MIN_CLOSED = 5;
const USUAL = 14, SHORTEST = 3;

/** How long the roles this employer took down in the last 30 days had been open: the middle one, or null for too few. Pure. */
export function openFor(closed: Pick<DetailPosting, 'posted' | 'firstSeen' | 'closedOn'>[]): { days: number; of: number } | null {
  const all = closed.flatMap((j) => { const from = j.posted ?? j.firstSeen; return from && j.closedOn ? [daysBetween(from, j.closedOn)] : []; }).filter((n) => n >= 0).sort((a, b) => a - b);
  return all.length < MIN_CLOSED ? null : { days: all[Math.floor((all.length - 1) / 2)], of: all.length };
}

export interface ProjectBrief {
  role: DetailPosting | null;
  tools: string[];
  what: string;
  /** Days to build in, and whether they come from this employer's closed roles. */
  days: number;
  timing: string;
  steps: { days: string; text: string }[];
}
/** The newest open role that is of a kind you look for, else the newest. Roles that are not for you can be left out first. Pure. */
export function roleToAim(open: DetailPosting[], profile: SomeProfile | null | undefined): DetailPosting | null {
  const wanted = new Set(profile?.categories ?? []), at = (j: DetailPosting) => j.posted ?? j.firstSeen ?? '';
  return [...open].sort((a, b) => Number((b.cats ?? []).some((k) => wanted.has(k))) - Number((a.cats ?? []).some((k) => wanted.has(k))) || at(b).localeCompare(at(a)))[0] ?? null;
}

/** What to build and by when. Pure. */
export function projectBrief(c: PrepCompany, d: CompanyDetail | null | undefined, profile: SomeProfile | null | undefined, today: Day, listed: (j: DetailPosting) => boolean = () => true): ProjectBrief {
  const open = (d?.open ?? []).filter((j) => j.state !== 'closed'), fit = open.filter(listed);
  const role = roleToAim(fit.length ? fit : open, profile);
  const wanted = profile?.categories ?? [], cats = role?.cats ?? Object.keys(c.cats ?? {});
  const cat = cats.find((k) => wanted.includes(k)) ?? cats[0] ?? wanted[0] ?? null;
  // Tools the role names come first, then the ones you share with the employer's stack.
  const label = (k: string) => SKILL_BY_KEY.get(k)!, mine = new Set((profile?.stack ?? []).map((x) => x.toLowerCase()));
  const named = skillsIn(role?.title).map(([k]) => label(k)).filter((x) => x.kind === 'tool').map((x) => x.label);
  const shared = (c.tech ?? []).filter((t) => mine.has(t.toLowerCase())), rest = c.tech ?? [];
  const isTool = (t: string) => rest.includes(t) || SKILLS.some(([, l, kind]) => l === t && kind === 'tool');
  const tools = [...new Map([...named, ...shared, ...(named.length || shared.length ? [] : rest.slice(0, 1))].filter(isTool).map((t) => [t.toLowerCase(), t])).values()].slice(0, 2);

  const since = role ? Math.max(0, daysBetween(role.posted ?? role.firstSeen, today)) : 0, usual = openFor(d?.closed ?? []);
  const left = usual ? usual.days - since : null;
  const days = left === null ? USUAL : Math.min(USUAL, Math.max(SHORTEST, left));
  const posted = role ? `${role.posted ? 'Posted' : 'First seen'} ${since === 0 ? 'today' : `${s(since, 'day')} ago`}. ` : 'No role is open now, so there is time. ';
  const timing = posted + (usual
    ? `The ${usual.of} roles they took down in the last 30 days had been open about ${s(usual.days, 'day')}, ${!role ? 'so start before one appears.' : left! >= SHORTEST ? `so plan for ${days}.` : 'so this one may close any day: apply now, and build a small version in the days after.'}`
    : `Too few of their roles closed lately to say how long this one stays open. ${s(days, 'day')} is a guess: if it is the job you want, apply first and send the project after.`);
  const core = Math.max(1, Math.round(days * 0.2)), build = Math.max(core + 1, Math.round(days * 0.7));
  const span = (a: number, b: number) => (a >= b ? `Day ${b}` : `Days ${a}–${b}`);
  return { role, tools, what: projectText(cat, c.name, tools.join(' and ')), days, timing, steps: [
    { days: span(1, core), text: `Use what ${c.name} makes and read the posting. Write down the one problem you will solve, in a sentence.` },
    { days: span(core + 1, build), text: 'Make the smallest version that works from start to end, then the one part they would look at most closely.' },
    { days: span(build + 1, days), text: 'Put it where they can open it, explain your choices on one page, and add the link to your résumé and letter.' },
  ] };
}
/** The section's one line. */
export const projectKey = (b: ProjectBrief, c: Pick<PrepCompany, 'name'>) => (b.role ? `For “${b.role.title}”, in ${s(b.days, 'day')}` : `Something ${c.name} could use, before a role opens`);

const plans = new Map<string, ProjectPlan & { usd: number }>(); // company and role → the AI's plan, for this visit
export interface ProjectOptions { profile?: Profile | null; getKey?: () => string; addSpend?: (usd: number) => unknown }

/** The section's content. */
export function projectBlock(c: PrepCompany, d: CompanyDetail | null | undefined, b: ProjectBrief, { profile, getKey = () => '', addSpend = () => {} }: ProjectOptions = {}) {
  const key = `${c.id}:${b.role?.id ?? ''}`, out = h('div', { class: 'prep-ai', 'aria-live': 'polite' });
  const steps = (list: ProjectBrief['steps']) => h('ol', { class: 'pj-steps' }, list.map((x) => h('li', null, h('b', null, x.days), ' ', x.text)));
  const asText = () => {
    const p = plans.get(key), list = (p?.steps ?? b.steps).map((x) => `- ${x.days}: ${x.text}`).join('\n');
    return [`A project for ${c.name}${b.role ? `, role “${b.role.title}” (${b.role.url})` : ''}`, p ? `${p.title}\n${p.what}\n${p.why}` : b.what, b.timing, list, p?.show.length ? `To show:\n${p.show.map((x) => `- ${x}`).join('\n')}` : ''].filter(Boolean).join('\n\n');
  };
  const copy = async () => { try { await navigator.clipboard.writeText(asText()); toast('Copied.'); } catch { toast('Your browser did not allow copying.'); } };
  const show = (p: ProjectPlan & { usd: number }) => out.replaceChildren(h('h3', { class: 'pj-t' }, p.title), h('p', null, p.what), h('p', null, p.why), steps(p.steps.map((x) => ({ ...x, days: /^\d/.test(x.days) ? `Day ${x.days}` : x.days }))),
    p.show.length ? h('div', { class: 'lbl' }, 'To show') : '', p.show.length ? h('ul', { class: 'pj-show' }, p.show.map((x) => h('li', null, x))) : '',
    h('p', { class: 'mut note' }, `Written by ${aiName()} from the posting, this company’s stack and news titles, and your profile · ${money(p.usd)}. Check any fact about the company before you build on it.`));
  const have = plans.get(key);
  if (have) show(have);
  const btn = getKey() && profile ? h('button', { class: 'sg sm', type: 'button', title: `Sends the posting, this company’s stack and news titles and your profile to ${sentTo()}, with your own key (about $0.02)`, onclick: async () => {
    const apiKey = getKey(); // read once: it can go while the answer is on its way (#315)
    if (!apiKey) { out.replaceChildren(h('p', { class: 'mut' }, 'Add your AI key first: ☰ More → ✦ AI.')); return; }
    btn!.disabled = true; out.replaceChildren(h('p', { class: 'mut' }, 'Reading the posting and planning…'));
    const claude = await import('./claude.ts');
    try {
      let posting = '';
      if (b.role) { const r = await fetch(`/api/postings/${encodeURIComponent(b.role.id)}`); if (r.ok) posting = ((await r.json()) as PostingDetail).description ?? ''; }
      const ask: ProjectAsk = { company: c.name, role: b.role?.title ?? null, posting, stack: c.tech ?? [], news: (d?.news ?? []).slice(0, 5).map((n) => n.title), days: b.days };
      const p = await claude.suggestProject(await claude.makeClient(apiKey), profile, ask);
      addSpend(p.usd);
      plans.set(key, p); show(p);
    } catch (err) { if ((err as PaidError | undefined)?.usd) addSpend((err as PaidError).usd!); out.replaceChildren(h('p', { class: 'mut' }, redact((await claude.describeError(err)).text, [apiKey]))); } finally { btn!.disabled = false; }
  } }, `✦ Plan one with ${aiName()}`) : null;
  const kind = b.role?.cats?.map((k) => CAT_LABEL[k]).filter(Boolean)[0];
  return h('div', { class: 'pj' },
    b.role ? h('p', { class: 'mut' }, `For their ${b.role.posted ? 'newest role' : 'role'}: `, b.role.title, kind ? ` · ${kind}` : '', b.role.posted ? ` · ${fmtDay(b.role.posted)}` : '') : null,
    h('p', null, b.what), h('p', null, b.timing), steps(b.steps),
    h('div', { class: 'row-btns' }, btn, h('button', { class: 'sg sm', type: 'button', onclick: copy }, 'Copy the plan')),
    out);
}
