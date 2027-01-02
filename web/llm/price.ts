// The Claude models Borderless asks for, and what a request costs: here, so that showing a price needs none of claude.ts.

import { isClaude, modelFor, priceOf } from './providers.ts';
import type { AiUsage } from '../claude.ts';
import type { Price } from './providers.ts';

export const HAIKU = 'claude-haiku-5-5';
// Bump when the worldwide prompt or schema changes, so checks saved on the server under an
// older prompt are not reused (PROJECT.md §15.4).
export const WW_VERSION = 'ww-1';
export const SONNET = 'claude-sonnet-5-5';
export const OPUS = 'claude-opus-5-5';

// Dollars per million tokens. Haiku's rates hold for prompts up to 100K tokens, far above
// what these requests send. Cache rates are the published multiples of the input rate.
const PRICE = {
  [HAIKU]: { in: 0.10, out: 0.50, write: 0.125, read: 0.01 },
  [SONNET]: { in: 2.00, out: 10.00, write: 2.50, read: 0.10 },
  'claude-sonnet-5': { in: 2.00, out: 10.00, write: 2.50, read: 0.20 },
  [OPUS]: { in: 4.00, out: 20.00, write: 5.00, read: 0.20 },
} satisfies Record<string, Price>;

/** The price of a Claude model, or null if Borderless has none for it. */
export function claudePrice(model: string): Price | null {
  const own = (PRICE as Record<string, Price>)[model];
  if (own) return own;
  const m = String(model).toLowerCase();
  if (m.startsWith('claude-haiku')) return PRICE[HAIKU];
  if (m.startsWith('claude-opus-5-5')) return PRICE[OPUS];
  if (m.startsWith('claude-sonnet-5-5')) return PRICE[SONNET];
  if (m.startsWith('claude-sonnet-5')) return PRICE['claude-sonnet-5'];
  return null;
}
const priceFor = (model: string | null | undefined): Price => (model ? claudePrice(model) : null) ?? PRICE[SONNET];

/** What a response cost, from its usage. */
export function cost(model: string | null | undefined, usage: AiUsage | null | undefined): number {
  const p = priceFor(model);
  const u = usage ?? {};
  if (typeof u.usd === 'number') return u.usd; // another service: worked out where its answer was read
  return ((u.input_tokens ?? 0) * p.in + (u.output_tokens ?? 0) * p.out
    + (u.cache_creation_input_tokens ?? 0) * p.write + (u.cache_read_input_tokens ?? 0) * p.read) / 1e6;
}

/** The price of a model: a Claude one Borderless asks for by size, or another service's by its own name. */
const rateOf = (model: string): Price | null => (isClaude() ? priceFor(model) : priceOf(/^claude/.test(model) ? modelFor(model) : model));
/** Whether the price of what this model costs is known. A model on your own computer is free, which is known (#376). */
export const priceKnown = (model: string): boolean => rateOf(model) !== null;

/** A rough cost before running: about four characters per token. 0 when the price is not known: ask priceKnown. */
export function estimate(model: string, inputChars: number, outputTokens: number): number {
  const p = rateOf(model) ?? { in: 0, out: 0 };
  return (inputChars / 4 * p.in + outputTokens * p.out) / 1e6;
}
