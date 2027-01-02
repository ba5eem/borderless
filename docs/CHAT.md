# Chat

The second way to use Borderless (issue #418). Each job is a conversation: you ask, it answers from the posting, and you keep the job, pass on it, or apply. The page with everything on it is called **Advanced**. One button leads from each to the other, and the page opens in the one you used last. A first visit asks which you want.

Code: `web/chat/`. Design: [the spec](superpowers/specs/2027-01-01-chat-mode-design.md).

| File | Does |
|---|---|
| `host.ts` | Opens and leaves it. The only part every visit loads |
| `ui.ts`, `chat.css`, `icons.ts` | The screen |
| `list.ts` | Which jobs are listed, and your progress |
| `answers.ts` | The set questions, answered without an AI |
| `ai.ts` | Typed questions, answered by your own AI |
| `talks.ts`, `store.ts` | What is kept |
| `scenes.ts`, `scenes/` | The pictures: 16 drawings by kind of work. They show a mood, not the employer |

## One set of records

Chat keeps no second list of jobs. Keep is Save, Pass is "decided against it", and "Yes, sent" marks the job applied with the résumé you chose. All of it is in `tracker.ts`, so Advanced shows the same. The order is that of *Help me choose* (`choose.ts`), with what you kept on top. It is worked out again when the jobs or your wishes change, not while you read.

## Without an AI key

Five set questions are answered by fixed rules: what the work is, where it can be done from, the pay, whether you fit, and how to apply. The words about the work are the posting's own. A posting that could not be read is said to be unread, never to say nothing. Typed words lead to a set answer when they are clearly about one. Otherwise Chat says it takes an AI key, and offers to keep the question for the employer.

## With your AI key

A typed question goes to the service you chose, with the posting, up to 14 earlier messages, and what Borderless worked out. Before the first one Chat says what is sent and to whom, and waits for your yes. It asks again when you change service.

The AI has the four lookups of [✦ Ask](COPILOT.md) and two more: `read_postings` (up to 6 at a time) and `get_resume`. With [Describe it](AI-SEARCH.md) on it also has `find_roles`. It can only read, and the text of a posting only for roles on the page's list or already looked up. An answer says when your résumé was read, and what it cost.

- **Quotes are checked.** A line is shown as a quote only if its words are in the posting. Otherwise it is plain text, as the AI's own words.
- **Links are checked.** Only a job or company that a lookup returned becomes one.
- **Text from outside is data.** As in ✦ Ask, it is JSON in a `<data>` tag that nothing in it can close.
- **What the posting does not say** ends with a button that keeps the question for the employer.

## Applying

You choose a résumé, and Chat shows your details to copy and the link to the employer's form. You fill it in and send it there. Borderless sends nothing, and counts a job as applied only when you say so.

## What is kept

The newest 60 conversations and the one with Borderless, in this browser (`chats` in the `kv` store). They are in your backup file and go with *Erase everything*. Which way you used last is in `localStorage` (`borderless.mode`).

## What has not been tested

The tests use stand-in answers for the AI. How good the answers are with a real key has not been measured: [the `chat` evals](EVALS.md) have not been run yet.
