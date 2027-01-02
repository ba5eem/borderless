# Borderless as an MCP server

Ask Claude, Cursor or any app that speaks [MCP](https://modelcontextprotocol.io) about companies that hire worldwide, and it can look the answer up in Borderless instead of guessing.

The address is `https://borderless.cyclebyte.dev/mcp`. There is no account and no key.

## Connect it

**Claude Code**

```bash
claude mcp add --transport http borderless https://borderless.cyclebyte.dev/mcp
```

**Claude (web and desktop)**: Settings, Connectors, Add custom connector, and paste the address.

**Cursor**: put this in `~/.cursor/mcp.json`.

```json
{ "mcpServers": { "borderless": { "url": "https://borderless.cyclebyte.dev/mcp" } } }
```

**Apps that start a command instead**: clone this repository and point the app at the wrapper, which has no dependencies.

```json
{ "mcpServers": { "borderless": { "command": "node", "args": ["/path/to/borderless/mcp/index.js"] } } }
```

Or without cloning: `npx -y borderless-mcp` runs the version of the wrapper last published to [npm](https://www.npmjs.com/package/borderless-mcp), which can be older than the one here.

## What it can do

| Tool | Answers |
|---|---|
| `search_companies` | Which companies hire worldwide, accept US citizens abroad, are fully remote, use a stack, are startups, or are hiring for a kind of role now |
| `get_company_intelligence` | One company: profile, every dated source, roles posted per month for a year, 30 days of openings and closings, news |
| `search_open_roles` | Open roles by title, category, company, where they can be done from, stack, job system and age |
| `compare_companies` | Two or three companies side by side |

Things to try: "Which fully remote companies are hiring support people worldwide this month?", "Compare the evidence for these three", "Find worldwide TypeScript roles posted this week".

## What the answers mean

- `worldwide_status` is about the company. `verified` means a dated source says it hires worldwide, `unverified` means a list says so and nobody has checked, `regional` means the evidence points to some regions only.
- `scope` is about one role. `unstated` means the posting does not say, and it is never reported as worldwide. `search_open_roles` returns worldwide roles unless it is asked for something else.
- `null` means not known. Nothing is filled in.
- Every role and piece of evidence carries its source link.

## Limits and privacy

- Read only. The server is given the public data and nothing else: no owner, admin, research or issue route can be reached through it.
- At most 50 results a call, 60 requests a minute from one address, 64 KB a request. Arguments are checked against each tool's schema and refused with the reason.
- `stack` uses the skills read from each description when it was scanned. It looks at the newest 500 matches only and says how many it read.
- `search_open_roles` and `get_company_intelligence` take turns: three are answered at once, 20 more wait. Beyond that the tool says it is busy, and asking again a few seconds later works.
- Your app sends Borderless the tool arguments it writes, such as "backend, worldwide". Borderless does not store them. The server's address limit is kept in memory for a minute.
- What is counted: for each hour, tool and ending (answered, wrong arguments, refused with a reason, busy, failed, over the limit), how many calls there were, how long they took in twelve steps, and how many bytes the answers had. No argument, address, app name or session is stored. The totals are deleted after 90 days, and the owner sees them on the admin page.
- The limits rest on a load test with 68,275 open roles ([the numbers](ai-infrastructure/mcp-server.md)): with all 23 places taken, 95% of the answers came within 0.2 seconds.
- The wrapper gives up on an answer over 8 MB and reads no further ahead than it can answer. For a Borderless of your own, set `BORDERLESS_MCP_URL` to its `/mcp`: an `https` address, or an `http` one on the same computer.
- Text copied from postings and news is labelled as data in the server's instructions, because a posting could contain words aimed at an AI.

## How it works

`scanner/src/mcp-server.ts` answers `POST /mcp`. It uses the same payloads as the website, parsed once per scan, and the same filters (`web/query.ts`) as the in-app copilot. It keeps no sessions. It speaks the versions that start with a handshake (2025-03-26, 2025-06-18, 2025-11-25) and the current one that does not (2026-07-28).

`scanner/test/mcp-server.test.ts` runs the handshake, the tool list, every tool, refused arguments, the rate limit and the wrapper against a test database; `scanner/test/mcp-command.test.ts` runs the wrapper against a server that misbehaves; `scanner/test/mcp-counts.test.ts` checks what is counted, and that counting never costs an answer. `npm run load:mcp` in `scanner/` is the load test: it makes its own database on your computer, and refuses any other.
