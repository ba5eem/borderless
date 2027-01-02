// What your own search says about you (#336), worked out from the applications, résumés, letters and answers
// kept in this browser. Three kinds of statement, never mixed: a fact is something counted or read, a pattern
// compares results with your own average and needs enough answers before it is said at all, and a guess is the
// AI's, asked for by you (career-ui.ts). A rejection is one signal: most say nothing about why.

import { ENOUGH, kindLabel, kindOf, trackRecord, verdict } from './bullets.ts';
import { keyOf, catOf } from './career.ts';
import { skillsIn, SKILL_BY_KEY } from './skillwords.ts';
import { applications } from './stats.ts';
import { REJECT_WHY, eventsOf, localDay, rejectWhy } from './tracker.ts';
import type { Career, SkillCat } from './career.ts';
import type { StatApplication } from './stats.ts';
import type { Doc, TrackerData } from './types.ts';

export interface Finding { kind: 'fact' | 'pattern'; text: string; /** What it was counted from. */ from: string }
export type Part = 'strengths' | 'gaps' | 'opportunities' | 'behavior';
export type Findings = Record<Part, Finding[]>;
/** A skill of yours and where it is known from. */
export interface ProfileSkill { key: string; name: string; cat: SkillCat; from: 'résumé' | 'you' | 'both'; where?: string }
export interface Wanted { key: string; label: string; n: number; have: boolean; said: boolean | null; interviews: number; answered: number }
export interface CareerInput {
  T: Partial<TrackerData>;
  docs: Doc[];
  career: Career;
  /** The words of the postings you applied to, by the application's key. */
  postings: Map<string, string>;
  now?: number;
}

const DAY = 86_400_000;
const s = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** A no because of your region, a permit or a closed role is no answer about you (#407). */
const answered = (a: StatApplication) => !a.m.outside && (a.m.interview || a.m.offer || a.m.rejected || a.m.noReply);
const won = (a: StatApplication) => !!(a.m.interview || a.m.offer);
interface Tally { used: number; answered: number; interviews: number }
const tally = (list: StatApplication[]): Tally => ({ used: list.length, answered: list.filter(answered).length, interviews: list.filter(won).length });
/** Better or worse than your average, or '' while the numbers cannot say. The same rule for both: ENOUGH answers, and a clear difference. Pure. */
export function beside(x: Tally, all: Tally): 'better' | 'weaker' | '' {
  const expected = x.answered * (all.interviews / (all.answered || 1));
  if (x.answered < ENOUGH) return '';
  if (x.interviews >= 2 && x.interviews >= expected * 1.5) return 'better';
  return expected >= 1 && x.interviews <= expected / 2 ? 'weaker' : '';
}
const rate = (x: Tally) => `${s(x.interviews, 'interview')} from ${x.answered} with an answer`;

/** Your own résumés: not letters, and not ones turned off. */
const own = (docs: Doc[]) => docs.filter((d) => d.kind === 'resume' && d.text && !d.off);

/** Every skill of yours, by part of the profile: read from your résumés, and added or confirmed by you. Pure. */
export function profileOf(docs: Doc[], career: Career): Map<SkillCat, ProfileSkill[]> {
  const all = new Map<string, ProfileSkill>(), byWord = new Map<string, string>();
  const put = (name: string, x: Partial<ProfileSkill> & { from: 'résumé' | 'you' }) => {
    const [first, ...more] = skillsIn('', `${name}, `), word = first && !more.length ? first[0] : null, key = (word && byWord.get(word)) || keyOf(name);
    if (!key) return;
    if (word) byWord.set(word, key);
    const had = all.get(key);
    all.set(key, { key, name, cat: catOf(name), ...had, ...x, from: had && had.from !== x.from ? 'both' : x.from });
  };
  for (const x of Object.values(career.skills)) if (x.have) put(x.name, { from: 'you', name: x.name, cat: x.cat, ...(x.where ? { where: x.where } : {}) });
  for (const d of own(docs)) {
    for (const [k] of skillsIn('', d.text)) put(SKILL_BY_KEY.get(k)?.label ?? k, { from: 'résumé' });
    for (const g of d.resume?.skills ?? []) for (const name of g.items) if (name.length <= 40) put(name, { from: 'résumé' });
  }
  const out = new Map<SkillCat, ProfileSkill[]>();
  for (const x of [...all.values()].sort((a, b) => a.name.localeCompare(b.name))) out.set(x.cat, [...out.get(x.cat) ?? [], x]);
  return out;
}

/** The skills your main résumés name (one made for a single job does not count, unless there is no other), and what you answered about the rest. Pure. */
export function shownSkills(docs: Doc[], career: Career): { have: Set<string>; said: Map<string, boolean> } {
  const mine = own(docs).filter((d) => !d.forJob), have = new Set((mine.length ? mine : own(docs)).flatMap((d) => skillsIn('', d.text).map(([k]) => k)));
  const said = new Map<string, boolean>();
  for (const x of Object.values(career.skills)) { const [first, ...more] = skillsIn('', `${x.name}, `); if (first && !more.length) said.set(first[0], x.have); }
  return { have, said };
}

/** What the postings you applied to ask for, the most often first, and how those applications went. Pure. */
export function wantedIn({ T, docs, career, postings }: CareerInput): { read: number; list: Wanted[] } {
  const { have, said } = shownSkills(docs, career);
  const by = new Map<string, StatApplication[]>();
  let read = 0;
  for (const a of applications(T)) {
    const text = a.keys.map((k) => postings.get(k)).find(Boolean);
    if (!text) continue;
    read++;
    for (const [k] of skillsIn(a.r.title, text)) by.set(k, [...by.get(k) ?? [], a]);
  }
  return { read, list: [...by].map(([key, list]) => { const t = tally(list); return { key, label: SKILL_BY_KEY.get(key)?.label ?? key, n: list.length, have: have.has(key), said: said.get(key) ?? null, interviews: t.interviews, answered: t.answered }; }).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)) };
}

