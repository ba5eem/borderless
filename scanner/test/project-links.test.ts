// The addresses of the projects in a résumé (#566): only from the person's own files and answers, in all three places.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addressFact, addressOf, maybeAddress, noAddressFact, projectsIn, strangeAddresses, toldAddress, webUrl, withProjectLinks } from '../../web/project-links.ts';
import { docxLinks, textOf } from '../../web/documents.ts';
import { gather, notInResume, onlyYours } from '../../web/customize.ts';
import { confirmedText } from '../../web/career.ts';
import { linksIn, ownLink, projectName, resumeDocx, resumeText } from '../../web/resume-file.ts';
import { resumePdf } from '../../web/resume-pdf.ts';
import { pdfText } from '../../web/pdf-text.ts';
import { rowsOf } from '../../web/paper.ts';
import { GlobalWorkerOptions } from '../../web/vendor/pdfjs/pdf.js';
import type { ResumeParts } from '../../web/types.ts';

GlobalWorkerOptions.workerSrc = new URL('../../web/vendor/pdfjs/pdf.worker.js', import.meta.url).href;

const RESUME = (items: string[], links?: ResumeParts['links']): ResumeParts => ({ name: 'Jordan Sample', headline: '', contact: ['jordan@samplemail.org'], summary: '', experience: [], skills: [], education: [], other: [{ title: 'Selected projects', items }], ...(links ? { links } : {}) });
const words = (s: string) => s.toLowerCase().replace(/[^a-z ]/g, '');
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

const under = (...lines: string[]) => [{ text: ['Jordan Sample', 'Projects', ...lines].join('\n') }];
/** Words in an uploaded file that are a link. */
const linked = (line: string, text: string, url: string) => [{ text: `Projects\n${line}`, links: [{ text, url, line }] }];

test('the address of a project is the one its own line surely gives', () => {
  const of = (name: string) => addressOf(name, [{ text: TEXT }], ['Conspectus', 'Rate Watch', 'Atlas', 'Harbor']);
  assert.deepEqual(['Conspectus', 'Rate Watch', 'Atlas', 'Harbor', 'Jordan'].map(of), ['https://conspectus.example.dev/app', 'https://github.com/jordan/rate-watch', null, null, null]);
  const yes: [line: string[], url: string][] = [[['Harbor (ferries.example.com): schedules'], 'https://ferries.example.com/'], [['Harbor | https://ferries.example.com | React'], 'https://ferries.example.com/'],
    [['Harbor: schedules. Live demo: ferries.example.com'], 'https://ferries.example.com/'], [['- Harbor: schedules', 'Live: ferries.example.com'], 'https://ferries.example.com/'],
    [['Harbor: schedules for ferries https://harbor.example.com'], 'https://harbor.example.com/'], [['1. Harbor - schedules (github.com/jordan/harbor)'], 'https://github.com/jordan/harbor']];
  for (const [lines, url] of yes) assert.equal(addressOf('Harbor', under(...lines)), url, lines.join(' / '));
  for (const [line, text] of [['Harbor: schedules', 'Harbor'], ['Harbor: schedules – Live demo', 'Live demo'], ['Harbor (GitHub): schedules', 'GitHub']]) assert.equal(addressOf('Harbor', linked(line, text, 'https://f.example.com/x/')), 'https://f.example.com/x/', line);
});

