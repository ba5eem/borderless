// A client for services that speak OpenAI's chat completions: OpenAI, Gemini, OpenRouter, Ollama
// (#303). It has the same shape as the Claude client the features already use
// (messages.create, messages.stream, beta.messages.create, models.list) and gives answers in the
// same shape, so claude.ts, the copilot and the evals run unchanged on any of them.

import { redact } from '../redact.ts';
import { PROVIDERS, modelFor, priceOf } from './providers.ts';
import { sure } from '../sure.ts';
import type { AiBlock, AiClient, AiMessage, AiOptions, AiParams, AiTurn, AiUsage } from '../claude.ts';
import type { ProviderConfig } from './providers.ts';

/** The part of JSON Schema the prompts use. */
export interface JsonSchema {
  type?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: boolean;
  items?: JsonSchema;
  enum?: string[];
  title?: string;
  description?: string;
  default?: unknown;
  maxLength?: number;
  minLength?: number;
  pattern?: string;
  minItems?: number;
  maxItems?: number;
  minimum?: number;
  maximum?: number;
}
/** A message in OpenAI's shape. */
export interface ChatMessage {
  role: string;
  content?: string | null;
  refusal?: string | null;
  tool_calls?: { id: string; type: string; function: { name: string; arguments: string } }[] | null;
  tool_call_id?: string;
}
export interface ChatResponse {
  choices?: { message?: ChatMessage; finish_reason?: string | null }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } | null; cost?: number } | null;
}

/** An error with a sentence for the visitor. stop: nothing else in this run will work either. */
export class ProviderError extends Error {
  declare status: number;
  declare stop: boolean;
  constructor(text: string, { status = 0, stop = false }: { status?: number; stop?: boolean } = {}) { super(text); this.name = 'ProviderError'; this.status = status; this.stop = stop; }
}

// ---------- requests ----------
const textOf = (content: string | AiBlock[] | null | undefined): string => (typeof content === 'string' ? content : (content ?? []).map((b) => {
  if (b.type === 'text') return b.text;
  throw new ProviderError('This needs Claude: other services cannot read this kind of file here.', { stop: true });
}).join('\n'));

/** Strict mode wants every property required and nothing extra; limits it does not know are dropped. */
export function strictSchema<T>(s: T): T {
  if (Array.isArray(s)) return s.map(strictSchema) as T;
  if (!s || typeof s !== 'object') return s;
  const { maxLength, minLength, pattern, minItems, maxItems, minimum, maximum, default: _d, title, ...out } = s as JsonSchema; // eslint-disable-line no-unused-vars
  if (out.properties) {
    out.properties = Object.fromEntries(Object.entries(out.properties).map(([k, v]) => [k, strictSchema(v)]));
    out.required = Object.keys(out.properties);
    out.additionalProperties = false;
  }
  if (out.items) out.items = strictSchema(out.items);
  return out as T;
}

/** One message in Claude's shape → one or more in OpenAI's. */
export function toChat(m: AiTurn): ChatMessage[] {
  if (typeof m.content === 'string') return [{ role: m.role, content: m.content }];
  if (m.role === 'assistant') {
    // Sent back exactly as it came: some models check a signature inside their own tool calls.
    const raw = m.content.find((b) => b.type === 'raw_message');
    if (raw) return [raw.message as ChatMessage];
    const calls = m.content.filter((b) => b.type === 'tool_use').map((b) => ({ id: sure(b.id, 'the id of a tool call'), type: 'function', function: { name: sure(b.name, 'the name of a tool'), arguments: JSON.stringify(b.input ?? {}) } }));
    return [{ role: 'assistant', content: textOf(m.content.filter((b) => b.type === 'text')) || null, ...(calls.length ? { tool_calls: calls } : {}) }];
  }
  const results = m.content.filter((b) => b.type === 'tool_result').map((b) => ({ role: 'tool', tool_call_id: b.tool_use_id, content: textOf(b.content as string | AiBlock[] | undefined) }));
  const rest = m.content.filter((b) => b.type !== 'tool_result');
  return [...results, ...(rest.length ? [{ role: m.role, content: textOf(rest) }] : [])];
}

