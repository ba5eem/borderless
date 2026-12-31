// The off switch: one GitHub issue, opened by the owner. Closed is off. Open with the label
// `loop:diagnose` looks and reports; `loop:pr` may also open a draft pull request. The verification loop
// (verify/, #302) reads the same issue with its own labels, `verify:diagnose` and `verify:pr`. Anything else, or
// not being able to read it, is off.

import { pathToFileURL } from 'node:url';
import { config } from './log.js';

export function modeOf(issue, { owner = config.owner, number = config.switchIssue, prefix = 'loop' } = {}) {
  if (!issue || issue.number !== number || issue.state !== 'open' || issue.pull_request || issue.user?.login !== owner) return 'off';
  const labels = (issue.labels ?? []).map((l) => l.name ?? l).filter((l) => l === `${prefix}:diagnose` || l === `${prefix}:pr`);
  return labels.length === 1 ? labels[0].slice(prefix.length + 1) : 'off';
}

export async function readSwitch({ fetchFn = fetch, token = process.env.GITHUB_TOKEN, prefix = 'loop' } = {}) {
  try {
    const res = await fetchFn(`https://api.github.com/repos/${config.repo}/issues/${config.switchIssue}`, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'borderless-loop', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      signal: AbortSignal.timeout(15_000),
    });
    return res.ok ? modeOf(await res.json(), { prefix }) : 'off';
  } catch { return 'off'; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(await readSwitch({ prefix: process.argv[2] ?? 'loop' }));
