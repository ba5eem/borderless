// The addresses of the projects in a résumé (#566): only from the person's own files and answers, in all three places.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addressFact, addressOf, projectName, projectsIn, toldAddress, webUrl, withProjectLinks } from '../../web/project-links.ts';
import { docxLinks, textOf } from '../../web/documents.ts';
import { gather, onlyYours } from '../../web/customize.ts';
import { confirmedText } from '../../web/career.ts';
import { linksIn, resumeDocx, resumeText } from '../../web/resume-file.ts';
import { resumePdf } from '../../web/resume-pdf.ts';
import { pdfText } from '../../web/pdf-text.ts';
import { rowsOf } from '../../web/paper.ts';
import { GlobalWorkerOptions } from '../../web/vendor/pdfjs/pdf.js';
import type { ResumeParts } from '../../web/types.ts';

GlobalWorkerOptions.workerSrc = new URL('../../web/vendor/pdfjs/pdf.worker.js', import.meta.url).href;

const RESUME = (items: string[], links?: ResumeParts['links']): ResumeParts => ({ name: 'Jordan Sample', headline: '', contact: ['jordan@samplemail.org'], summary: '', experience: [], skills: [], education: [], other: [{ title: 'Selected projects', items }], ...(links ? { links } : {}) });
const TEXT = `Jordan Sample
github.com/jordan

Projects
Conspectus: a study app for nurses
https://conspectus.example.dev/app
Rate Watch - alerts for freight rates (https://github.com/jordan/rate-watch)
Atlas, a map of clinics built on Mapbox (mapbox.com)
Harbor: schedules for ferries`;

test('an address is a web address or nothing', () => {
  assert.equal(webUrl('conspectus.example.dev/app'), 'https://conspectus.example.dev/app');
  assert.equal(webUrl(' http://a.example:8080/x '), 'http://a.example:8080/x');
  for (const t of ['', 'javascript:alert(1)', 'mailto:a@b.example', 'ftp://a.example', 'data:text/html,x', 'conspectus', 'two words.com', 'https://user:pw@a.example', 'a@b.example', 'https://10.0.0.1/']) assert.equal(webUrl(t), null, t);
});

test('what a line calls its project', () => {
  assert.deepEqual(['Conspectus: a study app', 'Rate Watch - alerts', 'Foo (2024), a thing', 'Conspectus – a study app', 'Harbor'].map(projectName), ['Conspectus', 'Rate Watch', 'Foo', 'Conspectus', 'Harbor']);
  assert.deepEqual(projectsIn({ other: [{ title: 'Languages', items: ['English'] }, { title: 'Projects', items: ['Foo: see foo.example.dev', 'Bar: none'] }] }).map((p) => [p.name, p.shown]), [['Foo', true], ['Bar', false]]);
});

test('the address of a project is the one its own line gives; none is guessed', () => {
  const of = (name: string) => addressOf(name, [{ text: TEXT }], ['Conspectus', 'Rate Watch', 'Atlas', 'Harbor']);
  assert.equal(of('Conspectus'), 'https://conspectus.example.dev/app');
  assert.equal(of('Rate Watch'), 'https://github.com/jordan/rate-watch');
  assert.equal(of('Harbor'), null);
  assert.equal(of('Jordan'), null, 'a profile is no project');
  assert.equal(addressOf('Atlas', [{ text: 'Atlassian tools: https://x.example.com/' }]), null, 'a name inside another word');
  // Two on one line: each keeps its own, and what is not clear is not known.
  const line = 'Harbor and Beacon: https://one.example.com/ https://two.example.com/';
  assert.equal(addressOf('Harbor', [{ text: line }], ['Harbor', 'Beacon']), null);
  // Behind words: the name itself, “Live demo” after it, and words that name something else.
  const links = [{ text: 'Harbor', url: 'https://h.example.com/', line: 'Harbor and Beacon' }, { text: 'Live demo', url: 'https://b.example.com/', line: 'Beacon: lights' }, { text: 'Mapbox', url: 'https://mapbox.example.com/', line: 'Atlas on Mapbox' }];
  assert.deepEqual(['Harbor', 'Beacon', 'Atlas'].map((n) => addressOf(n, [{ text: '', links }], ['Harbor', 'Beacon', 'Atlas'])), ['https://h.example.com/', 'https://b.example.com/', null]);
});

