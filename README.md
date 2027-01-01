# Job board loop: what it has done

Counted from `runs.jsonl` on 2027-01-01. Nothing here is written by hand.

- **17 runs** on 17 failing job boards, 7 of them started by the schedule.
- **2 found to have moved**, 0 of those with proof that plain code confirmed.
- **2 draft pull requests**, 2 of them after the owner confirmed the board by hand: 1 merged as proposed, 1 merged with changes, 0 closed.
- **2 judged by the owner:** 2 accepted, 0 changed, 0 rejected. 15 not judged yet.
- **Evals:** 6 of 6 cases pass on the current version (30 case runs so far).
- **Cost:** $1.14 in all, evals included; $0.04 on average for a run that used Claude.

| Run | Started by | Company | Verdict | Result | Model | Cost | Owner |
|---|---|---|---|---|---|---|---|
| 202701011115-6 | schedule | palo-alto-networks | recovered | diagnosed | none | $0.00 |  |
| 202701011115-5 | schedule | the-home-depot | recovered | diagnosed | none | $0.00 |  |
| 202701011115-4 | schedule | fis-global | recovered | diagnosed | none | $0.00 |  |
| 202701011115-3 | schedule | sama | unsure | diagnosed | claude-sonnet-5-5 | $0.03 |  |
| 202701011115-2 | schedule | ge-vernova | recovered | diagnosed | none | $0.00 |  |
| 202701011115-1 | schedule | enhancv | temporary | diagnosed | none | $0.00 |  |
| 202612311116-1 | schedule | very-good-ventures | unsure | diagnosed | claude-sonnet-5-5 | $0.02 |  |
| 202612310600-1 | owner accepted | nuit-e | moved (ashby:nuitee) | draft #289 | none | $0.00 | changed: merged with changes |
| 202612310507-1 | owner accepted | pandadoc | moved (ashby:pandadoc) | draft #277 | none | $0.00 | accepted: merged as proposed |
| 202612310321-1 | owner accepted | pandadoc | moved (ashby:pandadoc) | not proposed | none | $0.00 |  |
| 202612310307-10 | label | nvidia | temporary | diagnosed | none | $0.00 |  |
| 202612310307-9 | label | concentrix | recovered | diagnosed | none | $0.00 |  |
| 202612310307-8 | label | marco-polo | gone | diagnosed | claude-opus-5-5 | $0.03 |  |
| 202612310307-7 | label | treasury-prime | unsupported (Kula) | diagnosed | claude-opus-5-5 | $0.04 |  |
| 202612310307-6 | label | swiftsku | unsupported (Zoho Recruit) | diagnosed | claude-opus-5-5 | $0.04 |  |
| 202612310307-5 | label | pandadoc | moved (ashby:pandadoc) | diagnosed | claude-opus-5-5 | $0.02 | accepted |
| 202612310307-4 | label | nuit-e | moved (ashby:nuitee) | diagnosed | claude-opus-5-5 | $0.03 | accepted |
| 202612310307-3 | label | apollo-agriculture | gone | diagnosed | claude-opus-5-5 | $0.04 |  |
| 202612310307-2 | label | sfox | gone | diagnosed | claude-opus-5-5 | $0.04 |  |
| 202612310307-1 | label | deel | unsupported (Deel's own careers site (deel.com/careers)) | diagnosed | claude-opus-5-5 | $0.07 |  |
