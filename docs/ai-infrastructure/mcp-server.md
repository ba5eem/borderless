# MCP server: evidence

Section: [/ai-infrastructure#mcp-server](https://borderless.cyclebyte.dev/ai-infrastructure#mcp-server). Template and rules: [README.md](README.md).

## 2027-01-02: what was there before this log (#593)

Built before evidence was collected, in #298, #340; code in `scanner/src/mcp-server.ts`. No notes were kept at the time. The decisions and problems on the page were taken from
those issues, their commits and the documents in `docs/`, and nothing else was added from memory.

- **Measured:** Nothing. No count of calls, errors or time was kept.
- **Not measured:** Usage, speed, and how often a caller is told "busy".

## 2027-01-02: load test, counting and two staged incidents (#597)

### The load test came first

`npm run load:mcp` (in `scanner/`): a database of its own with the real list of companies and 68,275 made-up open roles, which is what `/health` of the live site said that day. The real
server runs in a process of its own. Callers ask one of five kinds of question at random and again as soon as they have the answer. Nobody's real questions are known, so the mix is a guess.

**Measured before any change.** Intel Xeon at 2.10 GHz, 4 cores, 16 GB, Node 22.24, PostgreSQL 16.16; callers, server and database on this one computer; 8 seconds for each step:

| Callers at once | Tool | Answers a second | Median ms | 95th percentile ms | Busy | Failed | Answer KB |
|---|---|---|---|---|---|---|---|
| 1 | all | 7 | 10 | 567 | 0.0% | 0 | 9 |
| 1 | compare_companies | 1 | 3 | 4 | 0.0% | 0 | 2 |
| 1 | get_company_intelligence | 1 | 9 | 14 | 0.0% | 0 | 4 |
| 1 | search_companies | 1 | 4 | 6 | 0.0% | 0 | 6 |
| 1 | search_open_roles | 1 | 89 | 264 | 0.0% | 0 | 15 |
| 1 | search_open_roles (stack) | 1 | 518 | 670 | 0.0% | 0 | 18 |
| 1 | *server process* | | | | | | *785 MB, 104% of a core* |
| 5 | all | 9 | 583 | 1236 | 0.0% | 0 | 10 |
| 5 | compare_companies | 2 | 611 | 1328 | 0.0% | 0 | 2 |
| 5 | get_company_intelligence | 2 | 583 | 1379 | 0.0% | 0 | 5 |
| 5 | search_companies | 2 | 472 | 692 | 0.0% | 0 | 12 |
| 5 | search_open_roles | 2 | 614 | 1122 | 0.0% | 0 | 14 |
| 5 | search_open_roles (stack) | 2 | 710 | 1605 | 0.0% | 0 | 18 |
| 5 | *server process* | | | | | | *786 MB, 106% of a core* |
| 23 | all | 9 | 2154 | 5026 | 0.0% | 0 | 9 |
| 23 | compare_companies | 2 | 634 | 2447 | 0.0% | 0 | 2 |
| 23 | get_company_intelligence | 2 | 4074 | 6218 | 0.0% | 0 | 5 |
| 23 | search_companies | 2 | 719 | 1369 | 0.0% | 0 | 7 |
| 23 | search_open_roles | 2 | 3212 | 5628 | 0.0% | 0 | 15 |
| 23 | search_open_roles (stack) | 2 | 3381 | 6203 | 0.0% | 0 | 18 |
| 23 | *server process* | | | | | | *784 MB, 106% of a core* |
| 40 | all | 12 | 1195 | 6612 | 29.6% | 0 | 6 |
| 40 | compare_companies | 4 | 1128 | 2104 | 0.0% | 0 | 2 |
| 40 | get_company_intelligence | 1 | 5777 | 7749 | 61.9% | 0 | 2 |
| 40 | search_companies | 4 | 691 | 2106 | 0.0% | 0 | 9 |
| 40 | search_open_roles | 1 | 4721 | 6612 | 61.1% | 0 | 6 |
| 40 | search_open_roles (stack) | 2 | 5545 | 9684 | 46.2% | 0 | 9 |
| 40 | *server process* | | | | | | *786 MB, 107% of a core* |

- **Problem:** one caller alone kept the server at 100% of a core, and with five callers even the tools that only look into memory took over a second. The server does one thing at a time, so the website waited too.
- **Cause, measured one by one on the same data:** working out where all roles can be done from 378 ms, their kinds 286 ms, sorting 6 ms, 100 roles' skills from the database 4 ms. The first two were done again for every question, and their result changes only with a scan.
- **Why it matters:** the limit of 60 a minute counts questions, not work. 60 of the dearest would have been about half a minute of work in every minute, from one address.
- **Fix:** worked out once per scan, a thousand roles at a time with a pause for others (**measured:** 63 answers a second with one caller, 78 with 23). Then the place is checked before the title, which had cost 48 ms a search.
- **Alternatives:** a lower limit (punishes cheap questions, and two addresses are enough again); a second process or thread for the tools (holds the list, several hundred MB, twice);
  the search in SQL (the rules for place and kind are shared with the browser and are not SQL).

**Measured after both changes, with counting:**

| Callers at once | Tool | Answers a second | Median ms | 95th percentile ms | Busy | Failed | Answer KB |
|---|---|---|---|---|---|---|---|
| 1 | all | 127 | 6 | 16 | 0.0% | 0 | 10 |
| 1 | compare_companies | 25 | 2 | 4 | 0.0% | 0 | 2 |
| 1 | get_company_intelligence | 25 | 7 | 12 | 0.0% | 0 | 4 |
| 1 | search_companies | 30 | 3 | 4 | 0.0% | 0 | 10 |
| 1 | search_open_roles | 24 | 15 | 18 | 0.0% | 0 | 15 |
| 1 | search_open_roles (stack) | 24 | 12 | 15 | 0.0% | 0 | 18 |
| 1 | *server process* | | | | | | *414 MB, 69% of a core* |
| 5 | all | 219 | 21 | 46 | 0.0% | 0 | 10 |
| 5 | compare_companies | 43 | 11 | 27 | 0.0% | 0 | 2 |
| 5 | get_company_intelligence | 42 | 30 | 58 | 0.0% | 0 | 4 |
| 5 | search_companies | 44 | 12 | 28 | 0.0% | 0 | 10 |
| 5 | search_open_roles | 42 | 28 | 42 | 0.0% | 0 | 15 |
| 5 | search_open_roles (stack) | 48 | 28 | 49 | 0.0% | 0 | 17 |
| 5 | *server process* | | | | | | *424 MB, 101% of a core* |
| 23 | all | 239 | 116 | 187 | 0.0% | 0 | 10 |
| 23 | compare_companies | 46 | 17 | 42 | 0.0% | 0 | 2 |
| 23 | get_company_intelligence | 49 | 145 | 209 | 0.0% | 0 | 4 |
| 23 | search_companies | 45 | 19 | 42 | 0.0% | 0 | 9 |
| 23 | search_open_roles | 48 | 136 | 192 | 0.0% | 0 | 15 |
| 23 | search_open_roles (stack) | 50 | 137 | 192 | 0.0% | 0 | 17 |
| 23 | *server process* | | | | | | *479 MB, 103% of a core* |
| 40 | all | 435 | 32 | 280 | 46.3% | 0 | 4 |
| 40 | compare_companies | 164 | 26 | 49 | 0.0% | 0 | 2 |
| 40 | get_company_intelligence | 37 | 264 | 338 | 77.9% | 0 | 1 |
| 40 | search_companies | 166 | 27 | 50 | 0.0% | 0 | 9 |
| 40 | search_open_roles | 32 | 242 | 284 | 79.3% | 0 | 3 |
| 40 | search_open_roles (stack) | 36 | 240 | 297 | 77.4% | 0 | 4 |
| 40 | *server process* | | | | | | *519 MB, 105% of a core* |

- **Decision: 60 a minute, three at once and 20 waiting stay.** At 23 callers every place is taken, and 95% were answered within 187 ms. More places would only move the line into the processor, which is the limit now.

### Counting

- **Decision:** totals for the hour by tool and ending, in memory and once a minute to PostgreSQL. **Alternatives:** a line for each call (would grow with use, and is closer to a record of somebody); Prometheus and Grafana (two more services for one server).
- **Decision:** the time in twelve fixed steps, so that hours can be added up and still give a percentile. The price: a percentile is exact only to its step.
- **Decision:** calls that were turned away do not count towards the times. They end at once and would make a struggling service look fast.
- **Decision:** if a write fails, its totals are kept and added to the next. A write that succeeded while its confirmation was lost is counted twice; that is rare, and better than a question for every call.
- **Measured:** 0.30 to 0.38 µs for each call (a million calls, three times). In three pairs of load tests with one caller, with counting 122, 128 and 120 answers a second, without 122, 118 and 122: no difference that could be told from chance.
- **Targets:** 95% within 1 second (five times the value with every place taken), at most 1% failed, at most 5% busy; missed when the last three hours with 20 calls or more all miss the same one. They come from this computer, **not from the live server**, and should be looked at again once there is real use.

### Two staged incidents

`npm run load:mcp -- --incident slow` and `--incident failing`, five callers:

| | Before | During |
|---|---|---|
| **Slow:** another query locks the postings for 1.5 s, again and again | `get_company_intelligence` 8 ms / 25 ms (median / 95%), `search_open_roles` 14 / 31, the other two 3 / 5 | 1,050 / 2,355, 24 / 2,323, the other two 3 / 5. "Degraded: 5% or more took longer than 1 second" |
| **Failing:** the table with the company news is gone | none of 492 calls failed | 163 of 170 `get_company_intelligence` failed, none of 721 others. "Degraded: more than 1% of the calls failed" |

- What they showed: which tools are hit points at the cause (only two ask the database). Seven calls of the failing tool still worked, because their answers were kept in memory from before.
- **Problem:** the script moved its counts back an hour to fill three hours, and one row landed on the next. Fixed in the script; the first run of the drill had stopped there.
- **Lesson:** the limits had been set by thinking about database connections (#340). Measuring showed that the processor gave out long before the connections did.
- **Not measured:** real use, the live server, and the drill with the owner.
