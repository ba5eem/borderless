// What lies over the page or beside it for a moment, without a browser: what the issue picker writes down about a part of
// the page, the words of a suggestion and its bar, and the break. How they look and where they lie is in the journeys.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { data, settled } from './fake-idb.ts';
import { page, seen } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';
import { idle, job, part } from './make.ts';
import type { Habits } from '../../web/breaks.ts';
import type { Signal } from '../../web/insights.ts';
import type { Tracker } from '../../web/tracker.ts';

let d = page();
const { h } = await import('../../web/dom.ts');
const { describe, environment, redact, selectorOf } = await import('../../web/picker.ts');
const { AREAS, OPEN_POPUPS, YOURS } = await import('../../web/private.ts');
const { RULE, createNudge, traceEl, wordsOf } = await import('../../web/nudge.ts');
const { PATTERNS, cleanInsights } = await import('../../web/insights.ts');
const { createInsights } = await import('../../web/insights-store.ts');
const { createBreaksUI } = await import('../../web/breaks-ui.ts');
const { ACTIVITIES, MAX_OWN, cleanHabits, createHabits } = await import('../../web/breaks.ts');
beforeEach(async () => { d = page(); await settled(); data.get('kv')?.delete('insights'); data.get('kv')?.delete('habits'); });

// ---------- picking parts for an issue, which is public ----------
const put = <T extends Element>(el: T) => { d.body.append(seen(el)); seen(el).getBoundingClientRect = () => ({ x: 1, y: 2, width: 30, height: 40 }); return el; };
declare module './fake-dom.ts' { interface FakeElement { getBoundingClientRect(): { x: number; y: number; width: number; height: number } } }

test('a picked part: nothing in its words tells who you are, and they stay short', () => {
  assert.equal(redact('  Write to\n jordan.lee+jobs@mail.example.org  now '), 'Write to [email] now');
  assert.equal(redact('key sk-ant-api03-AbC_9 and ghp_0123abc, github_pat_11AA'), 'key [key] and [key] [key]');
  assert.equal(redact('Call +1 415 555 2671 or 4155552671'), 'Call +[number] or [number]');
  assert.equal(redact('35 open roles since 2026'), '35 open roles since 2026', 'the numbers of the page stay');
  assert.deepEqual([redact('x'.repeat(200)).length, redact('abcdef', 3), redact(null), redact(undefined)], [80, 'abc', '', '']);
});

test('a picked part: where it is, by names that stay, and not by how it looks at that moment', () => {
  const b = h('button', { class: 'jb sel on wide extra' }), row = h('li', { class: 'open', 'data-sec': 'roles' }, b), box = h('div', { id: 'main', class: 'x' }, h('ul', null, row));
  h('section', { id: 'far' }, box);
  assert.equal(selectorOf(b), 'div#main > ul > li[data-sec="roles"] > button.jb.extra');
  assert.equal(selectorOf(h('a', { id: '1:2' })), 'a', 'an id no selector can hold is left out');
  assert.equal(selectorOf(null), '');
  let deep: HTMLElement = h('i');
  const leaf = deep;
  for (let i = 0; i < 9; i++) deep = h('div', null, deep);
  assert.equal(selectorOf(leaf).split(' > ').length, 5);
});

test('a picked field gives its name and never what is in it', () => {
  const field = put(h('input', { class: 'inp', placeholder: 'you@example.org', name: 'mail', value: 'jordan@mail.example' }));
  const section = h('section', { 'aria-label': 'Your details' });
  d.body.append(seen(section)); section.append(field);
  const p = describe(field);
  assert.deepEqual([p.kind, p.type, p.label, p.section, p.selector, p.rect, p.shadow], ['element', 'input', '[email]', 'Your details', 'html > body > section > input.inp', { x: 1, y: 2, w: 30, h: 40 }, false]);
  assert.doesNotMatch(JSON.stringify(p), /jordan/);
  const text = put(h('textarea'));
  text.name = 'note'; text.textContent = 'my private note'; text.value = 'my private note';
  assert.equal(describe(text).label, 'note');
});

