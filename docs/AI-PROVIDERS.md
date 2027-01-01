# Which AI does the work

Borderless works without any AI. If you add your own key, one service does the optional work: checking where roles can be done from, scoring them, writing. Claude is the default. You can choose OpenAI, Gemini, OpenRouter or a model on your own computer with Ollama instead, in ☰ More → ✦ AI (optional).

## What works with what

| Feature | Claude | OpenAI, Gemini, OpenRouter, Ollama |
|---|---|---|
| Location checks, fit scores, careers pages | Yes | Yes |
| Customize résumé, résumé lines, ideas to prepare, a project to show | Yes | Yes |
| Interview prep, Ask Borderless | Yes | Yes |
| 🔎 More job boards | Yes | No: it uses MCP tools that run at Anthropic |
| ✦ Summary of a news article | Yes | No: it uses Anthropic's web fetch |
| Reading a scanned PDF | Yes | No |

A Claude key you have saved keeps working for the last three while another service does the rest.

The prompts were written for Claude. The other services have been tested here with stand-in answers only, not with real keys. `npm run eval -- --provider openai --suite fit` (see [EVALS.md](EVALS.md)) measures how another model does on the same cases.

## Models and prices

Each service has two models. The fast one reads and checks, the strong one judges and writes. You can change both, and name a model that is not listed if you give its price. When a price is not known, the run bar says so and always asks before a run. OpenRouter reports what each answer cost, so its spend figure is exact. The others are worked out from token counts at the list prices in `web/llm/providers.ts`.

## Keys

- Keys for services other than Claude are encrypted with the same browser key as the Claude one (`web/vault.ts`), or kept for one tab only if you choose that or the browser cannot encrypt (a page without HTTPS). No key is ever saved on the device in plain text.
- They are never put in a backup file, and never sent to Borderless. The backup does hold which service you chose, its models and the prices you typed.
- They are cut out of error messages.
- The page can connect to these addresses and no others: `api.anthropic.com`, `api.openai.com`, `generativelanguage.googleapis.com`, `openrouter.ai`, and `localhost:11434`. The list is `CONNECT` in `web/llm/providers.ts`, and the server builds the Content-Security-Policy from it.
- OpenRouter is asked to use only hosts that do not collect prompts. If no host of a model agrees, the request fails rather than going somewhere else.

## Ollama

Ollama refuses websites unless you name them, and by default it gives a model a short memory. Start it like this:

```bash
OLLAMA_ORIGINS=https://borderless.cyclebyte.dev OLLAMA_CONTEXT_LENGTH=32000 ollama serve
```

Then put the names from `ollama list` in the two model fields. Your browser may ask whether the site can reach your local network. Safari does not let a secure page reach `localhost`, so use Chrome or Firefox. Small models often miss the answer format. When that happens the role is skipped and tried again on the next run.

## For developers

`makeClient()` in `web/claude.ts` returns either the Anthropic SDK or `compatClient()` from `web/llm/openai-compat.ts`, which has the same shape and gives answers in the same shape. Features call `messages.create` and do not know which one they got. This differs from the interface sketched in the issue (`completeJSON`) because it left every prompt and schema in one place.

To add a service that speaks OpenAI's chat completions, add an entry to `PROVIDERS` and its origin to `CONNECT`. `scanner/test/llm.test.ts` checks requests, answers, prices, refusals, retries, tools and that no error holds a key.
