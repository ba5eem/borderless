// Chat (#418): the second way to use Borderless. Each job is a conversation: you ask, it answers from the posting,
// and you keep the job, pass on it or apply, all on the page's own records (tracker.ts), so that Advanced shows the same.
//
// This file draws and listens. What is said without an AI is in answers.ts, what an AI says in ai.ts, which jobs are
// listed in list.ts, what is kept in store.ts.

import { CATEGORIES } from '../categories.ts';
import { jobOfRole, optionsOf, rankOptions, reasonsFor, stageFor } from '../choose.ts';
import { DETAIL_FIELDS, detailsMissing, suggestDetails } from '../apply/details.ts';
import { h, fmtDay, host, safeUrl, usd } from '../dom.ts';
import { hold } from '../modes.ts';
import { whereReason } from '../explain.ts';
import { reachKind } from '../filters.ts';
import { usualKinds } from '../insights.ts';
import { toast } from '../toast.ts';
import { aiName, activeProvider, sentTo } from '../llm/providers.ts';
import { titleMatcher } from '../query.ts';
import { redact } from '../redact.ts';
import { noteAsk } from '../search/metrics.ts';
import { eventsOf, localDay, milestones, outcomeText } from '../tracker.ts';
import { matchSkills } from '../workspace.ts';
import { answer, hello, topicOf, TOPICS } from './answers.ts';
import { icon } from './icons.ts';
import { isKept, isPassed, PAGE, rowsOf, tally, tallyText, TABS } from './list.ts';
import { sceneOf, sceneUrl } from './scenes.ts';
import { createTalks } from './store.ts';
import { HOME } from './talks.ts';
import type { ApplyStore } from '../apply/store.ts';
import type { Details } from '../apply/types.ts';
import type { Option, Posting } from '../choose.ts';
import type { PaidError } from '../claude.ts';
import type { AnswerPart, LookupSource } from '../copilot-tools.ts';
import type { Documents } from '../documents.ts';
import type { Kid } from '../dom.ts';
import type { InsightsStore } from '../insights-store.ts';
import type { Tracker } from '../tracker.ts';
import type { AiLabel, Day, Draft, Fit, Job, JobRecord, OpenRole, PostingBrief, PostingDetail, Profile } from '../types.ts';
import type { JobFactsHere, Said, Topic } from './answers.ts';
import type { Row, Tab } from './list.ts';
import type { Card, Msg } from './talks.ts';

export interface ChatContext {
  ai: {
    readonly data: { open: OpenRole[] | null; candidates: OpenRole[]; error: string }; readonly profile: Profile;
    labelOf(id: number): AiLabel | null | undefined; fitOf(id: number): Fit | null | undefined; refresh(): Promise<void>;
    openPosting(id: number): unknown; openSettings(focus?: string): unknown; openData(): unknown; updateProfile(p: Partial<Profile>): unknown;
  };
  tracker: Tracker;
  docs: Pick<Documents, 'load' | 'list' | 'get' | 'sources' | 'generals' | 'open' | 'save' | 'onChange'>;
  insights: InsightsStore;
  applyStore: ApplyStore;
  src: LookupSource;
  drafts(): Promise<Record<string, Draft>>;
  places(roles: OpenRole[]): Map<number, { place: number }> | null;
  hiddenHere(id: number): boolean;
  companyName(id: string): string;
  asOf(): Day;
  getKey(): string;
  addSpend(usd: number): unknown;
  openPrefs(): unknown;
  openPrep(job: Job): unknown;
  openCover(job: Job): unknown;
  customize(job: Job): unknown;
  /** The looks to choose from; none on a phone. */
  openThemes: (() => unknown) | null;
  /** To the page with everything on it. */
  leave(): void;
}
export type Chat = ReturnType<typeof createChat>;

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const phone = () => matchMedia('(max-width: 820px)').matches;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** The boxes offered in the chat; the rest are in Quick apply. */
const BOXES: (keyof Details)[] = ['firstName', 'lastName', 'email', 'phone', 'city', 'country', 'linkedin', 'website'];
const HOME_ASKS = [['new', 'What came in today?'], ['any', 'Which can I do from anywhere?'], ['pays', 'Which show their pay?'], ['me', 'How am I doing?']] as const;
type HomeAsk = typeof HOME_ASKS[number][0];

