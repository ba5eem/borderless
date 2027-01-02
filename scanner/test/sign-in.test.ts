// The owner's button and when the tools behind it load (web/sign-in.ts, #530).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { page, seen } from './fake-dom.ts';
import { part } from './make.ts';
import type { Admin } from '../../web/admin.ts';
import type { Me } from '../../web/sign-in.ts';

const d = page();
Object.assign(globalThis, { location: { hash: '' } });
const { createOwner } = await import('../../web/sign-in.ts');
const { h } = await import('../../web/dom.ts');

function owner(me: Me, fails = 0) {
  let loads = 0, drawn = 0;
  globalThis.fetch = (async () => Response.json(me)) as typeof fetch;
  const tools = part<Admin>({ dialog: h('dialog', { id: 'owner-dlg' }), open: () => {}, companyTools: () => h('section', null, 'Rescan now') });
  const o = createOwner({ companyName: (id) => id, selectCompany: () => {}, reloadPulse: async () => {}, uploadLabels: async () => ({ received: 0, saved: 0 }), onChange: () => { drawn++; } },
    async () => { if (loads++ < fails) throw new Error('offline'); return { createAdmin: () => tools }; });
  return { o, loads: () => loads, drawn: () => drawn, company: () => seen(o.companyTools(part({ id: 'acme' }))) };
}

test('a visitor gets no tools, and a server without sign-in shows no button', async () => {
  const off = owner({ signedIn: false, available: false });
  assert.equal(await off.o.init(), false);
  assert.deepEqual([seen(off.o.button).hidden, off.loads(), off.o.companyTools(part({ id: 'acme' }))], [true, 0, null]);
  const on = owner({ signedIn: false, available: true });
  await on.o.init();
  assert.deepEqual([seen(on.o.button).hidden, seen(on.o.button).textContent, on.loads()], [false, 'Sign in', 0]);
  await on.o.open();
  assert.deepEqual([on.loads(), d.body.querySelectorAll('#dialogs #owner-dlg').length], [1, 1]);
});

test('signed in, the tools are there once the start is done', async () => {
  const x = owner({ signedIn: true });
  assert.equal(await x.o.init(), true);
  assert.deepEqual([x.loads(), seen(x.o.button).textContent, x.company().textContent], [1, 'Admin', 'Rescan now']);
});

test('tools that could not be loaded say so where they belong, and can be asked for again', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const x = owner({ signedIn: true }, 1);
  assert.equal(await x.o.init(), true, 'the page starts all the same');
  assert.match(x.company().textContent, /could not be loaded/);
  x.company().get('button').click();
  await new Promise((r) => setTimeout(r));
  assert.deepEqual([x.loads(), x.drawn(), x.company().textContent], [2, 1, 'Rescan now']);
});
