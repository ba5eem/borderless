# Suggestions when a search is stuck, and "How you work" (#414)

Approved by the owner on 2027-01-01: "Build it, on by default. This needs to be a beautiful design."

**Why.** People who research a lot and stall before applying need the next step made easier, not a verdict on themselves.

**Goals.** Notice four patterns in the person's own activity here; offer one small next step; pick one role to start with, with
its reasons; show how they work; let them see, change, switch off and delete all of it.

**Not.** No mouse tracking, no tab-switch or "you were away" prompts, nothing from time alone, no paid AI run, no automatic
application, no score that looks like an employer's, no second message bar.

## Approaches

1. **Rules over what the tracker already keeps (picked).** Free, explainable, stays in the browser.
2. A separate event log: stores the same behaviour twice.
3. An AI coach: costs money and sends habits to a provider.

## What it does

| Pattern | Shown when (each number can be changed) | First step offered |
|---|---|---|
| `browse` | 8 roles read today, none applied to | Help me choose |
| `revisit` | one role opened on 3 separate days in 14, no decision | See where you stand |
| `edits` | 4 résumé sessions for one role in 14 days (30 minutes apart) | Compare with the posting |
| `stalled` | an application started, then left for 3 to 30 days | Continue |

- One at a time, in the Focus bar, at most two a day and an hour apart, never in quiet mode, never while "Did you apply?" or a popup is open.
- The same one does not return for 7 days (`browse`: 3). "Not now" twice on a pattern pauses it for 14 days.
- "Why this?" says what was counted and that it proves nothing. The first one says what this is and has "Turn off".
- A role you said no to, hid, reported or applied to never counts. One with a follow-up set is looked after.
- **Help me choose** shows one role: where it can be done from, what you asked for, skills beside your résumé, pay, and the
  steps left. Started and saved roles come first; then existing AI scores, closeness, the kinds you apply to, and freshness.
  What is not known says so.
- **How you work** (Career): the hours you use Borderless, how far roles get, time to apply, how often you finish, where you stop.
  Each says "not enough yet" until there is enough.

## Look

The app's own language: square, hairlines, Archivo and Red Hat Mono, theme colours only, every theme. The signature is the
**trace**: a row of the small ticks the matrix already uses, drawn from the real days or roles counted, so the message shows its
evidence. It lights up once, in order; not with reduced motion.

## Kept

`kv 'insights'`: on/off, thresholds, when a résumé was worked on for which role (120 days), which suggestions were shown and how
they ended. Everything else is read from the tracker. In backups; erased with the rest.