const median = (xs: number[]) => { const a = [...xs].sort((x, y) => x - y); return a.length ? a[Math.floor((a.length - 1) / 2)] : null; };

/** The four parts of the page. Pure. */
export function findings(input: CareerInput): Findings {
  const { T, docs, career, now = Date.now() } = input, apps = applications(T), all = tally(apps), F: Findings = { strengths: [], gaps: [], opportunities: [], behavior: [] };
  const fact = (p: Part, text: string, from: string) => F[p].push({ kind: 'fact', text, from }), pattern = (p: Part, text: string, from: string) => F[p].push({ kind: 'pattern', text, from });
  const yours = `Your average: ${rate(all)}.`, docOf = (id: string) => docs.find((d) => d.id === id) ?? null;

  // What postings ask for, beside what you have.
  const W = wantedIn(input), often = W.list.filter((w) => w.n >= 3 && w.n >= W.read * 0.2), from = `Read in ${s(W.read, 'posting')} you applied to.`;
  const list = (ws: Wanted[], max = 6) => ws.slice(0, max).map((w) => `${w.label} (${w.n})`).join(', ');
  const shown = often.filter((w) => w.have), missing = often.filter((w) => !w.have && w.said === null), no = often.filter((w) => !w.have && w.said === false), unsaid = often.filter((w) => !w.have && w.said);
  if (shown.length) fact('strengths', `What the jobs you choose ask for most, you have: ${list(shown)}.`, from);
  if (missing.length) fact('gaps', `Asked for again and again, and not in your résumés: ${list(missing)}.`, from);
  if (unsaid.length) fact('opportunities', `You have these and your main résumés do not say so: ${list(unsaid)}. Customize résumé adds them where they fit.`, from);
  if (no.length) fact('opportunities', `If you learn one thing next, these come up most among the ones you have not done: ${list(no, 3)}.`, from);
  for (const w of W.list) {
    const v = beside({ used: w.n, answered: w.answered, interviews: w.interviews }, all);
    if (v === 'better' && w.have) pattern('strengths', `Jobs that ask for ${w.label} invite you more often.`, `${rate({ used: w.n, answered: w.answered, interviews: w.interviews })}. ${yours}`);
    if (v === 'weaker' && !w.have) pattern('gaps', `Jobs that ask for ${w.label} invite you less often, and your résumés do not show it.`, `${rate({ used: w.n, answered: w.answered, interviews: w.interviews })}. ${yours} It may be the reason, or something else those jobs share.`);
  }
  // Asked for in résumés made here, for the skills the word list does not know.
  const asked = new Map<string, { name: string; n: number }>();
  for (const d of docs) for (const m of new Set(d.missing ?? [])) { const k = keyOf(m); if (k && !career.skills[k] && !skillsIn('', `${m}, `).length) asked.set(k, { name: asked.get(k)?.name ?? m, n: (asked.get(k)?.n ?? 0) + 1 }); }
  const again = [...asked.values()].filter((x) => x.n >= 2).sort((a, b) => b.n - a.n).slice(0, 5);
  if (again.length) fact('gaps', `Left out of more than one résumé made here, because nothing you gave shows it: ${again.map((x) => `${x.name} (${x.n})`).join(', ')}.`, 'From Customize résumé. Answer yes or no there, and it knows.');

  // Kinds of jobs.
  const kinds = new Map<string, StatApplication[]>();
  for (const a of apps) { const k = kindOf(a.r.title); if (k) kinds.set(k, [...kinds.get(k) ?? [], a]); }
  for (const [k, xs] of kinds) {
    const t = tally(xs), v = beside(t, all);
    if (v === 'better') { pattern('strengths', `You are invited more often for ${kindLabel(k)}.`, `${rate(t)}. ${yours}`); if (t.used < all.used / 2) pattern('opportunities', `More applications for ${kindLabel(k)} could pay off: they are ${Math.round(t.used / all.used * 100)}% of what you send.`, `${rate(t)}. ${yours}`); }
    if (v === 'weaker') pattern('gaps', `${kindLabel(k)} has led to fewer invitations than your other applications.`, `${rate(t)}. ${yours} It does not say that you cannot do the job.`);
  }
  const top = [...kinds].sort((a, b) => b[1].length - a[1].length)[0];
  if (top && apps.length >= 5) fact('behavior', `You apply most for ${kindLabel(top[0])}: ${top[1].length} of ${apps.length}.`, 'From the titles of your applications.');
  const offers = apps.filter((a) => a.m.offer).length;
  if (all.interviews) fact('strengths', `${s(all.interviews, 'application')} led to an interview${offers ? ` and ${offers} to an offer` : ''}. Someone read what you sent and wanted to know more.`, `Of ${s(apps.length, 'application')}.`);

  // The lines of your résumés, by what came back (bullets.ts).
  const rec = trackRecord(T.jobs, docOf), good = rec.lines.filter((l) => l.all.used >= 3 && l.all.interview >= 2 && verdict(rec, l) === 'better').sort((a, b) => b.all.interview - a.all.interview);
  for (const l of good.slice(0, 2)) pattern('strengths', `This line was in more of the résumés that got interviews: “${l.text}”`, `${s(l.all.interview, 'interview')} from ${s(l.all.used, 'application')} that said it. More under Applications, What works.`);
  const weak = rec.lines.filter((l) => verdict(rec, l) === 'weaker');
  if (weak.length) pattern('gaps', `${s(weak.length, 'line')} in your résumés did worse than the rest. Try another way to say ${weak.length === 1 ? 'it' : 'them'}.`, 'See which under Applications, What works.');

  // How you apply.
  const dated = apps.filter((a) => a.r.appliedAt !== 'unknown'), ago = (a: StatApplication) => (now - Date.parse(a.r.appliedAt ?? '')) / DAY;
  const recent = dated.filter((a) => ago(a) < 28).length, earlier = dated.filter((a) => ago(a) >= 28 && ago(a) < 56).length;
  if (dated.length) fact('behavior', `${s(recent, 'application')} in the last four weeks${earlier ? `, ${earlier} in the four before` : ''}.`, 'From the days you applied.');
  const split = (name: string, yes: (a: StatApplication) => boolean, what: [with_: string, without: string]) => {
    const A = tally(apps.filter(yes)), B = tally(apps.filter((a) => !yes(a)));
    if (!A.used || !B.used) return;
    fact('behavior', `${name}: ${A.used} of ${apps.length} applications.`, 'From the files linked to each application.');
    const v = A.answered >= ENOUGH && B.answered >= ENOUGH ? beside(A, B) : '';
    if (v) pattern(v === 'better' ? 'opportunities' : 'behavior', v === 'better' ? `${what[0]} did better than ${what[1]}. Worth doing more often.` : `${what[0]} did not do better than ${what[1]} so far.`, `${rate(A)}, beside ${rate(B)}.`);
  };
  split('With a résumé made for the role', (a) => !!docOf(a.r.docs?.resume ?? '')?.forJob, ['Applications with a résumé made for the role', 'the others']);
  split('With a cover letter', (a) => !!a.r.docs?.cover, ['Applications with a cover letter', 'those without']);
  const unlinked = apps.filter((a) => !a.r.docs?.resume).length;
  if (unlinked && apps.length >= 5) fact('behavior', `${s(unlinked, 'application')} without the résumé you sent. Link it in Applications and its lines count here too.`, `Of ${apps.length}.`);
  const why = REJECT_WHY.map(([k, label]) => [k, label, apps.filter((a) => a.m.rejected && rejectWhy(eventsOf(a.r)) === k).length] as const).filter(([, , n]) => n).sort((a, b) => b[2] - a[2]);
  if (why.length) fact('behavior', `Turned down with a reason: ${why.map(([, label, n]) => `${label.charAt(0).toLowerCase()}${label.slice(1)} (${n})`).join(', ')}.`, `From what you noted.${apps.some((a) => a.m.outside) ? ' A no for your region, a permit, pay or a closed role does not count against your skills or résumés.' : ''}`);
  const region = why.find(([k]) => k === 'region')?.[2] ?? 0;
  if (region >= 2) fact('opportunities', `${region} employers said no because of your region. Opportunities can list only roles open to where you live, if ⚙ Preferences knows it.`, 'From what you noted.');
  const waits = (type: string) => dated.flatMap((a) => { const e = (a.r.events ?? []).find((x) => x.type === type && x.at); const d = e?.at && a.r.appliedAt ? (Date.parse(e.at) - Date.parse(a.r.appliedAt)) / DAY : -1; return d >= 0 ? [Math.round(d)] : []; });
  const back = ([['interview', 'An invitation'], ['rejected', 'A rejection']] as const).flatMap(([k, name]) => { const w = waits(k), m = median(w); return w.length >= 3 && m !== null ? [`${name} came after ${m ? s(m, 'day') : 'less than a day'} (middle of ${w.length})`] : []; });
  if (back.length) fact('behavior', `${back.join('. ')}.`, 'From the days you noted.');
  const today = localDay(now), quiet = dated.filter((a) => a.m.waiting && ago(a) >= 10 && ago(a) <= 45 && !a.r.followUp && !(a.r.events ?? []).some((e) => e.type === 'follow_up')), due = apps.filter((a) => a.r.followUp && a.r.followUp.due <= today).length;
  if (quiet.length) fact('opportunities', `${s(quiet.length, 'application')} sent 10 to 45 days ago with no answer and no follow-up yet: ${quiet.slice(0, 3).map((a) => a.r.companyName ?? a.r.title).filter(Boolean).join(', ')}${quiet.length > 3 ? ' and more' : ''}. A short, polite note is fine.`, 'From your applications.');
  if (due) fact('opportunities', `${s(due, 'follow-up')} due.`, 'Under Applications, Follow-up due.');
  return F;
}