test('an address of something else on the line of a project is never its link, only offered', () => {
  const no: [lines: string[], offered: string | null][] = [
    [['Atlas: a route planner, uses data from openstreetmap.org'], 'https://openstreetmap.org/'], [['Atlas: a route planner (openstreetmap.org)'], 'https://openstreetmap.org/'],
    [['Atlas: a route planner, uses data from', 'openstreetmap.org'], 'https://openstreetmap.org/'], [['Atlas: a front for atlas.example.com'], 'https://atlas.example.com/'],
    [['Atlas: notes on MongoDB Atlas (atlas.mongodb.com)'], 'https://atlas.mongodb.com/'], [['Atlas: a fork of github.com/someone/atlas'], 'https://github.com/someone/atlas'],
    [['Atlas: a map built with the OSM website: openstreetmap.org'], 'https://openstreetmap.org/'], [['Atlas – openstreetmap.org viewer'], 'https://openstreetmap.org/'],
    [['Atlas Copco, Sweden (atlascopco.com)'], null], [['Atlas Mobile: https://atlas.example.com'], null], [['Borealis: a fork, https://github.com/someone/atlas'], null], [['Atlassian tools: https://atlas.example.com'], null],
    [['Atlas: a map, github.com/jordan'], null], [['Harbor and Atlas: https://one.example.com'], null]];
  for (const [lines, offered] of no) {
    assert.equal(addressOf('Atlas', under(...lines)), null, lines.join(' / '));
    assert.equal(maybeAddress('Atlas', under(...lines)), offered, lines.join(' / '));
  }
  // Behind words: what they say is what the link is about. Words that were not found say nothing.
  const line = 'Atlas: a map of clinics built on Mapbox';
  for (const text of ['Mapbox', 'on Mapbox', '', 'a map']) assert.equal(addressOf('Atlas', linked(line, text, 'https://www.mapbox.com/')), null, text);
  assert.equal(addressOf('Atlas', linked('Atlas: made with the OSM website', 'website', 'https://openstreetmap.org/')), null);
  assert.equal(addressOf('Atlas', linked('Atlas Mobile: an app', 'Atlas Mobile', 'https://mobile.example.com/')), null);
  assert.equal(addressOf('Notes', linked('Borealis: exports to Notes', 'Notes', 'https://notes.example.com/'), ['Notes', 'Borealis']), null);
  // An employer or a tool of the same name, outside the projects.
  assert.equal(addressOf('Atlas', [{ text: 'Projects\nAtlas: a map\nWork Experience\nAtlas, Sweden (atlas.example.se)' }]), null);
  assert.equal(addressOf('Atlas', [{ text: 'Experience\nAtlas, Sweden\nProjects\nAtlas: a map', links: [{ text: 'Atlas', url: 'https://atlas.example.se/', line: 'Atlas, Sweden' }] }]), null);
});

test('one project is never linked to another whose name begins the same', () => {
  const items = ['Atlas Mobile: the phone app, made after Atlas', 'Atlas: a map'], of = (sources: { text: string }[]) => { const r = withProjectLinks(RESUME(items), sources); return items.map((x) => linksIn(x, ownLink('Projects', x, r.links)).map((l) => [l.text, l.href])); };
  assert.deepEqual(of(under('Atlas: a map https://atlas.example.com', 'Atlas Mobile: the phone app')), [[], [['Atlas', 'https://atlas.example.com/']]]);
  assert.deepEqual(of(linked('Atlas Mobile: app', 'Atlas Mobile', 'https://mobile.example.com/')), [[['Atlas Mobile', 'https://mobile.example.com/']], []]);
  // The same in all three places.
  const both = RESUME(items, [{ text: 'Atlas', url: 'https://atlas.example.com/' }, { text: 'Atlas Mobile', url: 'https://mobile.example.com/' }]), one = RESUME(items, [{ text: 'Atlas', url: 'https://atlas.example.com/' }]);
  const word = (r: ResumeParts) => { const x = Buffer.from(resumeDocx(r)).toString('utf8'); return [...x.matchAll(/<w:hyperlink r:id="(\w+)".*?<w:t[^>]*>([^<]*)/g)].map((m) => [m[2], new RegExp(`Id="${m[1]}"[^>]*Target="([^"]*)"`).exec(x)?.[1]]).slice(1); };
  const pdf = (r: ResumeParts) => [...Buffer.from(resumePdf(r)).toString('latin1').matchAll(/URI \((http[^)]*)/g)].map((m) => m[1]);
  const page = (r: ResumeParts) => rowsOf({ resume: r }).flatMap((x) => x.bits[0].links ?? []).map((l) => [l.text, l.url]);
  const mobile = ['Atlas Mobile', 'https://mobile.example.com/'], atlas = ['Atlas', 'https://atlas.example.com/'];
  assert.deepEqual([word(both), page(both), pdf(both)], [[mobile, atlas], [mobile, atlas], [mobile[1], atlas[1]]]);
  assert.deepEqual([word(one), page(one), pdf(one)], [[atlas], [atlas], [atlas[1]]]);
  // Only in the part with the projects.
  assert.equal(ownLink('Volunteering', 'Atlas: helped', one.links), undefined);
});

