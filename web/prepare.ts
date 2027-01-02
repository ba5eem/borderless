// "Prepare for this employer" (#263): things worth doing before you apply, made from what Borderless
// knows about the company and you. Fixed rules, no AI: what it hires for, the skills its role
// titles and stack name, its latest news, its culture page. With a Claude key, a button asks
// Claude for ideas written for this employer. Nothing leaves the browser without that click.

import { h, ext, fmtDay, safeUrl } from './dom.ts';
import { CATEGORIES } from './categories.ts';
import { skillsIn, SKILLS, SKILL_BY_KEY } from './skillwords.ts';
import { aiName, sentTo } from './llm/providers.ts';
import { redact } from './redact.ts';
import type { EmployerIdeas, PaidError } from './claude.ts';
import type { CompanyDetail, PageRole, Profile, PulseCompany, SomeProfile } from './types.ts';

/** What the ideas need of a company. */
export type PrepCompany = Pick<PulseCompany, 'id' | 'name'> & Partial<PulseCompany>;
export interface Idea { key: string; title: string; text: string; url?: string | null; link?: string }
export interface PrepareOptions { profile?: Profile | null; getKey?: () => string; addSpend?: (usd: number) => unknown }

const CAT_LABEL = Object.fromEntries(CATEGORIES.map((c) => [c.key, c.label]));

// A small thing to build or write per kind of role: something to show, done in a week or two.
const PROJECT: [kinds: RegExp, idea: (company: string, tools?: string) => string][] = [
  [/^(swe|cloudadm|sysadmin|sa|qa|test)$/, (c, s) => `Build a small tool around ${c}'s product or public API${s ? ` with ${s}` : ''}: one real problem, tests, a README that explains the choices. A finished small thing beats a large half-done one.`],
  [/^(cs|csup|tsup|help|csm|onb|impl)$/, (c) => `Pick three questions ${c}'s customers ask in public (forums, reviews, its help center) and write the help article or reply you would send for each.`],
  [/^(tw|docs|td|ctrain)$/, (c) => `Rewrite one page of ${c}'s public docs or help center, and note in a few lines what you changed and why.`],
  [/^(sales|tsales|se|bd|am|tam)$/, (c) => `Write a one-page account plan: who ${c} should sell to next, the problem it solves for them, and the first message you would send.`],
  [/^(pm|proj|prog|opsm|bizops|itm|tcons)$/, (c) => `Write a two-page brief for one improvement to ${c}'s product or process: the problem, what you would try first, and how you would know it worked.`],
];
/** What to make for a kind of role at one employer. Shared with project.ts. */
export const projectText = (cat: string | null, company: string, tools?: string) => (PROJECT.find(([re]) => cat && re.test(cat))?.[1] ?? ANY_PROJECT)(company, tools);
const ANY_PROJECT = (c: string) => `Make one short piece of work a person at ${c} could use tomorrow: a review of something public, a sample of your work on their subject, or a before and after.`;

