# Evals: evidence

Section: [/ai-infrastructure#evals](https://borderless.cyclebyte.dev/ai-infrastructure#evals). Template and rules: [README.md](README.md).

## 2027-01-02: what was there before this log (#593)

Built before evidence was collected, in #300; code in `scanner/evals/`. No notes were kept at the time. The decisions and problems on the page were taken from
those issues, their commits and the documents in `docs/`, and nothing else was added from memory.

- **Measured:** The five prompt suites: nothing. The six job board cases on three models, 2026-12-31: runs `202612310304` (6 of 6, $0.391), `202612310325` (6 of 6, $0.159) and `202612310322` (4 of 6, $0.015) in `runs.jsonl` on the branch `loop-log`.
- **Not measured:** The pass rate of any prompt suite.

## 2027-01-02: repeats and a report, before the first real run (#594)

- **Decision:** a case counts once, however often it ran. 40 cases three times are 40 cases that were seen three times, not 120: the repeats say how steady an answer is, not how it does on other wording.
- **Decision:** with `--repeat`, a suite passes only when every run does. **Alternative:** the majority, as the cases of the two agents (first try, or two more). Stricter here, because nothing checks these answers again for the visitor.
- **Decision:** all repeats share one `--cap`, and a run that is stopped ends them. Cases it did not reach are shown as not run, never as failed.
- **Decision:** each run is written to `--out` as soon as it is done, with its time and version, and `--report` makes the tables from that file. Numbers on the page then come from a file in the repository, not from a screen. Runs of another version or model get a row of their own and are never added up.
- **Decision, before any result:** the order of the first run, the $10 limit and the rule for changing a model are in [EVALS.md](../EVALS.md#the-first-real-run).
- **Problem found while writing that plan:** the issue asks for a cheaper and a stronger model for `worldwide` and `fit`. `worldwide` already uses the cheapest Claude model that has a price in `web/llm/price.ts`, so only a stronger one can be tried there.
- **Tested** with stand-in answers: one case that fails in one of three runs, one that always fails, the cap reached in the second run.
- **Not measured:** everything that needs a key: no suite has run, no model was compared, and `passed.json` does not exist.

## 2027-01-02: a second reading, before the merge (#594)

- **Problem:** the command written down for the first paid run would have failed after its first suite, because the folder for its results did not exist. The money would have been spent and the results only on the screen. Found by a review agent that ran the command against a local service that was not there. **Fix:** the folder is made and the file opened before the first request.
- **Problem:** the report made two rows of one repeated run when the answers named their models in another order. **Fix:** it goes by the model that was asked for.