test('a picked part: its own label before its words, and what kind of thing it is', () => {
  const of = (el: Element, more = {}) => { const { type, label, shadow } = describe(put(el), more); return [type, label, shadow]; };
  assert.deepEqual(of(h('button', { 'aria-label': 'Watch Globex', title: 'no' }, '★')), ['button', 'Watch Globex', false]);
  assert.deepEqual(of(h('a', { title: 'The site' }, 'x')), ['link', 'The site', false]);
  assert.deepEqual(of(h('div', { role: 'tab' }, 'Insights')), ['tab', 'Insights', false]);
  assert.deepEqual(of(h('div', null, h('b', null, 'two'), ' words')), ['container', 'two words', false]);
  assert.deepEqual(of(h('p', null, 'words'), { shadow: true }), ['text', 'words', true]);
  // The section by its heading, when it has no name of its own.
  const b = put(h('b', null, 'x')); d.body.append(seen(h('section', null, h('h2', null, 'Open roles'), b)));
  assert.equal(describe(b).section, 'Open roles');
});

test('a picked part says what belongs to the page, and [private] for what is yours (#578)', () => {
  const label = (el: Element) => describe(put(el)).label, there = <T extends Element>(el: T) => { seen(el).getBoundingClientRect = () => ({ x: 1, y: 2, width: 30, height: 40 }); return el; };
  // A file's name is yours also on a button; the buttons around it are not.
  const row = h('li', { class: 'doc' }, h('div', { class: 'doch' }, h('strong', null, 'Jordan Sample CV.pdf')), h('button', { 'aria-label': 'Remove Jordan Sample CV.pdf' }, 'Remove'));
  put(h('dialog', { class: 'settings docs-dlg', 'aria-label': 'Résumés and cover letters' }, h('h2', { class: 'h' }, 'Your files'), row));
  assert.equal(describe(there(row)).label, '[private] Remove');
  assert.equal(describe(there(row.querySelector('button')!)).label, 'Remove', 'its label names the file, its words do not');
  assert.equal(describe(row).section, 'Résumés and cover letters');
  assert.equal(label(h('div', { class: 'ct-m me' }, h('span', null, 'You: '), 'I was ill last year')), '[private]');
  assert.equal(label(h('div', { class: 'apps' }, h('h3', null, 'Waiting for an answer'), h('p', null, 'Globex, since May'), h('button', null, 'Follow up'))), 'Waiting for an answer [private] Follow up');
  assert.equal(label(h('article', { class: 'paper' }, h('h2', null, 'Jordan Sample'))), '[private]');
  assert.equal(label(h('p', { 'data-private': '' }, 'x')), '[private]');
  // The private note of a company, shown in the line of its folded part (the note itself, in a span of the summary).
  const fold = (sec: string) => h('section', { 'data-sec': sec }, h('details', null, h('summary', null, h('h2', { class: 'h' }, 'Your private note'), h('span', { class: 'fold-key' }, 'My cousin works there'))));
  assert.equal(label(fold('note')), 'Your private note [private]'); assert.match(label(fold('news'))!, /cousin/, 'in a part that is not about you it is the page’s own');
  assert.equal(label(h('section', { class: 'apps' }, h('button', { class: 'co' }, 'Globex'), h('button', null, 'Edit'))), '[private] Edit');
  // A question before something is done names the thing; so does any popup that is not known to be about the page alone.
  const ask = h('dialog', { class: 'ask-dlg' }, h('h2', null, 'Remove Jordan CV.pdf from this browser?'), h('p', null, 'Two applications used it.'), h('button', null, 'Remove'), h('button', null, 'Cancel'));
  assert.equal(label(ask), '[private] RemoveCancel'); assert.equal(describe(there(ask.querySelector('button')!)).section, '[private]');
  assert.equal(label(h('dialog', { class: 'made-later' }, h('h2', null, 'A heading'), h('p', null, 'Something of yours'))), 'A heading [private]');
  assert.equal(label(h('dialog', { class: 'settings themes' }, h('p', null, 'Ten themes'))), 'Ten themes');
  assert.equal(label(h('dialog', { class: 'settings owner-dlg' }, h('p', { class: 'olive' }, 'Acme was added'), h('button', null, 'Add'))), '[private] Add');
  // What you searched for, on the button that takes it away: its label says it too.
  assert.equal(label(h('button', { class: 'fchip', 'aria-label': 'Remove filter Search: llama farms' }, h('span', { 'data-private': '' }, 'Search: llama farms'), ' ×')), '[private] ×');
  // What is typed in a field inside a picked part is not its words either.
  const note = h('textarea', null, 'my private note');
  assert.equal(label(h('div', null, h('label', null, 'Note'), note)), 'Note');
  // Every key the app knows, and a phone number as people write it; days and years stay.
  for (const key of ['sk-proj-abcdefgh12345', 'sk-or-v1-0123456789abcdef', `AIza${'x1'.repeat(15)}`, 'github_pat_11AA_x']) assert.equal(redact(`key ${key} end`), 'key [key] end', key);
  assert.equal(redact('see ?api_key=abc123 and Bearer abc.def1'), 'see ?api_key=[redacted] and Bearer [redacted]');
  assert.equal(redact('Call (415) 555-2671'), 'Call ([number]');
  assert.equal(redact('2026-12-31, 2019 - 2024'), '2026-12-31, 2019 - 2024');
});

