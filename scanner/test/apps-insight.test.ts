// Application insights (#416): applications in one shape, the funnel, when a no came, what postings ask for
// beside what you have, recommendations with their evidence, experiments, the CSV import, and what is kept.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asksOf, breakOf, compare, confidenceOf, funnelOf, gapsOf, groupsOf, insights, missingOf, recommend, rowsOf, statementsOf, timingOf, MIN_SAY } from '../../web/apps-insight.ts';
import { dayOf, decodeCsv, fieldOf, parseCsv, readCsv, sameKey, statusOf, CSV_SAMPLE } from '../../web/apps-csv.ts';
import { cleanExperiments, cleanIdeas, cleanSnapshots, createInsightStore, MAX_SNAPSHOT } from '../../web/apps-insight-store.ts';
import { cleanAbout, createTracker, eventLabel, milestones } from '../../web/tracker.ts';
import { applications, summarize } from '../../web/stats.ts';
import { timelineModel } from '../../web/timeline.ts';
import { mergeKv, summarize as dataSummary, validateBackup } from '../../web/backup.ts';
import type { Career } from '../../web/career.ts';
import type { Doc, JobEvent, JobRecord, OutcomePick, TrackerData } from '../../web/types.ts';

const at = (d: string) => `${d}T12:00:00.000Z`;
const day = (n: number) => new Date(Date.UTC(2026, 9, 1) + n * 86400000).toISOString().slice(0, 10);
const NOW = Date.parse(at('2026-12-31'));
const career = (skills: Career['skills'] = {}): Career => ({ skills, facts: {} });
const doc = (text: string, over: Partial<Doc> = {}): Doc => ({ id: 'r1', name: 'Main résumé', kind: 'resume', size: 1, text, addedAt: at('2026-01-01'), updatedAt: at('2026-01-01'), ...over });
const K8S = 'About the role\nYou will run our services.\nRequirements\n5+ years of experience with Node.js and PostgreSQL.\nProduction experience with Kubernetes.\nNice to have\nTerraform\nYou must be authorized to work in the United States.';

interface Spec { title?: string; co?: string; on?: string | null; out?: OutcomePick | 'interview+rejected'; back?: string | null; text?: string; resume?: string; over?: Partial<JobRecord> }
/** A tracker and its posting texts from short descriptions of applications. */
function world(specs: Spec[]) {
  const jobs: TrackerData['jobs'] = {}, postings = new Map<string, string>();
  specs.forEach((x, i) => {
    const key = `mine:${i}`, events: JobEvent[] = [{ type: 'submitted', at: x.on === null ? null : at(x.on ?? day(i)) }];
    const back = x.back === null ? null : at(x.back ?? day(i + 1));
    if (x.out === 'interview+rejected') events.push({ type: 'interview', at: back }, { type: 'rejected', at: back });
    else if (x.out) { const [type, why] = x.out.split(':') as [JobEvent['type'], JobEvent['why']]; events.push({ type, at: back, ...(why ? { why } : {}) }); }
    jobs[key] = { key, source: 'you', title: x.title ?? 'Backend Engineer', companyName: x.co ?? `Co ${i}`, appliedAt: x.on === null ? 'unknown' : at(x.on ?? day(i)), events, ...(x.resume ? { docs: { resume: x.resume } } : {}), ...x.over };
    if (x.text) postings.set(key, x.text);
  });
  return { T: { jobs } as Partial<TrackerData>, postings };
}
const many = (n: number, x: Spec | ((i: number) => Spec)) => Array.from({ length: n }, (_, i) => (typeof x === 'function' ? x(i) : x));

