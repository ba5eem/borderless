// Look ahead (#262), what to prepare (#263), documents and the job workspace (#264, #267) and the
// applications timeline (#267).
import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { usualShares, yearOf, aheadList, monthsAhead } from '../../web/season.ts';
import { prepIdeas } from '../../web/prepare.ts';
import { textOf, docxText, unzipOne, guessKind, noContact, tidy } from '../../web/documents.ts';
import { suggestDetails } from '../../web/apply/details.ts';
import { wordFile } from './word-file.ts';
import { matchSkills, scanResume } from '../../web/workspace.ts';
import { timelineModel } from '../../web/timeline.ts';
import { validateBackup, mergeKv, summarize } from '../../web/backup.ts';
import { part } from './make.ts';

const co = (name: string, monthTotals: number[] | null, x = {}): any => ({ id: name.toLowerCase(), name, monthTotals, ...x });

test('look ahead: a month that is busy for one employer, not for everyone', () => {
  const months = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`);
  assert.deepEqual(monthsAhead(months)[0], { i: 0, ym: '2027-01', from: '2026-01' });
  // Every employer's December is high (older roles have closed): that alone is not a season.
  const base = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 12];
  const spring = co('Spring', [0, 0, 9, 8, 0, 0, 0, 0, 0, 0, 1, 6]);
  const all = [spring, ...['A', 'B', 'C', 'D'].map((n) => co(n, base)), co('Tiny', [0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0]), co('Page', null)];
  const usual = usualShares(all)!;
  assert.ok(Math.abs(usual.reduce((a, b) => a + b) - 1) < 1e-9);
  assert.deepEqual(yearOf(spring, usual)!.busy.map((m) => m.i).sort(), [2, 3]);
  assert.deepEqual(yearOf(all[1], usual)!.busy.filter((m) => m.i === 11), [], 'the common December is not called busy');
  assert.equal(yearOf(co('Tiny', [0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0]), usual), null, 'too little to say');
  const march = aheadList(all, usual, 2);
  assert.equal(march[0].c.name, 'Spring');
  assert.ok(march[0].busy && !march[1].busy);
  assert.equal(usualShares([co('Page', null)]), null);
});

test('what to prepare follows the roles you look for, their news and what you know', () => {
  const c: any = { name: 'Acme', site: 'https://acme.test', culture: 'https://acme.test/about', tech: ['React', 'Kafka'], cats: {} };
  const d: any = { news: [{ title: 'Acme ships v2', url: 'https://acme.test/v2', day: '2026-12-01' }], open: [{ title: 'React Engineer', cats: ['swe'] }, { title: 'Support Specialist', cats: ['csup'] }, { title: 'Support Agent', cats: ['csup'] }] };
  const dev = prepIdeas(c, d, { categories: ['swe'], stack: ['react'] });
  assert.match(dev.find((x) => x.key === 'project')!.title, /Software Engineering/);
  assert.match(dev.find((x) => x.key === 'show')!.text, /React/);
  assert.match(dev.find((x) => x.key === 'gap')!.text, /Kafka/);
  assert.ok(dev.some((x) => x.key === 'oss') && dev.some((x) => x.key === 'news'));
  const support = prepIdeas({ ...c, tech: [] }, d, { categories: ['csup'], stack: [] });
  assert.match(support.find((x) => x.key === 'project')!.text, /customers ask/);
  assert.ok(!support.some((x) => x.key === 'oss'));
  // Nothing known: still something to do, and no broken links.
  const bare = prepIdeas(part({ name: 'Bare' }), null, null);
  assert.ok(bare.length >= 2 && bare.every((x) => x.text && (!x.url || /^https:/.test(x.url))));
});

/** A zip with one file, as Word writes it (deflated) or stored. */
function zip(name: string, text: string, { deflate = true } = {}) {
  const n = Buffer.from(name), raw = Buffer.from(text), data = deflate ? deflateRawSync(raw) : raw;
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(deflate ? 8 : 0, 8); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(n.length, 26);
  const cd = Buffer.alloc(46); cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(deflate ? 8 : 0, 10); cd.writeUInt32LE(data.length, 20); cd.writeUInt32LE(raw.length, 24); cd.writeUInt16LE(n.length, 28);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + n.length, 12); end.writeUInt32LE(30 + n.length + data.length, 16);
  return new Uint8Array(Buffer.concat([local, n, data, cd, n, end]));
}

test('the page header and footer of a Word file are read: the header first, and nothing twice (#469)', async () => {
  const read = (x: Parameters<typeof wordFile>[0]) => textOf('cv.docx', wordFile(x).buffer), body = ['Experience', 'Support Lead, Acme, 2019 - 2024'];
  const contact = 'maria.cruz@example.org | +63 917 555 0100 | linkedin.com/in/mariacruz';
  const text = await read({ body, header: { default: ['Maria Cruz', contact] }, footer: { default: ['References on request', 'Page 1 of 2', '2'] } });
  assert.equal(text, `Maria Cruz\n${contact}\nExperience\nSupport Lead, Acme, 2019 - 2024\nReferences on request`);
  assert.deepEqual(suggestDetails({}, [{ name: 'cv.docx', text }], null).values, { firstName: 'Maria', lastName: 'Cruz', email: 'maria.cruz@example.org', phone: '+63 917 555 0100', linkedin: 'linkedin.com/in/mariacruz' });
  // The same on a first page and the others, and again at the top of the page or in the footer: once.
  assert.equal(await read({ body: ['Maria Cruz', ...body], titlePage: true, header: { default: ['Maria Cruz'], first: ['Maria Cruz', contact] }, footer: { default: [contact] } }), `Maria Cruz\n${contact}\nExperience\nSupport Lead, Acme, 2019 - 2024`);
  // What Word keeps but shows on no page is not in it.
  assert.equal(await read({ body, header: { first: ['Old Name'], even: ['Old Name'], default: ['Maria Cruz'] } }), 'Maria Cruz\nExperience\nSupport Lead, Acme, 2019 - 2024');
  // A text box is in the file twice, the second time for old versions of Word.
  const box = '<w:p><w:r><w:t>Maria Cruz</w:t></w:r></w:p>';
  assert.equal(await read({ body: ['Experience'], header: { default: `<w:p><mc:AlternateContent><mc:Choice>${box}</mc:Choice><mc:Fallback>${box}</mc:Fallback></mc:AlternateContent></w:p>` } }), 'Maria Cruz\nExperience');
  assert.deepEqual([text, 'Experience\nAcme, 2019 - 2024', 'Call (415) 555-2671', 'me@x.org'].map(noContact), [false, true, false, false]);
});

test('text comes out of Word and text files; a PDF or a broken file gives none', async () => {
  const xml = '<w:document><w:body><w:p><w:r><w:t>Jo &amp; Co</w:t></w:r></w:p><w:p><w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr><w:r><w:t xml:space="preserve">Built </w:t></w:r><w:r><w:t>APIs &#8212; fast</w:t></w:r></w:p></w:body></w:document>';
  assert.equal(docxText(xml), 'Jo & Co\n- Built APIs — fast');
  for (const deflate of [true, false]) assert.equal(await textOf('cv.DOCX', zip('word/document.xml', xml, { deflate }).buffer), 'Jo & Co\n- Built APIs — fast');
  assert.equal(await textOf('cv.txt', new TextEncoder().encode('a  \r\nb\r\n\r\n\r\n\r\nc').buffer), 'a\nb\n\nc');
  assert.equal(await textOf('cv.pdf', new Uint8Array([1, 2, 3]).buffer), '');
  assert.equal(await textOf('cv.docx', new Uint8Array(10).buffer), '');
  await assert.rejects(unzipOne(zip('a', 'x'.repeat(5000)).buffer, 'a', 1000), /too large/);
  assert.equal(guessKind('Acme cover letter.docx'), 'cover');
  assert.equal(guessKind('cv-2026.pdf'), 'resume');
  assert.equal(tidy(null), '');
});

test('skills the posting names, and which of them the résumé names', () => {
  const m = matchSkills({ title: 'React Engineer', posting: 'We use PostgreSQL and Docker. Kubernetes is a plus.', resume: 'Skills: React, Postgres' });
  assert.deepEqual(m.rows.filter((r) => r.have).map((r) => r.label).sort(), ['PostgreSQL', 'React']);
  assert.deepEqual([m.have, m.total], [2, 4]);
  assert.equal(matchSkills({ posting: 'Node.js and in Go', resume: 'Skills: Node, Go, SQL' }).have, 2);
  assert.match(m.rows.find((r) => r.label === 'Kubernetes')!.quote, /is a plus/);
});

test('the quick scan finds what a parser needs and says what is missing', () => {
  const good = `Jo Doe\njo@example.test +1 415 555 0100\n\nExperience\nAcme, Backend Engineer, 2020 to 2024\n- Cut page time by 40%\n${'word '.repeat(220)}\nEducation\nBSc 2016\n\nSkills\nNode, Postgres`;
  assert.deepEqual(scanResume(good, { title: 'Backend Engineer' }).filter((x) => !x.ok), []);
  const bad = scanResume('Jo │ Doe', { title: 'Backend Engineer' });
  assert.equal(bad.filter((x) => x.ok).length, 0);
});

test('timeline: a line from applying to the end or to today, undated ones counted', () => {
  const now = Date.parse('2026-12-31T00:00:00Z');
  const M = timelineModel([
    { key: 'a', appliedAt: '2026-10-01T00:00:00Z', outcome: 'rejected', events: [{ type: 'submitted', at: '2026-10-01T00:00:00Z' }, { type: 'interview', at: '2026-10-11T00:00:00Z' }, { type: 'rejected', at: '2026-10-21T00:00:00Z' }] },
    { key: 'b', appliedAt: '2026-12-21T00:00:00Z', events: [{ type: 'submitted', at: '2026-12-21T00:00:00Z' }] },
    { key: 'c', appliedAt: 'unknown' }, { key: 'd', savedAt: '2026-12-01' },
  ], now);
  assert.deepEqual(M.rows.map((x) => [x.r.key, x.days, x.open]), [['b', 10, true], ['a', 20, false]]);
  assert.equal(M.undated, 1);
  assert.equal(M.rows[0].x1, 1);
  assert.deepEqual([M.rows[1].x0, M.rows[1].marks.map((m) => m.type)], [0, ['submitted', 'interview', 'rejected']]);
  assert.ok(M.rows.every((x) => x.marks.every((m) => m.x >= 0 && m.x <= 1)) && M.ticks.length);
  assert.deepEqual(timelineModel([], now).rows, []);
});

test('backups carry résumés and letters: counted, checked and merged one by one', () => {
  const a = { id: 'a', name: 'cv.pdf' }, b = { id: 'b', name: 'letter.txt' };
  const file = { format: 'borderless-backup', version: 2, kv: { documents: { a: { ...a, name: 'new.pdf' }, b }, 'docfile:b': { data: 'eA==' } } };
  assert.equal(validateBackup(file).ok, true);
  assert.equal(validateBackup({ ...file, kv: { documents: { a: {} } } }).ok, false);
  const m = mergeKv({ documents: { a } }, file.kv, 'local').kv;
  assert.deepEqual([m.documents.a.name, m.documents.b.name, m['docfile:b'].data], ['cv.pdf', 'letter.txt', 'eA==']);
  assert.equal(summarize(file).find(([k]) => k === 'documents')![2], 2);
});
