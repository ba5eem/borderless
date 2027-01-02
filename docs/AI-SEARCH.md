# Describe it: job search by meaning

In **Opportunities → Describe it** you say what you are after in your own words: "senior Node.js work I can do from Cebu as a US citizen, not crypto". It is off until you turn it on, because it downloads about 6 MB the first time. No AI key, no account, and what you type stays in the browser.

The public page [/ai-infrastructure](https://borderless.cyclebyte.dev/ai-infrastructure) tells the whole story: data flow, decisions, troubleshooting, attacks, recovery and results. This file is for whoever changes the code.

## The parts

| File | Does |
|---|---|
| `web/search/understand.ts` | A sentence into the work and its conditions, by rules; the next sentence changes the search or begins a new one |
| `web/search/conditions.ts` | Whether a role fits: yes, no, or "does not say" |
| `web/search/meaning.ts` | What a posting's text is about, as 128 numbers, and the file all browsers get |
| `web/search/retrieve.ts` | Words (BM25) and meaning, joined, then put in order again. The weights are `W` |
| `web/search/worker.ts`, `client.ts`, `ui.ts`, `metrics.ts` | The worker, the page's side, what you see, and the times kept in the browser |
| `scanner/src/meaning.ts` | Stores the numbers with each posting; `GET /api/meaning` sends them |
| `web/untrusted.ts` | Text from strangers: what an AI gets of it and what is taken out |
| `scanner/evals/search.json`, `search.ts` | Made-up postings and searches with known answers, and how they are scored |

✦ Ask and Chat get the search as a read-only tool, `find_roles`, while it is turned on.

## When you change something

1. `cd scanner && npm run eval:search`. Add `-- --misses` to see what went wrong in the first half of the set. Do not choose weights by the second half.
2. Changed `workText`, the model, or the wordings in `untrusted.ts`? Raise `MEANING_VERSION`. The next `migrate` reads every open posting again (45.8 s for 61,133 postings).
3. Results moved on purpose? `npm run eval:search -- --record`, then put the new numbers on `web/ai-infrastructure.html`. Every number there that comes from a file has `data-n`, and `search-page.test.ts` names each one that is out of date.
4. Speed: `DATABASE_URL=… node evals/search-speed.ts --record` on a scanned copy, then `node browser/search-speed.ts http://localhost:3000 --record` against a server on it. One at a time.

## Targets

For 95 of 100 searches (`TARGETS` in `metrics.ts`):

| What | Target | Why |
|---|---|---|
| A search | 500 ms | It should feel like the page answering. Above about a second people notice that they wait |
| Checking conditions | 250 ms | It runs on the page itself, so it is time in which nothing else there can move |
| The first search | 10 s | Once for each visit, with a message that says what it waits for |
| A question to your own AI | 20 s, $0.05 | Up to five requests; you see the cost under each answer |

On a desktop the first three are met. On a screen slowed down like a phone a search is not under 500 ms: the conditions are checked on the page. Moving them into the worker is the next step. Questions to an AI have not been measured here, because that needs a key.

## Not known

- How well it works for real people. The set is small, written with AI help, and not checked by a second person.
- How a real model reacts to a posting with orders in it. The prompts have such cases ([EVALS.md](EVALS.md)), not yet run with a key.
