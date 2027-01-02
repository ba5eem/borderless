// What an employer's application form asks (#415): read from Greenhouse's feed and Lever's page, and
// kept so that many visitors preparing one role are one request to the employer's hiring system.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { greenhouseFields, leverFields, formAnswers, FORM_READERS, type FormRef } from '../src/ats/forms.ts';
import { TooBusy } from '../src/turns.ts';
import type { FormField } from '../../web/types.ts';

const ref = (over: Partial<FormRef> = {}): FormRef => ({ id: 7, url: 'https://jobs.lever.co/acme/abc', externalId: 'abc', platform: 'lever', token: 'acme', closed: false, ...over });
const names = (f: FormField[]) => f.map((x) => x.name);

test('Greenhouse: every question is one field, with its choices, and the file is the one to fill', () => {
  const f = greenhouseFields({
    questions: [
      { required: true, label: 'First Name', fields: [{ name: 'first_name', type: 'input_text' }] },
      { required: true, label: 'Resume/CV', fields: [{ name: 'resume_text', type: 'textarea' }, { name: 'resume', type: 'input_file' }] },
      { required: false, label: 'Cover Letter', fields: [{ name: 'cover_letter', type: 'input_file' }, { name: 'cover_letter_text', type: 'textarea' }] },
      { required: true, label: 'Will you now or in the future require sponsorship?', description: '&lt;p&gt;For the &lt;b&gt;country&lt;/b&gt; of this role.&lt;/p&gt;', fields: [{ name: 'question_1', type: 'multi_value_single_select', values: [{ label: 'Yes' }, { label: 'No' }] }] },
      { required: false, label: 'Which tools?', fields: [{ name: 'question_2[]', type: 'multi_value_multi_select', values: [{ label: 'Git' }, { label: 'Docker' }] }] },
      { required: true, label: 'Something new', fields: [{ name: 'x', type: 'input_hidden' }] },
    ],
    location_questions: [{ required: true, label: 'Location (City)', fields: [{ name: 'location', type: 'input_text' }] }],
    compliance: [{ questions: [{ required: true, label: 'Gender', fields: [{ name: 'gender', type: 'multi_value_single_select', values: [{ label: 'Male' }, { label: 'Female' }] }] }] }],
    data_compliance: [{ requires_consent: true }],
  });
  assert.deepEqual(names(f), ['first_name', 'resume', 'cover_letter', 'question_1', 'question_2[]', 'location', 'gender', 'data_compliance']);
  assert.deepEqual(f[1], { name: 'resume', label: 'Resume/CV', type: 'file', required: true, group: 'main' });
  assert.deepEqual(f[3], { name: 'question_1', label: 'Will you now or in the future require sponsorship?', type: 'select', required: true, options: ['Yes', 'No'], help: 'For the country of this role.', group: 'main' });
  assert.equal(f[4].type, 'multiselect');
  // Questions about who you are are never required, whatever the feed says.
  assert.deepEqual([f[6].group, f[6].required], ['voluntary', false]);
  assert.equal(f[7].required, true);
});

test('Greenhouse: no consent question where none is asked, and nothing at all from an empty job', () => {
  assert.deepEqual(greenhouseFields({}), []);
  assert.deepEqual(names(greenhouseFields({ questions: [{ label: 'Email', fields: [{ name: 'email', type: 'input_text' }] }], data_compliance: [{ requires_consent: false }] })), ['email']);
});

