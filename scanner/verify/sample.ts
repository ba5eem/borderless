#!/usr/bin/env node
// Measures the verification loop on real companies before it may propose anything (#596, docs/VERIFY-LOOP.md).
//   node verify/sample.ts draw [--size 30]       picks the companies in the loop's own order; once, before anything is checked
//   node verify/sample.ts answer [company id]    asks the owner what each company's pages say, before Claude's answer is seen
//   node verify/sample.ts quotes --log runs.jsonl   then asks whether each accepted quote really supports its verdict
//   node verify/sample.ts compare --log runs.jsonl  compares, against the bar that was set beforehand
//   node verify/sample.ts stops --log runs.jsonl    how long a run went on after the switch was turned off
// The companies are checked with the workflow's option "sample", which only looks. Nothing here costs money.

import fs from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { readSeed, readVerifications } from '../src/catalog.ts';
import { config as shared, parseLog } from '../loop/log.ts';
import { VERDICTS } from './agent.ts';
import { need, queue } from './run.ts';
import type { RunRow } from '../loop/log.ts';
import type { Pulse } from '../../web/types.ts';
import type { Verdict } from './agent.ts';

/** What has to be true before the loop may open drafts. Set before the first company was checked. */
export interface Bar { finished: number; falseWorldwide: number; proven: number; rightOfProven: number; badQuotes: number; usdPerRight: number }
export interface Sample { drawnAt: string; rule: string; bar: Bar; companies: { id: string; name: string; website: string; careers: string | null; need: number | null; was: string | null }[] }
export interface Answer { verdict: Verdict; url: string; note: string; at: string }
/** The owner's word on a quote that code accepted, for the run it came from. */
export interface QuoteJudgment { run: string; supports: boolean; note: string }
export interface Judged { answers: Record<string, Answer>; quotes: Record<string, QuoteJudgment> }

const here = (f: string) => new URL(f, import.meta.url), SAMPLE = here('./sample/companies.json'), JUDGED = here('./sample/owner.json');
export const readSample = (): Sample | null => (fs.existsSync(SAMPLE) ? JSON.parse(fs.readFileSync(SAMPLE, 'utf8')) : null);
const readJudged = (): Judged => (fs.existsSync(JUDGED) ? JSON.parse(fs.readFileSync(JUDGED, 'utf8')) : { answers: {}, quotes: {} });
const write = (to: URL, x: unknown) => { fs.mkdirSync(here('./sample/'), { recursive: true }); fs.writeFileSync(to, JSON.stringify(x, null, 1) + '\n'); };

export const BAR: Bar = { finished: 30, falseWorldwide: 0, proven: 10, rightOfProven: 0.9, badQuotes: 1, usdPerRight: 0.5 };

/** The last finished check of each company since the sample was drawn, and the ones that were stopped. */
export function checks(sample: Sample, log: RunRow[]) {
  const ids = new Set(sample.companies.map((c) => c.id)), rows = log.filter((r) => r.kind === 'verify' && ids.has(r.company) && r.at >= sample.drawnAt);
  return { all: rows, stopped: rows.filter((r) => r.stopped), last: new Map(rows.filter((r) => !r.stopped).map((r) => [r.company, r])) };
}
/** The companies of the sample that have no finished check yet, in the order they were drawn. */
export const waiting = (sample: Sample, log: RunRow[]) => { const { last } = checks(sample, log); return sample.companies.map((c) => c.id).filter((id) => !last.has(id)); };