test('every application is one row in one shape, and what is not known stays empty', () => {
  const { T, postings } = world([
    { title: 'Senior Backend Engineer', co: 'Acme', on: '2026-11-03', out: 'rejected', back: '2026-11-05', text: K8S, resume: 'r1', over: { location: 'Remote - US', workplace: 'remote', about: { feedback: 'They wanted someone in the US.', via: 'LinkedIn', imported: at('2026-12-01') } } },
    { title: 'Designer', co: 'Zed', on: null, out: 'rejected', back: null },
    { title: 'Engineer', co: 'Old', on: '2026-10-01', over: { source: undefined, id: 7 } },
  ]);
  const [a, b, c] = ['Acme', 'Zed', 'Old'].map((co) => rowsOf({ T, postings }).find((r) => r.company === co)!);
  assert.deepEqual([a.origin, a.via, a.appliedOn, a.status, a.rejectedOn, a.daysToNo, a.seniority, a.kind, a.workplace, a.resume, a.read, a.years, a.limit, a.permit, a.feedback],
    ['imported', 'LinkedIn', '2026-11-03', 'rejected', '2026-11-05', 2, 'senior', 'back', 'remote', 'r1', true, 5, 'United States', true, 'They wanted someone in the US.']);
  assert.deepEqual(a.asks.filter((x) => ['kubernetes', 'terraform'].includes(x.key)), [{ key: 'kubernetes', level: 'required' }, { key: 'terraform', level: 'preferred' }]);
  // No dates, no posting: nothing is worked out for them.
  assert.deepEqual([b.origin, b.appliedOn, b.rejectedOn, b.daysToNo, b.read, b.asks, b.years, b.limit, b.permit, b.seniority, b.workplace, b.feedback], ['added', null, null, null, false, [], null, null, false, null, '', '']);
  assert.deepEqual([c.origin, c.status], ['borderless', 'waiting']);
  assert.equal(rowsOf({ T, postings }).at(-1)!.company, 'Zed', 'the undated one is last');
});

test('a posting’s skills are required unless it calls them a plus', () => {
  const asks = (text: string, title = '') => Object.fromEntries(asksOf(title, text).map((a) => [a.key, a.level]));
  assert.deepEqual(asks('Requirements\nKubernetes and Docker.\n\nBonus points\nTerraform\nGraphQL\n\nBenefits\nWe use Python for our tools.'), { kubernetes: 'required', docker: 'required', terraform: 'preferred', graphql: 'preferred', python: 'required' });
  assert.equal(asks('Experience with Kubernetes is a plus.').kubernetes, 'preferred');
  assert.equal(asks('Nice to have\nKubernetes\nRequirements\nKubernetes in production.').kubernetes, 'required', 'asked for in both: required');
  assert.equal(asks('Nice to have: Kubernetes', 'Kubernetes Engineer').kubernetes, 'required', 'the title counts');
  assert.deepEqual(asksOf('Engineer', ''), []);
});

test('the funnel counts each application once, and leaves a no for your region out of the rates', () => {
  const { T, postings } = world([...many(4, { out: 'rejected' }), { out: 'rejected:region' }, { out: 'interview+rejected' }, { out: 'offer' }, { out: 'no_reply' }, { out: 'withdrawn' }, {}, { on: null }]);
  const F = funnelOf(rowsOf({ T, postings }));
  assert.deepEqual(F, { total: 11, waiting: 2, noReply: 1, rejected: 6, interviews: 2, offers: 1, withdrawn: 1, outside: 1, answered: 7, undated: 1, interviewRate: 2 / 7 });
  // Under MIN_SAY answers there is no rate at all.
  assert.equal(funnelOf(rowsOf(world(many(MIN_SAY - 1, { out: 'rejected' })))).interviewRate, null);
});

test('withdrawn is yours: not waiting, not an answer, and it ends the line', () => {
  const tr = createTracker(), job = { key: 'url:https://x.test/1', url: 'https://x.test/1', title: 'Engineer', companyName: 'Acme' };
  tr.setApplied(job, true); tr.setOutcome(job.key, 'withdrawn');
  const m = milestones(tr.data.jobs[job.key]);
  assert.deepEqual([m.withdrawn, m.waiting, m.replied, m.rejected, m.current], [true, false, false, false, 'withdrawn']);
  const [a] = applications(tr.data);
  assert.deepEqual([a.m.withdrawn, a.m.waiting], [true, false]);
  assert.deepEqual([summarize(tr.data).totals.waiting, summarize(tr.data).totals.replied], [0, 0]);
  assert.equal(timelineModel([tr.data.jobs[job.key]]).rows[0].open, false);
  tr.setOutcome(job.key, '');
  assert.equal(milestones(tr.data.jobs[job.key]).waiting, true);
});

