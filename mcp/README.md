# borderless-mcp

Companies that hire remotely worldwide, with dated evidence and open roles, inside your AI app.

If your app can connect to an MCP server by address, you do not need this package: use `https://borderless.cyclebyte.dev/mcp`.

This command is for apps that start MCP servers themselves. It passes questions to that address and prints the answers. It has no dependencies and stores nothing.

```json
{ "mcpServers": { "borderless": { "command": "npx", "args": ["-y", "borderless-mcp"] } } }
```

The tools, limits and what is sent are described in [docs/MCP.md](https://github.com/ba5eem/borderless/blob/main/docs/MCP.md).
