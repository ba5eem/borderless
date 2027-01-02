// What Quick apply hands to the browser extension (web/apply/packet.ts, extension/): only what you
// approved, only to the form it was made for, and never what is left for you.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FILLS, MAX_FILE, cannotFill, formAt, formUrl, packetOf, sameForm, sameValue, type Packet, type PacketFile } from '../../web/apply/packet.ts';
import { isPacket, isReport } from '../../extension/src/messages.ts';
import { buildExtension, sitePattern } from '../../scripts/build-extension.ts';
import type { Filled } from '../../web/apply/fill.ts';
import type { ApplyForm, FormField } from '../../web/types.ts';
import type { Prepared } from '../../web/apply/types.ts';

const field = (name: string, label: string, over: Partial<FormField> = {}): FormField => ({ name, label, type: 'text', required: true, group: 'main', ...over });
const form = (over: Partial<ApplyForm> = {}): ApplyForm => ({ platform: 'greenhouse', applyUrl: 'https://job-boards.greenhouse.io/acme/jobs/4001', from: 'feed', fields: [], readAt: '2027-01-01T00:00:00Z', board: 'acme', job: '4001', ...over });
const prepared = (over: Partial<Prepared> = {}): Prepared => ({ key: 'k1', job: { id: 7, key: 'k1', title: 'Backend Engineer', company: 'acme', companyName: 'Acme', url: 'https://job-boards.greenhouse.io/acme/jobs/4001', platform: 'greenhouse', location: 'Remote', cats: [] },
  system: 'greenhouse', url: 'https://job-boards.greenhouse.io/acme/jobs/4001', form: form(), resume: 'cv', resumeWhy: '', cover: null, answers: {}, preparedAt: '2027-01-01T00:00:00Z', approved: { at: '2027-01-01T00:00:00Z', mark: 'm' }, log: [], ...over });
const filled = (f: FormField, value: Filled['value'], from: Filled['from'], doc?: string): Filled => ({ field: f, kind: 'question', value, from, why: '', ...(doc ? { doc } : {}) });
const CV: PacketFile = { name: 'cv.pdf', type: 'application/pdf', data: 'JVBERg==' };

test('an address is a form only when it is one: the hiring system, the employer’s board and the job', () => {
  assert.deepEqual(formAt('https://job-boards.greenhouse.io/acme/jobs/4001'), { system: 'greenhouse', board: 'acme', job: '4001' });
  assert.deepEqual(formAt('https://boards.greenhouse.io/acme/jobs/4001?gh_src=x#app'), { system: 'greenhouse', board: 'acme', job: '4001' });
  assert.deepEqual(formAt('https://job-boards.greenhouse.io/embed/job_app?for=acme&token=4001'), { system: 'greenhouse', board: 'acme', job: '4001' });
  assert.deepEqual(formAt('https://job-boards.eu.greenhouse.io/railsware/jobs/4952834101'), { system: 'greenhouse', board: 'railsware', job: '4952834101' }, 'an employer on the European hosts (#534)');
  assert.deepEqual(formAt('https://boards.eu.greenhouse.io/embed/job_app?for=railsware&token=4952834101'), { system: 'greenhouse', board: 'railsware', job: '4952834101' });
  assert.deepEqual(formAt('https://jobs.lever.co/acme/0f3a1c2e-1111-4222-8333-444455556666/apply'), { system: 'lever', board: 'acme', job: '0f3a1c2e-1111-4222-8333-444455556666' });
  assert.deepEqual(formAt('https://jobs.eu.lever.co/acme/0f3a1c2e-1111-4222-8333-444455556666'), { system: 'lever', board: 'acme', job: '0f3a1c2e-1111-4222-8333-444455556666' });
  // The list of an employer's roles, another site, a plain http page, a look-alike host: none is a form.
  for (const not of ['https://job-boards.greenhouse.io/acme', 'https://job-boards.greenhouse.io/embed/job_app?for=acme', 'https://jobs.lever.co/acme', 'https://jobs.lever.co/acme/x/apply/thanks', 'http://job-boards.greenhouse.io/acme/jobs/4001',
    'https://job-boards.greenhouse.io.example/acme/jobs/4001', 'https://example.com/acme/jobs/4001', 'https://job-boards.greenhouse.io/acme/jobs/abc', 'not an address', '']) assert.equal(formAt(not), null, not);
});

