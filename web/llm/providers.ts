// Which AI service the visitor uses with their own key (#303). Claude is the default and the one
// every feature is written and checked for; the others run the same prompts through
// openai-compat.ts. Also the one list of outside addresses the page may talk to: the server
// builds its Content-Security-Policy from CONNECT below.

export const ANTHROPIC = 'anthropic';

export type ProviderId = 'anthropic' | 'openai' | 'gemini' | 'openrouter' | 'ollama';
export type ModelSize = 'fast' | 'strong';
/** Dollars per million tokens. */
export interface Price { in: number; out: number; read: number; write: number }
export interface Provider {
  id: ProviderId;
  name: string;
  company: string;
  host: string;
  /** Where the OpenAI-style API is; Claude is reached through its own SDK. */
  base?: string;
  keyHint?: string;
  keyFrom?: string;
  noKey?: boolean;
  local?: boolean;
  supportsMcp?: boolean;
  supportsWebFetch?: boolean;
  fast?: string;
  strong?: string;
  maxTokens?: 'max_tokens' | 'max_completion_tokens';
  effort?: 'reasoning' | 'reasoning_effort' | null;
  /** An address that answers whether a key is good, where /models does not. */
  keyCheck?: string;
  /** Sent along with every request. */
  extra?: Record<string, unknown>;
  prices?: Record<string, Price>;
}
/** The visitor's choice of service: models and prices only where they typed their own. */
export interface ProviderConfig {
  provider: ProviderId;
  fast?: string;
  strong?: string;
  prices?: Partial<Record<ModelSize, { in: number; out: number } | null>>;
}

/** Dollars per million tokens: in, out, and cached input read. Checked 2026-12-31. */
const p = (input: number, out: number, read: number): Price => ({ in: input, out, read, write: input });
export const PROVIDERS: Record<ProviderId, Provider> = {
  anthropic: { id: ANTHROPIC, name: 'Claude', company: 'Anthropic', host: 'api.anthropic.com', keyHint: 'sk-ant-…', keyFrom: 'console.anthropic.com', supportsMcp: true, supportsWebFetch: true },
  openai: {
    id: 'openai', name: 'OpenAI', company: 'OpenAI', host: 'api.openai.com', base: 'https://api.openai.com/v1', keyHint: 'sk-…', keyFrom: 'platform.openai.com',
    fast: 'gpt-6-luna', strong: 'gpt-6.2-sol', maxTokens: 'max_completion_tokens', effort: 'reasoning_effort',
    prices: { 'gpt-6-luna': p(0.1, 0.5, 0.01), 'gpt-6.1-terra': p(1, 5, 0.05), 'gpt-6.2-sol': p(2, 10, 0.1), 'gpt-6.3-astra': p(8, 40, 0.4) },
  },
  gemini: {
    id: 'gemini', name: 'Gemini', company: 'Google', host: 'generativelanguage.googleapis.com', base: 'https://generativelanguage.googleapis.com/v1beta/openai', keyHint: 'AIza…', keyFrom: 'aistudio.google.com',
    fast: 'gemini-3.8-flash', strong: 'gemini-helium', maxTokens: 'max_tokens', effort: 'reasoning_effort',
    prices: { 'gemini-3.8-flash': p(0.825, 4.125, 0.083), 'gemini-4-hydrogen': p(1.5, 7.5, 0.075), 'gemini-helium': p(1.5, 7.5, 0.075), 'gemini-4-carbon': p(4, 20, 0.2) },
  },
  openrouter: {
    id: 'openrouter', name: 'OpenRouter', company: 'OpenRouter', host: 'openrouter.ai', base: 'https://openrouter.ai/api/v1', keyHint: 'sk-or-…', keyFrom: 'openrouter.ai/keys',
    fast: 'meta/muse-ember-1.1', strong: 'openai/gpt-6.2-sol', maxTokens: 'max_tokens', effort: 'reasoning', keyCheck: '/key',
    // Only hosts that can answer in the shape asked for, and that do not keep prompts to train on.
    extra: { provider: { require_parameters: true, data_collection: 'deny' } },
    prices: { 'meta/muse-ember-1.1': p(0.07, 0.35, 0.002), 'mistralai/mistral-5-flash': p(0.084, 0.24, 0.01), 'openai/gpt-6-luna': p(0.1, 0.5, 0.01), 'google/gemini-helium': p(1.5, 7.5, 0.075), 'openai/gpt-6.2-sol': p(2, 10, 0.1), 'qwen/qwen4-max': p(1.425, 4.275, 0.071) },
  },
  ollama: {
    id: 'ollama', name: 'Ollama', company: 'your own computer', host: 'localhost:11434', base: 'http://localhost:11434/v1', noKey: true, local: true,
    fast: '', strong: '', maxTokens: 'max_tokens', effort: null, prices: {},
  },
};
/** Every outside address the page may connect to. Exact, never a wildcard. */
export const CONNECT = ['https://api.anthropic.com', 'https://api.openai.com', 'https://generativelanguage.googleapis.com', 'https://openrouter.ai', 'http://localhost:11434'];
/** Stands in for a key where none is needed, so "is there a key" stays one question. */
export const NO_KEY = 'no-key-needed';

let active: ProviderConfig = { provider: ANTHROPIC };
/** Chooses the service every feature uses (ai-ui.ts). null or { provider: 'anthropic' }: Claude. config: { provider, fast, strong, prices: { fast: { in, out }, strong } } */
export function setActive(config: ProviderConfig | null | undefined): void { active = config && PROVIDERS[config.provider] ? config : { provider: ANTHROPIC }; }
export const activeConfig = () => active;
export const activeProvider = () => PROVIDERS[active.provider];
export const isClaude = () => active.provider === ANTHROPIC;
/** For sentences: "Sends this to Anthropic with your own key." */
export const sentTo = () => activeProvider().company;
export const aiName = () => activeProvider().name;

/** Two sizes of model: reading and checking use the fast one, judging and writing the strong one. */
export const sizeOf = (claudeModel: string): ModelSize => (/haiku/.test(claudeModel) ? 'fast' : 'strong');
export function modelFor(claudeModel: string, config = active): string {
  if (config.provider === ANTHROPIC) return claudeModel;
  const size = sizeOf(claudeModel);
  return config[size] || PROVIDERS[config.provider][size] || ''; // none for a service on your own computer, until you name one
}
/** A model's price on the service in use: its own list, else what the visitor typed. null: not known. */
export function priceOf(model: string, config = active): Price | null {
  const pr = PROVIDERS[config.provider];
  if (pr.local) return p(0, 0, 0);
  if (pr.prices?.[model]) return pr.prices[model];
  for (const size of ['fast', 'strong'] as const) {
    const typed = config[size] === model ? config.prices?.[size] : null;
    if (typed && typed.in >= 0 && typed.out >= 0) return p(typed.in, typed.out, typed.in);
  }
  return null;
}
