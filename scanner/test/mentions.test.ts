// Whether a text names a thing (web/mentions.ts, #468), and the names it has that its source does not.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capitalNouns, mentions, unnamed } from '../../web/mentions.ts';

/** Whether this text names each of these. */
const names = (text: string, yes: string[], no: string[] = []) => { const has = mentions(text); for (const x of yes) assert.equal(has(x), true, `“${x}” in “${text}”`); for (const x of no) assert.equal(has(x), false, `no “${x}” in “${text}”`); };

test('whole words only', () => {
  names('The fix was applied. I know JavaScript.', ['JavaScript'], ['SAP', 'Java', 'Script']);
  names('It’s as we said', [], ['SAS']);
  names('', [], ['Go', '', '…']);
});

test('the usual ways to write one name are the same name', () => {
  names('Built with ReactJS, NodeJS and k8s on Amazon Web Services', ['React', 'React.js', 'Node.js', 'Kubernetes', 'AWS']);
  names('PostgreSQL 14, TypeScript, golang', ['Postgres', 'SQL', 'TS', 'Go', 'PostgreSQL 16']);
  names('RESTful API, pipelines for CI/CD', ['REST APIs', 'CICD', 'pipeline']);
  names('NoSQL stores', ['NoSQL'], ['SQL']);
  names('C++ and C#', ['cpp', 'C#'], ['C']);
  names('ASP.NET services', ['ASP.NET']);
  names('mail me at jo@shop.net', [], ['.NET']);
});

test('a name that is also an everyday word counts only where it is meant as the name', () => {
  names('I react to it, and go live for the rest of the team', [], ['React', 'Go', 'REST']);
  names('Skills: react, go, rust', ['React', 'Go', 'Rust']);
  names('React quickly when a customer writes', [], ['React']);
  names('React components for the shop', ['React']);
  names('Go-to-market plans', [], ['Go']);
  names('Services in Go and R', ['Go', 'R']);
  names('Grade C in school, J. R. Smith', [], ['R']);
});

test('a name may be broken over two lines, not over a comma, a bullet or a sentence', () => {
  names('We use machine\nlearning', ['Machine learning']);
  names('the machine, learning to cook', [], ['Machine learning']);
  names('Runs on the machine. Learning is fun', [], ['Machine learning']);
});

test('a name of several things is there when each of them is', () => {
  names('Git daily, GitHub for reviews', ['Git and GitHub', 'Git (GitHub)'], ['Git and GitLab']);
  names('CI/CD in GitHub Actions', ['CI/CD (GitHub Actions)']);
});

test('accents and wide letters do not hide a name', () => { names('Café ＡＷＳ', ['Cafe', 'AWS']); });

const source = mentions('Backend engineer at Acme. Node.js, PostgreSQL.');
test('names and credentials that the source lacks, in the words of the text, each once', () => {
  assert.deepEqual(unnamed('I built APIs in Node.js at Acme, and led SAP work. Later more SAP.', source), ['APIs', 'SAP']);
  assert.deepEqual(unnamed('Built billing services for Umbrella Health, with GraphQL.', source), ['Umbrella Health', 'GraphQL']);
  assert.deepEqual(unnamed('Certified to do this in March.', source), ['Certified'], 'a claim, whatever its letters; a month is not one');
  assert.deepEqual(unnamed('Improved the service. Then wrote tests.', source), [], 'a capital at the start of a sentence says nothing');
  assert.deepEqual(unnamed('PostgreSQL/MySQL', source), ['MySQL'], 'only the half that is new');
});

test('in a headline every word that is not filler claims something', () => {
  assert.deepEqual(unnamed('Senior backend engineer with over 5 years', source, { headline: true }), ['Senior']);
  assert.deepEqual(unnamed('Passionate data scientist', source, { headline: true }), ['data scientist']);
});

test('German writes every noun with a capital, so there a capital alone says nothing', () => {
  const de = 'Ich arbeite mit dem Team und der Leitung für die Kunden bei Acme, von Montag bis Freitag und mit SAP.';
  assert.equal(capitalNouns(de), true);
  assert.equal(capitalNouns('I work with the team for our customers.'), false);
  assert.deepEqual(unnamed(de, source, { nouns: true }), ['SAP']);
});
