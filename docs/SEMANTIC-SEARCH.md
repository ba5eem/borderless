# Closest to you first

Borderless used to compare words only. "Distributed systems" in your profile did nothing for a role called "High-throughput Go services". **≈ Closest to you first**, in ✦ Matches, orders roles by what they are about as well. It is off until you turn it on, because it downloads 4 MB the first time.

Searching in your own words, over the descriptions too, is another feature: [AI-SEARCH.md](AI-SEARCH.md).

## What it changes

- **✦ Matches:** roles without a score are ordered by how close they are to you, not by date. A role's **Why** names the words its title shares with you and the line of your profile or résumé it is closest to.
- **A full AI run:** looks at the 200 closest roles that still need work, and says how many it left out. Without it, a run looks at every role that passes your filters.
- **Opportunities:** a search also lists up to ten *Similar titles*: "lawyer" finds "Legal Counsel".

The filters (where you can work from, level, languages, role types) work as before and come first. Closeness never brings back a role they hide.

## How it works

1. A worker in your browser turns each job title into 128 numbers. It does the same with your profile and the lines of your main résumé.
2. It makes two lists: titles by the words they share with you, and titles by closeness in meaning.
3. It joins them by place (reciprocal rank fusion, constant 60), so a role high in either list comes up and one high in both comes first.

All 42,000 open titles take about a second on a server; a phone will be slower. Your profile and résumé stay in the browser and nothing is saved but the on/off switch, because working it out again is quicker than storing it.

Code: `web/semantic/` (`embed.ts` the numbers, `hybrid.ts` the order, `worker.ts`, `closeness.ts` the switch).

## Why this model

The model is [potion-base-4M](https://huggingface.co/minishlab/potion-base-4M) (MIT), kept in `web/semantic/model/`. It has one fixed vector for each piece of a word and adds them up. MiniLM or BGE would understand sentences better, but they need ONNX Runtime with WebAssembly, which the page's security policy does not allow, a download of 20 MB or more, and minutes for this many titles. A plain list of numbers needs none of that.

Doing it on the server (`pgvector`) would let it read whole descriptions. It was left out for now: it adds a database extension, and the benchmark below shows what titles alone can do.

## Measured

2,679 real open roles with a description, picked at random on 2026-12-31, and seven made-up seekers. The order sees titles only. A role counts as right when its **description**, which the order never sees, names at least three of the seeker's skills and at least a third of all the skills it names.

| Order | Right, in the first 60 | Found in the first 200 | Roles to read to find half | AI cost to find half |
|---|---|---|---|---|
| Newest first (before) | 3.0 | 14% | 1,199 | $4.62 |
| Shared words | 9.3 | 26% | 862 | $3.32 |
| Meaning | 13.1 | 28% | 611 | $2.36 |
| **Both (used)** | 10.9 | **33%** | **588** | **$2.27** |

So a run finds the same number of right roles for about half the money. Three limits:

- "Right" is a rule about skills in the text, not a person's judgment.
- It does not help everyone. For the support seeker, half the right roles came later (1,158) than newest first (683), though six rather than none were in the first 60.
- Meaning alone does better in the first 60. Both was kept because it finds more in 200, which is what a run looks at.

Run it again on a new sample of `[{ id, title, day, text }]`:

```bash
cd scanner && node evals/semantic.ts sample.json
```
