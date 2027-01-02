# Job board agent: evidence

Section: [/ai-infrastructure#job-board-agent](https://borderless.cyclebyte.dev/ai-infrastructure#job-board-agent). Template and rules: [README.md](README.md).

## 2027-01-02: what was there before this log (#593)

Built before evidence was collected, in #270, #392; code in `scanner/loop/`. No notes were kept at the time. The decisions and problems on the page were taken from
those issues, their commits and the documents in `docs/`, and nothing else was added from memory.

- **Measured:** The first runs on real boards: 17 by 2027-01-01, 2 found to have moved, $1.14 in all, evals included. Source: the README on the branch [`loop-log`](https://github.com/ba5eem/borderless/tree/loop-log), counted by `scanner/loop/log.ts`.
- **Not measured:** Whether "gone" and "unsure" were right: 15 of 17 runs had not been judged by anyone.