export type Line = { company: string; run: string; owner: Verdict; claude: Verdict; proven: boolean; why: string | null; usd: number; seconds: number | null; late: boolean; supports: boolean | null };
export function compare(sample: Sample, log: RunRow[], judged: Judged) {
  const { all, stopped, last } = checks(sample, log);
  const lines = [...last].flatMap(([company, r]): Line[] => {
    const a = judged.answers[company], q = judged.quotes[company];
    return a ? [{ company, run: r.id, owner: a.verdict, claude: r.verdict as Verdict, proven: !!r.proof, why: r.why ?? null, usd: r.usd, seconds: r.seconds ?? null, late: a.at > r.at, supports: q?.run === r.id ? q.supports : null }] : [];
  });
  const right = lines.filter((l) => l.claude === l.owner), proven = lines.filter((l) => l.proven), good = proven.filter((l) => l.claude === l.owner);
  const usd = all.reduce((s, r) => s + r.usd, 0), { bar } = sample;
  const n = {
    sample: sample.companies.length, finished: last.size, answered: lines.length, stopped: stopped.length, late: lines.filter((l) => l.late).length,
    right: right.length, unclear: lines.filter((l) => l.claude === 'unclear').length, wrong: lines.filter((l) => l.claude !== 'unclear' && l.claude !== l.owner).length,
    proven: proven.length, provenRight: good.length,
    /** Claude says worldwide, the owner does not. With a proof, it would have been proposed. */
    falseWorldwide: lines.filter((l) => l.claude === 'worldwide_confirmed' && l.owner !== 'worldwide_confirmed').length,
    falseWorldwideProven: proven.filter((l) => l.claude === 'worldwide_confirmed' && l.owner !== 'worldwide_confirmed').length,
    badQuotes: proven.filter((l) => l.supports === false).length, quotesToJudge: proven.filter((l) => l.supports === null).length,
    /** Right answers that were lost because code did not accept the quote. */
    rightRefused: right.filter((l) => l.claude !== 'unclear' && !l.proven).length,
    unreadable: lines.filter((l) => l.why === 'the page could not be read').length,
    usd, usdPerCompany: last.size ? usd / last.size : null, usdPerRight: good.length ? usd / good.length : null,
    seconds: lines.length && lines.every((l) => l.seconds !== null) ? lines.reduce((s, l) => s + (l.seconds ?? 0), 0) / lines.length : null,
  };
  const need: [string, boolean][] = [
    [`${n.finished} of ${bar.finished} checks finished, ${n.answered} answered by the owner`, n.finished >= bar.finished && n.answered >= bar.finished],
    [`${n.late} answers given after Claude's (0 allowed)`, n.late === 0],
    [`${n.falseWorldwideProven} false "hires worldwide" with a proof (${bar.falseWorldwide} allowed)`, n.falseWorldwideProven <= bar.falseWorldwide],
    [`${n.proven} proven answers (${bar.proven} needed, so that the next line means something)`, n.proven >= bar.proven],
    [`${n.provenRight} of ${n.proven} proven answers right (${Math.round(bar.rightOfProven * 100)}% needed)`, n.proven > 0 && n.provenRight / n.proven >= bar.rightOfProven],
    [`${n.badQuotes} accepted quotes that do not support the verdict (${bar.badQuotes} allowed), ${n.quotesToJudge} not judged yet`, n.quotesToJudge === 0 && n.badQuotes <= bar.badQuotes],
    [`${n.usdPerRight === null ? 'not measured' : `$${n.usdPerRight.toFixed(3)}`} for each answer both proven and right ($${bar.usdPerRight.toFixed(2)} allowed)`, n.usdPerRight !== null && n.usdPerRight <= bar.usdPerRight],
  ];
  return { n, lines, need, met: need.every(([, ok]) => ok), versions: [...new Set([...last.values()].map((r) => r.fingerprint ?? 'unknown'))] };
}
export function show({ n, lines, need, met, versions }: ReturnType<typeof compare>): string {
  const of = (o: Verdict, c: Verdict) => lines.filter((l) => l.owner === o && l.claude === c).length, money = (x: number | null) => (x === null ? 'not measured' : `$${x.toFixed(3)}`);
  const errors = lines.filter((l) => l.claude !== l.owner || l.supports === false || (!l.proven && l.claude !== 'unclear'));
  return [`| The owner says | ${VERDICTS.map((v) => `Claude: ${v}`).join(' | ')} |`, `|${'---|'.repeat(VERDICTS.length + 1)}`, ...VERDICTS.map((o) => `| ${o} | ${VERDICTS.map((c) => of(o, c)).join(' | ')} |`), '',
    '| Measured | |', '|---|---|',
    ...([['Companies in the sample', n.sample], ['Checks finished', n.finished], ['Checks stopped (switch, budget, service)', n.stopped], ['Right', n.right], ['Wrong', n.wrong], ['"Unclear"', n.unclear], ['Proven by code', n.proven], ['Proven and right', n.provenRight],
      ['False "hires worldwide"', n.falseWorldwide], ['… of them with a proof', n.falseWorldwideProven], ['Accepted quotes that do not support the verdict', n.badQuotes], ['Right answers the quote check refused', n.rightRefused], ['Page of the quote could not be read', n.unreadable],
      ['Cost, stopped checks included', money(n.usd)], ['Cost a company', money(n.usdPerCompany)], ['Cost of an answer both proven and right', money(n.usdPerRight)], ['Seconds a company', n.seconds === null ? 'not measured' : n.seconds.toFixed(0)]] as [string, string | number][]).map(([a, b]) => `| ${a} | ${b} |`), '',
    ...(errors.length ? ['| Company | Run | Owner | Claude | Proof | Kind of error, and its eval case or why none |', '|---|---|---|---|---|---|', ...errors.map((l) => `| ${l.company} | ${l.run} | ${l.owner} | ${l.claude} | ${l.proven ? (l.supports === false ? 'accepted, but does not support it' : 'accepted') : l.why ?? 'none'} | |`), ''] : []),
    `Version${versions.length === 1 ? '' : 's'}: ${versions.join(', ') || 'none'}${versions.length > 1 ? '. MORE THAN ONE: the numbers mix them' : ''}`,
    'The bar, set beforehand:', ...need.map(([text, ok]) => `  ${ok ? 'yes' : 'NO '}  ${text}`), met ? 'Met. Turning drafts on is the owner\'s decision.' : 'Not met: drafts stay off.'].join('\n');
}