export function toRequest(params: AiParams, config: ProviderConfig) {
  const pr = PROVIDERS[config.provider], model = modelFor(params.model, config);
  if (!model) throw new ProviderError(`Choose a ${pr.name} model in ✦ AI settings first.`, { stop: true });
  if ((params.tools ?? []).some((t) => t.type && t.type !== 'custom') || params.mcp_servers) throw new ProviderError('This needs Claude: it uses tools that run at Anthropic.', { stop: true });
  const system = params.system ? textOf(params.system) : '', format = params.output_config?.format, effort = params.output_config?.effort;
  return {
    model, [pr.maxTokens ?? 'max_tokens']: params.max_tokens,
    messages: [...(system ? [{ role: 'system', content: system }] : []), ...params.messages.flatMap(toChat)],
    ...(format ? { response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema: strictSchema(format.schema) } } } : {}),
    ...(params.tools?.length ? { tools: params.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.input_schema } })), ...(params.tool_choice?.type === 'none' ? { tool_choice: 'none' } : {}) } : {}),
    ...(effort && pr.effort === 'reasoning_effort' ? { reasoning_effort: effort } : effort && pr.effort === 'reasoning' ? { reasoning: { effort } } : {}),
    ...pr.extra,
  };
}

// ---------- answers ----------
/** What is wrong with an answer against its schema, or ''. Local models may ignore the schema. */
export function misfit(s: JsonSchema, v: unknown, at = 'answer'): string {
  if (s.type === 'object') {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return `${at} is not an object`;
    for (const k of s.required ?? []) if (!(k in v)) return `${at}.${k} is missing`;
    for (const [k, x] of Object.entries(s.properties ?? {})) if (k in v) { const bad = misfit(x, (v as Record<string, unknown>)[k], `${at}.${k}`); if (bad) return bad; }
    return '';
  }
  if (s.type === 'array') return Array.isArray(v) ? v.map((x, i) => misfit(s.items ?? {}, x, `${at}[${i}]`)).find(Boolean) ?? '' : `${at} is not a list`;
  if (s.enum && !s.enum.includes(v as string)) return `${at} is not one of the choices`;
  if (s.type === 'integer') return Number.isInteger(v) ? '' : `${at} is not a whole number`;
  return s.type && typeof v !== s.type ? `${at} is not a ${s.type}` : '';
}

export function fromResponse(d: ChatResponse, params: AiParams, config: ProviderConfig): AiMessage {
  const choice = d.choices?.[0], m = choice?.message;
  if (!choice || !m) throw new ProviderError('The service answered without a message.');
  const model = modelFor(params.model, config), u = d.usage ?? {}, cached = u.prompt_tokens_details?.cached_tokens ?? 0;
  // Thinking is billed as output; some services count it only in the total.
  const out = Math.max(u.completion_tokens ?? 0, (u.total_tokens ?? 0) - (u.prompt_tokens ?? 0));
  const pr = priceOf(model, config);
  const usage: AiUsage & { input_tokens: number } = { input_tokens: Math.max(0, (u.prompt_tokens ?? 0) - cached), cache_read_input_tokens: cached, output_tokens: out };
  usage.usd = typeof u.cost === 'number' ? u.cost : pr ? (usage.input_tokens * pr.in + cached * pr.read + out * pr.out) / 1e6 : 0;
  const calls = m.tool_calls ?? [];
  let text = typeof m.content === 'string' ? m.content : '';
  let stop = choice.finish_reason === 'length' ? 'max_tokens' : choice.finish_reason === 'content_filter' || m.refusal ? 'refusal' : calls.length ? 'tool_use' : 'end_turn';
  const schema = params.output_config?.format?.schema;
  if (schema && stop === 'end_turn') {
    text = text.replace(/^\s*(?:<think>[\s\S]*?<\/think>)?\s*(?:```(?:json)?\s*)?/, '').replace(/\s*```\s*$/, '');
    let bad;
    try { bad = misfit(schema, JSON.parse(text)); } catch { bad = 'it is not JSON'; }
    // A SyntaxError is what run.ts already treats as "no usable answer": it splits the batch.
    if (bad) throw Object.assign(new SyntaxError(`${model} did not answer in the form asked for (${bad}).`), { usd: usage.usd });
  }
  const content = [
    ...(calls.length ? [{ type: 'raw_message', message: m }] : []),
    ...(text ? [{ type: 'text', text }] : []),
    ...calls.map((c) => { let input; try { input = JSON.parse(c.function.arguments || '{}'); } catch { input = null; } return { type: 'tool_use', id: c.id, name: c.function.name, input }; }),
  ];
  return { model, content, stop_reason: stop, stop_details: m.refusal ? { explanation: m.refusal } : undefined, usage };
}

// ---------- the client ----------
const wait = (ms: number, signal?: AbortSignal) => new Promise<void>((ok, no) => {
  if (signal?.aborted) return no(signal.reason);
  const t = setTimeout(ok, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); no(signal.reason ?? new DOMException('Aborted', 'AbortError')); }, { once: true });
});

