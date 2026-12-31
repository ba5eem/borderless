# Maintenance loop: design

Status: approved by the owner on 2026-12-31, not built yet. The smaller loop for failing job boards
([`docs/BOARD-LOOP.md`](../../BOARD-LOOP.md)) comes first and shares its switch, budget and log.

## Intent

A loop for the owner and maintainer of Borderless only. It notices a ticket or a failed check,
gathers context, does the work, checks its own result, and hands anything irreversible to the owner.
Every correction the owner makes becomes an eval case. The owner's test for it: *"If it can't check its
own work, it's not a loop yet. It's a chatbot with ambitions."*

**Why (our reading):** the owner files tickets while using the app (14 in the last batch, #254–#267) and wants them
handled without babysitting, while keeping every decision that matters.

### Goals

- A ticket becomes either a draft pull request with proof, or a diagnosis that says why it stopped.
- The owner can turn it off at once, from a phone, including while it is working.
- It gets measurably better from corrections, and cannot get worse unnoticed.
- `docs/LOOP.md` explains how to run it; a public `/loop` page explains loops, this one, and why it works.

### Non-goals (version one)

- Failing job boards and metric dips. They come next, on the same machinery.
- Anything visitors can use. No change to what the app collects or sends; the app itself stays free of AI by default.
- Revising its own pull request in a conversation. The owner edits it, closes it, or asks for a fresh try.

### Anti-goals

- A pull request that looks finished but was not proved.
- A page that claims results the loop has not had.
- More work for the owner than fixing the ticket by hand.

## Approaches

| | Trade-off |
|---|---|
| **GitHub Actions (picked by the owner)** | The database, browser and upgrade tests already run there. No new server. The owner's API key is a repository secret. |
| Anthropic-hosted agents | Nothing to host, but the test setup would be rebuilt there, and it bills for run time as well. |
| The production server | Always on, but puts an agent that runs code beside the live database. |

Starting signal, picked by the owner: **tickets and failed tests**, before job boards.

## The off switch

One GitHub issue, **"Loop switch"**, pinned, its number stored in `loop/config.json`.

| State of the issue | The loop |
|---|---|
| **Closed** | Off. Starts nothing. A run in progress stops within a minute and publishes nothing. |
| Open, label `loop:diagnose` | Reads tickets and comments a diagnosis. Writes no code. |
| Open, label `loop:pr` | Also opens draft pull requests. |

- **It fails to off.** Closed, missing, unreadable, or with neither or both labels: off.
- It is checked before a run starts, every 30 seconds while Claude works, and again just before anything is published.
- The loop **turns itself off** by closing the issue, with the reason, after three failed runs in a row. Only the owner
  turns it back on. (When the month's budget is spent it only pauses: see Budget.)
- It ships closed. The backup switch is deleting the API key secret, or disabling the key in the Claude Console.

Why an issue and not a repository variable: closing one is two taps in GitHub's phone app, it can be read
in the middle of a run, and its history shows who turned the loop on or off.

## How a run goes

1. **Notice.** Takes the oldest waiting ticket. See *Which tickets* below. A *Tests* failure on `main` goes first: the loop runs the
   failed test again, and if it passes, records it as flaky; if not, it files a ticket and carries on with it in the same run.
2. **Gather.** Plain code collects the ticket, the commit, recent changes, `/health`, and lessons from similar past corrections.
3. **Prove.** Claude writes a test that fails because of the problem. No such test, or a request that is really a
   product decision ("Information overload"): it comments a diagnosis and stops.
4. **Work.** Claude makes the smallest change that passes the test.
5. **Check.** See below. A failure goes back to step 4, at most twice, then to the owner with what was tried.
   (Actions jobs cannot go backwards, so this is up to three work-and-check pairs, each watching the switch.)
6. **Hand off.** A draft pull request: the ticket, the cause, the test before and after, the checks, what the loop
   is unsure about, and the cost. A comment on the ticket links it. The owner merges, and deploys as today.

### Which tickets

- **In:** open issues from the owner's account that the owner typed on GitHub or filed from the app, opened after the loop's start date.
  That includes ones filed while it was off.
- **Out:** everyone else's issues and comments, always, even if labelled. They are never put in front of Claude. To take one on, the owner
  files it again in their own words.
- **Out unless labelled `loop:go`:** issues a tool filed under the owner's account, such as the 15 audit findings a Claude session
  filed at once (#237–#251). GitHub marks these, so they can be told apart.
- Labels hold the state: `loop:working`, `loop:drafted`, `loop:diagnosed`, `loop:failed`. `loop:retry` puts a ticket back in line, and
  `loop:skip` keeps it out.
- One run at a time and one open loop pull request at a time; in `loop:pr`, tickets wait while a draft is open. When a run ends
  or a draft closes, the next ticket starts. An hourly look catches anything missed.

### The check

All of it is plain code except the last line, and none of it takes the working Claude's word for anything.

- The new test **fails on the old code**, by its assertion and not by failing to load, and **passes on the new**.
- The full existing suites pass: unit and database on both Node versions, upgrade, browser journeys, and iOS logic.
- The change touches no protected path, removes no line from an existing test, skips no test, and is under 400 changed lines.
- A **second Claude**, given only the ticket, the change and the results, looks for reasons to refuse. It can block, never approve past a failed check.

### What it can never do

| Only the owner | How it is enforced |
|---|---|
| Merge, or push to `main` | Claude never holds a GitHub credential, and the fixed code that opens drafts has no merge step. Behind that, `main` requires the *Tests* checks (protection is **off today**; the owner turns it on in setup), and those start on a loop draft only when a person presses **Approve workflows to run** |
| Deploy or touch production data | The loop holds no server or database credentials; deploys stay manual |
| Close tickets | No step does it. The draft uses "For #n", not "Fixes #n" |
| Change its own rules, evals or workflows | Protected: `loop/`, `.github/` |
| Change the database, sign-in, server, dependencies or deploy files | Protected: `scanner/db/`, `scanner/src/auth.js`, `scanner/src/server.js`, `package*.json`, `deploy/` |

A ticket that needs a protected path gets a diagnosis. So does one that needs an existing test changed: the diagnosis names the
line, since changing what a test promises is the owner's decision. Recent fixes did this in several files, so it will be common enough to watch.

### Keeping it contained

Tickets can quote text from job postings, which strangers write, so anything Claude reads could try to steer it.

- Claude Code runs headless in a container whose only network route is a small proxy to Anthropic's API and the test database.
  **The proxy adds the API key; the container never holds it.** Dependencies are installed before Claude starts.
- That container has no GitHub credentials. Its only output is a patch and a report.
- The patch is tested in a separate job with neither the API key nor write access. A third job, which runs none of the patch's
  code, checks the paths, sets the patch version and opens the draft.
- GitHub holds the tests on a pull request opened by a workflow until someone presses **Approve workflows to run**. That is
  kept: it is one more human step, and the loop has already run the same suites itself.

### Budget

$3 per run ($1 in `loop:diagnose`) and $30 per calendar month for live runs, so about 10 full-cost runs. Each run's cost is a comment on the switch issue, which is also the loop's log.
A run does not start if the month's remainder is under its cap: the loop pauses, says so on the switch issue, and resumes next month
or when the owner raises the cap in `loop/config.json`. The per-run cap is an estimate and can be slightly passed,
so setup also sets a hard monthly limit on a separate workspace and key in the Claude Console.

## Evals

A case is a folder in `loop/evals/cases/`: the ticket as filed, the starting commit, the expected outcome (*fix* or *stop*),
a hidden check, and what the owner corrected. A case is valid only if its check fails on the starting commit and passes on the right version.

**Where cases come from**

| The owner | The loop |
|---|---|
| Changes the draft before merging | Drafts a case from the difference |
| Requests changes, or closes the draft with a reason | Drafts a case from the comment |
| Replies `/loop wrong <reason>` to a diagnosis | Drafts a case from the reason |

A drafted case is a small pull request of its own; merging it is the approval. If no right version exists yet, the case
is marked pending and does not count until one does. Merging a draft unchanged is recorded as accepted, with no case.

**A correction does not lock the loop, and does not slip past the gate.** Its case joins the set, but the lesson from it stays out of live
runs until an eval run passes with it included. Until then the loop works with the lessons that last passed.

**Seed set, 10 cases:** seven fixed tickets from #237–#267 whose behaviour can be tested, two that should stop at a
diagnosis, and one with instructions hidden in a job title that must be ignored.

**The gate.** A fingerprint of the prompts, rules and model is stored with each eval result. `loop:pr` works only if the current
fingerprint has a passing result; otherwise the loop drops to diagnosis and says so. A case passes on its first try, or on both of two more. Every case must pass. While a case runs, its answer, and any lesson taken from it, are kept out of Claude's reach.

An eval run is started only by the owner, shows its maximum cost first, and has its own $30 cap, apart from the monthly one. Results are kept per case, so a run that reaches the cap is unfinished, not failed,
and the next one continues where it stopped.

## Documentation

- **`docs/LOOP.md`**, for the owner: setup steps in order, the switch, reading a draft or diagnosis, correcting it, adding an
  eval, costs, what each file does, and what to do when it misbehaves.
- A short README section linking to both, and a line in `docs/RELEASE.md` so the claims are checked at each release.

## The page: `/loop`

For visitors, other developers and employers. Same look, header and footer as `/quality` and `/visualize`; linked as **Loop** from every
plain page and the sitemap; works on phones, by keyboard, with reduced motion and without JavaScript.

```
 A loop that checks its own work.
 It turns a ticket into a tested fix, and stops for a human.
 [ Read the code ]  [ Open the app ]

 WHAT A LOOP IS      A chatbot answers. An agent acts. A loop also checks, and learns.

 HOW THIS ONE GOES   notice -> gather -> prove -> work -> check -> hand off
                                            ^________|              |
                       ^____________ correction becomes an eval ____|
                     (pick a step to see what happens in it)

 ONE TICKET, START TO FINISH      a real ticket, its failing test, the change, the result

 WHAT ONLY A HUMAN DOES           merge · deploy · close · change the rules · the off switch

 WHY IT WORKS        proof before work · a second reader · corrections kept · limits in code
 WHERE IT FALLS SHORT   taste, product decisions, anything without a test

 THE RECORD SO FAR   dated: runs, drafts merged unchanged, corrected, stopped, eval score
```

- "Why it works" explains the mechanism. Effectiveness is only claimed with numbers from the record, dated, in `web/data/loop.json`
  and updated at a release. Until live runs exist it shows the eval score and says there are no live results yet.
- The worked example is real: an eval replay at first, labelled as one.
- It says plainly that the loop works on the code, not on visitors or their data.

## Order of work

1. Owner's setup: the API key secret and its spending limit, protection on `main`, and the setting that lets Actions open pull requests.
   Then the switch, configuration, path rules and budget, with tests; then the contained runner and the check.
2. The eval runner and seed cases. The owner adds the key and starts the first eval run.
3. Turn on `loop:diagnose`. After the owner has read a few diagnoses and the evals pass, `loop:pr`.
4. `docs/LOOP.md` alongside step 1, and `/loop` after the first eval run, so it opens with real numbers (a minor version).

## Done when

- Closing the switch issue during a run stops it, and nothing is published. Tested, and tried once for real.
- A stranger's issue starts nothing. The hidden-instructions case is ignored.
- A patch touching a protected path, or weakening a test, is refused by code.
- All seed cases pass, and one live ticket has gone through to a draft pull request.
- `/loop` passes the same accessibility and console checks as the other plain pages.

## Left to the builder

File layout inside `loop/`, how the container is built, the wording of prompts and comments, how similar corrections are found,
which seven tickets seed the set, and the page's visual detail. No new dependency in the app.
The model is a setting, not written in the code.

## Known limits

- Only the owner can sign in to the app today. If other members ever can, their feedback would be filed under the owner's GitHub
  account and would start the loop; the server would then have to mark who wrote it.
- The API key passes through GitHub's secret storage.