test('rejections by how long they took; one after an interview is its own group', () => {
  const { T, postings } = world([
    { on: '2026-11-01', out: 'rejected', back: '2026-11-01' }, { on: '2026-11-01', out: 'rejected', back: '2026-11-03' }, { on: '2026-11-01', out: 'rejected', back: '2026-11-04' },
    { on: '2026-11-01', out: 'rejected', back: '2026-11-15' }, { on: '2026-11-01', out: 'rejected', back: '2026-11-16' }, { on: '2026-11-01', out: 'interview+rejected', back: '2026-11-02' },
    { on: '2026-11-01', out: 'rejected', back: null }, { on: null, out: 'rejected', back: '2026-11-02' }, { on: '2026-11-05', out: 'rejected', back: '2026-11-01' }, { on: '2026-11-01', out: 'no_reply' },
  ]);
  const t = timingOf(rowsOf({ T, postings }));
  assert.deepEqual(t, { total: 9, by: { early: 2, days: 2, weeks: 1, interview: 1, undated: 3 }, median: 3, dated: 5 });
  assert.equal(timingOf(rowsOf(world(many(2, { out: 'rejected' })))).median, null, 'two waits are no middle');
});

test('groups: by kind, level, résumé and where it came from, with what is not known as its own group, last', () => {
  const { T, postings } = world([...many(9, (i) => ({ title: 'Senior Backend Engineer', out: i < 3 ? 'interview' as const : 'rejected' as const, resume: 'r1' })), ...many(9, { title: 'Office Helper', out: 'rejected' as const })]);
  const rows = rowsOf({ T, postings });
  const lvl = groupsOf(rows, 'seniority');
  assert.deepEqual(lvl.map((g) => [g.label, g.n, g.answered, g.interviews, g.beside]), [['Senior', 9, 9, 3, 'better'], ['Title does not say', 9, 9, 0, '']]);
  assert.deepEqual(groupsOf(rows, 'resume', () => 'Main résumé').map((g) => [g.label, g.n]), [['Main résumé', 9], ['Not linked', 9]]);
  assert.deepEqual(groupsOf(rows, 'origin').map((g) => [g.label, g.n]), [['Added by hand', 18]]);
  assert.deepEqual(groupsOf(rows, 'workplace').map((g) => g.label), ['Not known']);
  // Too few answers on one side: no verdict.
  assert.equal(groupsOf(rowsOf(world([...many(3, { title: 'Senior Engineer', out: 'interview' as const }), ...many(9, { out: 'rejected' as const })])), 'seniority')[0].beside, '');
});

test('thirty rejections and no interview still say something: what the postings asked for, beside what you have', () => {
  const { T, postings } = world(many(30, (i) => ({ out: 'rejected' as const, back: day(i + 20), text: i < 22 ? K8S : 'Requirements\nNode.js and PostgreSQL.' })));
  const docs = [doc('Node.js, PostgreSQL, Bash. Built APIs.')];
  const I = insights({ T, postings, docs, career: career(), now: NOW });
  assert.deepEqual([I.enough, I.funnel.interviews, I.funnel.rejected, I.gaps.read, I.gaps.unsuccessfulRead], [true, 0, 30, 30, 30]);
  const k8s = I.gaps.list.find((g) => g.key === 'kubernetes')!;
  assert.deepEqual(k8s, { key: 'kubernetes', label: 'Kubernetes', state: 'unknown', n: 22, required: 22, unsuccessful: 22 });
  assert.equal(I.gaps.list.find((g) => g.key === 'postgres')!.state, 'shown');
  const rec = I.recs.find((r) => r.id === 'skill-kubernetes')!;
  assert.equal(rec.basis, 'possible', 'a gap is a possible reason, never the confirmed one');
  assert.deepEqual([rec.n, rec.confidence, rec.skill], [30, 'high', 'Kubernetes']);
  assert.match(rec.evidence[0], /^22 of the 30 postings read/);
  assert.match(rec.why, /does not show that it was the reason/);
  assert.doesNotMatch(rec.next, /add .* to your résumé anyway/i);
  assert.match(rec.next, /If not, nothing is added/);
  // Every recommendation carries its evidence, how many applications it rests on, a confidence, a why and a next step.
  for (const r of I.recs) { assert.ok(r.pattern && r.evidence.length && r.n > 0 && r.why && r.next, r.id); assert.ok(['low', 'medium', 'high'].includes(r.confidence)); assert.ok(['fact', 'pattern', 'possible', 'confirmed'].includes(r.basis)); }
  assert.ok(I.recs.some((r) => r.id === 'permit'), 'the permit wording in 22 of 30');
  assert.equal(I.stops.stage, 'before');

  // What you said about it changes what is recommended, and a skill you lack is never to be added.
  const said = (have: boolean) => insights({ T, postings, docs, career: career({ kubernetes: { name: 'Kubernetes', cat: 'cloud', have, at: at('2026-12-01') } }), now: NOW });
  assert.equal(said(true).gaps.list.find((g) => g.key === 'kubernetes')!.state, 'unshown');
  assert.match(said(true).recs.find((r) => r.id === 'unshown-kubernetes')!.pattern, /You have Kubernetes, and your main résumés do not say so/);
  assert.equal(said(false).gaps.list.find((g) => g.key === 'kubernetes')!.state, 'no');
  assert.match(said(false).recs.find((r) => r.id === 'gap-kubernetes')!.next, /never added to a résumé/);
  assert.ok(!said(false).recs.some((r) => r.id === 'skill-kubernetes'));
});