/** Errors of a server on the way, after which the service may have done the work: the list and what becomes of it are in limits.ts. */
export interface CompatOptions { gone?: (status?: number) => void; gaveUp?: ReadonlySet<number>; asking?: () => void; refused?: (status: number) => void; fetchFn?: typeof fetch; pause?: (ms: number, signal?: AbortSignal) => Promise<unknown> }
/** config: as setActive in providers.ts. gone: told when a connection is lost (limits.ts). fetchFn and pause are for tests. */
export function compatClient(apiKey: string, config: ProviderConfig, { gone = () => {}, gaveUp = new Set(), asking = () => {}, refused = () => {}, fetchFn = (...a) => fetch(...a), pause = wait }: CompatOptions = {}): AiClient {
  const pr = PROVIDERS[config.provider];
  const hide = (s: unknown) => redact(apiKey && !pr.noKey ? String(s).split(apiKey).join('[key]') : s);
  async function call(path: string, body?: object, signal?: AbortSignal): Promise<any> {
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      asking();
      try {
        res = await fetchFn(pr.base + path, {
          method: body ? 'POST' : 'GET', signal, credentials: 'omit', referrerPolicy: 'no-referrer',
          headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(pr.noKey ? {} : { authorization: `Bearer ${apiKey}` }) }, ...(body ? { body: JSON.stringify(body) } : {}),
        });
      } catch (err) {
        if (signal?.aborted || (err as Error | undefined)?.name === 'AbortError') throw err;
        // A question is not sent again: the service may have answered it already, and would charge twice (#598).
        if (!body && attempt < 2 && !pr.local) { await pause(1000 * 2 ** attempt, signal); continue; }
        if (!pr.local) gone();
        throw new ProviderError(pr.local ? 'Could not reach Ollama at localhost:11434. Is it running, and does OLLAMA_ORIGINS include this site?' : `Could not reach ${pr.host}.`, { stop: true });
      }
      if (res.ok) return res.json();
      if (body && gaveUp.has(res.status)) { gone(res.status); throw new ProviderError(`${pr.name} error ${res.status}`, { status: res.status }); }
      refused(res.status);
      if ((res.status === 429 || res.status >= 500) && attempt < 3) {
        const after = Number(res.headers.get('retry-after'));
        await pause(Math.min(after > 0 ? after * 1000 : 1000 * 2 ** attempt, 20_000), signal);
        continue;
      }
      const d = await res.json().catch(() => null), e = Array.isArray(d) ? d[0]?.error : d?.error, why = hide(typeof e === 'string' ? e : e?.message ?? '').slice(0, 300);
      if (res.status === 401 || (res.status === 400 && /api key/i.test(why))) throw new ProviderError(`${pr.name} rejected the API key. Check it in ✦ AI settings.`, { status: res.status, stop: true });
      if (res.status === 402 || /quota|billing|credit/i.test(why)) throw new ProviderError(`Your ${pr.name} credit or quota has run out.`, { status: res.status, stop: true });
      if (res.status === 403) throw new ProviderError(`This ${pr.name} key may not do that${why ? `: ${why}` : '.'}`, { status: 403, stop: true });
      if (res.status === 404) throw new ProviderError(`${pr.name} has no such model for this key${why ? `: ${why}` : '.'} Choose another in ✦ AI settings.`, { status: 404, stop: true });
      if (res.status === 429) throw new ProviderError(`${pr.name} is limiting requests; try again in a few minutes.`, { status: 429, stop: true });
      throw new ProviderError(`${pr.name} error ${res.status}${why ? `: ${why}` : ''}`, { status: res.status });
    }
  }
  const create = async (params: AiParams, { signal }: AiOptions = {}) => fromResponse(await call('/chat/completions', toRequest(params, config), signal), params, config);
  return {
    provider: pr.id,
    /** Proves the key where the model list is open to anyone. */
    checkKey: async () => { if (pr.keyCheck) await call(pr.keyCheck); },
    messages: { create, stream: (params, o) => { const got = create(params, o); got.catch(() => {}); return { finalMessage: () => got }; } },
    beta: { messages: { create } },
    models: { list: async () => { const d = await call('/models'); return { data: ((d as { data?: { id: unknown }[] }).data ?? []).map((m) => ({ id: String(m.id).replace(/^models\//, '') })) }; } },
  };
}
