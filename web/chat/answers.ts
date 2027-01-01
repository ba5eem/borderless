// What Chat (#418) answers without an AI: the set questions, from the posting and what Borderless knows. What is
// not known is said as not known. Pure.

import { salaryText } from '../facts.ts';
import type { Posting, Reason } from '../choose.ts';
import type { WhereReason } from '../explain.ts';
import type { Msg } from './talks.ts';
import type { Day, JobRecord } from '../types.ts';

export type Topic = 'work' | 'where' | 'pay' | 'fit' | 'apply';
export const TOPICS: [Topic, string][] = [['work', 'What is the work?'], ['where', 'Where can I do it from?'], ['pay', 'What does it pay?'], ['fit', 'Do I fit?'], ['apply', 'Help me apply']];
export type Said = Omit<Msg, 'at'>;

/** The set question these words are about, or null. Only when nothing better can read them. */
export function topicOf(text: string): Topic | null {
  const t = text.toLowerCase();
  if (/\b(pay|pays|paid|salary|salaries|money|earn|wage|wages|compensation|per hour|per year)\b/.test(t)) return 'pay';
  if (/\b(where|country|countries|remote|visa|location|based|timezone|time zone|worldwide|anywhere|abroad|citizen\w*|relocat\w*)\b/.test(t)) return 'where';
  if (/\b(do i fit|fit|match|qualif\w*|skills?|good enough|experience|requirements?|years)\b/.test(t)) return 'fit';
  if (/\b(apply|applying|résumé|resume|cv|application)\b/.test(t)) return 'apply';
  if (/\b(what is (the work|the job|it)|what('s| is) this|the work|responsibilit\w*|duties|what (would|will|do) i do|day to day|about (the|this) (job|role))\b/.test(t)) return 'work';
  return null;
}

const list = (x: string[], word = 'and') => (x.length < 2 ? x[0] ?? '' : `${x.slice(0, -1).join(', ')} ${word} ${x.at(-1)}`);
const flat = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[‘’`]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
/** Whether these very words are in the posting. Spacing, case and the kind of quote mark do not count. */
export const inPosting = (quote: string, text: string | null | undefined): boolean => { const q = flat(quote).replace(/^["'.… ]+|["'.… ]+$/g, ''); return q.length > 3 && flat(text ?? '').includes(q); };

const ROLE = /^\W*(about (the|this|your) (role|job|position|opportunity|work)|the (role|job|position|opportunity)|(your|the) mission|(role|job|position) (overview|summary|description|purpose)|overview of the role|in this role)\b/i;
const DUTIES = /^\W*(what (you|you'll|you’ll|you will|we need you to|will you)\b.*\b(do|doing|own|build|work on|be responsible)|(your |key |core |main |primary |essential )?(responsibilities|duties)|how you('|’)ll (make|have) an impact|your impact|a day in)\b/i;
const TALKS = /\b(you will|you('|’)ll|this role|as an? |we('| a|’)re looking for|we are (looking for|seeking|hiring)|responsible for|join (us|our))\b/i;
const bullet = /^\s*[-•*–·]\s*/;
/** A short line that names what follows. */
const isHead = (l: string) => l.length < 70 && !bullet.test(l) && !/[.!?,;]$/.test(l);
function cut(s: string, max: number): string {
  if (s.length <= max) return s;
  const part = s.slice(0, max), end = Math.max(part.lastIndexOf('. '), part.lastIndexOf('! '), part.lastIndexOf('? '));
  return end > max / 3 ? part.slice(0, end + 1) : `${part.slice(0, part.lastIndexOf(' '))}…`;
}
/** What the posting itself says about the work: its words, and whether they stand under a heading about the role. */
export function aboutWork(text: string | null | undefined, max = 360): { text: string; sure: boolean } | null {
  const lines = String(text ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  for (const re of [ROLE, DUTIES]) {
    for (let i = 0; i < lines.length; i++) {
      if (!re.test(lines[i])) continue;
      const after = isHead(lines[i]) ? '' : lines[i].replace(/^[^:.!?]{0,70}:\s*/, ''), got: string[] = after ? [after] : [];
      for (const l of lines.slice(i + 1)) { if (got.length && isHead(l)) break; if (isHead(l) && !got.length) continue; got.push(l.replace(bullet, '')); if (got.join(' ').length >= max) break; }
      const t = got.map((l) => (/[.!?:…]$/.test(l) ? l : `${l}.`)).join(' ');
      if (t.length >= 30) return { text: cut(t, max), sure: true };
    }
  }
  const para = lines.find((l) => l.length >= 50 && TALKS.test(l)), first = para ?? lines.find((l) => l.length >= 30);
  return first ? { text: cut(first.replace(bullet, ''), max), sure: !!para } : null;
}

export interface JobFactsHere {
  co: string;
  title: string;
  /** undefined: not asked for yet. null: it could not be read. */
  post: Posting | null | undefined;
  where: WhereReason;
  reasons: Reason[];
  hasResume: boolean;
  r: JobRecord | null;
  firstSeen: Day | null;
  asOf: Day;
}
const UNREAD = 'I could not read this posting just now.';

/** The first thing said about a job. */
export function hello(f: JobFactsHere): Said[] {
  const age = f.firstSeen ? Math.round((Date.parse(f.asOf) - Date.parse(f.firstSeen)) / 86400000) : null, out: Said[] = [];
  const when = age === null ? '' : age <= 0 ? 'This one is new today. ' : age === 1 ? 'This one came in yesterday. ' : '';
  out.push({ t: f.post?.closed ? `${f.co} had a job open: ${f.title}. The posting has closed since.` : `${when}${f.co} has a job open: ${f.title}.${age !== null && age > 1 ? ` I first saw it ${age < 14 ? `${age} days` : age < 60 ? `${Math.round(age / 7)} weeks` : `${Math.round(age / 30)} months`} ago.` : ''}` });
  // What rules you out is said without being asked.
  if (f.where.e === 'no') out.push({ t: `Before you spend time on it: ${f.where.text.charAt(0).toLowerCase()}${f.where.text.slice(1)}` });
  return out;
}

/** The answer to a set question. */
export function answer(topic: Exclude<Topic, 'apply'>, f: JobFactsHere): Said[] {
  const p = f.post;
  if (topic === 'work') {
    const w = aboutWork(p?.text);
    return !p?.text ? [{ t: `${UNREAD} The title is all I have: ${f.title}.` }] : !w ? [{ t: 'The posting says very little about the work. Worth asking them.' }]
      : [{ t: w.sure ? 'In their words:' : 'They don’t say it in one place. The posting starts like this:' }, { q: w.text }];
  }
  if (topic === 'where') {
    const ev = f.where.evidence.replace(/^Location:\s*/, '').replace(/^“|”$/g, ''), quoted = /“/.test(f.where.evidence);
    const t = f.where.e === null || /does not say/.test(f.where.text) ? 'They don’t say where you can work from. Ask them first.' : f.where.text;
    return [{ t }, ...(quoted ? [{ q: ev }] : [])];
  }
  if (topic === 'pay') {
    const pay = p?.facts?.salary;
    return [{ t: pay ? `${salaryText(pay)}, from the posting.` : !p ? `${UNREAD} So I don’t know the pay.` : 'I can’t find the pay in the posting. Worth asking before you spend time on the form.' }];
  }
  const out: Said[] = [], s = p?.skills, years = p?.facts?.years;
  if (!p?.text) return [{ t: `${UNREAD} So I can’t compare it with your résumé.` }];
  if (!f.hasResume) out.push({ t: `Add a résumé and I can compare.${s?.total ? ` They name ${list(s.rows.slice(0, 5).map((x) => x.label))}.` : ''}`, k: 'resume' });
  else if (!s?.total) out.push({ t: 'They name no skill I know of, so I can’t compare it with your résumé.' });
  else {
    const have = s.rows.filter((x) => x.have).map((x) => x.label), lack = s.rows.filter((x) => !x.have).map((x) => x.label);
    out.push({ t: [have.length ? `Your résumé shows ${list(have.slice(0, 5))}${have.length > 5 ? `, and ${have.length - 5} more they ask for` : ''}.` : 'Your résumé shows none of the skills they name.',
      lack.length ? `I can’t find ${list(lack.slice(0, 2), 'or')} on it.` : 'That is every skill they name.'].join(' ') });
  }
  const wants = f.reasons.find((r) => r.key === 'wants' && r.mark === 'part');
  const more = [years ? `They ask for ${years} year${years === 1 ? '' : 's'} of experience.` : 'They don’t say how many years they want.', wants ? 'It is not one of the kinds of work you asked for.' : ''].filter(Boolean).join(' ');
  out[0].k ? out.unshift({ t: more }) : out.push({ t: more });
  return out;
}
