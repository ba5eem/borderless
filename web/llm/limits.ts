// How long an AI request may take, and how it ends when no answer comes (#598). Every client is wrapped in this
// (makeClient), so no feature can wait for ever, and all of them hear about it in the same words.
//
// A request whose answer was lost is not sent again by itself: the service may have done the work already, and asking
// twice would be paid twice without a word. So is one that a server on the way gave up on (GAVE_UP). Only errors the service itself
// answers with (a limit, a busy moment) are repeated.

import { ProviderError } from './openai-compat.ts';
import { recordLost } from './lost.ts';
import type { AiClient, AiMessage, AiOptions, AiParams } from '../claude.ts';

const SECOND = 1000, MINUTE = 60 * SECOND;
/** The longest one request may take. Waiting after refusals has its own limit, WAIT_MS. */
export function limitMs(p: Pick<AiParams, 'max_tokens' | 'mcp_servers' | 'tools'>, local = false): number {
  // On your own computer: 5 minutes to load the model and read the prompt, then 5 tokens a second, as without a graphics card. An hour at most.
  if (local) return Math.min(5 * MINUTE + p.max_tokens / 5 * SECOND, 60 * MINUTE);
  // A service: 90 seconds to begin, then 50 tokens a second, which is slow for any of
  // them. So the longest answer that was asked for still fits. Tools that run at the service get 2 minutes more.
  const there = p.mcp_servers?.length || p.tools?.some((t) => t.type && t.type !== 'custom');
  return 90 * SECOND + p.max_tokens / 50 * SECOND + (there ? 2 * MINUTE : 0);
}
/** Listing models and checking a key are quick, or something is wrong. */
const LIST_MS = 30 * SECOND;
/** All the waiting after refusals together. Services may ask for more, and the person would look at nothing. */
const WAIT_MS = MINUTE;
/** Errors of a server between here and the service: it stopped waiting or lost the line, while the service may have done the work. */
export const GAVE_UP = new Set([502, 504, 520, 524]);

/** No answer came. unsure: the service may still charge for it. why: `late` and `unreadable` would most likely happen again at once. */
export class LostAnswer extends ProviderError {
  declare unsure: boolean;
  declare why: 'late' | 'gone' | 'unreadable';
  constructor(text: string, why: LostAnswer['why'], unsure: boolean) {
    super(`${text} Try again.${unsure ? ' If it did the work, it may charge for it: the cost shown here leaves that out.' : ''}`, { stop: true });
    this.name = 'LostAnswer'; this.why = why; this.unsure = unsure;
  }
}
/** The connection failed before anything came back: as far as this browser knows, nobody was reached. */
export const notReached = (err: unknown) => err instanceof LostAnswer && err.why === 'gone' && !err.status;
/** Stopped by the person; `unsure` as above. */
export type Stopped = Error & { unsure?: boolean };

const minutes = (ms: number) => (ms < 2 * MINUTE ? `${Math.round(ms / SECOND)} seconds` : `${Math.round(ms / MINUTE * 2) / 2} minutes`);

/** Whether an error repeats something the person's texts say: services like to quote what they refuse. */
export function quotes(message: string, sent: string, n = 24): boolean {
  const said = JSON.stringify(message.slice(0, 2000)).slice(1, -1);
  for (let i = 0; i + n <= said.length; i++) if (sent.includes(said.slice(i, i + n))) return true;
  return false;
}

export interface Hooks {
  /** To be called when the connection is lost, or with the error of a server on the way (GAVE_UP), so that the library below does not send it again. */
  gone(status?: number): void;
  /** Before each time it is sent: the time for an answer begins. */
  asking(): void;
  /** The service answered with an error. Until it is sent again, nothing is being done that could be charged. */
  refused(status: number): void;
  ms: number;
}
export interface LimitOptions { /** The service, as people know it. */ name: string; local?: boolean; /** Whether an error of the library below means that no answer could be read. */ unreadable?(err: unknown): boolean }