test('the links of a draft: one the AI made up, or that is not sure, is not used', () => {
  const r = RESUME(['Conspectus: a study app', 'Rate Watch: alerts', 'Harbor: schedules'], [{ text: 'Conspectus', url: 'https://conspectus.app/' }, { text: 'Harbor', url: 'https://conspectus.example.dev/app' }, { text: 'Jordan Sample', url: 'https://github.com/jordan' }]);
  assert.deepEqual(withProjectLinks(r, [{ text: TEXT }]).links, [{ text: 'Conspectus', url: 'https://conspectus.example.dev/app' }, { text: 'Rate Watch', url: 'https://github.com/jordan/rate-watch' }]);
  const osm = under('Atlas: a route planner, uses data from openstreetmap.org');
  assert.equal(withProjectLinks(RESUME(['Atlas: a route planner'], [{ text: 'Atlas', url: 'https://openstreetmap.org/' }]), osm).links, undefined);
  // Of two that are sure, the one the AI chose.
  const two = under('Harbor | harbor.example.com | github.com/jordan/harbor');
  assert.equal(addressOf('Harbor', two), 'https://harbor.example.com/');
  assert.equal(withProjectLinks(RESUME(['Harbor: schedules'], [{ text: 'Harbor', url: 'https://github.com/jordan/harbor' }]), two).links?.[0].url, 'https://github.com/jordan/harbor');
  // A line that already says something else's address still asks for its own.
  assert.deepEqual(projectsIn({ other: [{ title: 'Projects', items: ['Atlas: data from openstreetmap.org', 'Harbor (harbor.example.com)'] }] }).map((p) => p.shown), [false, true]);
  // An address the AI writes into the text itself is named like any other thing your résumés do not say.
  assert.deepEqual(strangeAddresses('Atlas (atlas.com), jordan@samplemail.org, www.github.com/jordan/', [{ text: TEXT }]), ['atlas.com']);
  assert.ok(notInResume(RESUME(['Harbor: schedules (harbor.com)']), TEXT).includes('the address harbor.com'));
  assert.ok(!notInResume(RESUME(['Harbor: schedules (harbor.com)']), TEXT, '', [TEXT], [{ text: TEXT, links: [{ text: 'Harbor', url: 'https://harbor.com/', line: 'Harbor' }] }]).some((x) => /address/.test(x)));
});

