// Chat (#418), on desktop and phone.

import assert from 'node:assert/strict';
import path from 'node:path';
import { RETURNING } from '../harness.ts';
import { fx, app, clean, shots, journey, until, metBefore, kvOf, cors, usable, rowsIn, lull } from '../journey.ts';
import { jobFacts } from '../../../web/facts.ts';
import type { Context, Page } from '../harness.ts';

journey('phone: from a posting opened in Chat, the hiring system note leaves Chat for the Hiring systems view (#559)', async () => {
  const { page, problems } = await app({ width: 390, height: 844, kv: { ...RETURNING, tracker: metBefore } });
  await page.getByRole('button', { name: 'Chat', exact: true }).click();
  await rowsIn(page).filter({ hasText: 'Northwind' }).first().click();
  await page.locator('.ct-chips').getByRole('button', { name: 'Whole posting' }).click();
  const d = page.getByRole('dialog', { name: 'Posting' });
  await d.getByText('Shared hiring platform detected').click();
  await d.getByRole('button', { name: /What is known/ }).click();
  await page.getByRole('heading', { name: 'Hiring systems' }).waitFor();
  assert.equal(await page.locator('.ct').isVisible(), false, 'Chat does not cover it');
  clean(problems);
});

const CHAT_POSTING = `Northwind Remote makes route planning software for delivery teams.

About the role
You will keep the billing API running and help two other engineers ship every week.

Requirements
- 4+ years of experience with Node.js and PostgreSQL
- Kubernetes and Terraform
Salary: $90,000 - $120,000 per year.`;
/** Gives every posting a text with something to ask about: the fixture's own say nothing. */
const withPosting = (context: Context) => context.route(/\/api\/postings\/\d+$/, async (route) => {
  const r = await route.fetch(), d = await r.json();
  return route.fulfill({ response: r, json: { ...d, description: CHAT_POSTING, facts: { ...d.facts, ...jobFacts({ title: d.title, location: d.location, workplace: d.workplace, description: CHAT_POSTING }) } } });
});
const jordan = { id: 'd1', name: 'General', kind: 'resume', type: 'text/plain', size: 0, text: 'Jordan Sample\nBackend Engineer\nI build APIs with Node.js and PostgreSQL.', textFrom: 'typed', addedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' };
const bubble = (page: Page, text: string | RegExp) => page.locator('.ct-m', { hasText: text }).last();
journey('Chat from the first visit: what you want, where you are, and back to Advanced with one button (#418)', async () => {
  const { page, problems } = await app();
  await page.getByRole('dialog', { name: 'How do you want to look for jobs?' }).getByRole('button', { name: /^Chat/ }).click();
  await bubble(page, 'What kind of work do you want?').waitFor();
  await page.getByRole('button', { name: 'Software Engineering', exact: true }).click();
  await usable(page, problems, 'Chat, what kind of work');
  await page.getByRole('button', { name: 'Show me these' }).click();
  await page.getByLabel('I am a citizen of').fill('Germany');
  await page.getByRole('button', { name: 'That’s me' }).click();
  await bubble(page, /open jobs fit what you asked for/).waitFor();
  const pf = await kvOf(page, 'profile');
  assert.deepEqual([pf.categories, pf.citizenship], [['swe'], 'Germany']);
  assert.equal((await kvOf(page, 'setup')).how, 'chat');
  await page.getByRole('button', { name: 'Which can I do from anywhere?' }).click();
  await bubble(page, /can be done from anywhere/).waitFor();
  const card = page.locator('.ct-job').first();
  const title = await card.locator('strong').innerText();
  await card.click();
  await until(async () => (await page.locator('.ct-name p').innerText()) === title, 'the job behind the card');
  assert.doesNotMatch(page.url(), /#/);
  // It opens in Chat again, where you were.
  await page.reload();
  await until(async () => (await page.locator('.ct-name p').innerText()) === title, 'the same conversation after a reload');
  assert.equal(await page.locator('button.rn').first().isVisible(), false);
  await page.getByRole('button', { name: 'Advanced' }).click();
  await page.locator('button.rn').first().waitFor();
  await page.goBack();
  await page.locator('.ct-head').waitFor();
  await page.getByRole('button', { name: 'Advanced' }).click();
  await page.reload();
  await page.locator('button.rn').first().waitFor();
  assert.equal(await page.locator('.ct').count(), 0);
  clean(problems);
});

journey('Chat without an AI: ask, keep, pass and take it back, apply, and say how it went; Advanced has the same (#418)', async () => {
  const { page, context, problems } = await app({ kv: { ...RETURNING, documents: { d1: jordan }, profile: { categories: ['swe'], citizenship: 'Germany' } } });
  await withPosting(context);
  await context.route('https://jobs.example/**', (route) => route.fulfill({ contentType: 'text/html', body: 'a form' }));
  await page.getByRole('button', { name: 'Chat', exact: true }).click();
  const head = page.locator('.ct-head'), log = page.getByRole('log'), ask = (name: string) => page.locator('.ct-chips').getByRole('button', { name }).click();
  await head.getByRole('button', { name: 'Keep' }).waitFor();
  const key = await rowsIn(page).nth(1).getAttribute('data-key');
  await ask('What is the work?');
  await log.getByText('You will keep the billing API running').waitFor();
  await ask('What does it pay?');
  await log.getByText(/^(US)?\$90.*120.*from the posting/).waitFor();
  await ask('Do I fit?');
  await log.getByText(/^Your résumé shows .*Node\.js.* I can’t find .* on it\.$/).waitFor();
  const box = page.getByRole('textbox', { name: 'Ask about this job' });
  await box.fill('Do they have an office dog?');
  await box.press('Enter');
  await log.getByText(/I can’t answer that one by myself/).waitFor();
  await page.getByRole('button', { name: 'Keep it for them' }).click();
  await head.getByRole('button', { name: '1 to ask them' }).click();
  await page.locator('.ct-asks').getByText('Do they have an office dog?').waitFor();
  await head.getByRole('button', { name: 'Keep' }).click();
  await rowsIn(page).nth(1).getByRole('img', { name: 'Kept' }).waitFor();
  await usable(page, problems, 'Chat, a conversation');
  if (shots) await page.screenshot({ path: path.join(shots, 'chat.png') });
  // By keyboard: the next job, passed on, taken back.
  await rowsIn(page).nth(1).focus();
  await page.keyboard.press('ArrowDown');
  const second = await until(() => page.locator('.ct-item-b[aria-current]').getAttribute('data-key').then((k) => k !== key && k), 'the next job');
  await page.keyboard.press('x');
  await page.getByRole('button', { name: 'See the 1 you passed on' }).waitFor();
  assert.equal(await page.locator(`.ct-item-b[data-key="${second}"]`).count(), 0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.locator(`.ct-item-b[data-key="${second}"][aria-current]`).waitFor();
  assert.equal((await kvOf(page, 'tracker')).jobs[second]?.decision, undefined);
  // Applying: the résumé, their form in a new tab, and nothing counted until you say so.
  await page.locator(`.ct-item-b[data-key="${key}"]`).click();
  await ask('Help me apply');
  await page.locator('.ct-file', { hasText: 'General' }).click();
  const [form] = await Promise.all([context.waitForEvent('page'), page.getByRole('link', { name: /Open their form/ }).click()]);
  await form.close();
  await log.getByText(/^Did you send it to/).waitFor();
  assert.equal((await kvOf(page, 'tracker')).jobs[key!].appliedAt ?? null, null);
  await page.getByRole('button', { name: 'Yes, sent' }).click();
  await log.getByText(/^Noted, with today’s date and the résumé you used/).waitFor();
  await ask('They answered');
  await page.getByRole('button', { name: 'They want to talk' }).click();
  await page.locator('.ct-live').getByRole('button', { name: 'Prepare me' }).waitFor();
  const r = await until(async () => { const x = (await kvOf(page, 'tracker')).jobs[key!]; return x.appliedAt && x.docs?.resume === 'd1' && x; }, 'the application in the records');
  assert.ok(r.events.some((e: { type?: string; kind?: string }) => JSON.stringify(e).includes('interview')));
  await page.getByRole('button', { name: 'Applied', exact: true }).click();
  assert.deepEqual([await rowsIn(page).count(), await rowsIn(page).first().getAttribute('data-key')], [1, key]);
  await page.getByRole('button', { name: 'Advanced' }).click();
  await page.locator('button.area', { hasText: 'Applications' }).click();
  await page.getByRole('tab', { name: /^Submitted/ }).click();
  await page.locator('.apps-view').getByText(r.title).first().waitFor();
  clean(problems);
});

journey('Chat with an AI: says what goes where first, reads the posting, and shows as a quote only what is in it (#418)', async () => {
  const { page, context, problems } = await app({ kv: { ...RETURNING, documents: { d1: jordan }, profile: { categories: ['swe'], citizenship: 'Germany' }, settings: { keyMode: 'device', apiKey: 'sk-ant-test-0000' } } });
  await withPosting(context);
  const asked: any[] = [], toServer: string[] = [];
  page.on('request', (r) => { if (r.url().startsWith(fx.base)) toServer.push(`${r.url()} ${r.postData() ?? ''}`); });
  let hold: Promise<unknown> = Promise.resolve();
  const replies: unknown[][] = [
    [{ type: 'tool_use', id: 't1', name: 'get_resume', input: {} }],
    [{ type: 'text', text: 'They want Kubernetes, which I can’t find on your résumé.\n> Kubernetes and Terraform\n> We love beginners\nAsk them if it can wait.\n[[keep]]' }],
    [{ type: 'text', text: 'Late, and for the first job.' }],
  ];
  await context.route('https://api.anthropic.com/**', async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    asked.push(route.request().postDataJSON());
    await hold;
    const content = replies.shift() ?? [{ type: 'text', text: 'Nothing more.' }];
    return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content, stop_reason: (content[0] as { type: string }).type === 'tool_use' ? 'tool_use' : 'end_turn', usage: { input_tokens: 2000, output_tokens: 200 } }) });
  });
  await page.getByRole('button', { name: 'Chat', exact: true }).click();
  const box = page.getByRole('textbox', { name: 'Ask anything about this job' }), log = page.getByRole('log');
  await box.fill('Can I get this without Kubernetes?');
  await box.press('Enter');
  await log.getByText(/It|it goes to Anthropic and never to Borderless/).last().waitFor();
  assert.equal(asked.length, 0, 'nothing sent before you agree');
  await page.getByRole('button', { name: 'Ask it' }).click();
  await log.locator('blockquote', { hasText: 'Kubernetes and Terraform' }).waitFor();
  assert.equal(await log.locator('blockquote', { hasText: 'We love beginners' }).count(), 0, 'not in the posting, so no quote');
  await log.getByText(/^\$0\.\d+ · read your résumé$/).waitFor();
  assert.match(JSON.stringify(asked[0].messages), /keep the billing API running/);
  await log.getByRole('button', { name: 'Keep it as a question for them' }).click();
  await page.getByRole('button', { name: '1 to ask them' }).waitFor();
  // An answer that comes after you moved on goes to the job it was asked about.
  let go = () => {};
  hold = new Promise<void>((r) => { go = r; });
  await box.fill('And the team?');
  await box.press('Enter');
  await page.getByRole('button', { name: 'Stop' }).waitFor();
  const first = await page.locator('.ct-item-b[aria-current]').getAttribute('data-key');
  await rowsIn(page).nth(3).click();
  go();
  await page.locator(`.ct-item-b[data-key="${first}"]`).getByRole('img', { name: 'New answer' }).waitFor();
  assert.equal(await log.getByText('Late, and for the first job.').count(), 0);
  await page.locator(`.ct-item-b[data-key="${first}"]`).click();
  await log.getByText('Late, and for the first job.').waitFor();
  assert.ok(Object.values<number>(await kvOf(page, 'spend')).reduce((a, b) => a + b, 0) > 0, 'counted in what the AI cost');
  assert.ok(!toServer.some((x) => /Kubernetes|Jordan|sk-ant|team\?/.test(x)), 'your words, résumé and key stay away from Borderless');
  clean(problems);
});

