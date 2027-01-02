# AI services: evidence

Section: [/ai-infrastructure#ai-providers](https://borderless.cyclebyte.dev/ai-infrastructure#ai-providers). Template and rules: [README.md](README.md).

## 2027-01-02: what was there before this log (#593)

Built before evidence was collected, in #303, #376, #377, #378; code in `web/llm/`, `web/claude.ts`. No notes were kept at the time. The decisions and problems on the page were taken from
those issues, their commits and the documents in `docs/`, and nothing else was added from memory.

- **Measured:** Nothing with a real key for OpenAI, Gemini, OpenRouter or Ollama. `scanner/test/llm.test.ts` uses stand-in answers.
- **Not measured:** Quality, speed and real errors of the four other services.
