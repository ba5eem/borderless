// An employer typed in by hand that Borderless does not have (web/add-company.ts, #408).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { employerIssue, webAddress } from '../../web/add-company.ts';
import { createTracker } from '../../web/tracker.ts';

test('a web address as people type it', () => {
  for (const [typed, want] of [['acme.com', 'https://acme.com/'], [' https://acme.com/jobs ', 'https://acme.com/jobs'], ['http://acme.co.uk', 'http://acme.co.uk/'], ['acme.com:8080/x', 'https://acme.com:8080/x']]) assert.equal(webAddress(typed), want, typed);
  for (const typed of ['', 'acme', 'not a site', 'javascript:alert(1)', 'ftp://acme.com', 'mailto:me@acme.com', 'https://']) assert.equal(webAddress(typed), null, typed);
});

test('the public issue holds the employer and its links only', () => {
  const u = new URL(employerIssue({ name: 'A`c`me\n# x', website: 'https://acme.com/', careers: undefined }, 'not a repo'));
  assert.equal(u.origin + u.pathname, 'https://github.com/ba5eem/borderless/issues/new');
  assert.equal(u.searchParams.get('body'), "Please add this employer.\n\n- Company: `A'c'me # x`\n- Website: `https://acme.com/`\n- Careers page: –\n");
});

test('the links belong to the employer: kept on each application typed in there, and dropped with another name', () => {
  const tr = createTracker(), add = (companyName: string, key: string | null = null) => tr.saveManual({ title: 'Engineer', companyName }, key);
  const a = add('Umbrella Health');
  tr.setCompany('umbrella  health', { links: { website: 'https://umbrella.example/' } });
  const b = add('UMBRELLA health'), c = add('Other');
  assert.deepEqual([a, b, c].map((k) => tr.data.jobs[k].companyLinks?.website), ['https://umbrella.example/', 'https://umbrella.example/', undefined]);
  tr.setCompany('Umbrella Health', { id: 'umbrella-health' });
  assert.deepEqual([a, b, c].map((k) => tr.data.jobs[k].company), ['umbrella-health', 'umbrella-health', undefined]);
  add('Third', b);
  assert.deepEqual([tr.data.jobs[b].companyLinks, tr.data.jobs[b].company], [undefined, undefined]);
});
