// Whether the owner of this server is signed in, and the button to sign in. The owner's tools (admin.ts) load once someone is
// signed in or opens the sign-in (#530): a visitor never needs them.

import { h } from './dom.ts';
import { onDemand } from './ondemand.ts';
import type { Admin } from './admin.ts';
import type { IsoTime, StatusError } from './types.ts';

export interface OwnerSession { id: string; created_at: IsoTime; last_seen_at: IsoTime; expires_at: IsoTime; agent: string | null }
/** /api/auth/me: signed out, only `available` comes with it. */
export interface Me { signedIn: boolean; available?: boolean; session?: { id: string }; sessions?: OwnerSession[] }
/** Who is signed in, for both the button and the tools. */
export interface Session { signedIn: boolean; available: boolean; me: Me | null }
/** What the tools need of the button. */
export interface SignIn { session: Session; renderButton(): void; check(): Promise<void> }
export interface OwnerContext {
  companyName: (id: string) => string;
  selectCompany: (id: string) => void;
  reloadPulse: () => Promise<unknown>;
  uploadLabels: () => Promise<{ received: number; saved: number }>;
  onChange: () => void;
  openResearch?: (() => void) | null;
}
export type Owner = ReturnType<typeof createOwner>;

export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const r = await fetch(path, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  let data = null;
  try { data = await r.json(); } catch { /* empty */ }
  if (!r.ok) {
    const err = new Error(data?.error ?? `HTTP ${r.status}`);
    (err as StatusError).status = r.status;
    throw err;
  }
  return data;
}

/** `load` is for tests. */
export function createOwner(ctx: OwnerContext, load: () => Promise<Pick<typeof import('./admin.ts'), 'createAdmin'>> = () => import('./admin.ts')) {
  const session: Session = { signedIn: false, available: false, me: null };
  const button = h('button', { class: 'sg sm owner-btn', title: 'Owner sign-in', onclick: () => { void popup.open(); } });
  function renderButton() {
    button.textContent = session.signedIn ? 'Admin' : 'Sign in';
    button.title = session.signedIn ? 'Owner admin' : 'Owner sign-in (only the owner has an account)';
    button.classList.toggle('on', session.signedIn);
    // Visitors have no accounts, so a server without owner sign-in shows no button at all.
    button.hidden = !session.signedIn && session.me != null && !session.available && location.hash !== '#owner';
  }
  async function check() {
    try {
      session.me = await api<Me>('GET', '/api/auth/me');
      session.signedIn = !!session.me.signedIn;
      session.available = session.me.available !== false;
    } catch { session.signedIn = false; }
    renderButton();
  }

  let admin: Admin | null = null, failed = false;
  const popup = onDemand(async () => (admin = (await load()).createAdmin(ctx, { session, renderButton, check })));
  /** Gets the tools for the lists and panels they stand in. */
  const ready = () => { failed = false; return popup.get().catch((err) => { failed = true; console.warn('Owner tools:', err); }); };
  const tryAgain = () => h('p', { class: 'mut' }, 'The owner’s tools could not be loaded. ', h('button', { class: 'lk', type: 'button', onclick: () => { void ready().then(ctx.onChange); } }, 'Try again'));

  async function init() {
    await check();
    if (location.hash === '#owner') void popup.open();
    if (session.signedIn) await ready();
    return session.signedIn;
  }
  renderButton();
  return {
    button, init, open: () => popup.open(),
    /** The owner's tools for one company, and for one posting; null for visitors. */
    companyTools: (...a: Parameters<Admin['companyTools']>) => (!session.signedIn ? null : admin ? admin.companyTools(...a) : failed ? h('section', { class: 'owner' }, tryAgain()) : null),
    postingTools: (...a: Parameters<Admin['postingTools']>) => (!session.signedIn ? null : admin ? admin.postingTools(...a) : failed ? tryAgain() : null),
    addCompany: async (...a: Parameters<Admin['addCompany']>) => (await popup.get()).addCompany(...a),
    get signedIn() { return session.signedIn; },
  };
}
