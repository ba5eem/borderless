// The iOS app ports the Where filter and the role categories (ios/BorderlessPulse/Rules.swift,
// Categories.swift). Both sides are checked against the same cases: the iOS tests
// (ParityTests.swift) on a Mac, this file here, so a change to the web rules that the phone does
// not have yet fails CI. After changing a rule on purpose: node ios/scripts/gen-parity.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { eligibility, passesCodeFilter, reachKind, regionsFor, textLabel, whereShows } from '../../web/filters.ts';
import { jobFacts, PLACE_WORDS, remoteLimit } from '../../web/facts.ts';
import { citizenOf, countryLabel, unsuited } from '../../web/seeker.ts';
import { startupText } from '../../web/startup.ts';
import { categoriesOf, CATEGORIES } from '../../web/categories.ts';
import { companyEvidence, evidenceShort } from '../../web/evidence.ts';
import { isRemoteRole, workplaceOf } from '../../web/jobui.ts';
import { hiringShows } from '../../web/listing.ts';
import { claudePrice, HAIKU } from '../../web/claude.ts';
import { dedupeKeys } from '../../web/dedupe.ts';
import { classify, defaultSearches } from '../../web/research/research.ts';
import { combine } from '../../web/research/evaluate.ts';

const cases = JSON.parse(fs.readFileSync(new URL('../../ios/BorderlessPulseTests/Fixtures/parity.json', import.meta.url)) as unknown as string);

test('the Where filter answers every shared case as the iOS app expects', () => {
  assert.ok(cases.reach.length >= 20);
  for (const c of cases.reach) {
    const got = reachKind({ label: null, location: c.location, workplace: c.workplace, limit: c.limit ? { where: c.limit } : null }, c);
    assert.equal(got, c.expect, `${JSON.stringify(c.location)} limit ${c.limit} from ${c.livesIn || 'nowhere'}, citizen of ${c.citizenship || 'nowhere'}`);
    assert.equal(eligibility(textLabel(c), c), c.eligible, `the badge of ${JSON.stringify(c.location)}`);
  }
  for (const c of cases.shows) for (const k of ['worldwide', 'unstated', 'us', 'home', 'elsewhere', 'office'] as const) assert.equal(whereShows(k, c), c.expect.includes(k), `${k} ${JSON.stringify(c)}`);
});

test('the iOS app knows the same place words (#359)', () => {
  const swift = fs.readFileSync(new URL('../../ios/BorderlessPulse/Rules.swift', import.meta.url), 'utf8');
  assert.ok(swift.includes(`pattern: #"${PLACE_WORDS}"#`), 'copy PLACE_WORDS from web/facts.ts into Rules.swift placeWords');
});

test('citizenship, languages, level and urgency answer every shared case as the iOS app expects (#273)', () => {
  assert.ok(cases.citizens.length >= 10 && cases.suited.some((c: any) => c.expect === 'level') && cases.suited.some((c: any) => c.expect === 'language'));
  for (const c of cases.citizens) assert.deepEqual(citizenOf(c), c.expect, c.citizenship);
  for (const c of cases.suited) {
    assert.equal(unsuited(c.title, c), c.expect, JSON.stringify(c));
    assert.equal(passesCodeFilter({ title: c.title, location: 'Remote', workplace: 'remote' }, c), c.passes, JSON.stringify(c));
  }
  for (const c of cases.startups) assert.equal(startupText(c), c.expect);
});

test('role categories answer every shared case as the iOS app expects', () => {
  for (const c of cases.categories) assert.deepEqual(categoriesOf(c.title, c.departments).map((i) => CATEGORIES[i].key), c.expect, c.title);
  const tried = new Set(cases.categories.flatMap((c: { expect: string[] }) => c.expect));
  assert.deepEqual(CATEGORIES.map((c) => c.key).filter((k) => !tried.has(k)), [], 'a category no shared title matches: add one in ios/scripts/gen-parity.ts (#367)');
});

test('regions of a country answer every shared case as the iOS app expects', () => {
  for (const c of cases.regions) assert.deepEqual(regionsFor(c.country), c.expect, c.country);
});

test('workplace, country names, evidence and "Hiring now" answer every shared case as the iOS app expects (#372, #384, #388)', () => {
  for (const c of cases.workplaces) assert.deepEqual([workplaceOf(c), isRemoteRole(c)], [c.expect, c.remote], JSON.stringify(c));
  for (const c of cases.labels) assert.equal(countryLabel(c.country), c.expect);
  for (const { c, asOf, detail, expect } of cases.evidence) {
    const ev = companyEvidence(c, asOf, detail ?? null);
    assert.deepEqual({ label: ev.label, short: evidenceShort(ev), age: ev.age, notes: ev.notes }, expect);
  }
  for (const c of cases.hiring) assert.equal(hiringShows({ open: c.open }, { fHiring: c.on, q: c.q, fWatch: c.watch }), c.expect, JSON.stringify(c));
});

test('research answers every shared case as the iOS app expects (#353, #373)', () => {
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
  assert.deepEqual(cases.model, { id: HAIKU, price: claudePrice(HAIKU) }, 'the phone uses this model and price for research: change both in Research.swift');
});

test('the iOS app does not promise a nightly scan or a check by Claude it does not do (#388)', () => {
  const dir = new URL('../../ios/BorderlessPulse/', import.meta.url);
  const files = (fs.readdirSync(dir, { recursive: true }) as string[]).filter((f) => f.endsWith('.swift'));
  assert.ok(files.length > 10);
  for (const f of files) {
    const text = fs.readFileSync(new URL(f, dir), 'utf8');
    assert.doesNotMatch(text, /nightly|every night|checked by Claude|Not scored yet|scored against your profile/i, f);
  }
});
