// Compatibility checks for MCP providers (issue #163). A connection test (mcp.ts discover: no AI,
// nothing billed, no account) is read check by check against what Borderless relies on:
// identity, transport, sign-in, paging, the approved tools, their required arguments, attribution
// and retention. The outcome is one actionable status:
//   verified     every check passed
//   changed      the server answered but differs from what was reviewed (renamed tools, another
//                identity): runs keep the last good setup until someone looks
//   needs_token  the server wants a token for its tool list
//   unverified   the server could not be reached from here (DNS, network, timeout). That may be
//                this network, not the provider, so it is not called an outage
//   failed       the server answered, but not with working MCP
// Pure: no network, no database.

import { presetById } from './providers.ts';
import type { Discovery, DiscoveredTool, McpTransport } from './mcp.ts';

export type CheckState = 'ok' | 'warn' | 'fail' | 'unknown';
export interface CompatCheck { key: string; label: string; state: CheckState; note: string }
export interface CompatTarget { preset?: string | null; authKind?: string | null; allowedTools?: string[] | null; tools?: DiscoveredTool[] | null }
/** What a connection test ended in: what discover() returned, or the error it threw. */
export interface CompatOutcome { result?: Discovery | null; error?: { kind?: string; message?: string } | null }
export interface CompatReport {
  status: 'verified' | 'changed' | 'needs_token' | 'unverified' | 'failed';
  summary: string;
  checks: CompatCheck[];
  missing: string[];
  transport: McpTransport | null;
  pages: number;
  server: string | null;
}

const SEARCH = /search/i;
// Arguments a search tool can be called with from what Borderless sends (the searches and your country).
const FILLABLE = /^(q|query|keyword|keywords|search|term|terms|text|title|role|country|location)$/i;

/**
 * target: { preset: id | null, authKind, allowedTools, tools (from before) }
 * outcome: { result } from discover(), or { error } it threw.
 * → { status, summary, checks: [{ key, label, state: 'ok' | 'warn' | 'fail' | 'unknown', note }], missing, transport, pages, server }
 */
export function validate(target: CompatTarget, { result = null, error = null }: CompatOutcome = {}): CompatReport {
  const preset = target.preset ? presetById(target.preset) : null;
  const doc = preset?.compat ?? null;
  const checks: CompatCheck[] = [];
  const add = (key: string, label: string, state: CheckState, note: string) => checks.push({ key, label, state, note });
  const terms = () => {
    if (preset) add('terms', 'Terms, attribution, retention', doc?.terms === 'documented' ? 'ok' : 'warn',
      `${doc?.terms === 'documented' ? 'Terms read' : `Terms ${doc?.terms ?? 'unknown'}: owner-only`}. Credited “${preset.attribution}”; kept ${preset.retentionDays} days in the browser.`);
    else add('terms', 'Terms, attribution, retention', 'warn', 'Your own server: its terms are yours to check. Credited by its name; kept 7 days in the browser.');
  };

  if (error || !result) {
    const unreachable = error?.kind === 'unreachable';
    add('identity', 'Reached the server', unreachable ? 'unknown' : 'fail', String(error?.message ?? 'No result').slice(0, 200));
    terms();
    return {
      status: unreachable ? 'unverified' : 'failed',
      summary: unreachable
        ? 'Could not reach the server from the Borderless server (DNS, network or timeout). This may be the network here, not the provider. Nothing was changed; the last good setup stays.'
        : 'The server answered, but not with working MCP. The last good setup stays.',
      checks, missing: [], transport: null, pages: 0, server: null,
    };
  }

  if (result.status === 'auth_required') {
    add('auth', 'Sign-in', preset ? 'fail' : 'warn', result.challenge === 'oauth' ? 'The server asks for an OAuth sign-in to list its tools.' : 'The server asks for a token to list its tools.');
    terms();
    return {
      status: 'needs_token',
      summary: preset
        ? `${preset.name} was open when reviewed (${doc?.auth ?? 'no sign-in'}) and now asks for a token. Its tools can't be checked; the last good setup stays.`
        : 'This server lists its tools only with a token. Save the token in its settings (it stays in this browser) and name its read-only tools by hand.',
      checks, missing: [], transport: result.transport ?? null, pages: 0, server: null,
    };
  }

  const tools = Array.isArray(result.tools) ? result.tools : [];
  const byName = new Map(tools.map((t) => [t.name, t]));
  const server = result.serverInfo?.name || null;
  let changed = false;

  // Identity: the same server that was reviewed.
  if (doc) {
    const same = server === doc.server;
    if (!same) changed = true;
    add('identity', 'Identity', same ? 'ok' : 'warn', same ? `${server} (MCP ${result.serverInfo?.protocol ?? '?'})` : `Calls itself “${server ?? 'nothing'}”, reviewed as “${doc.server}”.`);
  } else add('identity', 'Identity', server ? 'ok' : 'warn', server ? `${server} (MCP ${result.serverInfo?.protocol ?? '?'})` : 'The server gives no name.');

  // Transport: both framings work through Anthropic's connector; a switch is only worth noting.
  const tr = result.transport ?? null;
  add('transport', 'Transport', tr ? (doc && doc.transport !== tr ? 'warn' : 'ok') : 'unknown',
    tr ? `Streamable HTTP, ${tr === 'sse' ? 'event-stream' : 'JSON'} replies${doc && doc.transport !== tr ? ` (was ${doc.transport === 'sse' ? 'event-stream' : 'JSON'})` : ''}` : 'Not seen');

  add('auth', 'Sign-in', 'ok', preset ? `Not needed for search${doc?.auth && doc.auth !== 'none' ? `; ${doc.auth}` : ''}` : target.authKind === 'bearer' ? 'Tools listed without a token; runs send yours' : 'Not needed');
  add('paging', 'Paging', 'ok', `${result.pages ?? 1} tool list page${(result.pages ?? 1) === 1 ? '' : 's'}${doc ? `; search pages by ${doc.paging}` : ''}`);

  // Approved tools: the ones turned on (or a preset's defaults) still exist under the same name.
  const want = target.allowedTools?.length ? target.allowedTools : preset?.tools ?? [];
  const missing = want.filter((n) => !byName.has(n));
  if (missing.length) changed = true;
  add('tools', 'Approved tools', missing.length ? 'fail' : want.length ? 'ok' : 'warn',
    missing.length ? `Missing: ${missing.join(', ')} (renamed or removed)` : want.length ? `${want.length} of ${tools.length} present` : `${tools.length} tools; none turned on yet`);

  // Required arguments: a search tool must be callable from searches and a country alone.
  const odd = want.filter((n) => byName.has(n) && SEARCH.test(n)).flatMap((n) => (byName.get(n)!.required ?? []).filter((a) => !FILLABLE.test(a)).map((a) => `${n}.${a}`));
  add('arguments', 'Required arguments', odd.length ? 'warn' : 'ok', odd.length ? `Search needs ${odd.join(', ')}` : 'Search runs from your searches alone');

  terms();
  const status = changed ? 'changed' : 'verified';
  return {
    status,
    summary: status === 'verified' ? 'Every check passed.'
      : missing.length ? `Tools changed: ${missing.join(', ')} ${missing.length === 1 ? 'is' : 'are'} gone. ${preset ? 'Runs keep the last good setup without them until the tool list is reviewed.' : 'Pick the tools again.'}`
        : 'The server answers under another name than the one reviewed. Check it is still the same service.',
    checks, missing, transport: tr, pages: result.pages ?? 1, server,
  };
}