test('too little data says so, and makes nothing up', () => {
  const few = world(many(MIN_SAY - 1, { out: 'rejected' as const, text: K8S }));
  const I = insights({ ...few, docs: [], career: career(), now: NOW });
  assert.deepEqual([I.enough, I.recs, I.stops.stage, I.funnel.interviewRate], [false, [], 'unknown', null]);
  assert.match(I.stops.text, /Too few applications/);
  const none = insights({ T: {}, postings: new Map(), docs: [], career: career() });
  assert.deepEqual([none.rows, none.recs, none.missing, none.enough], [[], [], [], false]);
  // Plenty of applications and no answers yet: the stage stays unknown.
  assert.match(breakOf(rowsOf(world(many(12, {})))).text, /Not known yet/);
  // Postings that were not read give no skills advice, and the page says how many are missing.
  const blind = insights({ ...world(many(12, { out: 'rejected' as const, back: null })), docs: [], career: career(), now: NOW });
  assert.ok(!blind.recs.some((r) => /^(?:skill|unshown|gap|early|permit|limit)/.test(r.id)));
  assert.deepEqual(blind.missing.map((m) => m.slice(0, 8)), ['12 of 12', '12 rejec', '12 of 12']);
  assert.deepEqual(missingOf([]), []);
});

test('timing and reasons: a fast no is a sign, what an employer said is the only thing known', () => {
  const { T, postings } = world([...many(6, (i) => ({ on: day(i), out: 'rejected' as const, back: day(i + 1) })), ...many(2, { out: 'rejected:region' as const })]);
  const rows = rowsOf({ T, postings }), recs = recommend(rows, gapsOf(rows, [], career()));
  assert.equal(recs[0].id, 'told-region', 'confirmed comes first');
  assert.deepEqual([recs[0].basis, recs[0].confidence, recs[0].n], ['confirmed', 'high', 2]);
  const early = recs.find((r) => r.id === 'early')!;
  assert.equal(early.basis, 'possible');
  assert.match(early.why, /does not say which, or whether a person read it/);
  assert.equal(breakOf(rows).stage, 'start');
  // Interviews with no offer: the one stage the records do show.
  const talks = rowsOf(world([...many(4, { out: 'interview+rejected' as const }), ...many(4, { out: 'rejected' as const })]));
  assert.equal(breakOf(talks).stage, 'interview');
  assert.ok(recommend(talks, gapsOf(talks, [], career())).some((r) => r.id === 'interviews'));
  assert.equal(breakOf(rowsOf(world([...many(5, { out: 'rejected' as const }), { out: 'offer' }]))).stage, 'none');
  assert.deepEqual([confidenceOf(5, 1), confidenceOf(12, 0.5), confidenceOf(40, 0.3), confidenceOf(25, 0.7)], ['low', 'medium', 'low', 'high']);
});