/** What GitHub says happened to the switch issue. */
export interface IssueEvent { event: string; created_at: string; label?: { name: string } | null }
/** For each run the switch ended: the seconds from turning it off until the run was over. */
export const stopTimes = (log: RunRow[], events: IssueEvent[]) => log.filter((r) => r.kind === 'verify' && r.stopped === 'switch').map((r) => {
  const end = Date.parse(r.at), off = events.filter((e) => (e.event === 'closed' || (e.event === 'unlabeled' && e.label?.name.startsWith('verify:'))) && Date.parse(e.created_at) <= end).map((e) => Date.parse(e.created_at));
  return { run: r.id, seconds: off.length ? (end - Math.max(...off)) / 1000 : null };
});

async function main() {
  const { values: o, positionals: [what, id] } = parseArgs({ allowPositionals: true, options: { size: { type: 'string', default: '30' }, log: { type: 'string' } } });
  const log = o.log ? parseLog(fs.readFileSync(o.log, 'utf8')) : [], sample = readSample();
  if (what === 'draw') {
    if (sample) throw new Error('There is a sample already. Another one, drawn after seeing results, would measure nothing.');
    const pulse: Pulse = await (await fetch(`${shared.site}/api/pulse`, { signal: AbortSignal.timeout(60_000) })).json(), open = new Map(pulse.companies.map((c) => [c.id, c.open ?? 0]));
    const size = Number(o.size), companies = queue(readSeed().filter((c) => open.has(c.id)), { done: readVerifications(), open }).slice(0, size);
    write(SAMPLE, { drawnAt: new Date().toISOString(), rule: `The first ${size} of the loop's own order (queue() in run.ts), among the companies the site shows, by the open roles it listed then.`, bar: { ...BAR, finished: companies.length },
      companies: companies.map((c) => ({ id: c.id, name: c.name, website: c.website ?? '', careers: c.careers?.careers_url ?? null, need: need(c), was: c.worldwide_hiring?.status ?? null })) } satisfies Sample);
    return console.log(`${companies.length} companies. Commit the file before anything is checked.`);
  }
  if (!sample) throw new Error('There is no sample yet: node verify/sample.ts draw');
  if (what === 'stops') {
    const events: IssueEvent[] = [];
    for (let page = 1; ; page++) {
      const res = await fetch(`https://api.github.com/repos/${shared.repo}/issues/${shared.switchIssue}/events?per_page=100&page=${page}`, { headers: { 'user-agent': 'borderless-loop', ...(process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) }, signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
      const more = await res.json() as IssueEvent[]; events.push(...more);
      if (more.length < 100) break;
    }
    const times = stopTimes(log, events);
    return console.log(times.length ? times.map((t) => `${t.run}: ${t.seconds === null ? 'the switch was not found turned off before it' : `over ${t.seconds.toFixed(0)} s after the switch was turned off`}`).join('\n') : 'No run was ended by the switch.');
  }
  const judged = readJudged();
  if (what === 'compare') { if (!o.log) throw new Error('Add --log runs.jsonl'); return console.log(show(compare(sample, log, judged))); }
  if (what !== 'answer' && what !== 'quotes') throw new Error('Say what: draw, answer, quotes, compare or stops');
  if (what === 'quotes' && !o.log) throw new Error('Add --log runs.jsonl');
  const io = createInterface({ input: process.stdin, output: process.stdout });
  try {
    if (what === 'answer') for (const [i, c] of sample.companies.entries()) {
      if (id ? c.id !== id : judged.answers[c.id]) continue;
      console.log(`\n${i + 1} of ${sample.companies.length}  ${c.name}\n  ${c.careers ?? ''}\n  ${c.website}`);
      const n = (await io.question(`  ${VERDICTS.map((v, k) => `${k + 1} ${v}`).join('   ')}   Enter: later, q: stop\n  What do its own pages say? `)).trim();
      if (n === 'q') break;
      const verdict = VERDICTS[Number(n) - 1];
      if (!verdict) continue;
      const url = (await io.question('  The page that says so: ')).trim(), note = (await io.question('  A note, if it was hard to tell: ')).trim();
      judged.answers[c.id] = { verdict, url, note, at: new Date().toISOString() }; write(JUDGED, judged);
    }
    else for (const [company, r] of checks(sample, log).last) {
      if (!r.proof || judged.quotes[company]?.run === r.id || (id && company !== id)) continue;
      console.log(`\n${company}: ${r.verdict}\n  “${r.quote}”\n  ${r.url}`);
      const a = (await io.question('  Does the sentence, where it stands, support that? y, n, Enter: later, q: stop  ')).trim().toLowerCase();
      if (a === 'q') break;
      if (a !== 'y' && a !== 'n') continue;
      judged.quotes[company] = { run: r.id, supports: a === 'y', note: a === 'n' ? (await io.question('  Why not? ')).trim() : '' }; write(JUDGED, judged);
    }
  } finally { io.close(); }
  console.log(`\n${Object.keys(judged.answers).length} of ${sample.companies.length} companies answered, ${Object.keys(judged.quotes).length} quotes judged.`);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main().catch((err: unknown) => { console.error(err instanceof Error ? err.message : err); process.exitCode = 1; });
