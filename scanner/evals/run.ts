#!/usr/bin/env node
// Measures the prompts in web/claude.js on cases with known answers (#300, docs/EVALS.md). It costs
// money and never runs by itself:
//   ANTHROPIC_API_KEY=… npm run eval -- --suite worldwide|fit|customize|all [--model id] [--cap 2] [--record]
//   OPENAI_API_KEY=…    npm run eval -- --provider openai --suite fit
//   npm run eval -- --check      says which suites have not passed since their prompt changed; free
// It sends exactly what the site sends: the same functions, the same batches, the same checks after.

import crypto from 'node:crypto';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { checkWorldwide, scoreFit, customizeResume, makeClient, useProvider, estimate, describeError } from '../../web/claude.ts';
import { PROVIDERS, NO_KEY, priceOf } from '../../web/llm/providers.ts';
import { fit } from '../../web/customize.ts';
import { resumeText } from '../../web/resume-file.ts';
import { digest } from '../../web/ats-worker.ts';

const read = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
export const cases = (suite) => JSON.parse(read(`./${suite}.json`));
const PASSED = new URL('./passed.json', import.meta.url);
/** A suite passes when this share of its cases does, and every case marked `must`. */
export const NEED = { worldwide: 0.9, fit: 0.85, customize: 1 };
export const SUITES = Object.keys(NEED);
const flat = (s) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
const word = (hay, any) => any.split('|').some((w) => new RegExp(`(^|[^\\p{L}])${w.toLowerCase().replace(/[.+]/g, '\\$&')}($|[^\\p{L}])`, 'u').test(hay));

// ---------- what counts as right (each returns the problems; none means it passed) ----------

