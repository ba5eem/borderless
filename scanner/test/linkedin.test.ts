// A LinkedIn profile you bring yourself (#398): only its profile files are read, and no names of others.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { csv, exportText, readLinkedIn } from '../../web/linkedin.ts';
import { analyze, inputOf } from '../../web/disc.ts';

const FILES: Record<string, string> = {
  'Profile.csv': 'First Name,Last Name,Maiden Name,Address,Birth Date,Headline,Summary,Industry\r\nJordan,Sample,,"12 Main St, Lisbon",Jan 1,Engineering Manager,"I lead small teams.\nI like ""simple"" code.",Software\r\n',
  'Positions.csv': 'Company Name,Title,Description,Location,Started On,Finished On\nUmbrella Health,Engineering Manager,"• Led a team of 8 engineers, and hired 3.\n• Cut costs by 30%",Lisbon,Mar 2021,\nAcme Tools,Web Developer,Mentored two interns.,Lisbon,Jun 2017,Feb 2021\n',
  'Skills.csv': 'Name\nReact\nNode.js\n',
  'Endorsement_Received_Info.csv': 'Endorsement Date,Skill Name,Endorser First Name,Endorser Last Name,Endorser Public Url,Endorsement Status\n2024/01/01,React,Ana,Reyes,x,ACCEPTED\n2024/01/02,React,Bo,Lind,x,ACCEPTED\n',
  'Recommendations_Received.csv': 'First Name,Last Name,Company,Job Title,Text,Creation Date,Status\nAna,Reyes,Acme,CTO,"Patient, and always helped the team.",01/01/24,VISIBLE\nBo,Lind,Acme,Dev,Hidden words,01/01/24,HIDDEN\n',
  'messages.csv': 'FROM,CONTENT\nAna Reyes,secret message\n', 'Connections.csv': 'First Name,Last Name\nCy,Ocampo\n',
};
/** A .zip with its files stored as they are. */
function zip(files: Record<string, string>): ArrayBuffer {
  const parts: Buffer[] = [], dir: Buffer[] = []; let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const n = Buffer.from(name), d = Buffer.from(text), l = Buffer.alloc(30), c = Buffer.alloc(46);
    l.writeUInt32LE(0x04034b50, 0); l.writeUInt32LE(d.length, 18); l.writeUInt32LE(d.length, 22); l.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(d.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(l, n, d); dir.push(c, n); at += 30 + n.length + d.length;
  }
  const end = Buffer.alloc(22), cd = Buffer.concat(dir);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(at, 16);
  return Uint8Array.from(Buffer.concat([...parts, cd, end])).buffer;
}
const file = (name: string, buf: ArrayBuffer) => ({ name, size: buf.byteLength, arrayBuffer: async () => buf });

test('a CSV field may hold commas, quotes and line breaks', () => {
  assert.deepEqual(csv('A,B\n"x, ""y""\nz",2\n\n'), [{ a: 'x, "y"\nz', b: '2' }]);
  assert.deepEqual(csv(''), []);
});

test('the export becomes one text under headings, without names, address, messages or contacts', async () => {
  const inFolder = Object.fromEntries(Object.entries(FILES).map(([k, v]) => [`Basic_LinkedInDataExport/${k}`, v]));
  for (const f of [FILES, inFolder]) {
    const t = await readLinkedIn(file('export.zip', zip(f)));
    assert.match(t, /^Headline\nEngineering Manager\n\nAbout\nI lead small teams\.\nI like "simple" code\./);
    assert.match(t, /Engineering Manager at Umbrella Health \(Mar 2021 - Present\)\n- Led a team of 8 engineers, and hired 3\.\n- Cut costs by 30%/);
    assert.match(t, /React, Node\.js\nEndorsed by others: React \(2\)/);
    assert.match(t, /Recommendations\n- Patient, and always helped the team\./);
    assert.doesNotMatch(t, /Jordan|Main St|Jan 1\b|Reyes|Lind|secret|Ocampo|Hidden/);
    const r = analyze(inputOf('linkedin', t));
    assert.deepEqual(r.observed.titles, ['Engineering Manager', 'Web Developer']);
    assert.ok(r.evidence.some((e) => e.kind === 'others' && e.trait === 'support'));
  }
});

test('one file of it works too, and a wrong one says what is expected', async () => {
  const of = (name: string, text: string) => readLinkedIn(file(name, Uint8Array.from(Buffer.from(text)).buffer));
  assert.match(await of('Positions.csv', FILES['Positions.csv']), /^Experience\n/);
  await assert.rejects(of('messages.csv', FILES['messages.csv']), /not one of the profile files/);
  await assert.rejects(readLinkedIn(file('other.zip', zip({ 'a.txt': 'x' }))), /No profile was found/);
  await assert.rejects(of('photo.png', 'x'), /Pick the \.zip/);
  assert.equal(exportText([{ name: 'Profile.csv', text: 'nonsense' }]), '');
});