test('an experiment compares before and after, and stays quiet until both sides have enough answers', () => {
  const before = many(10, (i) => ({ on: day(i), out: 'rejected' as const })), start = day(20);
  const after = (n: number, won: number) => many(n, (i) => ({ on: day(20 + i), out: i < won ? 'interview' as const : 'rejected' as const }));
  const early = compare(rowsOf(world([...before, ...after(3, 2)])), { start }, day(60));
  assert.deepEqual([early.verdict, early.before.answered, early.after.answered, early.after.interviews], ['early', 10, 3, 2]);
  assert.match(early.text, /needs 5 more answered since the change/);
  const better = compare(rowsOf(world([...before, ...after(9, 4)])), { start }, day(60));
  assert.equal(better.verdict, 'better');
  assert.match(better.text, /small: a sign, not proof/);
  assert.equal(compare(rowsOf(world([...before, ...after(9, 0)])), { start }, day(60)).verdict, 'same');
  assert.equal(compare(rowsOf(world([...many(10, (i) => ({ on: day(i), out: i < 5 ? 'interview' as const : 'rejected' as const })), ...after(9, 0)])), { start }, day(60)).verdict, 'worse');
  // An end day closes it, one kind of job keeps to that kind, and undated applications are counted as left out.
  const mixed = rowsOf(world([...before, ...after(9, 4), { on: null, out: 'rejected' }, ...many(3, (i) => ({ title: 'Designer', on: day(22 + i), out: 'rejected' as const }))]));
  assert.equal(compare(mixed, { start, end: day(22) }, day(60)).after.sent, 4);
  assert.deepEqual([compare(mixed, { start, kind: 'back' }, day(60)).after.sent, compare(mixed, { start }, day(60)).after.sent, compare(mixed, { start }, day(60)).left], [9, 12, 1]);
});