/** A client that always ends. make: the client for one request, which tells the hooks what happens to it. */
export function limited(make: (hooks: Hooks) => AiClient, { name, local = false, unreadable = () => false }: LimitOptions): AiClient {
  async function within<T>(ms: number, go: (client: AiClient, signal: AbortSignal) => PromiseLike<T>, { signal }: AiOptions = {}, sent?: AiParams): Promise<T> {
    let refusedWith = 0; // the error it is waiting after; 0 while a request is out
    const stopped = () => Object.assign(signal?.reason instanceof Error && signal.reason.name !== 'AbortError' ? new Error('It took too long.') : new DOMException('Stopped.', 'AbortError'), { unsure: !!sent && !local && !refusedWith }) as Stopped;
    if (signal?.aborted) throw Object.assign(stopped(), { unsure: false }); // never sent
    const inner = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined, waits: typeof timer, waited = false, onStop = () => {};
    try {
      return await new Promise<T>((ok, no) => {
        // The promise ends here and now, whether or not what is below listens to its signal.
        const end = (err: Error) => { no(err); inner.abort(); };
        const asking = () => { refusedWith = 0; clearTimeout(timer); timer = setTimeout(() => end(new LostAnswer(`${name} did not answer within ${minutes(ms)}, so Borderless stopped waiting.`, 'late', !!sent && !local)), ms); };
        const enough = () => end(new ProviderError(refusedWith === 429 ? `${name} is limiting requests; try again in a few minutes.` : `${name} error ${refusedWith}. Try again in a few minutes.`, { status: refusedWith, stop: refusedWith === 429 }));
        // The library gets its turn first: an error it does not repeat is its own to explain.
        const refused = (status: number) => { refusedWith = status; clearTimeout(timer); if (waited) timer = setTimeout(enough, 0); else waits ??= setTimeout(() => { waited = true; if (refusedWith) enough(); }, WAIT_MS); };
        asking();
        onStop = () => end(stopped());
        signal?.addEventListener('abort', onStop, { once: true });
        const gone = (status = 0) => end(Object.assign(new LostAnswer(status ? `Something between here and ${name} gave up waiting for its answer (error ${status}).` : `Could not reach ${name}, or the connection was lost before its answer came.`, 'gone', !!sent && !local), { status }));
        go(make({ gone, asking, refused, ms }), inner.signal).then(ok, no);
      });
    } catch (e) {
      let err = e as Error & { usd?: number };
      // JSON that ends half-way, or none at all. An answer that came and was paid for but missed its form has a cost, and is not this.
      if (!(err instanceof ProviderError) && err?.name !== 'AbortError' && ((err instanceof SyntaxError && err.usd === undefined) || err instanceof TypeError || unreadable(err))) {
        err = new LostAnswer(`What came back from ${name} could not be read: it was cut short, or something on the way answered instead, such as the sign-in page of a network.`, 'unreadable', !!sent && !local);
      }
      if (sent && err instanceof Error && quotes(err.message, JSON.stringify([sent.system, sent.messages]))) {
        const status = (err as { status?: number }).status;
        err.message = `${name}${status ? ` answered with error ${status}` : ' refused it'}. Its message repeats what was sent, so it is left out here.`;
      }
      if ((err as Stopped | null)?.unsure) void recordLost();
      throw err;
    } finally { clearTimeout(timer); clearTimeout(waits); signal?.removeEventListener('abort', onStop); }
  }
  const whole = (m: AiMessage) => { if (!m.stop_reason) throw new SyntaxError('The answer ended too early.'); return m; };
  const limit = (p: AiParams) => limitMs(p, local), first = make({ gone: () => {}, asking: () => {}, refused: () => {}, ms: LIST_MS });
  return {
    ...(first.provider ? { provider: first.provider } : {}),
    ...(first.checkKey ? { checkKey: () => within(LIST_MS, async (c) => c.checkKey?.()) } : {}),
    messages: {
      create: (p, o) => within(limit(p), (c, signal) => c.messages.create(p, { signal }), o, p),
      stream: (p, o) => ({ finalMessage: () => within(limit(p), (c, signal) => c.messages.stream(p, { signal }).finalMessage().then(whole), o, p) }),
    },
    beta: { messages: { create: (p, o) => within(limit(p), (c, signal) => c.beta.messages.create(p, { signal }), o, p) } },
    models: { list: (p) => within(LIST_MS, (c) => c.models.list(p)) },
  };
}