test('the places named as yours are still in the app (#578)', () => {
  const web = new URL('../../web/', import.meta.url), src = fs.readdirSync(web, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts') && !f.startsWith('vendor') && f !== 'private.ts').map((f) => fs.readFileSync(new URL(f, web), 'utf8')).join('\n');
  const gone = [...AREAS, ...YOURS, ...OPEN_POPUPS].flatMap((s) => [...s.matchAll(/\.([\w-]+)|data-sec="([\w-]+)"/g)].map((m) => m[1] ?? m[2])).filter((c) => !new RegExp(`(?:class: [^\\n]{0,40}|const sayClass = .{0,30}|'data-sec': '|btn\\([^\\n]*|bubble\\([^\\n]*)['"\` ]?(?<![\\w-])${c}(?![\\w-])`).test(src));
  assert.deepEqual(gone, []);
});

test('an issue says which browser and window, and no more', () => {
  const was = Object.getOwnPropertyDescriptor(globalThis, 'navigator')!;
  Object.assign(globalThis, { location: { pathname: '/', hash: '#acme', search: '?token=secret' }, innerWidth: 1400, innerHeight: 900, devicePixelRatio: 2 });
  const on = (userAgent: string) => { Object.defineProperty(globalThis, 'navigator', { value: { userAgent }, configurable: true }); return environment().browser; };
  try {
    assert.equal(on('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/153.0.0.0 Safari/537.36 Edg/153.0.1'), 'Edge 153 · Windows');
    assert.equal(on('Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/153.0.0.0 Mobile Safari/537.36'), 'Chrome 153 · Android');
    assert.equal(on('Mozilla/5.0 (iPhone; CPU iPhone OS 20_0 like Mac OS X) AppleWebKit/605 Version/20.1 Mobile/1 Safari/604.1'), 'Safari 20 · iOS');
    assert.equal(on('Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:150.0) Gecko/20100101 Firefox/150.0'), 'Firefox 150 · macOS');
    assert.equal(on('something'), 'Other browser · other');
    assert.deepEqual([environment().url, environment().viewport], ['/#acme', { w: 1400, h: 900, dpr: 2 }], 'what the address asks for stays out');
  } finally { Object.defineProperty(globalThis, 'navigator', was); }
});

// ---------- a suggestion ----------
const signal = (more: Partial<Signal>): Signal => ({ kind: 'browse', key: '', r: null, n: 1, trace: [true], ...more });

test('a suggestion says what was counted, for one and for several, and names the role', () => {
  const head = (x: Partial<Signal>) => wordsOf(signal(x)).head, r = job({ title: 'Writer', companyName: 'Globex' });
  assert.deepEqual([head({ n: 1 }), head({ n: 9 })], ['You’ve read 1 role today.', 'You’ve read 9 roles today.']);
  assert.equal(head({ kind: 'revisit', n: 3, r }), 'You’ve come back to Writer at Globex on 3 days.');
  assert.equal(head({ kind: 'edits', n: 4, r }), 'You’ve worked on your résumé for Writer 4 times.');
  assert.deepEqual([head({ kind: 'stalled', n: 1, r }), head({ kind: 'stalled', n: 5, r: job({ title: undefined, companyName: null }) })], ['You last worked on Writer at Globex 1 day ago.', 'You last worked on this role 5 days ago.']);
  for (const kind of PATTERNS) {
    const w = wordsOf(signal({ kind, n: 3, r, trace: [true, false, true] }));
    assert.ok(w.ask && w.why && w.trace && RULE[kind].every(Boolean), kind);
    assert.doesNotMatch(Object.values(w).join(' '), /because|you should|afraid|procrastinat/i, 'no reason is made up');
  }
  assert.match(wordsOf(signal({ kind: 'stalled', n: 20, r, trace: Array(21).fill(false) })).trace, /the last 21 days/);
});

test('the ticks are the real days; a day of reading leaves one open for the application to come', () => {
  const ticks = (x: Pick<Signal, 'kind' | 'trace'>) => seen(traceEl(x, 'The days')).children.map((i) => i.className);
  assert.deepEqual(ticks({ kind: 'revisit', trace: [true, false, true] }), ['on', '', 'on']);
  assert.deepEqual(ticks({ kind: 'browse', trace: [true, true] }), ['on', 'on', 'next']);
  const el = seen(traceEl({ kind: 'edits', trace: [true] }, 'The days'));
  assert.deepEqual([el.getAttribute('role'), el.getAttribute('aria-label')], ['img', 'The days']);
});

test('the bar takes a suggestion when nothing is in its way, counts it once, and “Not now” and “Turn off” end it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const at = new Date().toISOString(), keys = Array.from({ length: 9 }, (_, i) => `r${i}`), done: string[] = [];
  const insights = createInsights(), tracker = part<Tracker>({ data: { jobs: Object.fromEntries(keys.map((key) => [key, job({ key })])), opens: keys.map((key) => ({ key, at, kind: 'read' })) }, onChange: () => () => true });
  await insights.load();
  let asking = false, covered = true;
  const nudge = createNudge({ insights, tracker, drafts: async () => ({}), asking: () => asking, covered: () => covered, choose: () => done.push('choose'), stand: () => {}, work: () => {}, saved: () => {}, settings: () => done.push('settings'), changed: () => {} });
  const look = async () => { t.mock.timers.tick(700); await idle(); };
  nudge.init();
  assert.equal(nudge.el(), null, 'it has not looked yet');
  await look();
  assert.equal(nudge.el(), null, 'nothing new under a popup');
  covered = false; asking = true;
  assert.equal(nudge.el(), null, 'one question at a time');
  asking = false;
  const el = seen(nudge.el());
  assert.match(el.textContent, /You’ve read 9 roles today\..*New here:/);
  covered = true;
  assert.equal(seen(nudge.el()), el, 'one that is there stays when a popup opens');
  await idle();
  assert.equal(insights.data.shown.length, 1, 'shown once, however often the bar asks');
  // Why it is there is one press away.
  const why = el.button('Why this?');
  assert.equal(el.get('#ng-why').hidden, true);
  why.click();
  assert.deepEqual([el.get('#ng-why').hidden, why.getAttribute('aria-expanded')], [false, 'true']);
  el.button('Not now').click();
  await idle();
  assert.deepEqual([nudge.el(), insights.data.shown[0].end], [null, 'later']);

  // Another day: it is not new any more, and its first button goes there.
  await insights.forget();
  covered = false;
  await look();
  seen(nudge.el()).button('Help me choose').click();
  await idle();
  assert.deepEqual([done, nudge.el(), insights.data.shown[0].end], [['choose'], null, 'acted']);
  await insights.forget(); await look();
  seen(nudge.el()).button('Turn off').click();
  await idle(); await look();
  assert.deepEqual([insights.data.on, nudge.el()], [false, null]);
  assert.equal(cleanInsights(data.get('kv')!.get('insights')).on, false, 'and it is saved');
});

