// What a research run is doing, provider by provider (#281), and how the whole thing works, for
// someone who has not seen it before (#282).

import { h, usd, num } from '../dom.ts';

/** Where one provider stands in the run under way, or how it ended. */
export interface ProviderStep {
  id: string;
  name: string;
  state: 'waiting' | 'searching' | 'done' | 'failed' | 'skipped';
  note?: string;
  /** When its search began, in ms. */
  at?: number;
  found?: number;
  left?: number;
  kept?: number;
  usd?: number;
}

const LABEL = { waiting: 'waiting', searching: 'searching…', done: 'done', failed: 'failed', skipped: 'not searched' };
const plural = (n: number, one: string) => `${num(n)} ${one}${n === 1 ? '' : 's'}`;

/** What to say for one provider's step. Pure. */
export function stepText(x: ProviderStep): string {
  if (x.state === 'done') {
    const parts = [x.found === undefined ? LABEL.done : `${plural(x.found, 'job')} found`];
    // Kept is known only when every provider has answered, since they are compared with each other.
    if (x.kept !== undefined) parts.push(`${num(x.kept)} kept`);
    else if (x.left) parts.push(`${num(x.left)} left out`);
    return parts.join(' · ');
  }
  return x.note ? `${LABEL[x.state]}: ${x.note}` : LABEL[x.state];
}

/** The run under way, or the last one since the page opened; null before any. */
export function progressList(list: ProviderStep[], running: boolean) {
  if (!list.length) return null;
  const max = Math.max(1, ...list.map((x) => x.found ?? 0)), found = list.reduce((a, x) => a + (x.found ?? 0), 0), ended = list.filter((x) => !['waiting', 'searching'].includes(x.state)).length;
  return h('section', { class: 'rprog', 'aria-label': 'Jobs found per provider' },
    h('h3', { class: 'h' }, running ? `${plural(found, 'job')} so far · ${ended} of ${plural(list.length, 'provider')} done` : `Last run · ${plural(found, 'job')} found`),
    h('ul', null, list.map((x) => h('li', { class: `st-${x.state}`, 'data-provider': x.id },
      h('span', { class: 'rp-n' }, x.name),
      h('span', { class: 'rp-bar', 'aria-hidden': 'true' }, h('i', { style: { width: `${x.state === 'done' ? Math.max(2, Math.round(((x.found ?? 0) / max) * 100)) : 0}%` } })),
      h('span', { class: 'rp-t' }, stepText(x)),
      h('span', { class: 'rp-c m' }, x.usd ? usd(x.usd) : '')))));
}

/** For visitors: what happens when they press Run, step by step. */
export function howItWorks(open: boolean) {
  const step = (t: string, d: string) => h('li', null, h('b', null, t), ' ', d);
  return h('details', { class: 'rhow', open }, h('summary', null, 'How it works'),
    h('ol', null,
      step('Your browser asks Claude.', 'One request for each job board, with your own key, straight to the Anthropic API. The Borderless server is not involved and never sees the key.'),
      step('Claude searches the job board.', 'Through Anthropic’s MCP connector, Claude calls the board’s own MCP server. Every tool is off except a short list of read-only search tools, so it cannot apply, sign up or spend anything there.'),
      step('Claude answers as data.', 'A fixed JSON schema gives each role its title, employer, link, location rules and pay.'),
      step('Your browser checks every role.', 'Plain code, not AI, works out where it can be done from, drops the closed, unpaid, hybrid and on-site ones, and joins the same role found twice.'),
      step('You see the result and the bill.', 'Tokens, cost, time and how many roles each board added that no other had. A daily limit you set stops it.')),
    h('p', { class: 'mut hint' }, h('a', { href: 'https://github.com/ba5eem/borderless/tree/main/web/research', target: '_blank', rel: 'noopener noreferrer' }, 'Read the code'), ' · ', h('a', { href: '/about#research' }, 'More about it'), ' · ', h('a', { href: '/privacy' }, 'Privacy')));
}