export function createChat(ctx: ChatContext) {
  const { ai, tracker, docs, insights } = ctx, talks = createTalks();
  const U = { open: false, at: HOME as string, talk: false, tab: 'all' as Tab, find: '', limit: PAGE, editing: false, asks: false, undo: null as { key: string; title: string; was: JobRecord | null } | null, picked: new Set<string>(), started: false };
  /** The order of the jobs, worked out when the roles or your wishes change and not while you read. */
  let order: Option[] = [], from: unknown[] = [], ranking: Promise<void> | null = null, ready = false;
  const postings = new Map<string, Posting & { url: string | null } | null>();
  const pending = new Map<string, { ctl: AbortController | null; step: string }>();
  const unread = new Set<string>();

  // ---------- the jobs ----------
  async function worked(): Promise<Set<string>> {
    const d = await ctx.drafts().catch(() => ({}));
    return new Set([...insights.data.work.map((w) => w.key), ...Object.keys(d), ...tracker.data.opens.filter((o) => o.kind === 'resume' || o.kind === 'cover').map((o) => o.key)]);
  }
  /** Roles ordered by how close they are to you come a little later, where that is on. */
  const known = (): unknown[] => [ai.data.open, ai.data.candidates, ai.profile, !!ctx.places(ai.data.candidates)];
  const stale = () => { const now = known(); return now.some((x, i) => x !== from[i]); };
  function rank(): Promise<void> {
    if (!ai.data.open || !stale()) return ranking ?? Promise.resolve();
    from = known();
    return ranking = worked().then((done) => {
      const open = ai.data.open;
      if (!open) return;
      const places = ctx.places(ai.data.candidates), profile = ai.profile;
      order = rankOptions(optionsOf({ open, candidates: ai.data.candidates, T: tracker.data, profile, labelOf: (id) => ai.labelOf(id) ?? null, fitOf: (id) => ai.fitOf(id) ?? null, placeOf: (id) => places?.get(id)?.place ?? null,
        isHidden: (j) => tracker.isHidden(j) || (typeof j.id === 'number' && ctx.hiddenHere(j.id)), companyName: ctx.companyName, worked: done }), { profile, usual: insights.data.on ? usualKinds(tracker.data) : {} });
      ready = true;
      // The first time there is something to show: the newest conversation, or the job that fits best.
      if (U.open && !U.talk && !phone() && U.at === HOME && !U.started) start();
    }).catch((err) => { console.warn('Chat:', err); ready = true; }).then(draw);
  }
  const roleOf = (id: number | null | undefined) => (typeof id === 'number' ? ai.data.open?.find((r) => r.id === id) ?? null : null);
  /** One job by its key, wherever it is known from. */
  function rowOf(key: string): Row | null {
    const o = order.find((x) => x.key === key), r = tracker.data.jobs[key] ?? null;
    if (o) return { key, job: o.job, r, option: o };
    const p = roleOf(Number(key)), t = talks.get(key)?.job;
    const job = p ? jobOfRole(p, ctx.companyName) : r ?? t;
    return job ? { key, job: { ...job, ...(r?.url ? { url: r.url } : {}) }, r, option: p ? { job, key, role: p, r, stage: stageFor(r, new Set()), label: ai.labelOf(p.id) ?? null, fit: ai.fitOf(p.id) ?? null, place: null } : null } : null;
  }
  const resumeText = () => docs.sources().use.map((d) => d.text).join('\n\n');
  const skillsOf = (title: string, text: string) => (text ? matchSkills({ title, posting: text, resume: resumeText() }) : null);
  /** Reads the posting, once. One that could not be read is tried again when it is asked about again. */
  async function read(key: string): Promise<void> {
    if (postings.get(key)) return;
    const job = rowOf(key)?.job;
    let d: PostingDetail | null = null;
    if (job && typeof job.id === 'number' && !job.source) try { const r = await fetch(`/api/postings/${job.id}`); if (r.ok) d = await r.json() as PostingDetail; } catch { /* said as not known */ }
    postings.set(key, d && { text: d.description ?? '', facts: d.facts, location: d.location, workplace: d.workplace, closed: !!d.closed_on, skills: skillsOf(d.title, d.description ?? ''), url: safeUrl(d.url) });
  }
  function factsOf(row: Row): JobFactsHere {
    const post = postings.get(row.key), o = row.option, p = o?.role ?? null, title = row.job.title ?? 'a job', hasResume = docs.sources().use.length > 0;
    const placed = p ?? (post ? { location: post.location, workplace: post.workplace, limit: post.facts?.limit ?? null } : null), label = o?.label ?? null;
    return { co: row.job.companyName || 'This employer', title, post, where: whereReason(label, ai.profile, placed), hasResume, r: row.r, firstSeen: p?.firstSeen ?? null, asOf: ctx.asOf(),
      reasons: reasonsFor(o ?? { job: row.job, key: row.key, role: null, r: row.r, stage: 'new', label: null, fit: null, place: null }, post ?? null, { profile: ai.profile, hasResume }) };
  }
  /** The job with its link, for the records. */
  const jobOf = (row: Row): Job => ({ ...row.job, url: safeUrl(row.job.url) ?? postings.get(row.key)?.url ?? null });

  // ---------- talking ----------
  const jobAt = (key: string) => (key === HOME ? null : rowOf(key)?.job ?? null);
  function say(key: string, msgs: Said[]) {
    talks.say(key, jobAt(key), msgs);
    if (key !== U.at || !U.open) unread.add(key);
    draw();
  }
  /** Your words, then a moment of dots, then the reply; in the conversation it was asked in, wherever you are by then. */
  async function reply(key: string, mine: Said | null, back: () => Said[] | Promise<Said[]>) {
    if (pending.has(key)) return;
    U.editing = false;
    if (mine) say(key, [{ ...mine, me: true }]);
    pending.set(key, { ctl: null, step: '' });
    draw();
    const [out] = await Promise.all([Promise.resolve().then(back).catch((err): Said[] => { console.warn('Chat:', err); return [{ t: 'That did not work just now. Try again in a moment.' }]; }), calm() ? null : wait(450)]);
    pending.delete(key);
    if (out.length) say(key, out); else draw();
  }
  function ask(key: string, topic: Topic) {
    const row = rowOf(key);
    if (!row) return;
    const name = TOPICS.find(([k]) => k === topic)?.[1] ?? topic;
    if (topic === 'apply') return reply(key, { t: name, a: topic }, () => applyStart(key));
    return reply(key, { t: name, a: topic }, async () => { await read(key); tracker.open(jobOf(rowOf(key) ?? row), 'read'); return answer(topic, factsOf(rowOf(key) ?? row)); });
  }
  async function applyStart(key: string): Promise<Said[]> {
    await Promise.all([docs.load(), ctx.applyStore.load(), read(key)]);
    const r = rowOf(key)?.r;
    if (r?.appliedAt) return [{ t: `You sent this one${r.appliedAt === 'unknown' ? '' : ` on ${fmtDay(localDay(r.appliedAt))}`}. It is under Applied.` }];
    if (postings.get(key)?.closed) return [{ t: 'The posting has closed, so they may not take applications any more.' }, { t: 'Which résumé would go with it?', k: 'resumes' }];
    return [{ t: resumesFor(key).length ? 'Which résumé should go with it?' : 'You have no résumé here yet. Add one, or go on without it.', k: 'resumes' }];
  }
  const resumesFor = (key: string) => [...docs.list('resume').filter((d) => d.forJob === key), ...docs.generals()].slice(0, 6);
  function pickResume(key: string, id: string | null) {
    const row = rowOf(key);
    if (!row) return;
    return reply(key, { t: id ? docs.get(id)?.name ?? 'This one' : 'Without a résumé' }, () => {
      const job = jobOf(row);
      tracker.touch(job);
      if (id) tracker.setDocs(key, { resume: id });
      return job.url ? [{ t: `Good. Their form is on ${host(new URL(job.url).origin)}. You fill it in and press submit there. I send nothing.`, k: 'form' }]
        : [{ t: 'I have no link to their form: their careers page gives the title only. Look for it on their website. When you have sent it, tell me.', k: 'sent' }];
    });
  }
  function sent(key: string, yes: boolean, words = yes ? 'Yes, sent' : 'Not yet') {
    const row = rowOf(key);
    if (!row) return;
    return reply(key, { t: words }, () => {
      const job = jobOf(row);
      if (yes) { tracker.setApplied(job, true); return [{ t: `Noted, with today’s date${tracker.data.jobs[key]?.docs?.resume ? ' and the résumé you used' : ''}. When they answer, tell me here.` }]; }
      tracker.batch(() => { tracker.clearAsk(key); tracker.setSaved(job, true); });
      return [{ t: 'No problem. I kept it at the top of your list.' }];
    });
  }
  function outcome(key: string, o: 'interview' | 'offer' | 'rejected', words: string) {
    return reply(key, { t: words }, () => {
      tracker.setOutcome(key, o);
      return o === 'interview' ? [{ t: 'That is good news. I noted it. Shall we get you ready for it?', k: 'prep' }] : o === 'offer' ? [{ t: 'Congratulations! I noted it.' }] : [{ t: 'I’m sorry. I noted it, so you can let this one go.' }];
    });
  }

  // ---------- keeping and passing ----------
  /** The list of open jobs has no links: one kept or passed unread gets its own from the posting, so that Advanced can open it. */
  const withLink = (key: string) => { if (!tracker.data.jobs[key]?.url) read(key).then(() => { const row = rowOf(key), url = row && jobOf(row).url; if (row && url && tracker.data.jobs[key] && !tracker.data.jobs[key].url) tracker.restore(key, { ...tracker.data.jobs[key], url }); }); };
  function keep(key: string) {
    const row = rowOf(key);
    if (!row) return;
    const on = !isKept(row.r);
    tracker.batch(() => {
      // One you passed on is yours to decide again.
      if (on && isPassed(row.r)) bringBack(key);
      tracker.setSaved(jobOf(row), on);
    });
    withLink(key);
    announce(on ? `Kept: ${row.job.title}` : `No longer kept: ${row.job.title}`);
  }
  function bringBack(key: string) {
    const r = tracker.data.jobs[key];
    if (r) { const x = structuredClone(r); delete x.decision; tracker.restore(key, x); }
  }
  function pass(key: string) {
    const row = rowOf(key);
    if (!row) return;
    const list = rows().rows, i = list.findIndex((x) => x.key === key), next = list[i + 1] ?? list[i - 1] ?? null, was = row.r ? structuredClone(row.r) : null;
    tracker.batch(() => { tracker.touch(jobOf(row)); tracker.setDecision(key, 'decided'); });
    withLink(key);
    U.undo = { key, title: row.job.companyName || row.job.title || 'the job', was };
    announce(`Passed on ${row.job.title}`);
    if (U.at !== key) draw(); else if (phone()) back(); else go(next?.key ?? HOME);
  }
  function undo() {
    const u = U.undo;
    if (!u) return;
    U.undo = null;
    tracker.restore(u.key, u.was);
    go(u.key);
  }

  // ---------- the conversation with Borderless ----------
  const wished = () => !!ai.profile.categories?.length || !!ai.profile.include?.length, placed = () => !!(ai.profile.citizenship || ai.profile.livesIn);
  const KINDS = 'What kind of work do you want? Pick as many as you like.', PLACE = 'Where are you? Many jobs are open to some countries only, so this saves you reading ones you can’t have.';
  /** What fits you now, and what of it is new. */
  function summary(): Said {
    if (ai.data.error && !ai.data.open) return { t: 'I could not load the jobs just now. Nothing of yours is lost.' };
    if (!ready) return { t: 'I’m looking through the open jobs…' };
    const today = order.filter((o) => o.role?.firstSeen === ctx.asOf()).length;
    return order.length ? { t: `${order.length.toLocaleString('en-US')} open job${order.length === 1 ? ' fits' : 's fit'} what you asked for. ${today ? `${today.toLocaleString('en-US')} came in today.` : 'Nothing new has come in today so far.'}` }
      : { t: 'No open job fits what you asked for right now. Ask for a little more, or look again later: new ones come in every hour.', k: 'prefs' };
  }
  function homeHello(): Said[] {
    const hi: Said = { t: 'Hi, I’m Borderless. Every job in the list is a conversation. Ask it what you want to know, then keep it, pass, or apply.' }, first = talks.get(HOME)?.msgs[0];
    if (first?.a === 'kinds') return [hi, { t: KINDS }];
    if (!first && !wished()) return [hi, { t: KINDS, k: 'kinds' }];
    return [hi, !first && !placed() ? { t: PLACE, k: 'place' } : summary()];
  }
  /** What someone new is asked first is a conversation like the others. */
  async function setUp(words: string, a: 'kinds' | 'place', patch: Partial<Profile>) {
    U.started = true;
    await reply(HOME, { t: words, a }, async () => { if (Object.keys(patch).length) await ai.updateProfile(patch); await rank(); return [a === 'kinds' && !placed() ? { t: PLACE, k: 'place' } : summary()]; });
  }
  const ids = (list: Option[]) => list.slice(0, 8).flatMap((o) => o.role?.id ?? []);
  const withRole = () => order.filter((o): o is Option & { role: NonNullable<Option['role']> } => !!o.role && !isPassed(tracker.data.jobs[o.key]));
  const shown = (list: Option[], all: string, none: string): Said[] => (list.length ? [{ t: list.length > 8 ? `${all} Here are the 8 that fit you best:` : all, roles: ids(list) }] : [{ t: none }]);
  function askHome(k: HomeAsk) {
    return reply(HOME, { t: HOME_ASKS.find(([x]) => x === k)?.[1] ?? '' }, async () => {
      await rank();
      const list = withRole(), many = (n: number, what: string) => `${n.toLocaleString('en-US')} job${n === 1 ? '' : 's'} ${what}.`;
      if (k === 'me') return [{ t: tallyText(tally(tracker.data, talks.data, localDay())) }];
      if (k === 'new') { const x = list.filter((o) => o.role.firstSeen === ctx.asOf()); return shown(x, many(x.length, 'came in today'), 'Nothing new that fits you today so far. I look every hour.'); }
      if (k === 'any') { const x = list.filter((o) => reachKind({ label: o.label, location: o.role.location, workplace: o.role.workplace, limit: o.role.limit }, ai.profile) === 'worldwide'); return shown(x, many(x.length, 'can be done from anywhere'), 'None of the jobs that fit you says it can be done from anywhere.'); }
      const top = list.slice(0, 60);
      if (!top.length) return [{ t: 'There is no job in your list to look at.' }];
      const r = await fetch(`/api/postings/brief?ids=${top.map((o) => o.role.id).join(',')}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const paid = new Set((await r.json() as { postings: PostingBrief[] }).postings.filter((p) => p.facts?.salary).map((p) => p.id)), x = top.filter((o) => paid.has(o.role.id));
      return shown(x, `I read the ${top.length} that fit you best. ${x.length} show${x.length === 1 ? 's' : ''} the pay.`, `I read the ${top.length} that fit you best. None of them shows the pay.`);
    });
  }

  // ---------- free questions ----------
  const aboutMe = () => (activeProvider().noKey ? 'nothing leaves your computer, and it costs nothing' : `it goes to ${sentTo()} and never to Borderless. An answer usually costs a few cents`);
  function send(key: string, text: string) {
    const t = text.trim();
    if (!t || pending.has(key)) return false;
    const set = TOPICS.find(([, n]) => n.toLowerCase() === t.toLowerCase().replace(/\s*\??$/, n.endsWith('?') ? '?' : ''));
    if (key !== HOME && set) { ask(key, set[0]); return true; }
    if (!ctx.getKey()) { byRule(key, t); return true; }
    if (talks.data.ok !== aiName()) {
      say(key, [{ t, me: true }, { t: `${aiName()} can answer that, with your key. I send it your question, ${key === HOME ? 'the jobs it looks up' : 'this posting'}, and your résumé or records when the question is about you: ${aboutMe()}.`, k: 'consent', keep: t }]);
      return true;
    }
    say(key, [{ t, me: true }]);
    askAi(key, t);
    return true;
  }
  /** Without an AI: a set answer when the words are about one, jobs by title, or plainly that it takes an AI. */
  function byRule(key: string, t: string) {
    const needs: Said = { t: key === HOME ? 'No job in your list has those words in its title. To ask me anything in your own words, add an AI key. It is optional, and it stays in this browser.'
      : 'I can’t answer that one by myself. With an AI key I can read the posting for you. Or I keep it as a question for them.', k: 'key', ...(key === HOME ? {} : { keep: t }) };
    if (key === HOME) return reply(key, { t }, async () => {
      await rank();
      const is = titleMatcher(t), x = is ? withRole().filter((o) => is(o.job.title)) : [];
      return x.length ? shown(x, `${x.length} of your jobs ${x.length === 1 ? 'has' : 'have'} that in the title.`, '') : [needs];
    });
    const topic = topicOf(t);
    if (topic === 'apply') return reply(key, { t, a: topic }, () => applyStart(key));
    return reply(key, { t, ...(topic ? { a: topic } : {}) }, async () => { if (!topic) return [needs]; await read(key); const row = rowOf(key); return row ? answer(topic, factsOf(row)) : [needs]; });
  }
  async function askAi(key: string, question: string) {
    const ctl = new AbortController(), apiKey = ctx.getKey(), mine = { ctl, step: 'Thinking…' };
    pending.set(key, mine);
    const release = hold();
    draw();
    let paid = 0, m: typeof import('../claude.ts') | null = null, out: Said[] = [];
    try {
      const [{ askJob }, claude] = await Promise.all([import('./ai.ts'), import('../claude.ts'), key === HOME ? rank() : read(key), docs.load()]);
      m = claude;
      const row = key === HOME ? null : rowOf(key), f = row && factsOf(row), p = postings.get(key);
      ctl.signal.throwIfAborted();
      const began = performance.now();
      const r = await askJob(await claude.makeClient(apiKey), {
        question, src: ctx.src, signal: ctl.signal, before: (talks.get(key)?.msgs ?? []).slice(0, -1).filter((x) => x.k !== 'consent'),
        job: row && f ? { id: row.job.id ?? null, title: f.title, company: f.co, companyId: row.job.company ?? null, location: p?.location ?? row.job.location ?? null, posting: p?.text ?? '', known: f.reasons.filter((x) => x.key !== 'fit').map((x) => `${x.label}: ${x.text}`) } : null,
        onStep: (s) => { paid = s.usd; mine.step = s.tool === 'get_resume' ? 'Reading your résumé…' : s.tool === 'read_postings' ? 'Reading postings…' : s.tool ? 'Looking…' : 'Thinking…'; if (key === U.at) drawWait(); },
      });
      paid = r.usd;
      void noteAsk({ ms: performance.now() - began, ...r.tokens, usd: r.usd, tools: r.tools });
      out = [{ t: r.text, b: r.blocks, usd: r.usd, ...(r.cv ? { cv: true } : {}), ...(r.keep && row ? { keep: question } : {}), ...(!row && r.roles.length ? { roles: r.roles } : {}) }];
    } catch (err) {
      paid = (err as PaidError | undefined)?.usd ?? paid;
      out = [{ t: ctl.signal.aborted ? 'Stopped.' : `${redact(m ? (await m.describeError(err)).text : 'That part of the page could not be loaded.', [apiKey])} The set questions still work.` }];
    }
    if (paid) ctx.addSpend(paid);
    pending.delete(key); release();
    say(key, out);
  }

  // ---------- drawing: the pieces ----------
  const btn = (label: Kid, onclick: () => unknown, cls = 'ct-b', attrs: Record<string, unknown> = {}) => h('button', { class: cls, type: 'button', onclick, ...attrs }, label);
  const picture = (job: Job | null, cls: string) => h('span', { class: `${cls} ct-pic`, 'aria-hidden': 'true', style: { backgroundImage: `url(${job ? sceneUrl(sceneOf(job.cats, job.company ?? job.companyName ?? '')) : '/icon.svg'})` } });
  const openJob = (id: number) => { const key = String(id); if (rowOf(key)) go(key); else toast('That job is no longer open.'); };
  const live = h('div', { class: 'vh', role: 'status' });
  const announce = (t: string) => { live.textContent = t; };

  function part(x: AnswerPart): Kid {
    if (typeof x === 'string') return x;
    if (x.b !== undefined) return h('strong', null, x.b);
    if (x.role !== undefined) return btn(x.name, () => openJob(Number(x.role)), 'ct-l');
    return h('strong', null, x.name);
  }
  function jobCard(id: number): Kid {
    const row = rowOf(String(id));
    if (!row) return null;
    return btn([picture(row.job, 'ct-av'), h('span', null, h('strong', null, row.job.title), h('span', { class: 'ct-sub' }, [row.job.companyName, row.job.location].filter(Boolean).join(' · ')))], () => go(row.key), 'ct-job');
  }
  const bubble = (cls: string, ...kids: Kid[]) => h('div', { class: `ct-m ${cls}` }, ...kids);
  /** One message as it stays in the conversation. What can be pressed under the last one is drawn apart (cardFor). */
  function messageEl(m: Msg, key: string): HTMLElement[] {
    const out: HTMLElement[] = [];
    if (m.me) return [bubble('me', h('span', { class: 'vh' }, 'You: '), m.t)];
    if (m.b) {
      let ul: HTMLUListElement | null = null;
      const box = bubble('it');
      for (const b of m.b) {
        if (b.kind === 'li') { if (!ul) box.append(ul = h('ul')); ul.append(h('li', null, b.parts.map(part))); continue; }
        ul = null;
        box.append(b.kind === 'q' ? h('blockquote', null, b.parts.map(part)) : h('p', null, b.parts.map(part)));
      }
      box.append(h('p', { class: 'ct-meta' }, [aiCost(m.usd ?? 0), m.cv ? 'read your résumé' : null].filter(Boolean).join(' · ')));
      out.push(box);
    } else if (m.t) out.push(bubble('it', m.t));
    if (m.q) out.push(bubble('it q', h('blockquote', null, h('strong', null, `${jobAt(key)?.companyName || 'They'}, in the posting`), m.q)));
    if (m.roles) out.push(h('div', { class: 'ct-jobs' }, m.roles.map(jobCard)));
    if (m.keep && !m.k) out.push(keepBtn(key, m.keep));
    return out;
  }
  const aiCost = (x: number) => (activeProvider().noKey && !x ? 'On your computer' : x ? usd(x) : 'Cost not known');
  function keepBtn(key: string, q: string): HTMLElement {
    const has = talks.get(key)?.asks.includes(q);
    const b: HTMLButtonElement = btn(has ? 'Kept as a question for them' : 'Keep it as a question for them', () => { talks.keepQuestion(key, jobAt(key), q); b.textContent = 'Kept as a question for them'; b.disabled = true; drawHead(); }, 'ct-b', has ? { disabled: true } : {});
    return h('div', { class: 'ct-row' }, b);
  }

  const copyBtn = (value: string, what: string) => btn('Copy', async () => { try { await navigator.clipboard.writeText(value); toast('Copied.'); } catch { toast('Your browser did not allow copying. Select the text and copy it.'); } }, 'ct-l', { 'aria-label': `Copy ${what}` });
  function detailsForm(key: string): HTMLElement {
    const have = ctx.applyStore.data.details, sug = suggestDetails(have, docs.generals(), ai.profile), draft: Partial<Details> = { ...sug.values, ...have };
    return h('form', { class: 'ct-form', 'aria-label': 'Your details', onsubmit: async (e: SubmitEvent) => {
      e.preventDefault();
      const f = new FormData(e.target as HTMLFormElement);
      const next: Partial<Details> = { ...ctx.applyStore.data.details };
      for (const k of BOXES) (next as Record<string, string>)[k] = String(f.get(k) ?? '');
      try { await ctx.applyStore.setDetails(next); } catch { toast('This browser did not save them.'); return; }
      U.editing = false; drawLive(key);
    } },
    DETAIL_FIELDS.filter((f) => BOXES.includes(f.key)).map((f) => h('label', null, f.label, h('input', { name: f.key, type: f.type === 'url' ? 'text' : f.type ?? 'text', autocomplete: f.auto ?? null, maxlength: '300', value: draft[f.key] ?? '' }), sug.from[f.key] ? h('span', { class: 'ct-sub' }, sug.from[f.key]) : null)),
    h('div', { class: 'ct-row' }, h('button', { class: 'ct-b go', type: 'submit' }, 'Save my details'), btn('Cancel', () => { U.editing = false; drawLive(key); })));
  }
  /** What can be pressed under the last message. */
  function cardFor(k: Card, m: Said, key: string): Kid[] {
    const row = key === HOME ? null : rowOf(key);
    if (k === 'resumes') {
      const list = resumesFor(key);
      return [list.length ? h('div', { class: 'ct-files' }, list.map((d) => btn([icon('file'), h('span', null, h('strong', null, d.name), h('span', { class: 'ct-sub' }, d.forJob ? 'Made for this job' : `Added ${fmtDay(localDay(d.addedAt))}`))], () => pickResume(key, d.id), 'ct-file'))) : null,
        h('div', { class: 'ct-row' }, btn('Add a résumé', () => docs.open()), list.length && row ? btn('Make one for this job', () => ctx.customize(jobOf(row))) : null, btn('Go on without one', () => pickResume(key, null)))];
    }
    if (k === 'form' && row) {
      const job = jobOf(row), link = safeUrl(job.url), d = ctx.applyStore.data.details, cv = row.r?.docs?.resume ? docs.get(row.r.docs.resume) : null, have = DETAIL_FIELDS.filter((f) => d[f.key] && f.key !== 'relocate' && f.key !== 'workIn');
      if (U.editing) return [detailsForm(key)];
      return [have.length ? h('details', { class: 'ct-copy', open: !phone() }, h('summary', null, 'Your details, to copy into their form'), h('dl', null, have.map((f) => h('div', null, h('dt', null, f.label), h('dd', null, d[f.key], copyBtn(String(d[f.key]), f.label)))))) : null,
        h('div', { class: 'ct-row' },
          link ? h('a', { class: 'ct-b go', href: link, target: '_blank', rel: 'noopener noreferrer', onclick: () => { tracker.open(job, 'apply'); setTimeout(() => { if (tracker.data.jobs[key]?.askAt) say(key, [{ t: `Did you send it to ${row.job.companyName || 'them'}?`, k: 'sent' }]); }, 700); } }, 'Open their form', icon('out'), h('span', { class: 'vh' }, ' (opens a new tab)')) : h('p', { class: 'ct-sub' }, 'There is no link to their form here. Look for the job on their own site.'),
          cv ? btn('Download the résumé', () => docs.save(cv)) : null, btn('Write a letter', () => ctx.openCover(job)),
          btn(detailsMissing(d).length ? 'Add my details, to copy' : 'Change my details', () => { U.editing = true; drawLive(key); liveEl.querySelector('input')?.focus(); }))];
    }
    if (k === 'sent') return [h('div', { class: 'ct-row' }, btn('Yes, sent', () => sent(key, true), 'ct-b go'), btn('Not yet', () => sent(key, false)))];
    if (k === 'reply') return [h('div', { class: 'ct-row' }, btn('They want to talk', () => outcome(key, 'interview', 'They want to talk')), btn('An offer', () => outcome(key, 'offer', 'An offer')), btn('A no', () => outcome(key, 'rejected', 'A no')))];
    if (k === 'prep' && row) return [h('div', { class: 'ct-row' }, btn('Prepare me', () => ctx.openPrep(jobOf(row)), 'ct-b go'))];
    if (k === 'resume') return [h('div', { class: 'ct-row' }, btn('Add a résumé', () => docs.open(), 'ct-b go'))];
    if (k === 'prefs') return [h('div', { class: 'ct-row' }, btn('Change what I look for', () => ctx.openPrefs(), 'ct-b go'))];
    const words = m.keep;
    if (k === 'key') return [h('div', { class: 'ct-row' }, btn('Add an AI key', () => ai.openSettings('key'), 'ct-b go'), words ? btn('Keep it for them', () => { talks.keepQuestion(key, jobAt(key), words); say(key, [{ t: 'Kept. Your questions for them are at the top.' }]); }) : null)];
    if (k === 'consent') return [h('div', { class: 'ct-row' }, btn('Ask it', () => { if (!ctx.getKey()) { ai.openSettings('key'); return; } talks.allow(aiName()); talks.drop(key, 'consent'); forget(); if (words) askAi(key, words); }, 'ct-b go'), btn('Not now', () => { talks.drop(key, 'consent'); forget(); say(key, [{ t: 'Fine. Nothing was sent.' }]); }))];
    if (k === 'kinds') {
      const count = new Map<string, number>();
      for (const r of ai.data.open ?? []) for (const c of jobOfRole(r, (x) => x).cats ?? []) count.set(c, (count.get(c) ?? 0) + 1);
      const list = CATEGORIES.map((c) => ({ ...c, n: count.get(c.key) ?? 0 })).sort((a, b) => b.n - a.n).slice(0, 18);
      return [h('div', { class: 'ct-row' }, list.map((c) => btn(c.label, () => { if (!U.picked.delete(c.key)) U.picked.add(c.key); drawLive(key); }, 'ct-b', { 'aria-pressed': String(U.picked.has(c.key)) }))),
        h('div', { class: 'ct-row' }, btn(U.picked.size ? `Show me these` : 'Show me everything', () => setUp(U.picked.size ? CATEGORIES.filter((c) => U.picked.has(c.key)).map((c) => c.label).join(', ') : 'Everything', 'kinds', U.picked.size ? { categories: [...U.picked] } : {}), 'ct-b go'))];
    }
    if (k === 'place') return [h('form', { class: 'ct-form', 'aria-label': 'Where you are', onsubmit: (e: SubmitEvent) => {
      e.preventDefault();
      const f = new FormData(e.target as HTMLFormElement), v = (n: string) => String(f.get(n) ?? '').trim();
      const said = [v('lives') && `I live in ${v('lives')}.`, v('citizen') && `Citizen of ${v('citizen')}.`].filter(Boolean).join(' ');
      setUp(said || 'I’d rather not say', 'place', said ? { livesIn: v('lives'), citizenship: v('citizen') } : {});
    } }, h('label', null, 'I live in', h('input', { name: 'lives', autocomplete: 'country-name', maxlength: '80', placeholder: 'Country' })), h('label', null, 'I am a citizen of', h('input', { name: 'citizen', autocomplete: 'off', maxlength: '120', placeholder: 'Country, or several with commas' })),
    h('div', { class: 'ct-row' }, h('button', { class: 'ct-b go', type: 'submit' }, 'That’s me'), btn('I’d rather not say', () => setUp('I’d rather not say', 'place', {}))), h('p', { class: 'ct-sub' }, 'It stays in this browser.'))];
    return [];
  }

  // ---------- drawing: the list ----------
  const search = h('input', { type: 'search', class: 'ct-search', 'aria-label': 'Search your jobs', placeholder: 'Search', oninput: () => { U.find = search.value; U.limit = PAGE; drawList(); } });
  const tabsEl = h('div', { class: 'ct-tabs', role: 'group', 'aria-label': 'Which jobs' }), listEl = h('ul', { class: 'ct-list' }), footEl = h('div', { class: 'ct-foot' });
  const menuHead = h('summary', { 'aria-label': 'Menu' }, icon('more')), menuBody = h('div', null), menu = h('details', { class: 'ct-menu' }, menuHead, menuBody);
  const closeMenu = () => { menu.open = false; };
  function fillMenu() {
    const item = (t: string, fn: () => unknown) => btn(t, () => { closeMenu(); fn(); }, 'ct-item');
    menuBody.replaceChildren(...[item('What I look for', () => ctx.openPrefs()), item('My résumés', () => docs.open()), item('AI key', () => ai.openSettings()), ctx.openThemes ? item('Colours', () => ctx.openThemes?.()) : null, item('My data', () => ai.openData()), h('a', { class: 'ct-item', href: '/privacy' }, 'Privacy')].filter(Boolean) as HTMLElement[]);
  }
  menu.addEventListener('toggle', () => { if (menu.open) fillMenu(); });
  const rows = () => rowsOf({ order, T: tracker.data, tab: U.tab, find: U.find, limit: U.limit, at: U.at });
  function lastWords(key: string, row: Row | null): string {
    const m = talks.get(key)?.msgs.findLast((x) => x.t || x.q);
    return m ? `${m.me ? 'You: ' : ''}${m.t ?? m.q}`.replace(/\*\*|\[\[(?:company|role):[^|\]]*\|?|\]\]/g, '') : row ? row.job.title ?? '' : 'Find jobs, and see how you are doing';
  }
  function rowEl(key: string, row: Row | null): HTMLLIElement {
    const on = key === U.at && (U.talk || !phone()), isNew = row ? !talks.data.seen[key] && !row.r?.opened && !row.r?.appliedAt : false, dot = isNew || unread.has(key), kept = row && isKept(row.r), applied = !!row?.r?.appliedAt;
    const talked = !!talks.get(key)?.msgs.length;
    const el = btn([picture(row?.job ?? null, 'ct-av'), h('span', { class: 'ct-who' }, h('strong', null, row ? row.job.companyName || 'Employer not named' : 'Borderless'), talked && row ? h('span', { class: 'ct-sub' }, row.job.title) : null, h('span', { class: 'ct-last' }, lastWords(key, row))),
      h('span', { class: 'ct-marks' }, applied ? icon('tick', 'Applied') : kept ? icon('heart', 'Kept') : null, dot ? h('i', { class: 'ct-dot', role: 'img', 'aria-label': isNew ? 'New' : 'New answer' }) : null)],
    () => { if (!swiped) go(key); }, 'ct-item-b', { 'aria-current': on ? 'true' : null, 'data-key': key });
    const li = h('li', { class: `${dot ? 'new' : ''}` }, el);
    if (row && !applied) { li.prepend(h('span', { class: 'ct-under', 'aria-hidden': 'true' }, h('span', null, icon('heart'), kept ? 'Kept' : 'Keep'), h('span', null, 'Pass', icon('x')))); swipe(el, key, !!kept); }
    return li;
  }
  /** On a touch screen: right keeps, left passes. Both are buttons in the conversation too. */
  let swiped = false;
  function swipe(el: HTMLElement, key: string, kept: boolean) {
    let x0 = 0, y0 = 0, dx = 0, on = false, id = -1;
    const end = (done: boolean) => {
      if (!on) { id = -1; return; }
      on = false; id = -1;
      const far = Math.abs(dx) > Math.min(120, el.offsetWidth * 0.3);
      el.style.transition = ''; el.style.transform = '';
      // The press that ends a swipe is not a tap.
      swiped = true; setTimeout(() => { swiped = false; }, 50);
      if (done && far) { if (dx > 0) { if (!kept) keep(key); } else pass(key); }
    };
    el.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse' || !e.isPrimary) return; id = e.pointerId; x0 = e.clientX; y0 = e.clientY; dx = 0; on = false; });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      dx = e.clientX - x0;
      if (!on) { if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(e.clientY - y0) * 1.3) return; on = true; el.setPointerCapture(id); el.style.transition = 'none'; }
      el.style.transform = `translateX(${dx}px)`;
      if (el.parentElement) el.parentElement.dataset.way = dx > 0 ? 'keep' : 'pass';
    });
    el.addEventListener('pointerup', () => end(true));
    el.addEventListener('pointercancel', () => end(false));
  }
  function drawList() {
    const { rows: list, more, passed } = rows(), focus = listEl.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.key : null, top = listEl.scrollTop;
    tabsEl.replaceChildren(...TABS.map(([k, n]) => btn(n, () => { U.tab = k; U.limit = PAGE; listEl.scrollTop = 0; drawList(); }, 'ct-tab', { 'aria-pressed': String(U.tab === k) })));
    const none = U.find ? 'None of your jobs match that.' : U.tab === 'kept' ? 'Nothing kept yet. Press Keep on a job you like.' : U.tab === 'applied' ? 'Nothing sent yet.' : U.tab === 'passed' ? 'You passed on nothing.' : ai.data.error && !ai.data.open ? 'The jobs could not be loaded.' : !ready ? 'Looking for jobs that fit you…' : 'No open job fits what you asked for.';
    listEl.replaceChildren(...(U.tab === 'all' && !U.find ? [rowEl(HOME, null)] : []), ...list.map((r) => rowEl(r.key, r)), ...(list.length ? [] : [h('li', { class: 'ct-none' }, none, ai.data.error && !ai.data.open ? btn('Try again', () => ai.refresh(), 'ct-l') : null)]), ...(more ? [h('li', null, btn('Show more', () => { U.limit += PAGE; drawList(); }, 'ct-more'))] : []));
    listEl.scrollTop = top;
    if (focus) listEl.querySelector<HTMLElement>(`[data-key="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
    footEl.replaceChildren(...[U.undo ? h('p', null, `Passed on ${U.undo.title}. `, btn('Undo', undo, 'ct-l')) : null,
      U.tab === 'passed' ? btn('Back to all jobs', () => { U.tab = 'all'; drawList(); }, 'ct-more') : passed ? btn(`See the ${passed} you passed on`, () => { U.tab = 'passed'; U.limit = PAGE; drawList(); }, 'ct-more') : null].filter(Boolean) as HTMLElement[]);
  }

  // ---------- drawing: the conversation ----------
  const headEl = h('header', { class: 'ct-head' }), topEl = h('div', { class: 'ct-top' }), msgsEl = h('div', { class: 'ct-msgs', role: 'log', 'aria-live': 'polite', 'aria-label': 'Conversation' }), waitEl = h('div', { class: 'ct-wait' }), liveEl = h('div', { class: 'ct-live' });
  const scroller = h('div', { class: 'ct-scroll', tabindex: '0' }, topEl, msgsEl, waitEl, liveEl), chipsEl = h('div', { class: 'ct-chips' });
  const input = h('textarea', { class: 'ct-in', rows: '1', maxlength: '2000', enterkeyhint: 'send', onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); } }, oninput: () => grow() });
  const grow = () => { input.style.height = 'auto'; input.style.height = `${Math.min(input.scrollHeight, 160)}px`; };
  const typed = new Map<string, string>();
  function submit() { if (send(U.at, input.value)) { input.value = ''; typed.delete(U.at); grow(); } }
  const form = h('form', { class: 'ct-say', onsubmit: (e: SubmitEvent) => { e.preventDefault(); submit(); } }, input, h('button', { class: 'ct-send', type: 'submit', 'aria-label': 'Send' }, icon('send')));

  /** What the log holds now, so that only what is new is added (and read out). */
  let drawnKey = '', drawnN = 0, drawnTop = '';
  const forget = () => { drawnKey = ''; };
  /** The posting itself: here if Borderless has its text, else on the employer's page. */
  function wholePosting(row: Row, cls: string): HTMLElement | null {
    const id = row.job.id, link = safeUrl(row.job.url);
    if (typeof id === 'number' && !row.job.source) return btn('Whole posting', () => { tracker.open(jobOf(row), 'read'); ai.openPosting(id); }, cls);
    return link ? h('a', { class: cls, href: link, target: '_blank', rel: 'noopener noreferrer' }, 'Whole posting') : null;
  }
  function drawHead() {
    const row = U.at === HOME ? null : rowOf(U.at), asks = talks.get(U.at)?.asks ?? [], r = row?.r, kept = isKept(r), gone = isPassed(r), applied = r?.appliedAt ? [outcomeText(eventsOf(r)) || 'Applied', r.appliedAt === 'unknown' ? '' : fmtDay(localDay(r.appliedAt))].filter(Boolean).join(' · ') : '';
    headEl.replaceChildren(...[btn(icon('back', 'Back to your jobs'), back, 'ct-back'), picture(row?.job ?? null, 'ct-av'),
      h('div', { class: 'ct-name' }, h('h1', { tabindex: '-1' }, row ? row.job.companyName || 'Employer not named' : 'Borderless'), h('p', null, row ? row.job.title : 'Find jobs, and see how you are doing')),
      asks.length ? btn(`${asks.length} to ask them`, () => { U.asks = !U.asks; drawHead(); }, 'ct-l', { 'aria-expanded': String(U.asks) }) : null,
      row && wholePosting(row, 'ct-l ct-whole'),
      applied ? h('span', { class: 'ct-sent' }, icon('tick'), applied) : row ? [btn([icon('heart'), h('span', null, kept ? 'Kept' : 'Keep')], () => keep(row.key), `ct-b ct-keep${kept ? ' on' : ''}`, { 'aria-pressed': String(kept), 'aria-label': kept ? 'Kept' : 'Keep' }),
        gone ? btn('Bring back', () => { bringBack(row.key); draw(); }, 'ct-b') : btn([icon('x'), h('span', null, 'Pass')], () => pass(row.key), 'ct-b', { 'aria-label': 'Pass' })] : null].flat().filter(Boolean) as HTMLElement[],
    ...(U.asks && asks.length ? [h('div', { class: 'ct-asks' }, h('h2', null, 'To ask them'), h('ul', null, asks.map((q) => h('li', null, q, ' ', btn('Remove', () => { talks.dropQuestion(U.at, q); drawHead(); }, 'ct-l', { 'aria-label': `Remove: ${q}` })))), copyBtn(asks.map((q) => `- ${q}`).join('\n'), 'the questions'))] : []));
  }
  function drawTop(key: string) {
    const row = key === HOME ? null : rowOf(key), lines: Said[] = row ? hello(factsOf(row)) : homeHello(), id = JSON.stringify([key, lines]);
    const last = lines.at(-1);
    if (id !== drawnTop) {
      drawnTop = id;
      const pic = row ? h('div', { class: 'ct-scene ct-pic', 'aria-hidden': 'true', style: { backgroundImage: `url(${sceneUrl(sceneOf(row.job.cats, row.job.company ?? row.job.companyName ?? ''))})` } }) : null;
      topEl.replaceChildren(...[pic, ...lines.map((m) => bubble('it', m.t))].filter(Boolean) as HTMLElement[]);
    }
    return last;
  }
  function drawWait() {
    const p = pending.get(U.at);
    waitEl.replaceChildren(...(p ? [bubble('it dots', h('span', { role: 'status' }, h('span', { class: p.ctl ? '' : 'vh' }, p.step || 'Looking…')), h('i'), h('i'), h('i'), p.ctl ? btn('Stop', () => p.ctl?.abort(), 'ct-l') : null)] : []));
  }
  function drawLive(key: string, hi?: Said) {
    const m = talks.get(key)?.msgs.at(-1) ?? hi ?? drawTop(key), applied = key !== HOME && !!tracker.data.jobs[key]?.appliedAt;
    liveEl.replaceChildren(...(m?.k && !pending.has(key) && !(applied && (m.k === 'sent' || m.k === 'form' || m.k === 'resumes')) ? cardFor(m.k, m, key).filter(Boolean) as HTMLElement[] : []));
  }
  function drawChips(key: string) {
    const busy = pending.has(key), r = tracker.data.jobs[key], said = new Set((talks.get(key)?.msgs ?? []).map((m) => m.a)), card = talks.get(key)?.msgs.at(-1)?.k;
    let list: HTMLElement[];
    if (key === HOME) list = [...HOME_ASKS.map(([k, n]) => btn(n, () => askHome(k), 'ct-b')), btn('Change what I look for', () => ctx.openPrefs())];
    else {
      const ms = r?.appliedAt ? milestones(r) : null;
      list = TOPICS.filter(([k]) => !said.has(k) && !(k === 'apply' && ms)).map(([k, n]) => btn(n, () => ask(key, k), `ct-b${k === 'apply' ? ' go' : ''}`));
      if (!ms && said.has('apply') && card !== 'resumes' && card !== 'form' && card !== 'sent') list.push(btn('Help me apply', () => ask(key, 'apply'), 'ct-b go'), ...(r?.askAt ? [btn('I sent it', () => sent(key, true, 'I sent it'))] : []));
      if (ms && !ms.offer && !ms.rejected && card !== 'reply') list.push(btn('They answered', () => reply(key, { t: 'They answered' }, () => [{ t: 'What did they say?', k: 'reply' }])));
      if (ms?.interview && card !== 'prep') list.push(btn('Prepare me', () => { const row = rowOf(key); if (row) ctx.openPrep(jobOf(row)); }, 'ct-b go'));
    }
    const row = key === HOME ? null : rowOf(key), whole = row && wholePosting(row, 'ct-b ct-narrow');
    if (whole) list.push(whole);
    // Nothing to ask while the first questions about you are open.
    const hide = key === HOME && ['kinds', 'place'].includes((talks.get(HOME)?.msgs.at(-1) ?? homeHello().at(-1))?.k ?? '');
    chipsEl.replaceChildren(...(busy || hide ? [] : list));
  }
  function drawTalk() {
    const key = U.at, msgs = talks.get(key)?.msgs ?? [], fresh = key !== drawnKey || msgs.length < drawnN;
    drawHead();
    const hi = drawTop(key);
    if (fresh) { msgsEl.setAttribute('aria-live', 'off'); msgsEl.replaceChildren(...msgs.flatMap((m) => messageEl(m, key))); input.value = typed.get(key) ?? ''; grow(); }
    else for (const m of msgs.slice(drawnN)) for (const el of messageEl(m, key)) { el.classList.add('in'); msgsEl.append(el); }
    const grew = fresh || msgs.length > drawnN;
    drawnKey = key; drawnN = msgs.length;
    drawWait(); drawLive(key, hi); drawChips(key);
    const any = !!ctx.getKey(), what = key === HOME ? (any ? 'Tell me what you are looking for' : 'Search the titles') : any ? 'Ask anything about this job' : 'Ask about this job';
    input.placeholder = what; input.setAttribute('aria-label', what);
    if (fresh) requestAnimationFrame(() => msgsEl.setAttribute('aria-live', 'polite'));
    if (grew || pending.has(key)) requestAnimationFrame(() => scroller.scrollTo({ top: fresh && !msgs.length ? 0 : Math.min(scroller.scrollHeight, lastAsked()), behavior: fresh || calm() ? 'auto' : 'smooth' }));
  }
  /** Where your last words are: a long answer is read from its start. */
  const lastAsked = () => { const el = [...msgsEl.querySelectorAll<HTMLElement>('.me')].at(-1); return el ? scroller.scrollTop + el.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 16 : scroller.scrollHeight; };
  let frame = 0;
  function draw() { if (!U.open || frame) return; frame = requestAnimationFrame(() => { frame = 0; if (U.open) { drawList(); drawTalk(); root.classList.toggle('talk', U.talk); } }); }

  // ---------- moving around ----------
  function go(key: string, { focus = true } = {}) {
    if (input.value.trim()) typed.set(U.at, input.value); else typed.delete(U.at);
    const first = !U.talk;
    U.at = key; U.talk = true; U.started = true; U.editing = false; U.asks = false;
    unread.delete(key);
    if (key !== HOME) { talks.seen(key); if (!postings.has(key)) read(key).then(() => { if (U.at === key) draw(); }); }
    try { sessionStorage.setItem('borderless.chat', key); } catch { /* not kept */ }
    // On a phone the conversation is a screen of its own, and Back leads to the list.
    if (phone() && first && history.state?.chat !== key) history.pushState({ chat: key }, '');
    draw();
    if (focus && phone()) requestAnimationFrame(() => requestAnimationFrame(() => headEl.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true })));
  }
  function back() {
    if (history.state?.chat && history.state.chat !== 'list') history.back(); else toList();
  }
  function toList() { const key = U.at; U.talk = false; draw(); requestAnimationFrame(() => requestAnimationFrame(() => listEl.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true }))); }
  addEventListener('popstate', () => { if (U.open && phone() && U.talk && history.state?.chat === 'list') toList(); });
  /** Where a visit begins on a wide screen: where you were in this tab, or the first job. */
  function start() {
    let key: string | null = null;
    try { key = sessionStorage.getItem('borderless.chat'); } catch { /* none */ }
    if (key && (key === HOME || rowOf(key))) return go(key, { focus: false });
    // Someone new is asked what they want first.
    if (!wished() && !talks.get(HOME)?.msgs.length) return;
    const r = rows().rows[0];
    if (r) go(r.key, { focus: false });
  }
  function onKey(e: KeyboardEvent) {
    if (!U.open || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
    const t = e.target as HTMLElement;
    if (e.key === 'Escape') { if (menu.open) { closeMenu(); menuHead.focus(); } else if (t === input || t === search) t.blur(); return; }
    if (t.matches('input, textarea, select, [contenteditable]')) return;
    const list = rows().rows.map((r) => r.key), all = U.tab === 'all' && !U.find ? [HOME, ...list] : list, i = all.indexOf(U.at);
    const step = e.key === 'ArrowDown' ? all[i + 1] : e.key === 'ArrowUp' ? all[i - 1] : undefined;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (phone() || scroller.contains(t)) return;
      e.preventDefault();
      if (step) { go(step); requestAnimationFrame(() => requestAnimationFrame(() => { const b = listEl.querySelector<HTMLElement>(`[data-key="${CSS.escape(step)}"]`); b?.scrollIntoView({ block: 'nearest' }); b?.focus({ preventScroll: true }); })); }
    } else if (e.key === '/') { e.preventDefault(); input.focus(); } else if (U.at !== HOME && (U.talk || !phone()) && !e.repeat && !tracker.data.jobs[U.at]?.appliedAt) {
      if (e.key === 'k') keep(U.at); else if (e.key === 'x' && !isPassed(tracker.data.jobs[U.at])) pass(U.at);
    }
  }
  document.addEventListener('keydown', onKey);
  document.addEventListener('click', (e) => { if (menu.open && !menu.contains(e.target as Node)) closeMenu(); });

  const root = h('div', { class: 'ct', hidden: true },
    h('nav', { class: 'ct-side', 'aria-label': 'Your jobs' }, h('div', { class: 'ct-bar' }, h('strong', { class: 'ct-brand' }, 'Borderless'), btn('Advanced', () => ctx.leave(), 'ct-l', { title: 'The page with everything on it. Your jobs are the same there.' }), menu), h('div', { class: 'ct-find' }, search, tabsEl), listEl, footEl),
    h('main', { class: 'ct-main' }, headEl, h('div', { class: 'ct-wall' }, scroller, h('div', { class: 'ct-bottom' }, chipsEl, form))), live);
  /** The mock-up's light look, unless you chose a dark theme for the page. */
  function look() {
    let chose = false;
    try { chose = !!localStorage.getItem('borderless.theme'); } catch { /* blocked */ }
    const [r = 255, g = 255, b = 255] = (getComputedStyle(document.documentElement).backgroundColor.match(/[\d.]+/g) ?? []).map(Number);
    root.classList.toggle('dark', chose && (r * 299 + g * 587 + b * 114) / 1000 < 128);
  }
  new MutationObserver(look).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  tracker.onChange(draw);
  docs.onChange(() => { for (const [k, p] of postings) if (p) p.skills = skillsOf(rowOf(k)?.job.title ?? '', p.text); draw(); });
  return {
    el: root,
    get isOpen() { return U.open; },
    async open() {
      if (U.open) return;
      U.open = true; root.hidden = false; look(); forget(); drawnTop = '';
      draw();
      await Promise.all([talks.load(), docs.load(), insights.load(), ctx.applyStore.load()]);
      forget();
      draw();
      if (!U.started) { if (!phone()) { if (ready) start(); } else if (history.state?.chat && history.state.chat !== 'list') go(history.state.chat, { focus: false }); }
      await rank();
    },
    close() { U.open = false; root.hidden = true; },
    /** The page's data changed: new roles, your profile, an AI key. */
    refresh() { if (!U.open) return; if (stale()) rank(); draw(); },
  };
}