const LEVER = `<html><body><form id="application-form" method="POST"><div class="section application-form"><h4>Submit your application</h4><ul>
<li class="application-question awli-application-row"><div class="application-label">LinkedIn profile</div><div class="application-field"><button type="button">Apply with LinkedIn</button></div></li>
<li class="application-question resume"><label><div class="application-label">Resume/CV <span class="required">✱</span></div><div class="application-field"><a href="#"><svg><path d="M1"/></svg><input class="application-file-input" name="resume" type="file"></a></div></label></li>
<li class="application-question"><label><div class="application-label">Full name<span class="required">✱</span></div><div class="application-field"><input type="text" name="name" required></div></label></li>
<li class="application-question"><div class="application-label multiple-select">Pronouns</div><div class="application-field"><ul><li class="column"><label><input type="checkbox" name="pronouns" value="He/him" /></label></li><li class="column"><label><input type="checkbox" name="pronouns" value="She/her" /></label></li></ul></div></li>
<li class="application-question"><label><div class="application-label">Current location </div><div class="application-field"><input class="location-input" type="text" name="location"><input id="selected-location" type="hidden" name="selectedLocation"></div></label></li>
<li class="application-question"><label><div class="application-label">LinkedIn URL</div><div class="application-field"><input type="text" name="urls[LinkedIn]"></div></label></li></ul></div>
<div class="section application-form"><h4>Work Authorization</h4><input type="hidden" value="{&quot;fields&quot;:[]}" name="cards[c1][baseTemplate]"><ul>
<li class="application-question custom-question"><div><div class="application-label full-width multiple-choice"><div class="text">Will you need a work permit for this role&#39;s country?<span class="required">✱</span></div></div><div class="application-field full-width required-field"><ul><li><label><input type="radio" name="cards[c1][field0]" value="Yes" required="required" /><span>Yes</span></label></li><li><label><input type="radio" name="cards[c1][field0]" value="No" required="required" /><span>No</span></label></li></ul></div></div></li>
<li class="application-question custom-question"><div><div class="application-label full-width textarea"><div class="text">Tell us about a project.</div></div><div class="application-field full-width"><textarea class="card-field-input" name="cards[c1][field1]"></textarea></div></div></li></ul></div>
<div class="section eeo-section application-form"><h4>Equal Employment Opportunity</h4>
<div class="application-question"><label><div class="application-label">Gender</div><div class="application-field"><select name="eeo[gender]"><option value="">Select ...</option><option value="Male">Male</option><option value="Female">Female</option></select></div></label></div>
<div class="application-question"><label><div class="application-label multiple-choice">Race<a class="eeo-more-info-button" title="Click to see details about each option." href="javascript:void(0)"></a></div><div class="application-field"><select name="eeo[race]"><option value="">Select ...</option><option>Asian</option></select></div></label></div></div>
<input type="hidden" name="h-captcha-response"></form><script>var x = '<li class="application-question">';</script></body></html>`;

test('Lever: its own fields, the employer’s questions with their choices, and the voluntary survey apart', () => {
  const f = leverFields(LEVER);
  assert.deepEqual(names(f), ['resume', 'name', 'pronouns', 'location', 'urls[LinkedIn]', 'cards[c1][field0]', 'cards[c1][field1]', 'eeo[gender]', 'eeo[race]']);
  assert.deepEqual(f[0], { name: 'resume', label: 'Resume/CV', type: 'file', required: true, group: 'main' });
  assert.deepEqual(f[1], { name: 'name', label: 'Full name', type: 'text', required: true, group: 'main' });
  assert.deepEqual(f[2], { name: 'pronouns', label: 'Pronouns', type: 'multiselect', required: false, options: ['He/him', 'She/her'], group: 'voluntary' });
  assert.deepEqual(f[3], { name: 'location', label: 'Current location', type: 'text', required: false, group: 'main' });
  assert.deepEqual(f[5], { name: 'cards[c1][field0]', label: 'Will you need a work permit for this role\'s country?', type: 'select', required: true, options: ['Yes', 'No'], group: 'main' });
  assert.deepEqual(f[6], { name: 'cards[c1][field1]', label: 'Tell us about a project.', type: 'textarea', required: false, group: 'main' });
  assert.deepEqual(f[7], { name: 'eeo[gender]', label: 'Gender', type: 'select', required: false, options: ['Male', 'Female'], group: 'voluntary' });
  assert.equal(f[8].label, 'Race');
});

test('Lever: a page with no form gives no fields', () => {
  assert.deepEqual(leverFields('<html><body><h1>This job is no longer open</h1></body></html>'), []);
});

test('where the form is filled in: the posting itself on Greenhouse, its /apply page on Lever', () => {
  assert.equal(FORM_READERS.greenhouse.applyUrl(ref({ url: 'https://job-boards.greenhouse.io/acme/jobs/1' })), 'https://job-boards.greenhouse.io/acme/jobs/1');
  assert.equal(FORM_READERS.lever.applyUrl(ref({ url: 'https://jobs.lever.co/acme/abc/' })), 'https://jobs.lever.co/acme/abc/apply');
});

