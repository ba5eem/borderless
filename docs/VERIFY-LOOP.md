# The verification loop

A company marked "Unproven", or one whose evidence is years old, helps nobody. This loop reads what the company's own
pages say about where it hires, and proposes the answer with the exact quote.
It is for the owner only and uses the owner's Claude key. Code: `scanner/verify/`, `.github/workflows/verify.yml`.

1. **Notice.** It takes the companies the site lists that need a check: first those whose sources disagree (hybrid or remote-friendly against
   "worldwide"), then evidence from before 2024, then large companies, then those with nothing settled. Within each group, the most open roles first.
2. **Gather.** Code reads the careers page, the home page and a sample of the open roles.
3. **Work.** Claude reads that, may open a few more of the company's pages, and reports one of four verdicts:
   hires worldwide, hires in some regions only, hybrid or in an office, or unclear. The first three need a quote of at most 250 characters and its page.
4. **Check.** Code that never saw Claude's reasoning looks for the quote on the page, word for word. The page must be the company's own
   site or job board, not from before 2024, and the quote must talk about where people can work. "Used by customers worldwide" does not count.
   The second job reads the page again from the web and repeats the check.
5. **Hand off.** One draft pull request adds the proven answers to `data/verifications.json`. Only the owner merges.

**On the site.** A merged answer sets the company's status, puts the quote and link first in its evidence and counts as high confidence for 90 days,
then as medium until it is checked again. What the owner sets in the admin goes over it. "Unclear" changes nothing.

**Health facts.** Claude may add up to three facts about funding, layoffs or headcount that the company's own pages state. Each needs its own quote
and is kept as "verified" only if code finds it. Nothing is estimated. They are kept in the file and not shown on the site yet.

**Off switch.** [Issue #270](https://github.com/ba5eem/borderless/issues/270), the same one as the [job board loop](BOARD-LOOP.md), with its own labels:
`verify:diagnose` only looks, `verify:pr` may open a draft. No such label, or the issue closed, is off. It is read before every start and every request to Claude.

**Limits.** 5 companies a start, twice a week, $0.50 a company, $15 a month. It also stays inside the $30 a month it shares with the
job board loop. One draft at a time: while one is open, the schedule waits. A company is not checked again for 90 days.

**Pages are untrusted.** Claude has two read-only lookups (the company's pages and what they link to; its open roles) and a form. It has no shell,
files, GitHub access or keys. The job with the key cannot write to GitHub; the job that can write has no key.

**Evals.** `scanner/verify/cases/`: six made-up companies, among them one whose "worldwide" is about customers, one whose old article
contradicts its careers page, and one page with planted instructions. The schedule and drafts wait until all six pass on this version.

## Switch it on

1. Create the labels `verify:diagnose` and `verify:pr`, and put `verify:diagnose` on issue #270.
2. In Actions, run *Verification loop* with `evals`. If all six pass, run it with `companies` and read what it found.
3. When you trust it, change the label to `verify:pr`.

**Not yet done.** It has only run with stand-in answers. No real company has been checked, and the evals have not been run with a real key.

**Traces.** Each check that asked Claude leaves one, as in the job board loop: the artifact `traces`, for 30 days. `npm run loop:replay -- <trace.json>` shows it and plays it again,
and `node loop/record.ts <case id> <trace.json> '<expect>'` makes an eval case of it in `scanner/verify/cases/` ([BOARD-LOOP.md](BOARD-LOOP.md)).
