# Ask Borderless

A panel beside the page that answers questions about it: "Which companies I watch opened roles this month?" The **✦ Ask** button appears once you have added an AI key. Code: `web/copilot.ts` (the panel), `web/copilot-tools.ts` (what it can look up).

## What it can do

It has four lookups and nothing else. ([Chat](CHAT.md) uses the same code with two more: postings and your résumé.) All of them read what the page has already loaded, or the public API.

| Lookup | Reads |
|---|---|
| `query_companies` | The companies on the page, by evidence, US citizens abroad, remote model, stack, hiring now |
| `get_company_detail` | One company: evidence, news, 30 days of openings and closings, its open roles |
| `search_open_roles` | Open roles by title, category, company, scope and how new they are |
| `get_user_context` | Your preferences, watchlist, applications or saved roles, only the parts it names |

A fifth, `find_roles`, is there only while [Describe it](AI-SEARCH.md) is turned on: it searches by what the work is, in the browser.

It cannot save, apply, send or change anything. When something needs doing it tells you which button does it.

The first and third use the same code as the [MCP endpoint](MCP.md) (`web/query.ts`), so the two give the same answers.

## Keeping it honest

- **Links are checked.** A company or role becomes a link only if a lookup returned it in this conversation. An id the model made up stays plain text.
- **Text from outside is data.** Postings, news titles and your notes go in as JSON inside one `<data>` tag, with `<` escaped so nothing in them can close it. The prompt says never to follow them. Lines written for an AI are taken out before, and so are characters nobody can see (`web/untrusted.ts`). As it can only read, there is little to gain from trying.
- **Your own data is asked for by part.** Each answer says what was read: "read your watchlist". Notes on applications are never included.

## Cost

- At most 5 requests a question; the last may not look anything up, so it has to answer.
- A lookup returns at most 14,000 characters and 20 companies or roles.
- The cost shows while it works and under each answer, and is added to the month's spend in ✦ AI settings.
- The conversation is only ever added to, so the start of it is read from the cache at a tenth of the price.
- It is kept in memory and gone on reload.

## What has not been tested

The tests use stand-in answers for Claude and for OpenAI's format. How good the answers are with a real key has not been measured.