test('a form is read once and kept; a closed role and a system that shows none are not asked at all', async () => {
  let reads = 0, clock = 1_000_000;
  const field: FormField = { name: 'name', label: 'Full name', type: 'text', required: true, group: 'main' };
  const forms = formAnswers({ now: () => clock, readers: { lever: { from: 'page', applyUrl: (r) => `${r.url}/apply`, read: async () => { reads++; return [field]; } } } });
  const [a, b] = await Promise.all([forms(ref()), forms(ref())]);
  assert.equal(reads, 1);
  assert.equal(a, b);
  assert.deepEqual(a, { id: 7, platform: 'lever', url: 'https://jobs.lever.co/acme/abc', closed: false, why: null, form: { platform: 'lever', applyUrl: 'https://jobs.lever.co/acme/abc/apply', from: 'page', fields: [field], readAt: new Date(clock).toISOString(), board: 'acme', job: 'abc' } });
  clock += 5 * 3600_000; await forms(ref());
  assert.equal(reads, 1);
  clock += 2 * 3600_000; await forms(ref());
  assert.equal(reads, 2);
  assert.deepEqual(await forms(ref({ id: 8, closed: true })), { id: 8, platform: 'lever', url: 'https://jobs.lever.co/acme/abc', closed: true, form: null, why: 'closed' });
  assert.deepEqual((await forms(ref({ id: 9, platform: 'ashby' }))).why, 'unsupported');
  assert.deepEqual((await forms(ref({ id: 10, platform: 'constructor' }))).why, 'unsupported');
  assert.equal(reads, 2);
});

test('a board that did not answer says so, and is asked again only after five minutes', async (t) => {
  t.mock.method(console, 'warn', () => {});
  let reads = 0, clock = 0, fail = true;
  const forms = formAnswers({ now: () => clock, readers: { lever: { from: 'page', applyUrl: (r) => r.url, read: async () => { reads++; if (fail) throw new Error('HTTP 503'); return []; } } } });
  assert.deepEqual(await forms(ref()), { id: 7, platform: 'lever', url: 'https://jobs.lever.co/acme/abc', closed: false, form: null, why: 'failed' });
  clock += 60_000; assert.equal((await forms(ref())).why, 'failed');
  assert.equal(reads, 1);
  fail = false; clock += 5 * 60_000;
  assert.equal((await forms(ref())).why, null);
  assert.equal(reads, 2);
});

test('no more than four forms are read at a time', async () => {
  let now = 0, most = 0;
  const forms = formAnswers({ readers: { lever: { from: 'page', applyUrl: (r) => r.url, read: async () => { most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, 5)); now--; return []; } } } });
  await Promise.all(Array.from({ length: 12 }, (_, i) => forms(ref({ id: i }))));
  assert.equal(most, 4);
});

test('a place that comes free goes to who waits, and a long line is not joined (#549)', async (t) => {
  t.mock.method(console, 'warn', () => {});
  let now = 0, most = 0;
  const go: (() => void)[] = [];
  const forms = formAnswers({ readers: { lever: { from: 'page', applyUrl: (r) => r.url, read: async () => { most = Math.max(most, ++now); await new Promise<void>((ok) => go.push(ok)); now--; return []; } } } });
  const all = Array.from({ length: 24 }, (_, i) => forms(ref({ id: i }))); // four read, twenty wait
  await assert.rejects(forms(ref({ id: 24 })), TooBusy);
  // One comes in between the end of a read and the start of the next: it must not be a fifth.
  const late: Promise<unknown>[] = [];
  for (let round = 0; late.length < 3 || go.length; round++) {
    go.shift()?.();
    for (let i = 0; i < 6; i++) { await Promise.resolve(); if (round < 3 && i === round) late.push(forms(ref({ id: 100 + round })).catch(() => null)); }
    await new Promise((ok) => setImmediate(ok));
  }
  await Promise.all([...all, ...late]);
  assert.equal(most, 4);
  const again = forms(ref({ id: 24 })); // nothing is kept of the one that was sent away
  go.shift()!();
  assert.equal((await again).why, null);
});

test('Lever: only its own application pages are read, whatever link a posting carries', async () => {
  const ref = { id: 1, externalId: 'x', platform: 'lever', token: 'acme', closed: false };
  for (const url of ['http://jobs.lever.co/acme/abc', 'https://jobs.lever.co.example/acme/abc', 'https://169.254.169.254/latest', 'https://jobs.lever.co/acme/abc/../../x'])
    await assert.rejects(FORM_READERS.lever.read({ ...ref, url }), /Not a Lever application page/, url);
  assert.equal(FORM_READERS.lever.applyUrl({ ...ref, url: 'https://jobs.eu.lever.co/acme/4f0a-1/' }), 'https://jobs.eu.lever.co/acme/4f0a-1/apply');
});
