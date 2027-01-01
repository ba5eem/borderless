// A small Word file with page headers and footers, for the tests: a zip whose files are stored as they are.
const W = 'xmlns:w="w" xmlns:r="r"', p = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
function zip(files: [name: string, text: string][]): Uint8Array<ArrayBuffer> {
  const parts: Buffer[] = [], dir: Buffer[] = [];
  let at = 0;
  for (const [name, text] of files) {
    const n = Buffer.from(name), d = Buffer.from(text), local = Buffer.alloc(30), cd = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt32LE(d.length, 18); local.writeUInt32LE(d.length, 22); local.writeUInt16LE(n.length, 26);
    cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt32LE(d.length, 20); cd.writeUInt32LE(d.length, 24); cd.writeUInt16LE(n.length, 28); cd.writeUInt32LE(at, 42);
    parts.push(local, n, d); dir.push(cd, n); at += 30 + n.length + d.length;
  }
  const size = dir.reduce((a, b) => a + b.length, 0), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(size, 12); end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, ...dir, end]));
}
export interface WordFile { body: string[]; /** Lines by type, or the XML of the part. */ header?: Partial<Record<'default' | 'first' | 'even', string[] | string>>; footer?: Partial<Record<'default' | 'first' | 'even', string[] | string>>; titlePage?: boolean }
export function wordFile({ body, header = {}, footer = {}, titlePage = false }: WordFile): Uint8Array<ArrayBuffer> {
  const all = (['header', 'footer'] as const).flatMap((kind) => Object.entries(kind === 'header' ? header : footer).map(([type, x], i) => ({ kind, type, x, id: `${kind[0]}${i}`, file: `${kind}${i + 1}.xml` })));
  return zip([
    ['word/document.xml', `<w:document ${W}><w:body>${body.map(p).join('')}<w:sectPr>${all.map((a) => `<w:${a.kind}Reference w:type="${a.type}" r:id="${a.id}"/>`).join('')}${titlePage ? '<w:titlePg/>' : ''}</w:sectPr></w:body></w:document>`],
    ['word/_rels/document.xml.rels', `<Relationships>${all.map((a) => `<Relationship Id="${a.id}" Type="t" Target="${a.file}"/>`).join('')}</Relationships>`],
    ...all.map((a): [string, string] => [`word/${a.file}`, `<w:hdr ${W}>${typeof a.x === 'string' ? a.x : a.x.map(p).join('')}</w:hdr>`]),
  ]);
}
