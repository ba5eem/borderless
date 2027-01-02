#!/usr/bin/env node
// The server keeps its own job_boards.json and company_links.json, rewritten by the weekly re-check. An
// update brings in only the companies that changed in the repository: new and changed ones are taken over, ones
// that were taken out go, and the server's word stands for the rest (#364). Run by deploy/merge-lists.sh.
// deploy/docker/autodeploy.sh does the same in Python: it is a copy outside the checkout, on a machine that may
// have no Node. deploy.test.ts holds the two to the same answer.
//
//   node scripts/merge-list.ts <list before the update> <list after it> <the server's list, changed in place>

import fs from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'node:url';

export interface List { companies: Record<string, unknown> }

/** The server's list with what changed from `base` to `next`, and how many companies that is. */
export function mergeList<T extends List>(base: List, next: List, server: T): { list: T; changed: number } {
  const was = new Map(Object.entries(base.companies)), now = new Map(Object.entries(next.companies)), out = new Map(Object.entries(server.companies));
  const changed = [...now].filter(([id, c]) => !isDeepStrictEqual(c, was.get(id)));
  const gone = [...was.keys()].filter((id) => !now.has(id) && out.has(id));
  for (const [id, c] of changed) out.set(id, c);
  for (const id of gone) out.delete(id);
  return { list: { ...server, companies: Object.fromEntries(out) }, changed: changed.length + gone.length };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [base, next, file] = process.argv.slice(2), read = (f: string): List => JSON.parse(fs.readFileSync(f, 'utf8'));
  if (!base || !next || !file) throw new Error('Usage: merge-list.ts <base> <next> <file on the server>');
  const { list, changed } = mergeList(read(base), read(next), read(file));
  // Written next to the file and then moved over it, so nobody reads half a list. Owner and rights stay.
  const { uid, gid, mode } = fs.statSync(file), tmp = `${file}.new`;
  fs.rmSync(tmp, { force: true });
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2) + '\n', { mode: mode & 0o777 });
  fs.chownSync(tmp, uid, gid);
  fs.renameSync(tmp, file);
  console.log(changed);
}
