-- How the MCP server does, as totals for each hour (#597): no arguments, no addresses, no names of apps.
-- tool and outcome come from the fixed lists in scanner/src/mcp-counts.ts. ms holds one count for each of its time steps.
CREATE TABLE IF NOT EXISTS mcp_counts (
  hour     timestamptz NOT NULL,
  tool     text NOT NULL,
  outcome  text NOT NULL,
  n        bigint NOT NULL,
  bytes    bigint NOT NULL,
  ms       bigint[] NOT NULL,
  PRIMARY KEY (hour, tool, outcome)
);
