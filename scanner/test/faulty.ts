// An AI service that fails on purpose (#598), for Claude's library and for the other services alike, and a clock
// the test moves by hand. It stands where fetch is, so that everything above it is the real code.

import { mock } from 'node:test';
import { setActive } from '../../web/llm/providers.ts';
import type { ProviderConfig } from '../../web/llm/providers.ts';

export const FAULTS = {
  silent: 'takes the request and never answers',
  half: 'sends half an answer, then nothing more',
  cut: 'sends half an answer, then the connection ends',
  dropped: 'does the work, then the connection is lost before the answer',
  limited: 'refuses for a limit, and says when to come back',
  'limited-bare': 'refuses for a limit, without saying when',
  down: 'answers 503',
  'limited-long': 'refuses for a limit, and asks for nearly a minute each time',
  gateway: 'does the work, but a server on the way gives up with a 504',
  broken: 'answers something that is not its format',
  stranger: 'answers in the right form, about another posting',
} as const;
export type Fault = keyof typeof FAULTS;
export type Service = 'claude' | 'openai' | 'ollama';
export const KEY = 'sk-test-secret-1234567890';
/** In every text that is sent, so that a test can look for it where it must not be. */
export const PRIVATE = 'I once mended the lighthouse lamp at Skerryvore by hand';

const CONFIG: Record<Service, ProviderConfig | null> = {
  claude: null, openai: { provider: 'openai', fast: 'gpt-6-luna', strong: 'gpt-6.2-sol' },
  ollama: { provider: 'ollama', fast: 'small', strong: 'large' },
};
export const TOKENS = { in: 1000, out: 100 };
const RESUME = { name: 'Sam', headline: '', contact: [], summary: '', experience: [], skills: [], education: [], other: [], links: [], missing: [], conflicts: [] };

interface Sent { ids: number[]; worked: boolean; signal: AbortSignal | null; aborted: boolean }
export interface FaultyOptions {
  fault?: Fault | null;
  /** The first request that fails, counted from 1. */
  from?: number;
  /** How many fail; every one from there when left out. */
  times?: number;
}
/** Puts the failing service in the place of fetch. `urls`: every address asked. `sent`: each request to the service, and whether the service did the work (and so charges). */
export function faulty(service: Service, { fault = null, from = 1, times = Infinity }: FaultyOptions = {}) {
  const sent: Sent[] = [], urls: string[] = [], real = globalThis.fetch;
  const state = { fault, from, times };
  setActive(CONFIG[service]);
  globalThis.fetch = (async (url: string | URL | Request, o: RequestInit = {}) => {
    const u = String(url instanceof Request ? url.url : url);
    urls.push(u);
    if (u.startsWith('/api/postings')) return Response.json({ postings: (/ids=([\d,]+)/.exec(u)?.[1] ?? '').split(',').map((id) => ({ id: Number(id), description: `Posting ${id}. ${PRIVATE}` })) });
    const body = JSON.parse(String(o.body)), signal = o.signal ?? null, all = JSON.stringify(body);
    const ids = [...new Set([...all.matchAll(/\\+"id\\+":(\d+)/g)].map((m) => Number(m[1])))];
    const row: Sent = { ids, worked: false, signal, aborted: false };
    sent.push(row);
    signal?.addEventListener('abort', () => { row.aborted = true; }, { once: true });
    const n = sent.length, f = state.fault && n >= state.from && n < state.from + state.times ? state.fault : null;
    const never = new Promise<never>((_, no) => signal?.addEventListener('abort', () => no(new DOMException('This operation was aborted', 'AbortError')), { once: true }));
    never.catch(() => {}); // most faults never look at it
    const why = { error: { type: 'error', message: `Cannot do this now: ${PRIVATE}` } };
    if (f === 'silent') { row.worked = true; return never; }
    if (f === 'limited') return Response.json(why, { status: 429, headers: { 'retry-after': '7' } });
    if (f === 'limited-long') return Response.json(why, { status: 429, headers: { 'retry-after': '55' } });
    if (f === 'limited-bare') return Response.json(why, { status: 429 });
    if (f === 'down') return Response.json(why, { status: 503 });
    row.worked = true;
    if (f === 'gateway') return new Response('<html>Gateway time-out</html>', { status: 504 });
    if (f === 'dropped') throw new TypeError('Failed to fetch');
    if (f === 'broken') return new Response('<html>Welcome to the hotel Wi-Fi</html>', { headers: { 'content-type': 'application/json' } });
    const text = answer(service, body, f === 'stranger' ? ids.map((id) => id + 100_000) : ids);
    const headers = { 'content-type': body.stream ? 'text/event-stream' : 'application/json' };
    if (f !== 'half' && f !== 'cut') return new Response(text, { headers });
    return new Response(new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode(text.slice(0, text.length / 2)));
        if (f === 'cut') c.close(); // what a proxy does; a lost line gives an error instead, as in `dropped`
        else never.catch((e) => c.error(e));
      },
    }), { headers });
  }) as typeof fetch;
  return { sent, urls, state, restore() { globalThis.fetch = real; setActive(null); } };
}

function answer(service: Service, body: any, ids: number[]) {
  const ask = JSON.stringify(body), schema = ask.includes('json_schema');
  const json = ask.includes('"scope":{') ? { results: ids.map((id) => ({ id, scope: 'onsite_or_hybrid', regions: [], timezone: '', evidence: '', confidence: 'high' })) } : RESUME;
  const text = schema ? JSON.stringify(json) : 'Two companies are hiring.';
  if (service !== 'claude') return JSON.stringify({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: text } }], usage: { prompt_tokens: TOKENS.in, completion_tokens: TOKENS.out } });
  const message = { id: 'msg_1', type: 'message', role: 'assistant', model: body.model, content: [] as object[], stop_reason: null as string | null, stop_sequence: null, usage: { input_tokens: TOKENS.in, output_tokens: TOKENS.out } };
  if (!body.stream) return JSON.stringify({ ...message, content: [{ type: 'text', text }], stop_reason: 'end_turn' });
  return [{ type: 'message_start', message }, { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
    { type: 'content_block_stop', index: 0 }, { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: TOKENS.out } }, { type: 'message_stop' }]
    .map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
}

const breathe = async () => { for (let i = 0; i < 12; i++) await new Promise((ok) => setImmediate(ok)); };
export interface Ended<T> { value?: T; error?: unknown; /** Seconds on the clock until it ended; null when it never did. */ after: number | null }
/** Runs something with a clock of its own: seconds pass at once, until it ends or `most` seconds are over. */
export async function timed<T>(fn: () => Promise<T>, { most = 3 * 3600, at = {} }: { most?: number; /** What to do at a second of the clock. */ at?: Record<number, () => void> } = {}): Promise<Ended<T>> {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const out: Ended<T> = { after: null };
    let over = false;
    fn().then((value) => { out.value = value; }, (error) => { out.error = error; }).finally(() => { over = true; });
    await breathe();
    for (let s = 0; s < most; s++) {
      if (over) { out.after = s; break; }
      at[s]?.();
      mock.timers.tick(1000);
      await (s < 900 || s % 30 === 0 ? breathe() : new Promise((ok) => setImmediate(ok)));
    }
    return out;
  } finally { mock.timers.reset(); }
}
