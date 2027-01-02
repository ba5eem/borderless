# The job board loop

Job boards move, and the site then stops seeing a company's roles. This loop finds out where they went.
It is for the owner only and uses the owner's Claude key. Code: `scanner/loop/`, `.github/workflows/loop.yml`.

1. **Notice.** Once a day it reads the live site's list of boards that failed three times or more.
2. **Gather.** Code reads the old board again. If it answers, or gives any other error than "not found" (404, 410), the run
   ends there, at no cost: only a board that is gone is ever corrected. Otherwise code reads the company's own pages and the boards that carry its name.
3. **Work.** Claude reads that, may look up a few more pages or boards, and reports: moved, unsupported, gone or unsure.
4. **Check.** Claude's word is not enough. Code accepts a move only if the new board lists roles **and** the company's own
   site links to it or shows the same job titles, or the postings name the company and its web address. Some sites turn GitHub's machines
   away; then the owner can open the board and `/loop accept` the run, which counts as the proof. Either way it
   reads everything a second time, runs a test that must fail without the correction and pass with it,
   and runs the whole scanner suite.
5. **Hand off.** It opens one draft pull request. Only the owner merges.

**Off switch.** [Issue #270](https://github.com/ba5eem/borderless/issues/270). Closed is off. `loop:diagnose` only looks; `loop:pr` may open a draft.
It is read before every start, before every request to Claude and before a draft; if it cannot be read, the loop is off.

**Limits.** One start at a time, one draft at a time (while one is open, the schedule waits), $3 a run, $30 a month with evals included. A request that could pass $3 is not
sent. The month is counted from the log, so set a spending limit on the key in the Claude Console as well.

**Pages are untrusted.** Claude has two read-only lookups (the company's site and what its own pages link to; known job
systems) and a form. It has no shell, files, GitHub access or keys, so a page that gives orders has nothing to use. The job
with the key cannot write to GitHub; the job that can write has no key and checks the proof again itself.

**Evals.** `scanner/loop/cases/`: five board problems corrected by hand before, and one synthetic case with planted instructions.
The five were recorded from the live web on 2026-12-31, after the problems, so they show those pages as they are now.
A case passes on the first try or on both of two more. Any change to the prompt, model, rules or cases voids earlier results. The
schedule and drafts wait until all pass.

**Corrections.** `/loop accept|change|reject <run> <why>` on issue #270, or merging, changing or closing the draft. After a
change or rejection the loop only looks, until that run is an eval case: `node loop/record.ts <case id> <trace.json> '<expect>'` in `scanner/` makes one of what the run saw, from its trace. Without a
trace, `--from <run>` records the web as it is now.

**Traces.** Every run that asked Claude leaves a file with what it read, every lookup, and the tokens of each request by kind: the artifact `traces` of the workflow run, for 30 days.
`npm run loop:replay -- <trace.json>` shows it and plays it again through today's code, without the web and at no cost; `--ask` asks Claude again, for at most `--cap` dollars.
Everybody can download the artifacts of a public repository, and a trace holds public pages only. [How it works](https://borderless.cyclebyte.dev/ai-infrastructure#agent-traces).

**Log.** Every run: what started it, model, tokens, cost, result, proof and the owner's answer, on the branch
[`loop-log`](https://github.com/ba5eem/borderless/tree/loop-log), with a summary counted from it.

**Not covered.** Systems the scanner cannot read (Kula, Zoho Recruit, a company's own) are named, not fixed. A correction shows up on the
site after a deploy and the next weekly re-check.