/** Ideas for one employer: [{ key, title, text, url?, link? }]. Pure. */
export function prepIdeas(c: PrepCompany, d: CompanyDetail | null | undefined, profile: SomeProfile | null | undefined): Idea[] {
  const out: Idea[] = [];
  const open: PageRole[] = d?.open ?? d?.page?.roles ?? [];
  const wanted = new Set(profile?.categories ?? []);
  const count: Record<string, number> = {};
  for (const j of open) for (const k of j.cats ?? []) count[k] = (count[k] ?? 0) + 1;
  for (const [k, n] of Object.entries<number>(open.length ? {} : c.cats ?? {})) count[k] = n;
  // What you look for first, else what it hires for most.
  const cats = Object.keys(count).sort((a, b) => Number(wanted.has(b)) - Number(wanted.has(a)) || (count[b] ?? 0) - (count[a] ?? 0));
  const top = cats[0] ?? [...wanted][0] ?? null;

  const stack = (profile?.stack ?? []).map((x) => String(x).toLowerCase());
  const asked = new Map<string, number>(); // skill label → roles naming it in the title
  for (const j of open) for (const [k] of skillsIn(j.title)) { const l = SKILL_BY_KEY.get(k)?.label; if (l) asked.set(l, (asked.get(l) ?? 0) + 1); }
  for (const t of c.tech ?? []) if (![...asked.keys()].some((l) => l.toLowerCase() === t.toLowerCase())) asked.set(t, 0);
  const mineHas = (l: string) => stack.some((s) => s === l.toLowerCase() || l.toLowerCase().replace(/\.js$/, '') === s.replace(/\.?js$/, ''));
  const names = [...asked.keys()];
  const isTool = (l: string) => (c.tech ?? []).includes(l) || SKILLS.some(([, label, kind]) => label === l && kind === 'tool');
  const both = names.filter(mineHas), gaps = names.filter((l) => !mineHas(l));

  const news = (d?.news ?? []).find((n) => safeUrl(n.url));
  if (news) out.push({ key: 'news', title: 'Read their latest news', text: `${news.title}${news.day ? ` (${fmtDay(news.day)})` : ''}. Use one line of it to say why you are writing now.`, url: news.url, link: 'Read it' });
  if (c.culture || c.site) out.push({ key: 'culture', title: 'Learn how they work', text: 'Note two things they say about how they work, and one time you worked that way. That is most of a good cover letter.', url: c.culture ?? c.site, link: c.culture ? 'About and culture' : 'Website' });
  out.push({ key: 'project', title: `A portfolio piece${top ? ` for ${CAT_LABEL[top] ?? 'this work'}` : ''}`, text: projectText(top, c.name, (both.filter(isTool).slice(0, 2).join(' and ')) || names.find(isTool)) });
  if ((c.tech?.length || top === 'swe') && profileIsTechnical(profile, top)) {
    out.push({ key: 'oss', title: 'Contribute to their open source', text: `Look for ${c.name}'s public repositories. A documentation fix or a well-described bug is a fair start, and a maintainer has then seen your name.`, url: `https://github.com/search?type=repositories&q=${encodeURIComponent(c.name)}`, link: 'Search GitHub' });
  }
  if (gaps.length && stack.length) out.push({ key: 'gap', title: 'Close one gap', text: `Its roles or stack name ${gaps.slice(0, 3).join(', ')}, not in your skills. Pick one, learn enough to use it in your project for them, and say so plainly.` });
  if (both.length) out.push({ key: 'show', title: 'Show what matches', text: `You both list ${both.slice(0, 4).join(', ')}. Have one example with a result ready for each.` });
  if (!open.length) out.push({ key: 'wait', title: 'Nothing open right now', text: 'Watch the employer (★) to see new roles here first, and use the time for your project for them.' });
  return out;
}
const profileIsTechnical = (profile: SomeProfile | null | undefined, top: string | null) => /^(swe|cloudadm|sysadmin|sa|qa|test|tw|docs)$/.test(top ?? '') || (profile?.categories ?? []).some((k) => /^(swe|cloudadm|sysadmin|sa|qa|test)$/.test(k));

const cache = new Map<string, EmployerIdeas>(); // company id → Claude's ideas, for this visit

/** The section's content. ctx: { profile, getKey(), addSpend(usd) }. */
export function prepareBlock(c: PrepCompany, d: CompanyDetail | null | undefined, { profile, getKey = () => '', addSpend = () => {} }: PrepareOptions = {}) {
  const ideas = prepIdeas(c, d, profile).filter((x) => x.key !== 'project'); // it has a section of its own (project.ts, #443)
  const out = h('div', { class: 'prep-ai', 'aria-live': 'polite' });
  const list = (rows: Pick<Idea, 'title' | 'text' | 'url' | 'link'>[]) => h('ul', { class: 'prep' }, rows.map((x) => h('li', null, h('strong', null, x.title), h('span', null, ' ', x.text), x.url ? [' ', ext(x.url, `${x.link} ↗`)] : null)));
  const show = (r: EmployerIdeas) => out.replaceChildren(h('div', { class: 'lbl' }, `From ${aiName()}`), list(r.ideas), h('p', { class: 'mut note' }, `Written by ${aiName()} from this company’s open roles, news titles and your profile · $${r.usd.toFixed(4)}. Check any fact before you use it.`));
  const have = cache.get(c.id);
  if (have) show(have);
  const btn = getKey() && profile ? h('button', { class: 'sg sm', type: 'button', title: `Sends this company’s role titles, stack and news titles with your profile to ${sentTo()}, with your own key (about $0.01)`, onclick: async (e: Event & { currentTarget: HTMLButtonElement }) => {
    const it = e.currentTarget, key = getKey(); // read once: it can go while the answer is on its way (#315)
    if (!key) { out.replaceChildren(h('p', { class: 'mut' }, 'Add your AI key first: ☰ More → ✦ AI.')); return; }
    it.disabled = true; out.replaceChildren(h('p', { class: 'mut' }, 'Thinking about it…'));
    const claude = await import('./claude.ts');
    try {
      const r = await claude.prepareIdeas(await claude.makeClient(key), profile, { company: c.name, roles: (d?.open ?? []).slice(0, 40).map((j) => j.title), stack: c.tech ?? [], news: (d?.news ?? []).slice(0, 5).map((n) => n.title) });
      addSpend(r.usd);
      cache.set(c.id, r); show(r);
    } catch (err) { const usd = (err as PaidError | undefined)?.usd; if (usd) addSpend(usd); out.replaceChildren(h('p', { class: 'mut' }, redact((await claude.describeError(err)).text, [key]))); } finally { it.disabled = false; }
  } }, `✦ Ideas from ${aiName()}`) : null;
  return h('div', null, list(ideas), btn, out);
}