test('a CSV file: headings in any order, quotes, and days and statuses as people write them', () => {
  assert.deepEqual(parseCsv('\uFEFFa,b\r\n"x, ""y""","line\nbreak"\r\n\r\n1;2\n'), [['a', 'b'], ['x, "y"', 'line\nbreak'], ['1;2']]);
  assert.deepEqual(parseCsv('a;b\n1;2'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(parseCsv('a\tb\n1\t2'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(['Company Name', 'Position', 'Date Applied', 'Status', 'Rejection date', 'job_url', 'Job Description', 'Work Type', 'Source', 'Salary'].map(fieldOf), ['company', 'title', 'appliedOn', 'status', 'outcomeOn', 'url', 'posting', 'workplace', 'via', null]);
  assert.deepEqual(['2026-11-03', '2026/11/3', '11/3/2026', '13/11/2026', '3 Nov 2026', 'November 3, 2026', 'Nov 3rd 2026', '2026-11-03T10:00:00Z', '31/02/2026', 'soon', '3/4/26'].map((v) => dayOf(v)), ['2026-11-03', '2026-11-03', '2026-11-03', '2026-11-13', '2026-11-03', '2026-11-03', '2026-11-03', '2026-11-03', null, null, '2026-03-04']);
  assert.equal(dayOf('3/4/2026', true), '2026-04-03');
  const st = (v: string) => statusOf(v)?.pick ?? null;
  assert.deepEqual(['', 'Applied', 'Rejected', 'Declined - location', 'Not selected', 'Phone screen', 'Interviewing', 'Offer', 'Offer declined', 'Ghosted', 'No response', 'Withdrawn', 'Rejected after interview', 'No visa sponsorship, rejected', 'Maybe?'].map(st),
    ['', '', 'rejected', 'rejected:region', 'rejected', 'interview', 'interview', 'offer', 'offer', 'no_reply', 'no_reply', 'withdrawn', 'rejected', 'rejected:permit', null]);
  assert.deepEqual([statusOf('Phone screen')!.stage, statusOf('Interview')!.stage], ['Phone screen', undefined]);
});

test('one word of a status does not turn it into another result (#464)', () => {
  const as: [string, string | null][] = [
    ...['Not hired', 'They hired someone else', 'Not accepted', 'Job offer not received', 'Applied - Rejected', 'Received rejection', 'Did not pass interview', 'Rejected at offer stage', 'They passed', 'Rejected, no offer'].map((v): [string, string] => [v, 'rejected']),
    ...['Received offer', 'Accepted', 'Hired', 'Turned down offer'].map((v): [string, string] => [v, 'offer']),
    ...['In progress - onsite', 'Passed phone screen', 'Interview - passed', 'Accepted for interview'].map((v): [string, string] => [v, 'interview']),
    ...['Applied online', 'In review', 'No offer yet', 'N/A', 'Applied via LinkedIn'].map((v): [string, string] => [v, '']),
    ...['Received no response', 'Applied, no reply', 'No news'].map((v): [string, string] => [v, 'no_reply']),
    ['Position cancelled', 'rejected:filled'], ['I declined', 'withdrawn'],
    // Not said clearly enough to call it a result.
    ...['Offer rescinded', 'Awaiting offer', 'Offer not accepted', 'Not rejected yet', 'No interview', 'On hold'].map((v): [string, null] => [v, null]),
  ];
  for (const [v, want] of as) assert.equal(statusOf(v)?.pick ?? null, want, v);
});

test('each different status of a file is listed with how it is read, and your correction counts for all its rows (#464)', () => {
  const csv = ['Company,Title,Status', 'A,Dev,Hmm', 'B,Dev, hmm ', 'C,Dev,Phone screen', 'D,Dev,', 'E,Dev,Not hired'].join('\n');
  const r = readCsv(csv, { today: '2026-12-31' });
  assert.deepEqual(r.statuses, [{ text: 'Hmm', rows: 2, pick: '', understood: false }, { text: 'Phone screen', rows: 1, pick: 'interview', understood: true }, { text: 'Not hired', rows: 1, pick: 'rejected', understood: true }]);
  const mine = readCsv(csv, { today: '2026-12-31', read: new Map<string, any>([['hmm', 'offer'], ['phone screen', 'no_reply']]) });
  assert.deepEqual(mine.rows.map((x) => [x.app!.outcome, x.app!.stage, x.notes.length]), [['offer', undefined, 0], ['offer', undefined, 0], ['no_reply', undefined, 0], ['', undefined, 0], ['rejected', undefined, 0]]);
});

test('a file Excel saved in the old Windows letters keeps them (#464)', () => {
  const text = 'Nestlé – “Ingénieur”', old = Uint8Array.from([...text].map((c) => ({ '–': 0x96, '“': 0x93, '”': 0x94 } as Record<string, number>)[c] ?? c.charCodeAt(0)));
  assert.equal(decodeCsv(old), text);
  assert.equal(decodeCsv(new TextEncoder().encode(text)), text);
  assert.equal(decodeCsv(Uint8Array.from([0xff, 0xfe, 0xe9, 0x00])), 'é');
});

test('a CSV import reads what it can, says what it could not, and fills nothing in', () => {
  const csv = ['Status,Company,Role,Applied,Response date,Remote?,Level,Link,Source,Job Description,Salary',
    'Rejected,Acme,"Engineer, Backend",11/3/2026,11/5/2026,Remote,Senior,https://acme.test/1,LinkedIn,"Requirements\nKubernetes",100k',
    'Maybe?,Zed,Designer,sometime,,moon,boss,acme.test,,,',
    'Phone screen,Old Co,Developer,2026-10-01,2026-09-01,,,,,,',
    'Applied,,Nobody,2026-10-01,,,,,,,',
    'Offer,Future Inc,Dev,2099-01-01,,,,,,,'].join('\n');
  const r = readCsv(csv, { today: '2026-12-31' });
  assert.equal(r.error, '');
  assert.deepEqual(r.columns.filter((c) => !c.field).map((c) => c.heading), ['Salary'], 'a column it does not know is named and left out');
  const [a, z, o, nobody, f] = r.rows;
  assert.deepEqual(a, { line: 2, posting: 'Requirements\nKubernetes', notes: [], app: { title: 'Engineer, Backend', companyName: 'Acme', url: 'https://acme.test/1', appliedOn: '2026-11-03', outcome: 'rejected', outcomeOn: '2026-11-05', note: null, location: undefined, workplace: 'remote', seniority: 'senior', feedback: undefined, screening: undefined, via: 'LinkedIn', stage: undefined, imported: true } });
  assert.deepEqual([z.app!.appliedOn, z.app!.outcome, z.app!.url, z.app!.workplace, z.app!.seniority], [null, '', null, undefined, undefined]);
  assert.equal(z.notes.length, 5, 'day, status, link, workplace and level each said');
  assert.deepEqual([o.app!.outcome, o.app!.stage, o.app!.outcomeOn], ['interview', 'Phone screen', null]);
  assert.match(o.notes[0], /dated before the application/);
  assert.deepEqual([nobody.app, nobody.notes], [null, ['No company: left out.']]);
  assert.deepEqual([f.app!.appliedOn, f.notes.length], [null, 1]);
  assert.equal(r.twoWays, true);
  assert.equal(readCsv(csv, { today: '2026-12-31', dayFirst: true }).rows[0].app!.appliedOn, '2026-03-11');
  assert.match(readCsv('Name,Thing\nx,y').error, /needs a column for the company/);
  assert.match(readCsv('Company,Title').error, /No rows found/);
  assert.equal(readCsv(CSV_SAMPLE, { today: '2026-12-31' }).rows.every((x) => x.app && !x.notes.length), true);
  assert.equal(sameKey('Acme, Inc.', 'Engineer', '2026-11-03'), sameKey('acme inc', 'ENGINEER', '2026-11-03'));

  // Into the tracker: the same record as one typed in, with where it came from.
  const tr = createTracker(), key = tr.saveManual(a.app!), rec = tr.data.jobs[key];
  assert.deepEqual([rec.source, rec.workplace, rec.about!.seniority, rec.about!.via, !!rec.about!.imported, rec.events!.map((e) => e.type)], ['you', 'remote', 'senior', 'LinkedIn', true, ['submitted', 'rejected']]);
  const talk = tr.data.jobs[tr.saveManual(o.app!)];
  assert.equal(eventLabel(talk.events![1]), 'Interview: Phone screen');
  // Yours to correct: an edit keeps what it does not touch, and '' clears.
  tr.saveManual({ title: 'Engineer', companyName: 'Acme', appliedOn: '2026-11-03', outcome: 'rejected', outcomeOn: '2026-11-05', feedback: 'Wanted more Kubernetes.', seniority: '' }, key);
  assert.deepEqual([tr.data.jobs[key].about!.feedback, tr.data.jobs[key].about!.seniority, tr.data.jobs[key].about!.via, tr.data.jobs[key].workplace], ['Wanted more Kubernetes.', undefined, 'LinkedIn', 'remote']);
  tr.setAbout(key, { feedback: '', via: '' });
  assert.deepEqual(Object.keys(tr.data.jobs[key].about!), ['imported']);
  assert.deepEqual(cleanAbout({ seniority: 'boss', feedback: '  ', via: 'x'.repeat(200) }), { via: 'x'.repeat(80) });
});

test('posting texts and experiments are kept here, cleaned when read, and travel in a backup', async () => {
  let kv: Record<string, unknown> = {};
  const db = { get: async (_: string, k: string) => kv[k], update: async (_: string, k: string, fn: (was: unknown) => unknown) => { kv[k] = fn(kv[k]); } } as unknown as Parameters<typeof createInsightStore>[0];
  const S = createInsightStore(db);
  await S.keep('a', '  Requirements\r\nKubernetes  ', 'borderless');
  await S.keep('a', 'another reading', 'borderless');
  assert.equal(S.text('a'), 'Requirements\nKubernetes', 'the copy taken when you applied stays');
  await S.keep('a', 'What I pasted', 'you');
  assert.deepEqual([S.text('a'), S.snapshots.a.from], ['What I pasted', 'you']);
  await S.keep('b', 'x'.repeat(MAX_SNAPSHOT + 50), 'you');
  assert.equal(S.text('b').length, MAX_SNAPSHOT);
  await S.keep('b', '', 'you');
  assert.equal(S.text('b'), '');
  const id = await S.saveExperiment({ name: ' Shorter résumé ', change: 'One page', start: '2026-12-01' });
  await S.saveExperiment({ id, name: 'Shorter résumé', change: 'One page', start: '2026-12-01', end: '2026-12-20', kind: 'back' });
  assert.deepEqual(S.experiments.map((e) => [e.name, e.end, e.kind]), [['Shorter résumé', '2026-12-20', 'back']]);
  await S.saveExperiment({ id, name: 'Shorter résumé', change: '', start: '2026-12-01' });
  assert.deepEqual([S.experiments[0].end, S.experiments[0].kind], [undefined, undefined]);
  await S.removeExperiment(id);
  assert.deepEqual(S.experiments, []);
  assert.deepEqual(cleanSnapshots({ a: { text: 'x', at: 1 }, b: { text: '' }, c: 5 }), { a: { text: 'x', at: '1', from: 'borderless' } });
  assert.deepEqual(Object.keys(cleanExperiments({ a: { id: 'a', name: 'A', start: '2026-12-01', end: '2026-11-01' }, b: { id: 'b', name: '', start: '2026-12-01' }, c: { id: 'c', name: 'C', start: 'soon' } })), ['a']);
  assert.equal(cleanExperiments({ a: { id: 'a', name: 'A', start: '2026-12-01', end: '2026-11-01' } }).a.end, undefined);

  const mine = { snapshots: { a: { at: at('2026-12-01'), text: 'mine', from: 'you' } }, experiments: {} }, file = { snapshots: { a: { at: at('2026-12-02'), text: 'theirs', from: 'you' }, b: { at: at('2026-12-02'), text: 'b', from: 'borderless' } }, experiments: { x: { id: 'x', name: 'X', start: '2026-12-01' } } };
  const m = mergeKv(mine, file, 'local');
  assert.deepEqual([m.kv.snapshots.a.text, m.kv.snapshots.b.text, Object.keys(m.kv.experiments), m.conflicts.snapshots], ['mine', 'b', ['x'], 1]);
  assert.deepEqual(['snapshots', 'experiments'].map((k) => dataSummary({ kv: file }).find(([x]) => x === k)![2]), [2, 1]);
  assert.equal(validateBackup({ format: 'borderless-backup', version: 2, kv: { snapshots: 'no' } }).ok, false);
});

test('what an AI is given: the page’s counts and patterns, numbered, and nothing that names an employer or quotes you', async () => {
  const { T, postings } = world([...many(12, (i) => ({ co: `Secret Co ${i}`, out: 'rejected' as const, back: day(i + 1), text: K8S, over: { about: { feedback: 'Private words from them.' }, note: 'My private note' } })), ...many(2, { co: 'Hidden Ltd', out: 'rejected:region' as const })]);
  const I = insights({ T, postings, docs: [doc('Node.js')], career: career(), now: NOW }), S = statementsOf(I), all = JSON.stringify(S);
  assert.deepEqual(S.map((x) => x.n), S.map((_, i) => i + 1));
  assert.ok(S.every((x) => (x.kind === 'fact' || x.kind === 'pattern') && x.text && x.from && x.part));
  assert.match(S[0].text, /^14 applications: 0 waiting, 0 with no reply, 14 turned down/);
  assert.ok(S.some((x) => /^Kubernetes: asked for in 12 of 12 postings read/.test(x.text)) && S.some((x) => x.text === 'Region not allowed: 2.') && S.some((x) => /often ask for Kubernetes/.test(x.text)));
  assert.doesNotMatch(all, /Secret Co|Hidden Ltd|Private words|My private note|authorized to work in the United States/);
  // Below MIN_SAY there is nothing to send: a guess from less would be made up.
  assert.deepEqual(statementsOf(insights({ ...world(many(MIN_SAY - 1, { out: 'rejected' as const, text: K8S })), docs: [], career: career(), now: NOW })), []);

  // The guesses are kept with what they rest on, cleaned when read, and removed when you say.
  let kv: Record<string, unknown> = {};
  const db = { get: async (_: string, k: string) => kv[k], update: async (_: string, k: string, fn: (was: unknown) => unknown) => { kv[k] = fn(kv[k]); } } as unknown as Parameters<typeof createInsightStore>[0];
  const store = createInsightStore(db);
  await store.setIdeas([{ kind: 'gap', text: 'It may be Kubernetes.', based_on: [S[0].text], test: 'Send five without it.' }]);
  assert.deepEqual([store.ideas!.list.length, store.ideas!.list[0].based_on], [1, [S[0].text]]);
  await store.setIdeas(null);
  assert.equal(store.ideas, null);
  assert.deepEqual(cleanIdeas({ at: 1, list: [{ kind: 'odd', text: 'x', based_on: [1] }, { text: '', based_on: [] }, 5] }), { at: '1', list: [{ kind: 'opportunity', text: 'x', based_on: ['1'], test: '' }] });
  assert.equal(cleanIdeas({ list: 'no' }), null);
});
