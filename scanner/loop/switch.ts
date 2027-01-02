// The off switch: one GitHub issue, opened by the owner. Closed is off. Open with the label
// `loop:diagnose` looks and reports; `loop:pr` may also open a draft pull request. The verification loop
// (verify/, #302) reads the same issue with its own labels, `verify:diagnose` and `verify:pr`. Anything else, or
// not being able to read it, is off.

import { pathToFileURL } from 'node:url';
import { config } from './log.ts';

export type Mode = 'off' | 'diagnose' | 'pr';
/** What of a GitHub issue the switch looks at. */
export interface SwitchIssue {
  number: number;
  state: string;
  pull_request?: unknown;
  user?: { login: string } | null;
  labels?: (string | { name?: string })[];
}

export function modeOf(issue: SwitchIssue | null | undefined, { owner = config.owner, number = config.switchIssue, prefix = 'loop' }: { owner?: string; number?: number; prefix?: string } = {}): Mode {
  if (!issue || issue.number !== number || issue.state !== 'open' || issue.pull_request || issue.user?.login !== owner) return 'off';
  const labels = (issue.labels ?? []).map((l) => (l as { name?: string }).name ?? l as string).filter((l) => l === `${prefix}:diagnose` || l === `${prefix}:pr`);
  const [only, ...more] = labels;
  return only && !more.length ? only.slice(prefix.length + 1) as Mode : 'off';
}

export async function readSwitch({ fetchFn = fetch, token = process.env.GITHUB_TOKEN, prefix = 'loop' }: { fetchFn?: (url: string, init?: RequestInit) => Promise<Pick<Response, 'ok' | 'json'>>; token?: string; prefix?: string } = {}): Promise<Mode> {
  try {
    const res = await fetchFn(`https://api.github.com/repos/${config.repo}/issues/${config.switchIssue}`, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'borderless-loop', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      signal: AbortSignal.timeout(15_000),
    });
    return res.ok ? modeOf(await res.json(), { prefix }) : 'off';
  } catch { return 'off'; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(await readSwitch({ prefix: process.argv[2] ?? 'loop' }));