// ---------- the break ----------
const START = new Date('2026-12-17T10:00:00').getTime(), TODAY = '2026-12-17';
const [breathe, other] = [ACTIVITIES.find((a) => a.breathe)!, ACTIVITIES.find((a) => !a.breathe)!];

test('a break: each minute its own thing, counted when it was whole, and no way out before its time', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: START });
  const did: string[] = [], on: string[] = [];
  const habits = part<Habits>({ data: cleanHabits(null), did: async (id, day) => { did.push(`${id} ${day}`); }, shown: async (id) => { on.push(id); } });
  const ui = createBreaksUI({ habits, at: () => ({ day: TODAY, s: 0 }), searched: () => [TODAY] });
  let over = false;
  const wait = ui.open({ why: 'You asked for one every hour.', plan: [breathe, other], minutes: 2, until: START + 120_000 }).then(() => { over = true; });
  const box = d.body.get('dialog.brk'), says = () => [box.get('.brk-step').textContent, box.get('h2').textContent, box.get('.brk-time').textContent];
  assert.deepEqual(says(), ['Minute 1 of 2', breathe.title, '2:00']);
  assert.match(box.textContent, new RegExp(`You asked for one every hour\\..*Next: ${other.title}`));
  assert.ok(box.classList.contains('breathe'));
  await ui.open({ why: 'Another', plan: [], minutes: 9, until: START + 540_000 });
  assert.equal(says()[2], '2:00', 'a second one changes nothing');
  assert.equal(box.fire('cancel').defaultPrevented, true);
  assert.equal(box.fire('keydown', { key: 'Escape' }).defaultPrevented, true);
  box.close();
  assert.equal(box.open, true, 'a browser that closes it all the same finds it open again');
  t.mock.timers.tick(59_000);
  assert.deepEqual([says()[2], did], ['1:01', []]);
  t.mock.timers.tick(1000);
  assert.deepEqual([says(), did, on], [['Minute 2 of 2', other.title, '1:00'], [`${breathe.id} ${TODAY}`], [breathe.id, other.id]]);
  assert.ok(!box.classList.contains('breathe'));
  t.mock.timers.tick(60_000);
  assert.match(box.textContent, /Your break is over\./);
  assert.equal(did.length, 2);
  await idle();
  assert.equal(over, false, 'over when you go back');
  box.button('Back to it').click();
  await wait;
  assert.deepEqual([over, box.open], [true, false]);
});

