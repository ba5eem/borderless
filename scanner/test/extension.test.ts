// The browser extension's own parts (extension/src/, docs/QUICK-APPLY.md) without a browser: the matching
// behind filling a form, and the background part, the bridge and the filler on a stand-in for `chrome` and
// for the page (#548). What a form on a page does is in the journeys (browser/journeys/quick-apply.ts).
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { AGAIN_MS, CHANNEL, KEEP_MS, type FillReport, type Packet, type PacketField } from '../../web/apply/packet.ts';
import { DID_NOT_TAKE, NO_CHOICE, answers, choiceOf, fillOrder, isPhone, reportOf, stillThere, tidy, type Took } from '../../extension/src/match.ts';
import { idle, until } from './make.ts';

const field = (name: string, label: string, over: Partial<PacketField> = {}): PacketField => ({ name, label, type: 'text', ...over });
const packet = (over: Partial<Packet> = {}): Packet => ({ v: 1, key: 'k1', title: 'Backend Engineer', system: 'greenhouse', board: 'acme', job: '4001', url: 'https://job-boards.greenhouse.io/acme/jobs/4001',
  fields: [field('first_name', 'First Name', { value: 'Ana' })], left: ['Gender'], ...over });
const report = (key = 'k1'): FillReport => ({ key, at: '2027-01-02T00:00:00.000Z', filled: ['First Name'], failed: [], left: ['Gender'] });

// ---------- matching ----------
test('a choice is the one that says exactly what you approved, by its words or the value behind them', () => {
  const list = [{ text: 'Yes, I do', value: '1' }, { text: 'Yes', value: '2' }, { text: '', value: '' }];
  assert.equal(choiceOf(list, 'Yes'), list[1], 'not the first that begins with it');
  assert.equal(choiceOf(list, '1'), list[0]);
  assert.equal(choiceOf(list, 'yes'), undefined, 'nothing that only looks alike');
  assert.equal(choiceOf(list, undefined), undefined, 'no answer is not the empty choice');
  assert.equal(tidy('\n  Yes,\n   I do '), 'Yes, I do');
  assert.equal(tidy(null), '');
  assert.deepEqual([answers(undefined), answers('a'), answers(['a', 'b'])], [[], ['a'], ['a', 'b']]);
});

test('files go in before everything else, and the rest keeps its order', () => {
  const cv = field('resume', 'Résumé', { type: 'file', file: { name: 'cv.pdf', type: 'application/pdf', data: '' } }), a = field('a', 'A'), b = field('b', 'B');
  assert.deepEqual(fillOrder([a, cv, b]), [cv, a, b]);
});

test('a box is read back as what it is: a phone number by its digits, anything else by its words', () => {
  assert.equal(isPhone({ name: 'phone', label: '' }), true);
  assert.equal(isPhone({ name: 'question_1', label: 'Mobile number' }), true);
  assert.equal(isPhone({ name: 'question_1', label: 'Saxophone lessons' }), false);
  assert.equal(stillThere('+1 (415) 555-2671', field('phone', 'Phone', { value: '+14155552671' })), null);
  assert.equal(stillThere('+1 (415) 555-2671', field('ref', 'Reference', { value: '+14155552671' })), DID_NOT_TAKE);
  assert.equal(stillThere('', field('a', 'A', { value: 'Ana' })), DID_NOT_TAKE);
  assert.equal(stillThere('Mon', field('a', 'A', { value: ['Mon', 'Tue'] })), null, 'several choices are read back where they are ticked');
});

test('the report counts a box as filled only when it took', () => {
  const [a, b, c] = [field('a', 'A'), field('b', 'B'), field('c', 'C')], p = packet({ fields: [a, b, c] });
  const r = reportOf(p, new Map<PacketField, Took>([[b, NO_CHOICE], [a, null]]), 'now');
  assert.deepEqual(r, { key: 'k1', at: 'now', left: ['Gender'], filled: ['A'], failed: [{ label: 'B', why: NO_CHOICE }, { label: 'C', why: DID_NOT_TAKE }] });
});

