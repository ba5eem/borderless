#!/usr/bin/env node
// How much the closest-first order (#299) saves: node evals/semantic.ts <sample.json> [model dir]
// sample: [{ id, title, day, text }], real open roles with their descriptions. The orders see only the
// title, as the site does. A role counts as right for a seeker when its description, which no order
// sees, names at least three of their skills and at least a third of all the skills it names.
// Free and offline.

import fs from 'node:fs';
import { itemAt } from '../src/sure.ts';
import { createEmbedder, near } from '../../web/semantic/embed.ts';
import { piecesOf, termsOf, personVector, wordScore, rank } from '../../web/semantic/hybrid.ts';
import { skillsIn } from '../../web/skillwords.ts';
import { estimate, SONNET, HAIKU } from '../../web/claude.ts';
import type { Embedder } from '../../web/semantic/embed.ts';

/** A real open role with its description. */
export interface SampleRole { id: number; title: string; day: string; text: string }
/** What one order gives a seeker: right roles in the first 60, the share in the first 200, and how far down half of them are. */
export interface OrderScore { top60: number; recall200: number; forHalf: number }
type OrderName = 'newest' | 'words' | 'meaning' | 'both';
export interface SeekerResult { right: number; orders: Record<OrderName, OrderScore> }

/** Made-up seekers, in the words people use; not one of them lists a job title to look for. */
export const SEEKERS: Record<string, { about: string; stack: string[] }> = {
  'backend, JavaScript': { about: 'I build APIs and payment services with Node.js and PostgreSQL, eight years', stack: ['javascript', 'typescript', 'node.js', 'postgresql', 'react', 'aws', 'docker'] },
  'systems, Go': { about: 'I make distributed systems fast: high-throughput services in Go, Kafka and Kubernetes', stack: ['golang', 'kafka', 'kubernetes', 'aws', 'terraform', 'postgresql', 'redis'] },
  'data': { about: 'I turn raw data into tables people trust. SQL, Python, pipelines and dashboards', stack: ['sql', 'python', 'dbt', 'airflow', 'snowflake', 'tableau', 'looker'] },
  'machine learning': { about: 'I train and ship models, lately with large language models, in Python', stack: ['python', 'machine learning', 'llms', 'aws', 'kubernetes', 'sql'] },
  'infrastructure': { about: 'I keep servers up: Linux, Terraform, Kubernetes, monitoring and being on call', stack: ['linux', 'terraform', 'kubernetes', 'aws', 'docker', 'python', 'google cloud', 'azure'] },
  'sales': { about: 'I sell software to large companies and look after the accounts I win', stack: ['salesforce', 'hubspot', 'excel', 'negotiation', 'account management', 'forecasting', 'crm'] },
  'support': { about: 'I help customers by email and chat and write the articles that answer them first', stack: ['zendesk', 'intercom', 'customer support', 'troubleshooting', 'salesforce', 'jira'] },
};

export function load(dir: URL | string = new URL('../../web/semantic/model/', import.meta.url)) {
  const at = (f: string) => (dir instanceof URL ? new URL(f, dir) : `${dir}/${f}`), b = fs.readFileSync(at('vectors.bin'));
  return createEmbedder(JSON.parse(fs.readFileSync(at('words.json'), 'utf8')), b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
}

export function measure(sample: SampleRole[], model: Embedder): { roles: number; seekers: Record<string, SeekerResult> } {
  const roles = sample.filter((p) => p.text.length > 300).map((p) => ({ ...p, v: model.embed(p.title), named: skillsIn('', p.text).map(([k]) => k) }));
  const out: Record<string, SeekerResult> = {};
  for (const [name, s] of Object.entries(SEEKERS)) {
    const profile = { ...s, categories: [] }, terms = termsOf(profile), pieces = piecesOf(profile), v = personVector(pieces, model.embed, model.dim);
    const right = new Set(roles.filter((r) => { const n = r.named.filter((k) => terms.skills.has(k)).length; return n >= 3 && n >= r.named.length / 3; }).map((r) => r.id));
    const by = (f: (r: (typeof roles)[number]) => number) => [...roles].sort((a, b) => f(b) - f(a) || b.day.localeCompare(a.day) || a.id - b.id).map((r) => r.id);
    const orders = { newest: by(() => 0), words: by((r) => wordScore(r.title, terms).score), meaning: by((r) => (r.v && v ? near(v, r.v) : -1)), both: rank(roles, { pieces, v, terms }).map((r) => r.id) };
    out[name] = { right: right.size, orders: Object.fromEntries(Object.entries(orders).map(([k, ids]) => {
      const found = (n: number) => ids.slice(0, n).filter((id) => right.has(id)).length, half = Math.ceil(right.size / 2);
      let seen = 0;
      return [k, { top60: found(60), recall200: found(200) / right.size, forHalf: ids.findIndex((id) => right.has(id) && ++seen === half) + 1 }];
    })) as Record<OrderName, OrderScore> };
  }
  return { roles: roles.length, seekers: out };
}

if (process.argv[1]?.endsWith('semantic.ts')) {
  const m = measure(JSON.parse(fs.readFileSync(itemAt(process.argv, 2), 'utf8')), load(process.argv[3]));
  const names: OrderName[] = ['newest', 'words', 'meaning', 'both'], rows = Object.entries(m.seekers), mean = (f: (r: SeekerResult) => number) => rows.reduce((s, [, r]) => s + f(r), 0) / rows.length;
  console.log(`${m.roles} roles with a description\n\n| Seeker | Right | ${names.map((n) => `${n}: in first 60`).join(' | ')} | ${names.map((n) => `${n}: to find half`).join(' | ')} |`);
  for (const [n, r] of rows) console.log(`| ${n} | ${r.right} | ${names.map((o) => r.orders[o].top60).join(' | ')} | ${names.map((o) => r.orders[o].forHalf).join(' | ')} |`);
  console.log(`| mean | ${mean((r) => r.right).toFixed(0)} | ${names.map((o) => mean((r) => r.orders[o].top60).toFixed(1)).join(' | ')} | ${names.map((o) => mean((r) => r.orders[o].forHalf).toFixed(0)).join(' | ')} |`);
  console.log(`recall in the first 200: ${names.map((o) => `${o} ${(100 * mean((r) => r.orders[o].recall200)).toFixed(0)}%`).join(', ')}`);
  // What run.ts guesses a role costs: a location check, and a score for about half of them.
  const each = estimate(HAIKU, 3200, 250) + 0.5 * estimate(SONNET, 5600, 450);
  console.log(`cost to find half: ${names.map((o) => `${o} $${(each * mean((r) => r.orders[o].forHalf)).toFixed(2)}`).join(', ')}`);
}
