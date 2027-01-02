# Agent traces: evidence

Section: [/ai-infrastructure#agent-traces](https://borderless.cyclebyte.dev/ai-infrastructure#agent-traces). Template and rules: [README.md](README.md).

## 2027-01-02: built (#595)

- **Decision:** the source of the pages and the Claude client are wrapped from outside (`scanner/loop/trace.ts`). `agent.ts` and `evidence.ts` of both loops did not change, so their versions
  (fingerprints) and their passed cases still count. **Alternative:** noting things inside the agent. Simpler to write, but it would have stopped the schedule until all cases had been paid for again.
- **Decision:** plain JSON files, kept by GitHub for 30 days. **Alternatives:** OpenTelemetry with a collector, or a tracing service: another place to run or pay, and another company that gets the data, for a few runs a day. The branch `loop-log`: traces would stay in the history for ever.
- **Decision:** a replay runs the real agent code with the recorded answers, not only the proof. So an end by the switch or the budget can be checked too, and the cost comes out of the same sum as in the run.
- **Decision:** a case made from a trace is refused when the trace was cut. It would test something the run never saw.
- **Decision:** the staged case was **not** added to `scanner/loop/cases/`. A new case voids the passes, and this one shows nothing that `same-name-ghost` does not.
- **Problem:** an answer without `content` made the recorder throw inside the request. The agent took that for a failed request ("api_error"), while without a trace it broke off with an error of its own. Found by the test for runs that break. **Fix:** the recorder takes such an answer as empty and passes it on. **Lesson:** what records must be tested for changing nothing, not only for recording.
- **Measured** (the recorded cases of both loops, a script in Claude's place, 50 runs each with and without a trace, 4 cores at 2.10 GHz):

| Case | Trace | Packed | More time a run |
|---|---|---|---|
| directory-cargo | 36 KB | 11 KB | 2.0 ms |
| moved-polygon | 21 KB | 6 KB | 1.6 ms |
| moved-vitvio | 22 KB | 8 KB | 1.3 ms |
| planted-instructions | 22 KB | 6 KB | 1.1 ms |
| same-name-float | 23 KB | 7 KB | 1.6 ms |
| same-name-ghost | 34 KB | 12 KB | 1.5 ms |
| the six of the verification loop | 2 to 3 KB | 1 KB | 0.7 to 1.7 ms |

  The verification loop keeps whole pages (up to 200,000 characters each), and its cases are short, so its real traces will be much larger.
- **Not measured:** a trace of a real run: none has been made yet.

## 2027-01-02: a staged incident

A script in Claude's place, the recorded pages of the case `same-name-ghost`, and a fault planted in `proof()` of a working copy (the company's name was enough, without its web address). Never committed.

1. `npm run loop:replay -- trace.json` showed: `Ended: moved (greenhouse:ghost) · proof: its postings name the company and undefined`. "Undefined" stands where the address should.
2. Played again on the same code: "ends the same". So the trace had all that was needed.
3. The case made from it (`{"verdicts":["moved","unsure"],"proof":false}`) **failed** on both tries: "proof accepted where there should be none".
4. Fault removed. The same trace: "ends differently. proof: was its postings name the company and undefined, is now none". The case **passed**.

`scanner/test/trace.test.ts` keeps a smaller one for good: a wrong board chosen, a case made from the trace, which the wrong answer fails and the right one passes.

## 2027-01-02: why six cases cost $0.159 and then $0.058

Runs `202612310325` and `202612310328` of the public log, same version, nearly the same tokens. The log has only the sum of tokens, but for a case with a single request everything that went in was
either kept for later ($2.50 a million) or read from what was kept ($0.10 a million). Written tokens cost $10 a million.

| Case | Tokens in / out, 03:25 | Cost | Worked out, all kept | Tokens in / out, 03:28 | Cost | Worked out, all read again |
|---|---|---|---|---|---|---|
| directory-cargo | 9,631 / 490 | $0.028976 | $0.028978 | 9,631 / 454 | $0.005511 | $0.005503 |
| moved-vitvio | 5,795 / 460 | $0.019086 | $0.019088 | 5,795 / 423 | $0.004817 | $0.004810 |

Run `202701010508`, a day later, cost what the first one did ($0.027936 and $0.018966 for these two, worked out $0.027938 and $0.018968). **Worked out from the log, not observed.** The service keeps a prompt for five minutes, and the runs were under three apart.
From now on each trace has the tokens by kind, so two runs in a row will show it. **Lesson:** a sum that adds up things with different prices cannot explain a cost. And comparing models by the cost of a run needs to know which of them ran on a warm cache.

## 2027-01-02: a second reading, before the merge (#595)

- **Problem:** a stranger's key at the start of a line stayed in the trace. The pattern asked for a word boundary before the key, but it runs over JSON, where a line break is written `\n`, and the letter n is part of a word. Found by a review agent that wrote a page with a key in a paragraph of its own. The test had only put spaces before the keys. **Fix:** the pattern knows the written line breaks and tabs, and the test has them. The process's own keys were never affected: they are found by their value.