// ---------- a stand-in for chrome ----------
type Listener = (message: unknown, sender: ChromeSender, respond: (answer: unknown) => void) => boolean | void;
const SITE = 'https://borderless.cyclebyte.dev', PAGE: ChromeSender = { tab: { id: 1, index: 3 }, frameId: 0, url: `${SITE}/#applications` };
const FORM = 'https://job-boards.greenhouse.io/acme/jobs/4001';
let heard: Listener[] = [], closed: ((id: number) => void)[] = [];
const kept = new Map<string, unknown>();
const now = { opened: [] as { url: string; openerTabId?: number; index?: number }[], removed: [] as number[], told: [] as [number, unknown][], asked: [] as unknown[], full: false, answer: async (_: unknown): Promise<unknown> => null };
const stub: typeof chrome = {
  runtime: {
    getManifest: () => ({ version: '1.2.3', content_scripts: [{ matches: [`${SITE}/*`, 'http://localhost/*', 'https://my.example:8443/*'], js: ['bridge.js'] }, { matches: ['https://job-boards.greenhouse.io/*'], js: ['filler.js'] }] }),
    sendMessage: (m) => { now.asked.push(m); return now.answer(m); },
    onMessage: { addListener: (fn) => { heard.push(fn); } },
  },
  tabs: {
    query: async () => [],
    create: async (o) => { now.opened.push(o); return { id: 40 + now.opened.length, index: o.index ?? 0 }; },
    remove: async (id) => { now.removed.push(id); },
    sendMessage: async (id, m) => { now.told.push([id, m]); },
    onRemoved: { addListener: (fn) => { closed.push(fn); } },
  },
  storage: { session: {
    get: async (k) => (kept.has(k) ? { [k]: kept.get(k) } : {}),
    set: async (items) => { if (now.full) throw new Error('Session storage quota bytes exceeded.'); for (const [k, v] of Object.entries(items)) kept.set(k, structuredClone(v)); },
    remove: async (k) => { kept.delete(k); },
  } },
};
Object.assign(globalThis, { chrome: stub });
beforeEach(() => { kept.clear(); Object.assign(now, { opened: [], removed: [], told: [], asked: [], full: false, answer: async () => null }); });

/** Loads one part as the browser would, and gives back what it listens with. */
async function load(part: () => Promise<unknown>) {
  heard = []; closed = [];
  await part();
  const mine = heard, gone = closed;
  return { ask: (m: unknown, from: ChromeSender = {}) => new Promise<unknown>((ok) => { for (const fn of mine) fn(m, from, ok); }), tell: (m: unknown) => { for (const fn of mine) fn(m, {}, () => {}); }, close: (id: number) => { for (const fn of gone) fn(id); } };
}
const quiet = async (work: () => Promise<void>) => { const warn = console.warn; console.warn = () => {}; try { await work(); } finally { console.warn = warn; } };

// ---------- background ----------
const background = await load(() => import('../../extension/src/background.ts'));
const inForm = (id = 41, url = FORM, frameId = 0): ChromeSender => ({ tab: { id, index: 4 }, url, frameId });

test('background: an approved application opens its form beside the page and waits for that tab only', async () => {
  assert.deepEqual(await background.ask({ type: 'fill', packet: packet() }, PAGE), { ok: true });
  assert.deepEqual(now.opened, [{ url: FORM, openerTabId: 1, index: 4 }]);
  assert.deepEqual(await background.ask({ type: 'take' }, inForm(99)), { none: true }, 'another tab');
  assert.deepEqual(await background.ask({ type: 'take' }, inForm(41, 'https://job-boards.greenhouse.io/acme/jobs/4002')), { none: true }, 'another role in the same tab');
  assert.deepEqual(await background.ask({ type: 'take' }, inForm()), { packet: packet() });
  // The result goes back to the page that asked, and only for the application that is held.
  assert.deepEqual(await background.ask({ type: 'done', report: report('other') }, inForm()), { ok: false });
  assert.deepEqual(await background.ask({ type: 'done', report: report() }, inForm(99)), { ok: false });
  assert.deepEqual(now.told, []);
  assert.deepEqual(await background.ask({ type: 'done', report: report() }, inForm()), { ok: true });
  assert.deepEqual(now.told, [[1, { type: 'filled', report: report() }]]);
  background.close(99);
  await idle();
  assert.equal(kept.size, 1);
  background.close(41);
  await until(() => !kept.size, 'the tab is closed, so nothing is held any more');
  assert.equal(kept.size, 0, 'the tab is closed, so nothing is held any more');
});

test('background: only a Borderless page can hand one over, and only what can be read', async () => {
  for (const from of [{}, { ...PAGE, url: 'https://evil.example/' }, { ...PAGE, url: 'http://borderless.cyclebyte.dev/' }, { ...PAGE, url: undefined }, { url: PAGE.url },
    { ...PAGE, url: `${SITE}:8443/` }, { ...PAGE, url: 'https://my.example/' }, { ...PAGE, url: 'https://localhost:8787/' }, { ...PAGE, frameId: 3 }, { ...PAGE, frameId: undefined }]) {
    assert.deepEqual(await background.ask({ type: 'fill', packet: packet() }, from), { ok: false, why: 'Only Borderless can hand over an application.' });
  }
  assert.deepEqual(await background.ask({ type: 'fill', packet: { ...packet(), system: 'workday' } }, PAGE), { ok: false, why: 'The application could not be read by the extension.' });
  assert.equal(await background.ask('hello', PAGE), null);
  assert.deepEqual([now.opened, kept.size], [[], 0]);
  // One built for a port has that port; one built for this computer has any.
  for (const url of ['https://my.example:8443/', 'http://localhost:8787/']) assert.deepEqual(await background.ask({ type: 'fill', packet: packet() }, { ...PAGE, url }), { ok: true }, url);
});

