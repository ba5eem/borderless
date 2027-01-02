# Verification agent: evidence

Section: [/ai-infrastructure#verification-agent](https://borderless.cyclebyte.dev/ai-infrastructure#verification-agent). Template and rules: [README.md](README.md).

## 2027-01-02: what was there before this log (#593)

Built before evidence was collected, in #302; code in `scanner/verify/`. No notes were kept at the time. The decisions and problems on the page were taken from
those issues, their commits and the documents in `docs/`, and nothing else was added from memory.

- **Measured:** Nothing. It had only run with stand-in answers.
- **Not measured:** Accuracy, cost and time with a real key.

## 2027-01-02: the sample and the bar, before the first real check (#596)

- **Decision:** 30 companies, the first of the loop's own order (`queue()` in `scanner/verify/run.ts`), drawn once from the live site's list and kept in `scanner/verify/sample/companies.json`. `draw` refuses to run a second time. **Alternative:** 30 at random from all that need a check. That would say more about the whole, but not about what the agent will do first.
- **What came out:** 10 companies whose sources disagree and 20 with evidence from before 2024. None is a large company or one with nothing settled, so the result will say nothing about those. All 30 are shown as hiring worldwide today, so the measurement also says how often that is out of date.
- **Decision, the bar:** no false "hires worldwide" that code accepted, at least 10 accepted answers, 90% of them right, at most one accepted quote that does not support its verdict, $0.50 at most for an answer both accepted and right. **Why only accepted ones:** only those would ever be proposed. All others are counted and shown, but harm nobody.
- **Decision:** the order of the loop follows the open roles, which change every day, so its daily order would drift away from the sample. The workflow got an option `sample` that takes the drawn companies and can only look. **Alternative:** the normal runs, hoping that they meet the same companies.
- **Decision:** the owner answers first, and each answer has its time. One given after Claude's fails the bar. It is not dropped in silence.
- **Decision:** whether a quote supports its verdict is asked apart from whether the verdict is right. A right verdict with a quote about another team is luck.
- **Limit, known beforehand:** with no false "worldwide" among 15, the true share could still be about one in five (3 divided by 15, the usual rule for none seen, at 95%).
- **Problem:** in the first draft of the comparison, a word on an older run's quote would have counted for a newer run of the same company. Now each word belongs to one run. A test holds it.
- **Tested** with made-up answers: each kind of error, a stopped check, a late answer, two versions mixed, the time a run goes on after the switch.
- **Not measured:** accuracy, cost, time and the stop on real companies. Nothing has run with a real key.