test('an application goes only to the form it was made for', () => {
  const p = { system: 'greenhouse' as const, board: 'Acme', job: '4001' };
  assert.equal(sameForm(p, formAt('https://job-boards.greenhouse.io/acme/jobs/4001')), true, 'a board is the same in any letter case');
  assert.equal(sameForm(p, formAt('https://job-boards.greenhouse.io/embed/job_app?for=acme&token=4001')), true);
  assert.equal(sameForm(p, formAt('https://job-boards.greenhouse.io/acme/jobs/4002')), false, 'another role of the same employer');
  assert.equal(sameForm(p, formAt('https://job-boards.greenhouse.io/other/jobs/4001')), false, 'the same number at another employer');
  assert.equal(sameForm(p, formAt('https://jobs.lever.co/acme/4001/apply')), false, 'another hiring system');
  assert.equal(sameForm(p, null), false);
});

test('the extension opens the form’s own page at the hiring system, whatever address the posting gives', () => {
  const p = { system: 'greenhouse' as const, board: 'acme', job: '4001' };
  assert.equal(formUrl({ ...p, url: 'https://job-boards.greenhouse.io/acme/jobs/4001?gh_src=1' }), 'https://job-boards.greenhouse.io/acme/jobs/4001?gh_src=1');
  // An employer that shows the form inside its own site: the extension does not run there, so the form's own page is opened.
  assert.equal(formUrl({ ...p, url: 'https://careers.acme.example/roles/4001?gh_jid=4001' }), 'https://job-boards.greenhouse.io/embed/job_app?for=acme&token=4001');
  assert.equal(formUrl({ ...p, url: 'https://job-boards.greenhouse.io/acme/jobs/9999' }), 'https://job-boards.greenhouse.io/embed/job_app?for=acme&token=4001', 'never another role’s page');
  // In Europe it stays in Europe (#534).
  assert.equal(formUrl({ ...p, url: 'https://job-boards.eu.greenhouse.io/acme/jobs/4001' }), 'https://job-boards.eu.greenhouse.io/acme/jobs/4001');
  assert.equal(formUrl({ ...p, url: 'https://boards.eu.greenhouse.io/acme' }), 'https://job-boards.eu.greenhouse.io/embed/job_app?for=acme&token=4001');
  assert.equal(formUrl({ system: 'lever', board: 'acme', job: 'abc-1', url: 'https://jobs.eu.lever.co/acme' }), 'https://jobs.eu.lever.co/acme/abc-1/apply');
  assert.equal(formUrl({ ...p, url: 'https://x.eu.evil.example/acme' }), 'https://job-boards.greenhouse.io/embed/job_app?for=acme&token=4001');
  assert.equal(formUrl({ system: 'lever', board: 'acme', job: 'abc-1', url: 'https://evil.example/' }), 'https://jobs.lever.co/acme/abc-1/apply');
  assert.equal(formUrl({ system: 'lever', board: 'a/b', job: 'x?y', url: '' }), 'https://jobs.lever.co/a%2Fb/x%3Fy/apply', 'a name cannot change the address');
  for (const system of FILLS) assert.ok(formAt(formUrl({ system, board: 'acme', job: '4001', url: '' })), `${system}: what is opened is a form the extension fills`);
});

test('a value is read back as the page keeps it: a phone number by its digits, text by its words', () => {
  assert.equal(sameValue('+1 415-555-2671', '+14155552671', true), true);
  assert.equal(sameValue('+1 415-555-2672', '+14155552671', true), false);
  assert.equal(sameValue('', '', true), false, 'no digits is not a number that was kept');
  assert.equal(sameValue('Two\r\nlines ', 'Two\nlines'), true);
  assert.equal(sameValue('Jordan', 'Jordan S'), false);
});