/** What the browser keeps of the person: whether the application itself is there. */
const holding = () => 'packet' in (kept.get('held') as object ?? {});
test('background: a filled form’s application is let go at once, and a report is still passed on (#580)', async () => {
  await background.ask({ type: 'fill', packet: packet() }, PAGE);
  // The posting before its form, or a page on its way to another, asks first: it is still there for the next.
  for (let i = 0; i < 2; i++) assert.deepEqual(await background.ask({ type: 'take' }, inForm()), { packet: packet() });
  // Only the form reports, not another page in its tab.
  assert.deepEqual(await background.ask({ type: 'done', report: report() }, inForm(41, 'https://job-boards.greenhouse.io/acme/jobs/4002')), { ok: false });
  assert.deepEqual([now.told, holding()], [[], true]);
  assert.deepEqual(await background.ask({ type: 'done', report: report() }, inForm()), { ok: true });
  assert.equal(holding(), false);
  assert.doesNotMatch(JSON.stringify([...kept]), /Ana|first_name|Gender/);
  assert.deepEqual(await background.ask({ type: 'take' }, inForm()), { none: true });
  assert.deepEqual(await background.ask({ type: 'done', report: report() }, inForm()), { ok: true }, '“Fill again” is told as well');
  assert.equal(now.told.length, 2);
});

test('background: a filled form that loads again is filled again; one that was sent leaves nothing behind (#580)', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  const back = (from: ChromeSender, p: unknown = packet()) => background.ask({ type: 'back', packet: p }, from);
  await background.ask({ type: 'fill', packet: packet() }, PAGE);
  await back(inForm());
  t.mock.timers.tick(AGAIN_MS + 1); await idle();
  assert.equal(holding(), true, 'not filled yet: a page on the way does not shorten its time');
  await background.ask({ type: 'done', report: report() }, inForm());
  for (const [from, p] of [[inForm(99), packet()], [inForm(41, 'https://job-boards.greenhouse.io/acme/jobs/4001/confirmation'), packet()], [inForm(), packet({ key: 'k2' })], [inForm(), packet({ job: '4002' })], [inForm(), 'x']] as const) assert.deepEqual(await back(from, p), { ok: false });
  assert.equal(holding(), false);
  assert.deepEqual(await back(inForm()), { ok: true });
  assert.deepEqual(await background.ask({ type: 'take' }, inForm()), { packet: packet() });
  await background.ask({ type: 'done', report: report() }, inForm());
  assert.equal(holding(), false);
  // Sent: no form comes back. Gone by itself, without anyone asking.
  await back(inForm());
  t.mock.timers.tick(AGAIN_MS + 50); await idle();
  assert.equal(holding(), false);
  assert.deepEqual(await background.ask({ type: 'take' }, inForm()), { none: true });
});

test('background: a form shown in a frame of its tab is filled; any other frame there gets nothing (#580)', async () => {
  await background.ask({ type: 'fill', packet: packet() }, PAGE);
  for (const url of ['https://job-boards.greenhouse.io/embed/job_app?for=other&token=4001', 'https://ads.example/', 'about:blank']) assert.deepEqual(await background.ask({ type: 'take' }, inForm(41, url, 7)), { none: true }, url);
  const frame = inForm(41, 'https://boards.greenhouse.io/embed/job_app?for=acme&token=4001', 7);
  assert.deepEqual(await background.ask({ type: 'take' }, frame), { packet: packet() });
  assert.deepEqual(await background.ask({ type: 'done', report: report() }, frame), { ok: true });
  assert.equal(holding(), false);
});

test('background: an application is dropped after its time', async (t) => {
  await background.ask({ type: 'fill', packet: packet() }, PAGE);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + KEEP_MS + 1 });
  assert.deepEqual(await background.ask({ type: 'take' }, inForm()), { none: true });
  assert.equal(kept.size, 0);
});

test('background: when the browser will not hold it, the tab is closed again and the page hears why (#561)', () => quiet(async () => {
  now.full = true;
  const a = await background.ask({ type: 'fill', packet: packet() }, PAGE) as { ok: boolean; why: string };
  assert.equal(a.ok, false);
  assert.match(a.why, /files may be too large/);
  assert.deepEqual(now.removed, [41]);
}));