test('the links of a draft: yours are kept, one the AI made up or put with the wrong project is not', () => {
  const r = RESUME(['Conspectus: a study app', 'Rate Watch: alerts', 'Harbor: schedules'], [{ text: 'Conspectus', url: 'https://conspectus.app/' }, { text: 'Harbor', url: 'https://conspectus.example.dev/app' }, { text: 'Jordan Sample', url: 'https://github.com/jordan' }]);
  assert.deepEqual(withProjectLinks(r, [{ text: TEXT }]).links, [{ text: 'Conspectus', url: 'https://conspectus.example.dev/app' }, { text: 'Rate Watch', url: 'https://github.com/jordan/rate-watch' }]);
  assert.equal(withProjectLinks(RESUME(['Harbor: schedules'], [{ text: 'Harbor', url: 'https://harbor.example.com/' }]), [{ text: TEXT }]).links, undefined);
  // An address a few lines under the name is not sure by rule; the AI read it, and it is really there.
  const far = 'Projects\nHarbor\nSchedules for ferries\nUsed by three ports\nSee https://ferries.example.com/ for more';
  assert.equal(addressOf('Harbor', [{ text: far }]), null);
  assert.deepEqual(withProjectLinks(RESUME(['Harbor: schedules'], [{ text: 'Harbor', url: 'https://ferries.example.com' }]), [{ text: far }]).links, [{ text: 'Harbor', url: 'https://ferries.example.com/' }]);
  // What you typed wins, and is there for the next one.
  const [about, text] = addressFact('Harbor', 'https://harbor.example.org/'), career = { skills: {}, facts: { x: { about, text, at: '' } } };
  assert.equal(toldAddress(career, 'Harbor'), 'https://harbor.example.org/');
  assert.match(confirmedText(career), /Harbor: https:\/\/harbor\.example\.org\//);
  assert.deepEqual(withProjectLinks(RESUME(['Harbor: schedules']), [{ text: TEXT }], career).links, [{ text: 'Harbor', url: 'https://harbor.example.org/' }]);
  // The checks after the draft leave them in, but not one whose line went.
  assert.deepEqual(onlyYours(RESUME(['Conspectus: an app'], [{ text: 'Conspectus', url: 'https://conspectus.example.dev/app' }, { text: 'Gone', url: 'https://gone.example.com/' }]), TEXT).resume.links, [{ text: 'Conspectus', url: 'https://conspectus.example.dev/app' }]);
});

test('a project is a link in the Word file, the PDF and the page, and the words are what they were', async () => {
  const items = ['Rate Watch: alerts for freight rates, and Rate Watcher', 'Harbor: schedules'], r = RESUME(items, [{ text: 'Rate Watch', url: 'https://rates.example.com/a?b=(1)&c=2' }]), plain = RESUME(items);
  assert.deepEqual(linksIn(items[0], r.links).map((l) => [l.at, l.text]), [[0, 'Rate Watch']]);
  assert.deepEqual(linksIn('Rates', [{ text: 'Rate', url: 'https://a.example.com/' }]), [], 'not inside a word');
  assert.deepEqual(linksIn('Rate', [{ text: 'Rate', url: 'javascript:alert(1)' }]), []);
  const doc = resumeDocx(r), xml = Buffer.from(doc).toString('utf8');
  assert.match(xml, /<w:hyperlink r:id="rLink2"[^>]*><w:r>.*?>Rate Watch<\/w:t><\/w:r><\/w:hyperlink>/);
  assert.match(xml, /Id="rLink2"[^>]*Target="https:\/\/rates\.example\.com\/a\?b=\(1\)&amp;c=2" TargetMode="External"/);
  const read = async (d: Uint8Array) => textOf('r.docx', d.buffer as ArrayBuffer);
  assert.equal(await read(doc), await read(resumeDocx(plain)));
  assert.equal(resumeText(r), resumeText(plain));
  const pdf = Buffer.from(resumePdf(r)).toString('latin1'), rects = [...pdf.matchAll(/\/Rect \[(\S+) \S+ (\S+) \S+\][^>]*\/URI \(https/g)];
  assert.equal(rects.length, 1, 'two words, one link');
  assert.ok(+rects[0][2] - +rects[0][1] > 45);
  const row = rowsOf({ resume: r }).find((x) => x.bits[0].text === items[0]);
  assert.deepEqual(row?.bits[0].links, r.links);
  // Uploaded again, the file gives the address back.
  const files = Buffer.from(doc).toString('utf8'), part = (n: string) => files.slice(files.indexOf(n) + n.length);
  const back = docxLinks(part('word/document.xml'), part('word/_rels/document.xml.rels'));
  assert.deepEqual(back, [{ text: 'Rate Watch', url: 'https://rates.example.com/a?b=(1)&c=2', line: items[0] }]);
});

test('addresses behind words in an uploaded file are read: links, fields, and a line that is only “Live demo”', async () => {
  const run = (t: string) => `<w:r><w:t>${t}</w:t></w:r>`, p = (x: string) => `<w:p>${x}</w:p>`;
  const xml = [p(run('Conspectus: a study app')), p(`<w:hyperlink r:id="r1">${run('Live demo')}</w:hyperlink>`),
    p(`<w:fldSimple w:instr=" HYPERLINK &quot;https://b.example.com/?a=1&amp;b=2&quot; ">${run('Beacon')}</w:fldSimple>${run(': lights')}`),
    p(`<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> HYPERLINK "https://h.example.com/" </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${run('Harbor')}<w:r><w:fldChar w:fldCharType="end"/></w:r>`),
    p(`<w:hyperlink r:id="r2">${run('Write to me')}</w:hyperlink><w:hyperlink w:anchor="top">${run('Up')}</w:hyperlink>`)].join('');
  const rels = '<Relationship Id="r1" Target="https://conspectus.example.dev/?x=1&amp;y=2" TargetMode="External"/><Relationship Id="r2" Target="mailto:a@b.example"/>';
  const links = docxLinks(xml, rels);
  assert.deepEqual(links.map((l) => l.url), ['https://conspectus.example.dev/?x=1&y=2', 'https://b.example.com/?a=1&b=2', 'https://h.example.com/']);
  assert.equal(links[0].line, 'Conspectus: a study app');
  assert.deepEqual(['Conspectus', 'Beacon', 'Harbor'].map((n) => addressOf(n, [{ text: '', links }], ['Conspectus', 'Beacon', 'Harbor'])), links.map((l) => l.url));
  const pdf = await pdfText('r.pdf', resumePdf(RESUME(['Rate Watch: alerts for freight rates'], [{ text: 'Rate Watch', url: 'https://rates.example.com/' }])).buffer as ArrayBuffer);
  assert.deepEqual(pdf.links.map((l) => l.url), ['https://rates.example.com/']);
  assert.equal(addressOf('Rate Watch', [pdf]), 'https://rates.example.com/');
});

test('the links go to the AI with their résumé, also when the same text comes twice', () => {
  const link = { text: 'Harbor', url: 'https://h.example.com/', line: 'Harbor: schedules' };
  const { resumes } = gather([{ name: 'a.docx', text: 'Harbor: schedules' }, { name: 'a.pdf', text: 'Harbor:  schedules', links: [link] }, { name: 'b', text: 'Other', links: [] }]);
  assert.deepEqual(resumes, [{ name: 'a.docx', text: 'Harbor: schedules', links: [link] }, { name: 'b', text: 'Other' }]);
});