test('only an approved application of a form that is read here can be handed over', () => {
  assert.equal(cannotFill(prepared(), true), null);
  assert.match(cannotFill(prepared(), false)!, /Read it first/);
  assert.match(cannotFill(prepared({ submitted: { at: '2027-01-01T00:00:00Z', method: 'on-the-employers-page' } }), true)!, /marked as sent/);
  assert.match(cannotFill(prepared({ form: null }), true)!, /not read here/);
  assert.match(cannotFill(prepared({ form: form({ platform: 'ashby' }) }), true)!, /does not fill/);
  // Prepared before the form's board and job were kept, at an address that does not say them.
  assert.match(cannotFill(prepared({ form: form({ board: undefined, job: undefined, applyUrl: 'https://careers.acme.example/4001' }) }), true)!, /Prepare it again/);
  assert.equal(cannotFill(prepared({ form: form({ board: undefined, job: undefined }) }), true), null, 'the address itself says which form it is');
});

test('the packet holds what you approved and is yours or written from your files; the rest is named as left for you', () => {
  const f = { first: field('first_name', 'First Name'), why: field('question_2', 'Why us?', { type: 'textarea' }), days: field('question_5[]', 'Days', { type: 'multiselect', options: ['Mon', 'Tue'] }),
    cv: field('resume', 'Resume/CV', { type: 'file' }), letter: field('cover_letter', 'Cover Letter', { type: 'file', required: false }),
    pay: field('question_3', 'Salary expectations'), zone: field('question_4', 'Time zone', { required: false }), gender: field('gender', 'Gender', { type: 'select', required: false, group: 'voluntary' }) };
  const all = [filled(f.first, 'Ana', 'verified'), filled(f.why, 'Written from your résumé.', 'generated'), filled(f.days, ['Tue'], 'verified'), filled(f.cv, 'cv.pdf', 'verified', 'cv'), filled(f.letter, null, 'missing'),
    filled(f.pay, '90k', 'inferred'), filled(f.zone, null, 'missing'), filled(f.gender, null, 'yours')];
  const p = packetOf(prepared(), all, true, { cv: CV })!;
  assert.deepEqual(p.fields, [{ name: 'first_name', label: 'First Name', type: 'text', value: 'Ana' }, { name: 'question_2', label: 'Why us?', type: 'textarea', value: 'Written from your résumé.' },
    { name: 'question_5[]', label: 'Days', type: 'multiselect', value: ['Tue'] }, { name: 'resume', label: 'Resume/CV', type: 'file', file: CV }]);
  // A suggestion you did not confirm is not yours yet; an empty box stays empty; who you are is asked on their page.
  assert.deepEqual(p.left, ['Cover Letter', 'Salary expectations', 'Time zone', 'Gender']);
  assert.deepEqual([p.v, p.key, p.title, p.system, p.board, p.job, p.url], [1, 'k1', 'Backend Engineer', 'greenhouse', 'acme', '4001', 'https://job-boards.greenhouse.io/acme/jobs/4001']);
  assert.equal(isPacket(JSON.parse(JSON.stringify(p))), true, 'the extension takes what the page makes');
  // What was read from your own résumé was in front of you when you approved it, so it goes in too (#430).
  assert.deepEqual(packetOf(prepared(), [filled(f.first, 'Ana', 'found')], true, {})!.fields.map((x) => x.value), ['Ana']);
  // A box you emptied on purpose is not filled, and said to be so (#467).
  const held = packetOf(prepared(), [{ ...filled(f.pay, null, 'missing'), held: '90k' }], true, {})!;
  assert.deepEqual([held.fields, held.left], [[], ['Salary expectations (you left it empty)']]);
  // Not approved, or approved and since changed: nothing to hand over.
  assert.equal(packetOf(prepared(), all, false, { cv: CV }), null);
  // A file that is not in this browser any more, or too large to carry, is left for you to attach.
  assert.deepEqual(packetOf(prepared(), all, true, {})!.left[0], 'Resume/CV');
  const big = packetOf(prepared(), all, true, { cv: { ...CV, data: 'A'.repeat(Math.ceil(MAX_FILE / 0.75) + 4) } })!;
  assert.ok(big.left.includes('Resume/CV') && !big.fields.some((x) => x.file));
});