// ---------- bridge ----------
const said: Record<string, unknown>[] = [];
const page = Object.assign(new EventTarget(), { postMessage: (m: Record<string, unknown>, to: string) => { assert.equal(to, SITE, 'only to the page itself'); said.push(m); } });
Object.assign(globalThis, { window: page, location: { origin: SITE, href: FORM } });
const bridge = await load(() => import('../../extension/src/bridge.ts'));
/** A window message as the page gets it, from itself unless said otherwise. */
const post = async (data: unknown, { origin = SITE, source = page as unknown } = {}) => { page.dispatchEvent(Object.assign(new Event('message'), { data, origin, source })); await new Promise((ok) => setTimeout(ok, 0)); };
const mine = (m: object) => ({ channel: CHANNEL, from: 'page', ...m });
const back = (m: object) => ({ channel: CHANNEL, from: 'extension', ...m });

test('bridge: says it is there, and carries an application over and the answer back', async () => {
  assert.deepEqual(said.splice(0), [back({ type: 'here', version: '1.2.3' })], 'when the page loads');
  await post(mine({ type: 'hello' }));
  assert.deepEqual(said.splice(0), [back({ type: 'here', version: '1.2.3' })]);
  now.answer = async () => ({ ok: true });
  await post(mine({ type: 'fill', packet: packet() }));
  assert.deepEqual(now.asked, [{ type: 'fill', packet: packet() }]);
  assert.deepEqual(said.splice(0), [back({ type: 'opened', key: 'k1' })]);
  now.answer = async () => ({ ok: false, why: 'Too large.' });
  await post(mine({ type: 'fill', packet: packet() }));
  now.answer = async () => null;
  await post(mine({ type: 'fill', packet: packet() }));
  now.answer = async () => { throw new Error('Extension context invalidated.'); };
  await post(mine({ type: 'fill', packet: packet() }));
  assert.deepEqual(said.splice(0), ['Too large.', 'The extension did not answer.', 'The extension was updated or switched off. Reload this page and try again.'].map((why) => back({ type: 'refused', key: 'k1', why })));
  bridge.tell({ type: 'filled', report: report() });
  assert.deepEqual(said.splice(0), [back({ type: 'filled', report: report() })]);
  assert.deepEqual(await bridge.ask({ type: 'where' }), { at: 'borderless' });
});

test('bridge: hears only its own page, and only messages meant for it', async () => {
  const fill = mine({ type: 'fill', packet: packet() });
  await post(fill, { origin: 'https://evil.example' });
  await post(fill, { source: {} }); // a frame inside the page
  for (const m of [null, 'fill', { ...fill, channel: 'other' }, { ...fill, from: 'extension' }, mine({ type: 'fill' }), mine({ type: 'erase' })]) await post(m);
  assert.deepEqual([now.asked, said], [[], []]);
});

// ---------- filler ----------
test('filler: “Fill again” pressed while it is filling does nothing, and works again after (#561)', async () => {
  // As little of a page as the panel needs. The form has no fields here: filling one takes its waiting time and no more.
  const boxes: EventTarget[] = [];
  const element = (tag: string): object => { const e = Object.assign(new EventTarget(), { tag, text: '', append(...k: unknown[]) { if (typeof k[0] === 'string') e.text = k[0]; }, remove() {}, setAttribute() {}, attachShadow: () => element('shadow') }); boxes.push(e); return e; };
  Object.assign(globalThis, { document: { createElement: element, getElementById: () => ({}), documentElement: element('html') }, CSSStyleSheet: class { replaceSync() {} } });
  const p = packet({ fields: [] }), reports = () => now.asked.filter((m) => (m as { type: string }).type === 'done').length;
  const told = async (n: number) => { await until(() => reports() >= n, `report ${n}`); assert.equal(reports(), n); };
  now.answer = async (m) => ((m as { type: string }).type === 'take' ? { packet: p } : { ok: true });
  const filler = await load(() => import('../../extension/src/filler.ts'));
  await told(1);
  assert.deepEqual(await filler.ask({ type: 'where' }), { at: 'form', system: 'greenhouse', title: 'Backend Engineer' });
  const again = boxes.findLast((b) => (b as EventTarget & { text: string }).text === 'Fill again')!;
  // The panel's button twice and the popup's once: one fill.
  again.dispatchEvent(new Event('click')); again.dispatchEvent(new Event('click')); filler.tell({ type: 'again' });
  await told(2);
  await new Promise((ok) => setTimeout(ok, 900)); // longer than one fill takes: there is nothing to wait for when nothing should come
  assert.equal(reports(), 2, 'pressed three times, filled once');
  filler.tell({ type: 'again' });
  await told(3);
  // The page goes: what it holds goes back, for the form that may load again (#580).
  for (const going of ['beforeunload', 'pagehide']) { now.asked = []; page.dispatchEvent(new Event(going)); assert.deepEqual(now.asked, [{ type: 'back', packet: p }], going); }
});
