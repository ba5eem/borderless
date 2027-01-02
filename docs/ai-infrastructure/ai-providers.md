# AI services: evidence

Section: [/ai-infrastructure#ai-providers](https://borderless.cyclebyte.dev/ai-infrastructure#ai-providers). Template and rules: [README.md](README.md).

## 2027-01-02: what was there before this log (#593)

Built before evidence was collected, in #303, #376, #377, #378; code in `web/llm/`, `web/claude.ts`. No notes were kept at the time. The decisions and problems on the page were taken from
those issues, their commits and the documents in `docs/`, and nothing else was added from memory.

- **Measured:** Nothing with a real key for OpenAI, Gemini, OpenRouter or Ollama. `scanner/test/llm.test.ts` uses stand-in answers.
- **Not measured:** Quality, speed and real errors of the four other services.

## 2027-01-02: every failure put through the real code (#598)

`scanner/test/faulty.ts` stands where `fetch` is and fails in nine ways. A run over 60 roles (ten a request, three at a time, failing from the third request
on), one question to Ask and one Customize résumé went through each, for Claude and for OpenAI's format, on a clock moved by hand.
Everything here is **staged**. No real service was asked.

- **Measured before any change** ("sent" counts requests; "charged" those the made-up service did the work for; "shown" those whose cost the page showed):

| Fault | Service | Run over 60 roles: ends after, sent / charged / shown | Ask: ends after, sent / charged | It said |
|---|---|---|---|---|
| Takes the request, never answers | Claude | 3,011 s, 17 / 17 / 2 | 3,008 s, 5 / 5 | Could not reach |
| | OpenAI | **never**, 5 / 5 / 0 | **never**, 1 / 1 | nothing |
| Half an answer, then silence | Claude | 3,011 s, 17 / 17 / 2 | 3,008 s, 5 / 5 | Could not reach |
| | OpenAI | **never**, 5 / 5 / 0 | **never**, 1 / 1 | nothing |
| Half an answer, then the end | both | 2 s, **78 / 78 / 2** | 0 s, 1 / 1 | "finished"; "Unterminated string in JSON" |
| Does the work, connection lost | Claude | 8 s, 15 / 15 / 2 | 8 s, **5 / 5** | Could not reach |
| | OpenAI | 3 s, 9 / 9 / 2 | 3 s, 3 / 3 | Could not reach |
| A limit, with and without "come back later" | both | 7 to 28 s, 12 to 15 / 2 / 2 | 7 to 28 s, 4 to 5 / 0 | Limited, try again |
| 503 | both | 14 to 16 s, 18 to 22 / 2 / 2 | 7 to 8 s, 4 to 5 / 0 | "finished", and the error **with the text that was sent** |
| Not its format (a Wi-Fi sign-in page) | both | 2 s, **78 / 78 / 2** | 0 s, 1 / 1 | "finished"; "Unexpected token '<'" |
| Right form, about other roles | both | 4 s, 6 / 6 / 6 | | "finished", and nothing about the 40 roles without an answer |

- **Problems this showed:**
  1. A service that went silent held OpenAI, Gemini, OpenRouter and Ollama for ever. With Claude it took 50 minutes: its library gives up after ten and asks again four times, each time a request that may be charged.
  2. An answer that broke off looked like a model that could not write JSON. The run then cut the batch in two, and again, down to single roles: 78 requests for 60 roles, 76 of them without an answer, and the cost of two shown.
  3. A lost connection was asked again up to four times, without a word about paying twice.
  4. A service that repeats the request in its error put the person's own text on the screen.
  5. Roles the answer left out were not mentioned.
  6. Found while writing the test for the next run: when a run stopped, it ended while other answers were still on their way. They were saved and paid for later, outside the run's own count.
- **Decision: one wrapper around every client** (`web/llm/limits.ts`), not a time limit in each feature. A new feature cannot forget it.
- **Decision: a limit worked out from the longest answer allowed**, 90 s plus one second for every 50 tokens. One fixed limit would cut off a whole résumé or let a short check hang for 12 minutes. 50 tokens a second and, for Ollama, 5 are
  **assumptions on the slow side, not measurements**.
- **Decision: a lost question is not sent again by itself.** The browser does not say whether it arrived. *Alternatives:* keep asking and add a warning (nobody reads it after the third time), or never ask again at all (one hiccup would end a long run). So a run asks
  again once for each batch and counts it, and everything a person started with a button waits for the person.
- **Decision: unknown cost is counted, not guessed.** "+ 1 without an answer" stands beside the month's cost. An estimate would have looked like a fact.
- **Decision: no change of service by itself**, as before. It would send a person's text to a company they did not choose.
- **Problem on the way:** the made-up service's own unhandled error ended a test early and brought back the real `fetch`, so the run seemed to fail with "Failed to parse URL". **Fix:** in the made-up service. **Lesson:** look at the test double first when only one of 54 cases is odd.
- **Measured after** (`AI_FAULTS=table node --test test/ai-faults.test.ts`, in `scanner/`):

| Fault | Run over 60 roles: ends after, sent / charged / shown | Ask: ends after, sent / charged | It says |
|---|---|---|---|
| Takes the request, never answers | 253 s, 5 / 5 / 2 | 210 s, 1 / 1 | Did not answer within 4 minutes; may charge for it |
| Half an answer, then silence | 253 s, 5 / 5 / 2 | 210 s, 1 / 1 | The same |
| Half an answer, then the end | 3 s, 3 / 3 / 2 | 0 s, 1 / 1 | Could not be read: cut short, or something on the way answered |
| Does the work, connection lost | 3 s, 4 / 4 / 2 | 0 s, 1 / 1 | Could not reach, or lost before the answer; may charge for it |
| A limit | 9 to 30 s, 14 to 17 / 2 / 2 | 7 to 28 s, 4 to 5 / 0 | Limited, try again |
| 503 | 14 to 16 s, 18 to 22 / 2 / 2 | 7 to 8 s, 4 to 5 / 0 | Stopped after three in a row; the service's words are left out when they repeat what was sent |
| Not its format | 3 s, 3 / 3 / 2 | 0 s, 1 / 1 | Could not be read |
| Right form, about other roles | 4 s, 6 / 6 / 6 | | 40 roles counted as skipped, asked about next time |

  In every case the 20 roles that had an answer were kept, and the next run asked about the other 40 only.
- **Not measured:** any of this with a real service; whether a real service charges for a request whose connection was lost; how often any of it happens, because Borderless is never told.

## 2027-01-02: a second reading, before the merge (#598)

An AI review agent that had not written the code read it. It found five faults in this part. Each was shown with a small run or by reading, then fixed, and has a test unless noted:

- **A limit was told as a lost answer.** Claude's library waits as long as the service asks, and that waiting counted towards the time for the answer. With `retry-after: 55` a cover letter ended after the time limit with "it may charge for it", though every reply had been a refusal. Now the time for an answer begins anew with each request, and all waiting together may take a minute.
- **Errors 502, 504, 520 and 524 were asked again up to four times**, as if the service had refused. They come from a server on the way that stopped waiting, so the work may have been done. Now they count as a lost connection.
- **"Refusals cost nothing" was said of every error.** Nobody has checked what services bill for errors of their own, so the page and the document no longer say it of those.
- **An error that quoted the profile was shown.** Only the messages were compared, and fit scoring sends the profile with the instructions. Both are compared now.
- **A research run that never reached Anthropic used up its turn again** (#164), because the lost connection had got another name. The check now asks for the new one. Tested for the error itself; the whole path in a browser was not.

The page also said that keys are left out of backups. The Claude key is in one if the person ticks it. **Lesson:** a limit on time has to say what it measures. This one measured two things, waiting to be let in and waiting for an answer, and they mean the opposite for the cost.
