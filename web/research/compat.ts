// The compatibility matrix for research providers (issue #163): per preset and custom server,
// the last connection check (scanner/src/compat.ts), when it last fully passed, what the server
// offers, which tools you allowed, and what to do next. "Check" lists the server's tools from
// the Borderless server: no Claude request, nothing billed, no account used.

import { h } from '../dom.ts';
import type { IsoTime } from '../types.ts';
import type { Provider } from './local.ts';

export type CompatStatus = 'verified' | 'changed' | 'needs_token' | 'unverified' | 'failed';
export interface CompatCheck { key: string; label: string; state: 'ok' | 'warn' | 'fail' | 'unknown'; note: string }
/** The last connection check, as the server keeps it with the provider (scanner/src/compat.ts). */
export interface Validation {
  status: CompatStatus;
  summary: string;
  checks: CompatCheck[];
  missing: string[];
  transport: 'sse' | 'json' | null;
  pages: number;
  server: string | null;
  at: IsoTime;
}
/** What a preset's server looked like when it was reviewed (scanner/src/providers.ts). */
export interface ReviewedCompat { server: string; transport: 'sse' | 'json'; auth: string; paging: string; terms: string; checked: string }
export interface CompatTableOptions { onCheck: (id: string) => void; onOpen: (id: string) => void; busy?: boolean }

const STATUS: Record<CompatStatus | 'none', [cls: string, label: string, step: string | null]> = {
  verified: ['ok', '● verified', null],
  changed: ['warn', '● changed', 'Review the tools in its settings; runs leave out the ones that went missing.'],
  needs_token: ['warn', '● needs token', null],
  unverified: ['', '○ unverified', 'Not reached from the Borderless server (network, DNS or timeout). Not counted as an outage; check again later.'],
  failed: ['bad', '● failed', 'The server answered, but not with working MCP. Check again; turn it off if it keeps failing.'],
  none: ['', '○ not checked', 'Check it to see what it offers.'],
};

/** A provider's compatibility status and the next step, from its stored validation. */
export function compatState(p: Provider) {
  const v = p.validation;
  const status = v?.status ?? 'none';
  const [cls, label, step] = STATUS[status] ?? STATUS.none;
  const action = status === 'needs_token'
    ? (p.preset ? 'It was open when reviewed. Runs keep the last good setup; check its terms and tools again.' : 'Save a token in its settings and name its read-only tools.')
    : step;
  const check = (k: string) => v?.checks?.find((c) => c.key === k) ?? null;
  return {
    status, cls, label, action, summary: v?.summary ?? null,
    checkedAt: v?.at ?? p.lastCheckAt ?? null, verifiedAt: p.validatedAt ?? null,
    transport: v?.transport ? (v.transport === 'sse' ? 'event-stream' : 'JSON') : p.compat ? `${p.compat.transport === 'sse' ? 'event-stream' : 'JSON'} (reviewed)` : '–',
    auth: check('auth')?.note ?? (p.compat ? `${p.compat.auth} (reviewed)` : p.authKind === 'bearer' ? 'token' : '–'),
    paging: p.compat?.paging ?? (v?.pages ? `${v.pages} tool page${v.pages === 1 ? '' : 's'}` : '–'),
    terms: check('terms')?.note ?? p.terms,
    termsOk: p.compat ? p.compat.terms === 'documented' : false,
    checks: v?.checks ?? [],
    missing: v?.missing ?? [],
  };
}

const day = (iso: IsoTime | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'never');

/** The matrix: one row per provider. onCheck(id) runs a connection check; onOpen(id) opens its settings. */
export function compatTable(providers: Provider[], { onCheck, onOpen, busy = false }: CompatTableOptions) {
  return h('div', { class: 'tw' }, h('table', { class: 'rtab compat' },
    h('thead', null, h('tr', null, ['Provider', 'Status', 'Verified', 'Transport', 'Sign-in', 'Paging', 'Tools on', 'Terms', ''].map((t) => h('th', null, t)))),
    h('tbody', null, providers.map((p) => {
      const s = compatState(p);
      return h('tr', null,
        h('td', { class: 'pn' }, h('button', { class: 'lk', type: 'button', onclick: () => onOpen(p.id) }, p.name), p.preset ? null : h('span', { class: 'tag-own', title: 'A server you added' }, 'custom')),
        h('td', { title: [s.summary, s.action].filter(Boolean).join(' ') }, h('span', { class: `hl ${s.cls}` }, s.label), s.action && s.status !== 'verified' ? h('div', { class: 'mut hint' }, s.action) : null),
        h('td', { class: 'm', title: s.checkedAt ? `Last checked ${new Date(s.checkedAt).toLocaleString()}` : '' }, day(s.verifiedAt)),
        h('td', null, s.transport),
        h('td', null, s.auth),
        h('td', null, s.paging),
        h('td', { title: p.allowedTools.join(', ') }, s.missing.length ? h('span', { class: 'hl warn' }, `${p.allowedTools.length} · ${s.missing.length} gone`) : String(p.allowedTools.length)),
        h('td', null, h('span', { class: `hl ${s.termsOk ? 'ok' : 'warn'}`, title: s.terms }, s.termsOk ? 'read' : p.preset ? p.compat?.terms ?? '?' : 'yours')),
        h('td', null, h('button', { class: 'sg sm', type: 'button', disabled: busy, onclick: () => onCheck(p.id) }, 'Check')));
    }))));
}

/** Every check of one provider's last validation, for its settings page. */
export function compatChecks(p: Provider) {
  const s = compatState(p);
  if (!s.checks.length) return h('p', { class: 'mut' }, 'Not checked yet. Test the connection to check it.');
  return h('div', { class: 'compat-checks' },
    h('p', { class: 'mut' }, h('span', { class: `hl ${s.cls}` }, s.label), ` · checked ${day(s.checkedAt)} · last verified ${day(s.verifiedAt)}`, s.summary ? ` · ${s.summary}` : ''),
    h('ul', { class: 'rres' }, s.checks.map((c) => h('li', null,
      h('span', { class: `hl ${c.state === 'ok' ? 'ok' : c.state === 'fail' ? 'bad' : c.state === 'warn' ? 'warn' : ''}` }, c.state === 'ok' ? '✓' : c.state === 'unknown' ? '?' : '!'),
      ` ${c.label}: `, h('span', { class: 'mut' }, c.note)))));
}
