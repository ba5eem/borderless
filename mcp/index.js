#!/usr/bin/env node
// @ts-check
// Borderless Pulse for AI apps that start MCP servers as a command (stdio) rather than by address.
// It passes each line to https://borderless.cyclebyte.dev/mcp and prints the answer: no
// dependencies, nothing stored, nothing but your app's own questions sent.

import readline from 'node:readline';

const url = process.env.BORDERLESS_MCP_URL || 'https://borderless.cyclebyte.dev/mcp';
const VERSION = 'io.modelcontextprotocol/protocolVersion';
/** @typedef {{ jsonrpc?: string, id?: string | number | null, method?: string, params?: { name?: unknown, _meta?: Record<string, unknown> }, result?: { protocolVersion?: string }, error?: unknown }} Message */
/** @type {string | undefined} */
let agreed; // the version from an `initialize` handshake

/** @param {Message} msg */
const say = (msg) => void process.stdout.write(JSON.stringify(msg) + '\n');
/** A header can hold plain ASCII only; anything else goes in the form the MCP spec gives. @param {string} v */
const header = (v) => (/^[\x21-\x7e]([\x20-\x7e]*[\x21-\x7e])?$/.test(v) && !/^=\?base64\?.*\?=$/.test(v) ? v : `=?base64?${Buffer.from(v).toString('base64')}?=`);

/** What an event says, or null when it is no JSON message: some servers send a keepalive or `[DONE]` among them (#562). @param {string[]} data @returns {Message | null} */
function message(data) {
  try { const m = JSON.parse(data.join('\n')); return m && typeof m === 'object' ? m : null; } catch { return null; }
}
/** The JSON messages of an event stream, each as soon as it is there: a server may keep the stream open after the answer. @param {AsyncIterable<Uint8Array>} body */
async function* events(body) {
  const text = new TextDecoder();
  let rest = '';
  /** @type {string[]} */
  let data = [];
  for await (const chunk of body) {
    rest += text.decode(chunk, { stream: true });
    // A line ends in CRLF, LF or CR. A CR at the very end may be half of a CRLF, so it waits.
    for (let m; (m = /\r\n|\n|\r(?!$)/.exec(rest));) {
      const line = rest.slice(0, m.index);
      rest = rest.slice(m.index + m[0].length);
      if (line.startsWith('data:')) data.push(line.slice(line[5] === ' ' ? 6 : 5));
      else if (!line && data.length) { const m = message(data); data = []; if (m) yield m; }
    }
  }
  // Sent without the blank line that ends it.
  if (rest.startsWith('data:')) data.push(rest.slice(5).trim());
  const last = message(data);
  if (last) yield last;
}
/** The answer to one request: plain JSON, or the message with the result in a stream (#358). Notices before it are passed on. @param {Response} res @returns {Promise<Message>} */
async function answer(res) {
  if (!/^text\/event-stream/i.test(res.headers.get('content-type') ?? '')) return JSON.parse(await res.text());
  if (res.body) for await (const m of events(res.body)) {
    if (m.result !== undefined || m.error !== undefined) return m;
    if (m.method && m.id === undefined) say(m);
  }
  throw new Error('no answer in the stream');
}

/** One line of the app's, and the answer to it. @param {string} line */
async function pass(line) {
  /** @type {Message} */
  let msg;
  try { msg = JSON.parse(line); } catch { return say({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'That line is not JSON.' } }); }
  /** @type {Record<string, string>} */
  const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
  const modern = msg?.params?._meta?.[VERSION];
  if (modern) {
    headers['mcp-protocol-version'] = String(modern);
    headers['mcp-method'] = String(msg.method);
    if (typeof msg.params?.name === 'string') headers['mcp-name'] = header(msg.params.name);
  } else if (agreed) headers['mcp-protocol-version'] = agreed;
  try {
    const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(msg), signal: AbortSignal.timeout(60_000) });
    if (msg?.id === undefined) return void await res.body?.cancel();
    let out;
    try { out = await answer(res); } catch (err) { if (err instanceof Error && err.name === 'TimeoutError') throw err; throw new Error(`the server answered ${res.status}`); }
    if (msg.method === 'initialize' && out.result) agreed = out.result.protocolVersion;
    say({ ...out, id: out.id ?? msg.id });
  } catch (err) {
    if (msg?.id !== undefined) say({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: `Borderless could not be reached: ${err instanceof Error ? err.message : err}` } });
  }
}

// One at a time, so a handshake finishes before the request after it.
let queue = Promise.resolve();
readline.createInterface({ input: process.stdin }).on('line', (line) => { if (line.trim()) queue = queue.then(() => pass(line)); });
