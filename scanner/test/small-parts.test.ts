// Small parts of the page with nothing else to test them: company flags, the US-citizen line, the line of encouragement,
// how Baby mode is switched on, and the notice that what you do is not being kept.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { page, seen, storage } from './fake-dom.ts';
import type { FakeDocument } from './fake-dom.ts';
import { part, until, wrong } from './make.ts';
import type { UsCitizen } from '../../web/types.ts';

let d: FakeDocument = page();
globalThis.localStorage = storage();
const { flagEl, flagEmoji, isoOf } = await import('../../web/flags.ts');
const { usLine } = await import('../../web/uscitizen.ts');
const { LINES, motivationLine } = await import('../../web/motivation.ts');
const { isBabyShortcut, setStartsInBabyMode, startsInBabyMode } = await import('../../web/babymode.ts');
beforeEach(() => { d = page(); });

test('flags: made from the country’s letters, none for a country that is not known', () => {
  assert.deepEqual([flagEmoji('Germany'), flagEmoji('United Kingdom'), flagEmoji("People's Republic of China")], ['🇩🇪', '🇬🇧', '🇨🇳']);
  assert.deepEqual([flagEmoji('Atlantis'), isoOf('Atlantis'), isoOf('germany')], ['', null, null]);
  const el = seen(flagEl({ city: 'Berlin', country: 'Germany' }));
  assert.deepEqual([el.textContent, el.getAttribute('role'), el.getAttribute('aria-label'), el.title], ['🇩🇪', 'img', 'Headquarters: Germany', 'Headquarters: Berlin, Germany']);
  assert.equal(seen(flagEl({ country: 'France' })).title, 'Headquarters: France');
  for (const none of [null, undefined, {}, { country: null }, { city: 'Berlin' }, { country: 'Atlantis' }]) assert.equal(flagEl(none), null);
});

const us = (more: Partial<UsCitizen>) => seen(usLine({ us: { verified: true, accepted: 'Yes', livingAbroad: 'Yes', scope: 'Worldwide', hiring: 'Yes', score: null, on: '2026-12-01', abroad: true, ...more } }));
test('US citizens: what was found, marked until it is settled; unknown is never said as no', () => {
  const yes = us({});
  assert.deepEqual([yes.textContent, yes.className], ['US citizens · accepted · can live abroad', 'usline ok']);
  assert.match(yes.title, /^Checked against the company’s own sources on 2026-12-01\. Remote scope: Worldwide\./);
  const open = us({ verified: false, accepted: 'Unknown', livingAbroad: 'Unknown', abroad: false, on: null });
  assert.deepEqual([open.textContent, open.className], ['US citizens · not known yet · living abroad not known yet · unconfirmed', 'usline unk']);
  assert.match(open.title, /^Not settled yet\. /);
  for (const no of [{ accepted: 'No' }, { livingAbroad: 'No (must live in US)' }]) assert.equal(us({ ...no, abroad: false }).className, 'usline no');
  assert.match(us({ accepted: 'Only veterans' }).textContent, /Only veterans/, 'an answer the page has no words for is shown as it is');
  assert.equal(usLine({ us: null }), null);
});

test('encouragement: another line each time, and none while you are away or have it hidden', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const pressed = seen(motivationLine({ every: 3_600_000 }));
  for (let i = 0; i < 40; i++) { const was = pressed.textContent; pressed.click(); t.mock.timers.tick(250); assert.ok(pressed.textContent !== was && LINES.includes(pressed.textContent)); }
  const el = seen(motivationLine({ every: 1000 }));
  const next = (ms: number) => { const was = el.textContent; t.mock.timers.tick(ms); t.mock.timers.tick(250); return el.textContent !== was; };
  assert.ok(LINES.includes(el.textContent));
  assert.equal(next(1000), true);
  el.hidden = true;
  assert.equal(next(3000), false);
  el.hidden = false; d.visibilityState = 'hidden';
  assert.equal(next(3000), false);
  // With less motion the words change at once, without fading.
  globalThis.matchMedia = wrong(() => ({ matches: true }));
  try { const was = el.textContent; el.click(); assert.ok(el.textContent !== was && !el.classList.contains('fade')); } finally { globalThis.matchMedia = wrong(undefined); }
});

test('Baby mode: Alt+Shift+V and nothing near it, and it starts with the app only when you said so', () => {
  const keys = (more: Partial<KeyboardEvent> = {}) => isBabyShortcut({ code: 'KeyV', altKey: true, shiftKey: true, metaKey: false, ctrlKey: false, ...more });
  assert.equal(keys(), true);
  for (const x of [{ code: 'KeyB' }, { altKey: false }, { shiftKey: false }, { metaKey: true }, { ctrlKey: true }]) assert.equal(keys(x), false, JSON.stringify(x));
  assert.equal(startsInBabyMode(), false);
  setStartsInBabyMode(true);
  assert.equal(startsInBabyMode(), true);
  setStartsInBabyMode(false);
  assert.deepEqual([startsInBabyMode(), localStorage.length], [false, 0]);
  const was = globalThis.localStorage;
  globalThis.localStorage = part<Storage>({ getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
  try { setStartsInBabyMode(true); assert.equal(startsInBabyMode(), false); } finally { globalThis.localStorage = was; }
});

test('the notice that nothing is kept: for as long as it is so, and your data comes back when it can be read', async () => {
  // Without IndexedDB a keeper has no store; with a broken one it can neither read nor write.
  const { data, db } = await import('./fake-idb.ts'), { createKeeper } = await import('../../web/keeper.ts'), { keepNotice } = await import('../../web/keep-notice.ts');
  let back = 0;
  keepNotice(() => back++);
  const notice = () => d.body.querySelector('.toast.kept'), real = db.transaction;
  const keeper = createKeeper('hiringcafeSeen', { take: () => {}, value: () => ['x'], sync: { depth: 0, adopt: () => {} }, waits: [3_600_000] });
  db.transaction = () => { throw new Error('disk trouble'); };
  await keeper.load();
  assert.match(notice()!.textContent, /could not read what this browser keeps.*Nothing is written over them/);
  assert.equal(notice()!.getAttribute('role'), 'alert');
  db.transaction = real;
  notice()!.button('Try again').click();
  await until(() => !notice(), 'the notice goes');
  assert.equal(back, 1);
  db.transaction = (names, mode) => { if (mode === 'readwrite') throw new Error('disk full'); return real(names, mode); };
  await keeper.save();
  assert.match(notice()!.textContent, /latest changes are not saved yet/);
  notice()!.button('Hide').click();
  assert.equal(notice(), null);
  db.transaction = real;
  await keeper.save();
  assert.deepEqual([data.get('kv')!.get('hiringcafeSeen'), back], [['x'], 1]);
});
