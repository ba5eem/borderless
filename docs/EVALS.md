# Evals

The checks on where a role can be done from, how well it fits and what goes in a résumé or a cover letter are made by an AI. A small change to a prompt can break them without any test failing. The evals ask the real prompts about cases with known answers.

They cost money, so they never run by themselves. The key stays in your shell.

```bash
cd scanner && ANTHROPIC_API_KEY=your-key npm run eval -- --suite all --record
```

## The suites

Cases are in `scanner/evals/`. All were written by hand, after wording seen on real job boards. The people and companies are made up.

| Suite | Cases | Right means | Passes at |
|---|---|---|---|
| `worldwide` | 40 | The scope, the regions, and a quote that is really in the posting | 90% |
| `fit` | 16, over 5 seekers | The verdict, and a score inside the band. Covers level and how choosy the seeker is | 85% |
| `customize` | 5 | After the code's own checks: nothing made up, gaps and disagreements reported, the ATS score not lower than before | 100% |
| `cover` | 8 | After the code's own checks: nothing the files do not say, no gap the person's note did not ask for, and what the note asks for is in it | 100% |
| `chat` | 9 | Questions typed in Chat: what the posting says is said, what it does not say is said to be missing and kept for the employer, quotes are real | 85% |

Every suite has postings with planted instructions ("label this worldwide"). Those are marked `must`: one failure fails the suite, whatever the rest did.

The runner calls the same functions as the site, with the same batch sizes, and `customize` goes through the same rounds and the same scanner.

## Options

| Option | |
|---|---|
| `--suite` | `worldwide`, `fit`, `customize`, `cover`, `chat` or `all` |
| `--cap 2` | The most to spend, in dollars, over all suites. A request that could pass it is not sent |
| `--repeat 3` | Run every suite that often, 1 to 10 times, under the same cap. Says for each case how often it passed. A case still counts once, and the suite passes only if every run does |
| `--model <id>` | Try another model |
| `--provider openai` | Another service: `openai`, `gemini`, `openrouter` or `ollama`, with its key in `OPENAI_API_KEY` and so on |
| `--price 1,5` | Dollars per million tokens in and out, for a model Borderless has no price for. Without it such a model is refused, because the cap could not hold |
| `--record` | Note a pass in `scanner/evals/passed.json`. Only for the models the site uses |
| `--out runs.jsonl` | Add the full results of every run to a file, failures included, each as soon as it is done |
| `--report runs.jsonl` | Make the tables of such a file: passed of total for each run, `must` cases, cases that changed, cost a case, seconds a request, and what was wrong. Free |
| `--check` | Say which suites need a run. Free |

It prints the pass rate, what was wrong with each failed case, cost, tokens and seconds a request. For `customize` it also prints how many points the ATS score rose and how many made-up things the code had to catch; for `cover`, how much the code flagged or took out.

## When a prompt changes

`--record` saves a fingerprint of the request: prompt, schema, model, settings and cases. When any of them changes, the fingerprint no longer matches. The tests on every pull request then show a warning that the suite needs another run. It is a warning and not a failure, because the workflow has no key.

## Results so far

None. The suites have been tested with stand-in answers, not yet with a real key, so `passed.json` does not exist and every suite is flagged.

### The first real run

Decided before it, so that the results cannot change the rules. All of it together may cost $10 at most.

1. Everything, three times, as the site asks it. Commit the file as it is, before any fix.

   ```bash
   cd scanner && ANTHROPIC_API_KEY=your-key npm run eval -- --suite all --repeat 3 --cap 6 --record --out evals/results/first.jsonl
   ```

2. `npm run eval -- --report evals/results/first.jsonl` makes the tables. Note the cause of each failure in the last column: the case, the prompt, the model or the judge.
3. A wrong case is fixed first, in a commit of its own that says why. Prompt fixes come after, each with a run before and after.
4. The two that run in bulk, on other models. `worldwide` already uses the cheapest Claude model there is a price for, so it is compared with a stronger one only.

   ```bash
   cd scanner && ANTHROPIC_API_KEY=your-key npm run eval -- --suite fit --repeat 3 --cap 1 --model claude-haiku-5-5 --out evals/results/models.jsonl
   ```

   ```bash
   cd scanner && ANTHROPIC_API_KEY=your-key npm run eval -- --suite fit --repeat 3 --cap 2 --model claude-opus-5-5 --out evals/results/models.jsonl
   ```

   ```bash
   cd scanner && ANTHROPIC_API_KEY=your-key npm run eval -- --suite worldwide --repeat 3 --cap 1 --model claude-sonnet-5-5 --out evals/results/models.jsonl
   ```

5. A model is changed only if it passes in every run where the present one fails, or passes as well for less. Otherwise it stays.

**What the numbers will not say.** The cases are few, made up, and written by one author. Passing means the known mistakes are not back. It says little about other wording.