test('the extension takes a message only for what it can be shown to be', () => {
  const ok: Packet = { v: 1, key: 'k', title: 't', system: 'lever', board: 'acme', job: 'j1', url: 'https://jobs.lever.co/acme/j1/apply', fields: [{ name: 'name', label: 'Full name', type: 'text', value: 'Ana Reyes' }], left: ['Gender'] };
  assert.equal(isPacket(ok), true);
  const bad: unknown[] = [null, 'packet', [], { ...ok, v: 2 }, { ...ok, system: 'workday' }, { ...ok, url: 'javascript:alert(1)' }, { ...ok, url: 'http://jobs.lever.co/acme/j1/apply' }, { ...ok, fields: 'all' }, { ...ok, fields: [{ name: 'name', label: 'x', type: 'button' }] },
    { ...ok, fields: [{ name: 'name', label: 'x', type: 'text', value: 7 }] }, { ...ok, fields: [{ name: 'f', label: 'x', type: 'file', file: { name: 'a', type: 'b' } }] }, { ...ok, left: [1] }, { ...ok, board: 'a'.repeat(300) }, { ...ok, fields: Array(301).fill(ok.fields[0]) }];
  for (const b of bad) assert.equal(isPacket(b), false, JSON.stringify(b)?.slice(0, 80));
  const report = { key: 'k', at: '2027-01-01T00:00:00.000Z', filled: ['Full name'], failed: [{ label: 'Current location', why: 'pick it' }], left: ['Gender'] };
  assert.equal(isReport(report), true);
  for (const b of [null, { ...report, filled: [1] }, { ...report, failed: [{ label: 'x' }] }, { ...report, key: 5 }, { ...report, left: 'none' }]) assert.equal(isReport(b), false);
});

test('the built extension: its parts, the app’s version, no request of its own, and only the sites it was built for', async () => {
  assert.equal(sitePattern('http://127.0.0.1:8787'), 'http://127.0.0.1:8787/*', 'that port only');
  assert.equal(sitePattern('http://localhost'), 'http://localhost/*');
  assert.equal(sitePattern('https://jobs.my.example/'), 'https://jobs.my.example/*');
  for (const not of ['ftp://x.example', 'https://x.example/app', 'https://user:pw@x.example', 'https://x.example/?a=1', 'chrome://extensions']) assert.throws(() => sitePattern(not), /Not a site address/, not);
  const to = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bl-ext-test-')), 'extension');
  try {
    const { manifest } = await buildExtension({ to, sites: ['http://127.0.0.1:8787'] });
    assert.deepEqual(fs.readdirSync(to).sort(), ['background.js', 'bridge.js', 'filler.js', 'manifest.json', 'popup.html', 'popup.js']);
    assert.equal(manifest.version, /VERSION = '([\d.]+)'/.exec(fs.readFileSync(path.join(import.meta.dirname, '../../web/version.js'), 'utf8'))![1]);
    assert.deepEqual(manifest.content_scripts[0].matches, ['https://borderless.cyclebyte.dev/*', 'http://127.0.0.1:8787/*']);
    // It asks the browser for memory of its own and nothing else: no reading of your tabs, no access to other sites.
    assert.deepEqual(manifest.permissions, ['storage']);
    assert.equal(manifest.host_permissions, undefined);
    assert.deepEqual(manifest.content_scripts[1].matches, ['https://job-boards.greenhouse.io/*', 'https://boards.greenhouse.io/*', 'https://job-boards.eu.greenhouse.io/*', 'https://boards.eu.greenhouse.io/*', 'https://jobs.lever.co/*', 'https://jobs.eu.lever.co/*']);
    // Its button opens a page that says what it does here (#506), with no script written in it.
    assert.equal(manifest.action.default_popup, 'popup.html');
    assert.deepEqual([...fs.readFileSync(path.join(to, 'popup.html'), 'utf8').matchAll(/<script[^>]*>([^<]*)/g)].map((m) => m[0]), ['<script src="popup.js">']);
    // Nothing in it can send anything anywhere, and nothing presses a form's button.
    for (const part of ['background.js', 'bridge.js', 'filler.js', 'popup.js']) {
      const code = fs.readFileSync(path.join(to, part), 'utf8');
      assert.doesNotMatch(code, /\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|\.submit\s*\(|requestSubmit|storage\.local|storage\.sync/, part);
    }
  } finally { fs.rmSync(path.dirname(to), { recursive: true, force: true }); }
});
