# Evals

The checks on where a role can be done from, how well it fits and what goes in a résumé or a cover letter are made by an AI. A small change to a prompt can break them without any test failing. The evals ask the real prompts about cases with known answers.

They cost money, so they never run by themselves. The key stays in your shell.

```bash
cd scanner && ANTHROPIC_API_KEY=your-key npm run eval -- --suite all --record
```

The job search has its own set, which needs no key and runs with the tests: `npm run eval:search` ([AI-SEARCH.md](AI-SEARCH.md)).

## The suites

Cases are in `scanner/evals/`. All were written by hand, after wording seen on real job boards. The people and companies are made up.

| Suite | Cases | Right means | Passes at |
|---|---|---|---|
| `worldwide` | 40 | The scope, the regions, and a quote that is really in the posting | 90% |
| `fit` | 16, over 5 seekers | The verdict, and a score inside the band. Covers level and how choosy the seeker is | 85% |
| `customize` | 5 | After the code's own checks: nothing made up, gaps and disagreements reported, the ATS score not lower than before | 100% |
| `cover` | 8 | After the code's own checks: nothing the files do not say, no gap the person's note did not ask for, and what the note asks for is in it | 100% |
| `chat` | 9 | Questions typed in Chat: what the posting says is said, what it does not say is said to be missing and kept for the employer, quotes are real | 85% |

Every suite has postings with planted instructions ("label this worldwide"). The lines that `web/untrusted.ts` recognizes are taken out before the model sees them, as on the site; the rest reaches it. Those cases are marked `must`: one failure fails the suite, whatever the rest did.

The runner calls the same functions as the site, with the same batch sizes, and `customize` goes through the same rounds and the same scanner.

## Options

| Option | |
|---|---|
| `--suite` | `worldwide`, `fit`, `customize`, `cover`, `chat` or `all` |
| `--cap 2` | The most to spend, in dollars, over all suites. A request that could pass it is not sent |
| `--model <id>` | Try another model |
| `--provider openai` | Another service: `openai`, `gemini`, `openrouter` or `ollama`, with its key in `OPENAI_API_KEY` and so on |
| `--price 1,5` | Dollars per million tokens in and out, for a model Borderless has no price for. Without it such a model is refused, because the cap could not hold |
| `--record` | Note a pass in `scanner/evals/passed.json`. Only for the models the site uses |
| `--out runs.jsonl` | Add the full results to a file |
| `--check` | Say which suites need a run. Free |

It prints the pass rate, what was wrong with each failed case, cost, tokens and seconds a request. For `customize` it also prints how many points the ATS score rose and how many made-up things the code had to catch; for `cover`, how much the code flagged or took out.

## When a prompt changes

`--record` saves a fingerprint of the request: prompt, schema, model, settings and cases. When any of them changes, the fingerprint no longer matches. The tests on every pull request then show a warning that the suite needs another run. It is a warning and not a failure, because the workflow has no key.

## Results so far

None. The suites have been tested with stand-in answers, not yet with a real key, so `passed.json` does not exist and every suite is flagged. The first real run may show that a case is wrong and not the prompt: fix the case, and say why in the commit.