journey('Chat on a phone: the list and a conversation are two screens, a swipe keeps or passes, Back goes back (#418)', async () => {
  const { page, context, problems } = await app({ width: 390, height: 844, kv: { ...RETURNING, profile: { categories: ['swe'], citizenship: 'Germany' } } });
  await withPosting(context);
  await page.getByRole('button', { name: 'Chat', exact: true }).click();
  await rowsIn(page).nth(3).waitFor();
  const keys = await Promise.all([1, 2].map((i) => rowsIn(page).nth(i).getAttribute('data-key')));
  const swipe = (key: string | null, dx: number) => page.evaluate(([k, d]) => {
    const el = document.querySelector(`.ct-item-b[data-key="${k}"]`)!, at = (type: string, x: number) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: 180 + x, clientY: 300 }));
    el.setPointerCapture = () => {};
    at('pointerdown', 0); at('pointermove', Number(d) / 4); at('pointermove', Number(d)); at('pointerup', Number(d));
  }, [key, dx] as [string | null, number]);
  await swipe(keys[0], 170);
  await page.locator(`.ct-item-b[data-key="${keys[0]}"]`).getByRole('img', { name: 'Kept' }).waitFor();
  await swipe(keys[1], -170);
  await page.getByRole('button', { name: 'Undo' }).waitFor();
  assert.equal(await page.locator(`.ct-item-b[data-key="${keys[1]}"]`).count(), 0);
  await usable(page, problems, 'Chat on a phone, the list');
  await lull(60, 'for 50 ms the press that ends a swipe is no tap (chat/ui.ts)');
  await rowsIn(page).nth(1).click();
  await page.locator('.ct-head').waitFor();
  assert.equal(await page.locator('.ct-list').isVisible(), false);
  await page.locator('.ct-chips').getByRole('button', { name: 'What is the work?' }).click();
  await page.getByRole('log').getByText('You will keep the billing API running').waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing wider than the phone');
  await page.locator('.ct-chips').getByRole('button', { name: 'Whole posting' }).click();
  await page.locator('dialog.posting[open]').waitFor();
  await page.keyboard.press('Escape');
  await usable(page, problems, 'Chat on a phone, a conversation');
  if (shots) await page.screenshot({ path: path.join(shots, 'chat-phone.png') });
  await page.goBack();
  await page.locator('.ct-list').waitFor();
  await page.getByRole('button', { name: 'Advanced' }).click();
  await page.locator('.tabbar').waitFor();
});