test('a break after a reload goes on where it was, and the minute you missed the start of is not counted', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: START });
  const did: string[] = [];
  const ui = createBreaksUI({ habits: part<Habits>({ data: cleanHabits(null), did: async (id) => { did.push(id); }, shown: async () => {} }), at: () => ({ day: TODAY, s: 0 }), searched: () => [] });
  const wait = ui.open({ why: '', plan: [breathe, other], minutes: 3, until: START + 90_000 }), box = d.body.get('dialog.brk');
  assert.deepEqual([box.get('.brk-step').textContent, box.get('.brk-time').textContent], ['Minute 2 of 3', '1:30']);
  t.mock.timers.tick(30_000);
  assert.deepEqual([box.get('.brk-step').textContent, box.get('h2').textContent, did], ['Minute 3 of 3', breathe.title, []], 'the plan comes round again');
  t.mock.timers.tick(60_000);
  assert.deepEqual(did, [breathe.id]);
  box.button('Back to it').click();
  await wait;
  // Every idea turned off: the break is a rest, and counts for nothing.
  const rest = ui.open({ why: '', plan: [], minutes: 1, until: Date.now() + 60_000 });
  assert.equal(box.get('h2').textContent, 'Rest');
  t.mock.timers.tick(60_000);
  box.button('Back to it').click();
  await rest;
  assert.equal(did.length, 1);
});

test('what to do in a break: kinds and single ideas are switched, and your own reminders added, paused and removed', async () => {
  const habits = createHabits();
  await habits.load();
  const ui = createBreaksUI({ habits, at: () => ({ day: TODAY, s: 0 }), searched: () => [] }), root = seen(ui.settings());
  d.body.append(root);
  const own = () => root.querySelectorAll('.hb-own li').map((li) => li.children[0].textContent);
  root.get('#hb-body').tick(false);
  assert.deepEqual([habits.data.offCats, root.get('#hb-body').checked, d.activeElement === root.get('#hb-body')], [['body'], false, true], 'the keyboard stays where it was');
  root.get(`#hb-a-${other.id}`).tick(false);
  assert.ok(habits.data.off.includes(other.id) && root.get('details').open, 'the list you are in stays open');
  const add = (title: string, every: string) => { root.get('#hb-title').enter(title); root.get('#hb-every').enter(every); root.get('form').fire('submit'); };
  add('   ', '30');
  assert.deepEqual(own(), []);
  add('Water the plants', '30'); add('Call my mother', '0');
  assert.deepEqual(own(), ['Water the plants · every 30 minutes of searching', 'Call my mother · now and then']);
  const [plants] = habits.data.mine;
  habits.setOn(plants.id, false);
  const again = seen(ui.settings());
  again.button('Turn on Water the plants').click();
  assert.ok(!habits.data.off.includes(plants.id));
  again.button('Remove Call my mother').click();
  assert.deepEqual(habits.data.mine.map((m) => m.title), ['Water the plants']);
  for (let i = 1; i < MAX_OWN; i++) habits.add(`Own ${i}`, 0, { day: TODAY, s: 0 });
  const full: FakeElement = seen(ui.settings());
  assert.equal(full.querySelector('form'), null);
  assert.match(full.textContent, new RegExp(`That is the most there can be: ${MAX_OWN}\\.`));
});