test('what you said about an address wins: the one you typed, and that there is none', () => {
  const say = ([about, text]: [string, string]) => ({ skills: {}, facts: { x: { about, text, at: '' } } });
  const typed = say(addressFact('Harbor', 'https://harbor.example.org/')), none = say(noAddressFact('Conspectus'));
  assert.equal(toldAddress(typed, 'Harbor'), 'https://harbor.example.org/');
  assert.equal(toldAddress(typed, 'Harbor Mobile'), null);
  assert.match(confirmedText(typed), /Harbor: https:\/\/harbor\.example\.org\//);
  assert.deepEqual(withProjectLinks(RESUME(['Harbor: schedules']), [{ text: TEXT }], typed).links, [{ text: 'Harbor', url: 'https://harbor.example.org/' }]);
  assert.equal(toldAddress(none, 'Conspectus'), 'none');
  assert.equal(confirmedText(none), '', 'nothing of it goes to an AI');
  assert.equal(withProjectLinks(RESUME(['Conspectus: a study app'], [{ text: 'Conspectus', url: 'https://conspectus.example.dev/app' }]), [{ text: TEXT }], none).links, undefined, 'it does not come back by itself');
  // The checks after the draft leave links in, but not one whose line went.
  assert.deepEqual(onlyYours(RESUME(['Conspectus: an app'], [{ text: 'Conspectus', url: 'https://conspectus.example.dev/app' }, { text: 'Gone', url: 'https://gone.example.com/' }]), TEXT).resume.links, [{ text: 'Conspectus', url: 'https://conspectus.example.dev/app' }]);
});

test('a project is a link in the Word file, the PDF and the page, and the words are what they were', async () => {
  const items = ['Rate Watch: alerts, more than Rate Watch One', 'Harbor: schedules'], r = RESUME(items, [{ text: 'Rate Watch', url: 'https://rates.example.com/a?b=(1)&c=2' }]), plain = RESUME(items);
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
  const text = 'Projects\nConspectus: a study app\nLive demo\nBeacon: lights\nHarbor\nWrite to meUp';
  assert.deepEqual(['Conspectus', 'Beacon', 'Harbor'].map((n) => addressOf(n, [{ text, links }], ['Conspectus', 'Beacon', 'Harbor'])), links.map((l) => l.url));
});

test('a link in a PDF: the words under it are found from where it is, and decide whose it is', async () => {
  const up = async (items: string[], links: ResumeParts['links']) => pdfText('r.pdf', resumePdf(RESUME(items, links)).buffer as ArrayBuffer);
  const rate = await up(['Rate Watch: alerts for freight rates', 'Harbor: schedules'], [{ text: 'Rate Watch', url: 'https://rates.example.com/' }]);
  assert.deepEqual(rate.links.map((l) => [words(l.text), l.url]), [['rate watch', 'https://rates.example.com/']]);
  assert.equal(addressOf('Rate Watch', [rate], ['Rate Watch', 'Harbor']), 'https://rates.example.com/');
  // The same page with the link moved onto other words of the line.
  const raw = Buffer.from(resumePdf(RESUME(['Atlas: a map of clinics built on Mapbox'], [{ text: 'Atlas', url: 'https://mapbox.example.com/' }]))).toString('latin1');
  const moved = raw.replace(/\/Rect \[(\S+) (\S+) (\S+) (\S+)\]([^>]*mapbox)/, (_, a, b, c, d, rest) => { return `/Rect [217 ${b} 254 ${d}]`.padEnd(`/Rect [${a} ${b} ${c} ${d}]`.length) + rest; });
  assert.notEqual(moved, raw);
  const map = await pdfText('r.pdf', new Uint8Array(Buffer.from(moved, 'latin1')).buffer);
  assert.match(map.links[0].text, /^(?:on )?Mapbox$/);
  assert.equal(addressOf('Atlas', [map]), null);
  assert.equal(maybeAddress('Atlas', [map]), null, 'its words say that it is something else');
  const lost = { ...map, links: map.links.map((l) => ({ ...l, text: '' })) };
  assert.deepEqual([addressOf('Atlas', [lost]), maybeAddress('Atlas', [lost])], [null, 'https://mapbox.example.com/'], 'words not found: only asked');
});

test('the links go to the AI with their résumé, also when the same text comes twice', () => {
  const link = { text: 'Harbor', url: 'https://h.example.com/', line: 'Harbor: schedules' };
  const { resumes } = gather([{ name: 'a.docx', text: 'Harbor: schedules' }, { name: 'a.pdf', text: 'Harbor:  schedules', links: [link] }, { name: 'b', text: 'Other', links: [] }]);
  assert.deepEqual(resumes, [{ name: 'a.docx', text: 'Harbor: schedules', links: [link] }, { name: 'b', text: 'Other' }]);
});
