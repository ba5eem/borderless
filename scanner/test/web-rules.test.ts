// The Where filter, role categories, evidence and research against the answers in fixtures/web-rules.json, so that
// none of them changes unnoticed. After changing a rule on purpose: node ios/scripts/gen-parity.ts, and read the diff.
// The iOS app has its own copy of these cases, which stays as it is while the app is on pause (CLAUDE.md).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { eligibility, passesCodeFilter, reachKind, regionsFor, textLabel, whereShows } from '../../web/filters.ts';
import { jobFacts, remoteLimit } from '../../web/facts.ts';
import { citizenOf, countryLabel, unsuited } from '../../web/seeker.ts';
import { startupText } from '../../web/startup.ts';
import { categoriesOf, CATEGORIES } from '../../web/categories.ts';
import { companyEvidence, evidenceShort } from '../../web/evidence.ts';
import { isRemoteRole, workplaceOf } from '../../web/jobui.ts';
import { hiringShows } from '../../web/listing.ts';
import { dedupeKeys } from '../../web/dedupe.ts';
import { classify, defaultSearches } from '../../web/research/research.ts';
import { combine } from '../../web/research/evaluate.ts';

const cases = JSON.parse(fs.readFileSync(new URL('fixtures/web-rules.json', import.meta.url)) as unknown as string);

test('the Where filter gives the expected answer to every case', () => {
  assert.ok(cases.reach.length >= 20);
  for (const c of cases.reach) {
    const got = reachKind({ label: null, location: c.location, workplace: c.workplace, limit: c.limit ? { where: c.limit } : null }, c);
    assert.equal(got, c.expect, `${JSON.stringify(c.location)} limit ${c.limit} from ${c.livesIn || 'nowhere'}, citizen of ${c.citizenship || 'nowhere'}`);
    assert.equal(eligibility(textLabel(c), c), c.eligible, `the badge of ${JSON.stringify(c.location)}`);
  }
  for (const c of cases.shows) for (const k of ['worldwide', 'unstated', 'us', 'home', 'elsewhere', 'office'] as const) assert.equal(whereShows(k, c), c.expect.includes(k), `${k} ${JSON.stringify(c)}`);
});

test('citizenship, languages, level and urgency give the expected answer to every case (#273)', () => {
  assert.ok(cases.citizens.length >= 10 && cases.suited.some((c: any) => c.expect === 'level') && cases.suited.some((c: any) => c.expect === 'language'));
  for (const c of cases.citizens) assert.deepEqual(citizenOf(c), c.expect, c.citizenship);
  for (const c of cases.suited) {
    assert.equal(unsuited(c.title, c), c.expect, JSON.stringify(c));
    assert.equal(passesCodeFilter({ title: c.title, location: 'Remote', workplace: 'remote' }, c), c.passes, JSON.stringify(c));
  }
  for (const c of cases.startups) assert.equal(startupText(c), c.expect);
});

test('role categories give the expected answer to every case', () => {
  for (const c of cases.categories) assert.deepEqual(categoriesOf(c.title, c.departments).map((i) => CATEGORIES[i].key), c.expect, c.title);
  const tried = new Set(cases.categories.flatMap((c: { expect: string[] }) => c.expect));
  assert.deepEqual(CATEGORIES.map((c) => c.key).filter((k) => !tried.has(k)), [], 'a category no title here matches: add one in ios/scripts/gen-parity.ts (#367)');
});

test('regions of a country give the expected answer to every case', () => {
  for (const c of cases.regions) assert.deepEqual(regionsFor(c.country), c.expect, c.country);
});

test('workplace, country names, evidence and "Hiring now" give the expected answer to every case (#372, #384, #388)', () => {
  for (const c of cases.workplaces) assert.deepEqual([workplaceOf(c), isRemoteRole(c)], [c.expect, c.remote], JSON.stringify(c));
  for (const c of cases.labels) assert.equal(countryLabel(c.country), c.expect);
  for (const { c, asOf, detail, expect } of cases.evidence) {
    const ev = companyEvidence(c, asOf, detail ?? null);
    assert.deepEqual({ label: ev.label, short: evidenceShort(ev), age: ev.age, notes: ev.notes }, expect);
  }
  for (const c of cases.hiring) assert.equal(hiringShows({ open: c.open }, { fHiring: c.on, q: c.q, fWatch: c.watch }), c.expect, JSON.stringify(c));
});

test('research gives the expected answer to every case (#353, #373)', () => {
  const verdict = (j: any, p: any) => classify(j, jobFacts({ title: j.title, location: j.location, workplace: j.workplace === 'unknown' ? null : j.workplace, description: j.description }), p);
  assert.ok(cases.limits.length >= 250);
  for (const [location, description, where, scope] of cases.limits) {
    const l = remoteLimit({ location, description });
    assert.deepEqual([l?.where ?? null, l?.scope ?? null], [where, scope], `${location}: ${description}`);
  }
  for (const c of cases.classified) { const v = verdict(c.job, { citizenship: c.citizenship, livesIn: c.livesIn, where: { us: c.us } }); assert.equal(v.mode ?? v.drop, c.expect, JSON.stringify(c)); }
  for (const c of cases.openings) assert.deepEqual(dedupeKeys({ url: c.url, companyName: c.company, requisitionId: c.requisition }), c.expect, c.url);
  for (const c of cases.searches) assert.deepEqual(defaultSearches(c), c.expect);
  for (const r of cases.runs) {
    const rows = r.found.map(({ provider, job: j }: any) => ({ provider, keys: dedupeKeys({ url: j.url, companyName: j.company, requisitionId: j.requisition_id }), c: verdict(j, { livesIn: r.livesIn }), item: { url: j.url, title: j.title, companyName: j.company, source: provider } }));
    const out = combine(rows, { isSeen: (ks) => ks.some((k) => r.seen.includes(k)), modes: { worldwide: true, us: r.us } });
    assert.deepEqual(out.items.map((i) => i.item.url).sort(), r.shown.map((x: { url: string }) => x.url));
    for (const [id, v] of out.per) assert.deepEqual({ ...v, results: 0 }, { ...r.per[id], results: 0 }, id);
  }
});
