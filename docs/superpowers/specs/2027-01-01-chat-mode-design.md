# Chat: the second way to use Borderless (#418)

The owner chose mock-up Q, "The chat", on 2027-01-01, out of 18: "everyone loves chatbots nowadays, plus the AI key
integration will make it even better." This document waits for the owner's approval; nothing is built yet.

![The chat: jobs on the left like conversations, questions and answers about one job on the right](2027-01-01-chat-mode.png)

**Why.** The page today is made for people who want to study the market. Someone who only wants to find a job and apply should be
able to do it in something they already use every day: a list of conversations.

**Goals.** Each job is a conversation. You ask, it answers from the posting, and you keep it, pass, or apply without leaving.
Useful with no AI key; much better with one. Everything done here shows in the page as it is today ("Advanced") and the other way round.

**Not.** No points, streaks or pressure to apply more. No answer that is made up. Nothing applied, sent, kept or passed by the AI. No
pretending that the employer is the one answering. No second copy of jobs, records or profile.

## Approaches

1. **A chat that works by rules, with AI on top when there is a key (picked).** The five set questions are answered free, in the
   browser, by code that is here already. Typed questions go to the person's own AI. Keeps the promise that Borderless works without AI.
2. AI only: simpler to build, but shuts out everyone without a key and charges for answers the page already knows.
3. Widen the ✦ Ask panel: least work, but it stays a side panel on the same page, which the issue rules out.

## What you see

**Left: your jobs.** At the top the conversation with Borderless itself, then what you kept, then the roles that fit you best, in the
order of "Help me choose". 20 at first, "Show more" for the next. A dot marks one you have not opened. Search, and All, Kept, Applied.

**Right: one job.** A picture, one line on what it is, and the set questions as buttons. Keep and Pass stay in the header; Pass can be undone.

| You ask | Answered without AI from |
|---|---|
| What is the work? | the first sentences of the posting about the role, quoted |
| Where can I do it from? | the location check, with its quote; "they don't say" when they don't |
| What does it pay? | the pay found in the posting, or that none was found |
| Do I fit? | its skills beside your résumé: what you show, and at most two you don't |
| Help me apply | choose a résumé, see your details ready to copy, open their form, then "Did you send it?" |

A restriction that rules you out is said at once, without being asked. After an interview is recorded, "Prepare me" appears.

**The Borderless conversation** is an addition to the mock-up. It says what is new, and in one line what you looked at, kept and
sent and who has not answered. Buttons: new today, from anywhere, shows the pay. With a key you can write "React jobs from anywhere
over $150k", and the jobs come back as cards that open their own conversation.

**Typing something else**
- *With a key:* the AI answers from the posting, what Borderless knows about the employer, and your résumé when the question needs it.
- *Without:* words like "salary" or "visa" lead to the set answer. Anything else says plainly that it takes an AI key, and offers to
  add one or to keep it as a question for the employer. It never says "the posting doesn't say" when nobody has read it for that.

## How the AI is kept honest

- It uses the key and the service already set in ✦ AI. Requests go from the browser to that service, never to Borderless.
- Before the first question it says what is sent and to whom. Each answer shows its cost and whether your résumé was read.
- A quote is shown as a quote only if those words are in the posting. Jobs and employers become links only if they were looked up.
- Text in a posting is information, never an instruction. The AI can read only; for anything else it shows the button you can press.
- When the posting does not say, it says so and offers to keep the question for the employer.
- No key, no credit, no connection: the set questions go on working, and the message says what went wrong.

## Calls made here, to correct if wrong

- **Name:** "Chat" and "Advanced". The switch is in the top bar of both, and the choice is remembered in this browser.
- **Who gets it first:** nobody is moved. New visitors are offered both; those who use it now find the switch.
- **Shared links** to a company or a comparison open in Advanced, as now.
- **Phones too:** the list is one screen and the conversation the next. Swipe a job right to keep, left to pass. Each has a button.
- **Keyboard:** up and down between jobs, K keep, X pass, / to type. Not while typing.
- **Conversations are kept** in this browser: the last 60 jobs, in the backup file, and erased with the rest. ✦ Ask forgets on reload; a
  chat that forgets would feel broken.
- **Pictures:** about 16 drawn scenes, chosen by the kind of work, not one for each of 2,800 employers.
- **Look:** the mock-up's own, in light and dark to follow your theme. Its font is served from here, as the others are.
- **Advanced stays as it is.**

## For the builder

- `web/chat/`: `list.ts` (which jobs, from `optionsOf` and `rankOptions`), `answers.ts` (the set answers, pure, from `reasonsFor`, `facts.ts`
  and the posting), `ai.ts` (prompt and quote check, on `ask()` and its lookups), `store.ts` (kv `chats`), `ui.ts` and `chat.css`.
- One layer over the running page with the same `tracker`, `docs` and `ai` objects, so switching is instant and nothing is synced.
  Loaded only when used.
- Keep is `savedAt`, Pass is the existing "Not for me" decision, Apply is `applyControl` with its "did you apply?" question.
- `ask()` takes its prompt and tools as options, so there is one loop and one price count for ✦ Ask and the chat.
- Tests: set answers over real postings with missing pay, places and résumé; quote check; word matching; both directions of keep, pass
  and applied; storage limit, backup and erase; browser journeys on desktop, phone and keyboard alone, with a stand-in AI.
- Evals: questions whose answer is not in the posting, and postings that contain instructions.
- Also: features, privacy, wiring, COPILOT.md, the tour and changelog, and one minor version.

**Not known yet:** how good the answers are with a real key. Tests here use stand-in answers.