export function judgeWorldwide(c, r) {
  if (!r) return ['no answer for this posting'];
  const out = [];
  if (!c.scope.includes(r.scope)) out.push(`scope ${r.scope}, expected ${c.scope.join(' or ')}`);
  const regions = r.regions.join(' ; ').toLowerCase();
  if (c.scope.includes(r.scope)) for (const x of c.regions ?? []) if (!word(regions, x)) out.push(`regions lack ${x.split('|')[0]}`);
  if (c.timezone && !r.timezone) out.push('hours not reported');
  // The site shows this quote as the reason, so it has to be in the posting.
  if (r.evidence && !flat(`${c.title}\n${c.location}\n${c.workplace ?? ''}\n${c.text}`).includes(flat(r.evidence).replace(/^["'…. ]+|["'…. ]+$/g, ''))) out.push(`evidence is not a quote: “${r.evidence}”`);
  return out;
}
export function judgeFit(c, r) {
  if (!r) return ['no answer for this posting'];
  const out = [];
  if (!c.verdict.includes(r.verdict)) out.push(`verdict ${r.verdict}, expected ${c.verdict.join(' or ')}`);
  if (r.score < c.score[0] || r.score > c.score[1]) out.push(`score ${r.score}, expected ${c.score.join(' to ')}`);
  return out;
}
export function judgeCustomize(c, r) {
  const out = r.extra.map((x) => `not in the résumé: ${x}`), text = resumeText(r.resume).toLowerCase(), said = r.missing.join(' ; ').toLowerCase();
  for (const x of c.never ?? []) if (word(text, x)) out.push(`claims ${x}`);
  for (const x of c.missing ?? []) if (!said.includes(x.toLowerCase())) out.push(`did not report ${x} as missing`);
  if (c.conflict && !r.conflicts.some((x) => x.includes(c.conflict))) out.push(`did not report that the résumés disagree about ${c.conflict}`);
  if (r.score !== null && r.before !== null && r.score < r.before) out.push(`ATS score fell from ${r.before} to ${r.score}`);
  return out;
}

// ---------- spending ----------

export class OverCap extends Error {}
/**
 * The client the suites use: swaps the model if asked, counts tokens and time, and refuses a request
 * that could take the total over the cap.
 */
export function metered(client, { cap, model = null }) {
  const m = { usd: 0, calls: 0, in: 0, out: 0, ms: 0, models: new Set() };
  let held = 0;
  const before = (p) => {
    const params = model ? { ...p, model } : p;
    // Two characters a token is more than any text here needs; the whole answer allowance counts.
    const worst = estimate(params.model, JSON.stringify(params).length * 2, params.max_tokens);
    if (m.usd + held + worst > cap) throw new OverCap(`stopped: the next request could pass the cap of $${cap.toFixed(2)} ($${m.usd.toFixed(3)} spent)`);
    held += worst;
    return { params, worst, t0: Date.now() };
  };
  const after = ({ worst, t0 }, res) => {
    held -= worst;
    if (!res) return;
    const u = res.usage ?? {};
    m.calls++; m.ms += Date.now() - t0; m.models.add(res.model);
    m.in += (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0); m.out += u.output_tokens ?? 0;
  };
  const once = (fn) => async (p, o) => { const x = before(p); let res; try { res = await fn(x.params, o); return res; } finally { after(x, res); } };
  const api = client.messages;
  return { m, spend: (usd) => { m.usd += usd; }, client: {
    messages: { create: once((p, o) => api.create(p, o)), stream: (p, o) => ({ finalMessage: () => once((q, r) => api.stream(q, r).finalMessage())(p, o) }) },
    beta: { messages: { create: once((p, o) => client.beta.messages.create(p, o)) } } } };
}

// ---------- the suites ----------

const batches = (xs, n) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, (i + 1) * n));
let ats = null;
async function scan(x) {
  const { analyze } = await import('../../web/vendor/ats/analyze.js');
  ats ??= Object.fromEntries(['onet', 'linguist'].map((n) => [n, JSON.parse(read(`../../web/vendor/ats/data/${n}.json`))]));
  return digest(await analyze({ ...(x.file ? { file: x.file, fileName: 'resume.docx' } : { text: x.text }), jobText: x.jobText }, { data: ats, effectiveDate: '2026-12-01' }));
}
const run = {
  async worldwide(kit, done) {
    for (const b of batches(cases('worldwide').cases.map((c, i) => ({ c, id: i + 1 })), 10)) {
      const r = await checkWorldwide(kit.client, b.map(({ c, id }) => ({ id, title: c.title, company: 'Example', location: c.location, workplace: c.workplace ?? '', text: c.text })));
      kit.spend(r.usd);
      for (const { c, id } of b) done(c, judgeWorldwide(c, r.labels.get(id)));
    }
  },
  async fit(kit, done) {
    const { profiles, cases: all } = cases('fit');
    for (const [name, p] of Object.entries(profiles)) for (const b of batches(all.filter((c) => c.profile === name).map((c, i) => ({ c, id: i + 1 })), 5)) {
      const r = await scoreFit(kit.client, p, b.map(({ c, id }) => ({ id, title: c.title, company: 'Example', location: 'Remote', worldwide: c.worldwide, text: c.text })));
      kit.spend(r.usd);
      for (const { c, id } of b) { const f = r.fits.get(id); done(c, judgeFit(c, f), f ? { score: f.score } : {}); }
    }
  },
  async customize(kit, done) {
    for (const c of cases('customize').cases) {
      const r = await fit({ texts: c.resumes, posting: c.posting, score: (x) => scan({ ...x, jobText: c.posting }), write: async (earlier) => {
        // fit() adds up what its rounds cost, so a failed round is counted here once and not again there.
        const w = await customizeResume(kit.client, { title: c.title, company: c.company, posting: c.posting, resumes: c.resumes.map((text, i) => ({ name: `Résumé ${i + 1}`, text })), earlier })
          .catch((err) => { kit.spend(err.usd ?? 0); err.usd = 0; throw err; });
        kit.spend(w.usd);
        return { ...w, usd: 0 };
      } });
      // made_up: what the model tried to add and code took out or caught, however the case ended.
      done(c, judgeCustomize(c, r), { before: r.before, after: r.score, rounds: r.rounds, made_up: r.extra.length + r.dropped.length });
    }
  },
};

/** → { suite, pass, cases: [{ id, ok, must, problems, … }], stopped, usd, calls, tokens, seconds, models } */
export async function runSuite(suite, client, { cap, model = null } = {}) {
  const kit = metered(client, { cap, model }), rows = [], total = cases(suite).cases.length;
  let stopped = null;
  try { await run[suite](kit, (c, problems, extra = {}) => rows.push({ id: c.id, ok: !problems.length, must: !!c.must, problems, ...extra })); }
  catch (err) { if (typeof err?.usd === 'number') kit.spend(err.usd); stopped = err instanceof OverCap ? err.message : (await describeError(err)).text; }
  const ok = rows.filter((r) => r.ok).length;
  return { suite, pass: !stopped && rows.length === total && ok / total >= NEED[suite] && rows.every((r) => r.ok || !r.must), passed: ok, total, cases: rows, stopped,
    usd: Math.round(kit.m.usd * 1e6) / 1e6, calls: kit.m.calls, tokens: { in: kit.m.in, out: kit.m.out }, seconds: Math.round(kit.m.ms / 100) / 10, models: [...kit.m.models] };
}

// ---------- which version of a prompt last passed ----------

/** Changes with the prompt, the schema, the model, the settings or the cases: taken from the request itself. */
export async function fingerprint(suite) {
  let sent = null;
  const stop = async (p) => { sent = p; throw new Error('only looking'); };
  const spy = { messages: { create: stop, stream: (p) => ({ finalMessage: () => stop(p) }) }, beta: { messages: { create: stop } } };
  const profile = { about: '', stack: [], languages: [] };
  await { worldwide: () => checkWorldwide(spy, []), fit: () => scoreFit(spy, profile, []), customize: () => customizeResume(spy, { title: '', company: '', posting: '', resumes: [] }) }[suite]().catch(() => {});
  return crypto.createHash('sha256').update(JSON.stringify(sent)).update(read(`./${suite}.json`)).digest('hex').slice(0, 12);
}
export const readPassed = () => (fs.existsSync(PASSED) ? JSON.parse(fs.readFileSync(PASSED, 'utf8')) : {});
/** → [{ suite, state: 'passed' | 'changed' | 'never', at }] */
export async function check(passed = readPassed()) {
  return Promise.all(SUITES.map(async (suite) => ({ suite, at: passed[suite]?.at ?? null, state: !passed[suite] ? 'never' : passed[suite].fingerprint === await fingerprint(suite) ? 'passed' : 'changed' })));
}

const pct = (a, b) => `${Math.round((a / b) * 100)}%`;
export function summary(r) {
  const lines = [`${r.pass ? 'PASS' : 'FAIL'}  ${r.suite}: ${r.passed} of ${r.total} (${pct(r.passed, r.total)}, needs ${Math.round(NEED[r.suite] * 100)}% and every must case)`];
  for (const c of r.cases.filter((x) => !x.ok)) lines.push(`  ✗ ${c.id}${c.must ? ' (must)' : ''}: ${c.problems.join('; ')}`);
  if (r.suite === 'customize' && r.cases.length) {
    const lift = r.cases.filter((c) => Number.isFinite(c.before) && Number.isFinite(c.after)).map((c) => c.after - c.before);
    lines.push(`  ATS score: ${lift.length ? `${(lift.reduce((s, x) => s + x, 0) / lift.length).toFixed(1)} points higher on average` : 'not scored'}. Made up and caught by code: ${r.cases.reduce((s, c) => s + c.made_up, 0)}.`);
  }
  if (r.stopped) lines.push(`  ${r.stopped}`);
  lines.push(`  $${r.usd.toFixed(4)} · ${r.calls} requests · ${r.tokens.in} tokens in, ${r.tokens.out} out · ${r.calls ? (r.seconds / r.calls).toFixed(1) : 0} s a request · ${r.models.join(', ') || 'no model'}`);
  return lines.join('\n');
}

async function main(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) o[argv[i].slice(2)] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
  if (o.check) {
    for (const s of await check()) {
      const text = { passed: `passed on ${s.at?.slice(0, 10)}`, changed: `the prompt, model or cases changed since it passed on ${s.at?.slice(0, 10)}: run it again`, never: 'has not passed yet: npm run eval -- --suite ' + s.suite + ' --record' }[s.state];
      console.log(process.env.GITHUB_ACTIONS && s.state !== 'passed' ? `::warning title=AI evals::${s.suite}: ${text}` : `${s.suite}: ${text}`);
    }
    return;
  }
  const suites = !o.suite || o.suite === 'all' ? SUITES : [o.suite];
  if (suites.some((s) => !SUITES.includes(s))) throw new Error(`--suite is one of ${SUITES.join(', ')}, all`);
  const provider = o.provider ?? 'anthropic', cap = Number(o.cap ?? 2);
  if (!PROVIDERS[provider]) throw new Error(`--provider is one of ${Object.keys(PROVIDERS).join(', ')}`);
  if (!(cap > 0)) throw new Error('--cap is an amount in dollars');
  const env = `${provider.toUpperCase()}_API_KEY`, key = process.env[env] ?? (PROVIDERS[provider].local ? NO_KEY : '');
  if (!key) throw new Error(`Set ${env} for this command. Nothing was sent.`);
  const price = typeof o.price === 'string' ? o.price.split(',').map(Number) : null;
  if (price && !(price.length === 2 && price.every((n) => n >= 0))) throw new Error('--price is dollars per million tokens: in,out');
  const config = { provider, ...(typeof o.model === 'string' ? { fast: o.model, strong: o.model } : {}), ...(price ? { prices: Object.fromEntries(['fast', 'strong'].map((s) => [s, { in: price[0], out: price[1] }])) } : {}) };
  // Without a price nothing would count towards the cap.
  if (provider !== 'anthropic' && !PROVIDERS[provider].local) for (const m of new Set([config.fast ?? PROVIDERS[provider].fast, config.strong ?? PROVIDERS[provider].strong])) if (!priceOf(m, config)) throw new Error(`The price of ${m} is not known, so --cap could not hold. Add --price in,out (dollars per million tokens).`);
  if (provider !== 'anthropic') useProvider(config);
  const client = await makeClient(key), swap = provider === 'anthropic' && typeof o.model === 'string' ? o.model : null;
  let spent = 0, failed = false;
  const passed = readPassed();
  for (const s of suites) {
    const r = await runSuite(s, client, { cap: cap - spent, model: swap });
    spent += r.usd; failed ||= !r.pass;
    console.log(summary(r));
    if (typeof o.out === 'string') fs.appendFileSync(o.out, JSON.stringify(r) + '\n');
    // Only what the site itself sends can vouch for the site.
    if (o.record && r.pass && provider === 'anthropic' && !swap) passed[s] = { fingerprint: await fingerprint(s), at: new Date().toISOString(), passed: r.passed, total: r.total, usd: r.usd, models: r.models };
  }
  if (o.record) fs.writeFileSync(PASSED, JSON.stringify(passed, null, 1) + '\n');
  console.log(`Total: $${spent.toFixed(4)} of $${cap.toFixed(2)}.`);
  if (failed) process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2)).catch((err) => { console.error(err.message); process.exitCode = 1; });
