// Every job board correction the maintenance loop proposes brings a recording: the board that
// stopped answering, and the one the company's roles are on now. Replaying the weekly re-check against it
// must drop the dead board and keep the working one. Without the correction in
// data/job_board_overrides.json the same recording fails, which the loop checks before it opens a
// pull request (loop/fix.ts). No network.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PLATFORMS } from '../src/ats/index.ts';
import { applyOverride } from '../src/discover.ts';
import { readOverrides } from '../src/catalog.ts';
import { boardKey } from '../src/ownboards.ts';
import type { AdapterJobs, Platform } from '../src/types.ts';

const dir = new URL('./board-fixes/', import.meta.url);
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();

test('there is a recording to replay', () => assert.ok(files.length > 0));

for (const f of files) {
  const r = JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8'));
  test(`${r.company}: its roles are read from ${boardKey(r.new)}, not the board that stopped answering`, async () => {
    const real = new Map<string, Platform['fetchJobs']>();
    const answer = async (platform: string, token: string): Promise<AdapterJobs> => {
      if (boardKey({ platform, token }) !== boardKey(r.new)) throw Object.assign(new Error('HTTP 404'), { status: 404 });
      return Object.assign(r.titles.map((title: string, i: number) => ({ externalId: String(i), title, location: '' })), { total: r.total });
    };
    for (const p of new Set([r.new.platform, r.old?.platform].filter(Boolean) as string[])) { real.set(p, PLATFORMS[p].fetchJobs); PLATFORMS[p].fetchJobs = (t) => answer(p, t); }
    try {
      const before = { boards: r.old ? [{ ...r.old, foundVia: 'jobs_url', evidence: null, jobs: null }] : [], page: null, guesses: [], errors: [] };
      const after = await applyOverride(before, readOverrides()[r.company]);
      assert.deepEqual(after.boards.map((b) => [boardKey(b), b.jobs]), [[boardKey(r.new), r.total]]);
    } finally { for (const [p, fn] of real) PLATFORMS[p].fetchJobs = fn; }
  });
}
