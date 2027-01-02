// Which rows are grey because no open role would be listed (web/where.ts, scanner/src/api.ts, #410).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPulse } from '../src/api.ts';
import { nothingToList, listedShows, panelWhere, whereTally } from '../../web/where.ts';
import type { PulseData } from '../src/api.ts';
import type { Profile, ReachCounts, Where } from '../../web/types.ts';

const R = (o: Partial<ReachCounts>): ReachCounts => ({ worldwide: 0, unstated: 0, us: 0, elsewhere: 0, office: 0, ...o });
const P = (where: Partial<Where>, o: Partial<Profile> = {}) => ({ ...o, where: { mode: 'worldwide', us: false, home: false, unstated: false, ...where } as Where });

test('grey only when it is known that no role would be listed', () => {
  assert.equal(nothingToList(null, P({})), null, 'not known');
  assert.equal(nothingToList(R({}), P({})), null, 'nothing open at all');
  assert.equal(nothingToList(R({ worldwide: 1, office: 2000 }), P({})), null);
  assert.equal(nothingToList(R({ office: 2700, us: 70, unstated: 8 }), P({})), 'None of its 78 open roles is listed as open worldwide: 70 US-only, 8 not saying where.', 'roles in an office count nowhere (#511)');
  assert.equal(nothingToList(R({ elsewhere: 1 }), null), 'Its only open role is not listed as open worldwide: 1 limited to some countries or regions.');
});

test('it follows your Where choice', () => {
  const r = R({ office: 5, us: 3 });
  assert.equal(nothingToList(r, P({ us: true })), null);
  assert.equal(nothingToList(r, P({ mode: 'anywhere' })), null);
  assert.equal(nothingToList(R({ office: 5 }), P({})), null, 'no remote role at all: as an employer with nothing open');
  assert.equal(nothingToList(R({ unstated: 2 }), P({ unstated: true })), null);
  assert.equal(nothingToList(R({ elsewhere: 2 }), P({ home: true })), null, 'may be your own country, so not ruled out');
  assert.ok(nothingToList(R({ elsewhere: 2 }), P({ us: true })));
  assert.equal(nothingToList(R({ elsewhere: 2 }), P({ us: true }, { citizenship: 'US' })), null, 'for a US citizen that switch is their own country too');
});

test('Pulse counts open roles by where they can be done from, over all boards of a company', () => {
  const at = new Date('2026-12-16T02:00:00Z'), co = (id: string) => ({ id, name: id, website: null, careers_url: null, worldwide_status: null, seed: {}, links: null });
  const board = (id: number, company_id: string, ok: Date | null = at) => ({ id, company_id, platform: 'lever', token: String(id), last_status: ok ? 'ok' : null, last_scanned_at: ok, last_ok_at: ok, consecutive_errors: 0 });
  const place = (board_id: number, location: string | null, o = {}) => ({ board_id, location, workplace: null, limit: null, label: null, ...o });
  const data = { asOf: '2026-12-16', trackingSince: '2026-12-01', companies: [co('a'), co('b')], links: [board(1, 'a'), board(2, 'a'), board(3, 'b', null)], pages: [], postings: [], events: [],
    places: [place(1, 'Remote, Worldwide'), place(1, 'Remote - US'), place(1, 'Berlin', { workplace: 'onsite' }), place(2, 'Remote'), place(2, 'Remote', { limit: 'France' }),
      place(2, 'Remote', { label: { scope: 'worldwide', regions: [], source: 'owner' } })] } as unknown as PulseData;
  const [a, b] = buildPulse(data).companies;
  assert.deepEqual(a.reach, { worldwide: 2, unstated: 1, us: 1, elsewhere: 1, office: 1 });
  assert.equal(b.reach, null, 'a board never read: not known');
});

test('the grey rows can be left out, and a search or the watchlist still finds them (#421)', () => {
  const S = { fListed: true, q: '', fWatch: false }, grey = 'None of its 5 open roles is remote.';
  assert.equal(listedShows(grey, S), false);
  assert.equal(listedShows(null, S), true);
  assert.equal(listedShows(grey, { ...S, fListed: false }), true);
  assert.equal(listedShows(grey, { ...S, q: 'nvidia' }), true);
  assert.equal(listedShows(grey, { ...S, q: '  ' }), false);
  assert.equal(listedShows(grey, { ...S, fWatch: true }), true);
});

test('the Where choice in a company panel is for the panel alone (#510)', () => {
  const pick = panelWhere(), saved = P({ unstated: true }), role = { location: 'Remote - US', workplace: 'remote' as const };
  const shows = (p: ReturnType<typeof pick.profile>) => whereTally(p).keep(role);
  assert.equal(pick.profile(saved), saved, 'starts as the lists are');
  pick.set(saved, { mode: 'anywhere', us: false, home: false, unstated: true });
  assert.deepEqual([shows(pick.profile(saved)), shows(saved)], [true, false], 'your saved choice, which the lists read, is as it was');
  const other = P({ us: true });
  assert.equal(pick.profile(other), other, 'a new choice for the lists goes before the panel’s');
  assert.equal(pick.profile(saved), saved, 'and the old one does not come back');
  pick.set(saved, { ...saved.where });
  assert.equal(pick.own(), null, 'picking what the lists have is no choice of its own');
});
