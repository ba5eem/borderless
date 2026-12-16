// Defensive ZIP reader (central directory based) for DOCX containers.
// Decompression uses the platform DecompressionStream('deflate-raw') with hard
// byte caps, so ZIP bombs are stopped while streaming rather than after.

export class ZipError extends Error { constructor(msg, code) { super(msg); this.code = code || 'zip_error'; } }

export const ZIP_LIMITS = { maxEntries: 2000, maxEntryBytes: 30 * 1024 * 1024, maxTotalBytes: 80 * 1024 * 1024, maxRatio: 200 };

export function readZipDirectory(bytes, limits = ZIP_LIMITS) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // End of central directory: search last 64KB + 22 bytes
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new ZipError('ZIP end-of-central-directory not found (file is corrupt or truncated)', 'corrupt');
  const count = dv.getUint16(eocd + 10, true);
  const cdSize = dv.getUint32(eocd + 12, true);
  const cdOff = dv.getUint32(eocd + 16, true);
  if (count > limits.maxEntries) throw new ZipError(`Too many ZIP entries (${count})`, 'limits');
  if (cdOff + cdSize > bytes.length) throw new ZipError('ZIP central directory out of range', 'corrupt');
  const entries = new Map();
  let p = cdOff;
  const dec = new TextDecoder('utf-8');
  for (let k = 0; k < count; k++) {
    if (p + 46 > bytes.length) throw new ZipError('Truncated central directory record', 'corrupt');
    if (dv.getUint32(p, true) !== 0x02014b50) throw new ZipError('Bad central directory record', 'corrupt');
    const flags = dv.getUint16(p + 8, true);
    const method = dv.getUint16(p + 10, true);
    const compSize = dv.getUint32(p + 20, true);
    const size = dv.getUint32(p + 24, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const localOff = dv.getUint32(p + 42, true);
    const recEnd = p + 46 + nameLen + extraLen + commentLen;
    if (recEnd > bytes.length) throw new ZipError('Truncated central directory entry', 'corrupt');
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    entries.set(name, { name, flags, method, compSize, size, localOff, encrypted: (flags & 1) === 1 });
    p = recEnd;
  }
  return entries;
}

export async function readZipEntry(bytes, entry, limits = ZIP_LIMITS, budget = { used: 0 }) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const o = entry.localOff;
  if (o + 30 > bytes.length || dv.getUint32(o, true) !== 0x04034b50) throw new ZipError('Bad local header for ' + entry.name, 'corrupt');
  if (entry.encrypted) throw new ZipError('ZIP entry is encrypted', 'encrypted');
  const start = o + 30 + dv.getUint16(o + 26, true) + dv.getUint16(o + 28, true);
  if (start > bytes.length || start + entry.compSize > bytes.length) throw new ZipError('Truncated ZIP entry ' + entry.name, 'corrupt');
  const data = bytes.subarray(start, start + entry.compSize);
  if (entry.size > limits.maxEntryBytes) throw new ZipError(`ZIP entry ${entry.name} declares ${entry.size} bytes (limit exceeded)`, 'limits');
  if (entry.compSize > 0 && entry.size / entry.compSize > limits.maxRatio && entry.size > 1024 * 1024) throw new ZipError(`Suspicious compression ratio in ${entry.name}`, 'limits');
  const remaining = limits.maxTotalBytes - budget.used;
  if (remaining <= 0) throw new ZipError('Total decompressed size limit exceeded', 'limits');
  let out;
  if (entry.method === 0) {
    if (data.length > limits.maxEntryBytes || data.length > remaining) throw new ZipError('Total decompressed size limit exceeded', 'limits');
    out = data.slice();
  }
  else if (entry.method === 8) out = await inflateCapped(data, Math.min(limits.maxEntryBytes, remaining));
  else throw new ZipError(`Unsupported ZIP compression method ${entry.method}`, 'unsupported');
  budget.used += out.length;
  if (budget.used > limits.maxTotalBytes) throw new ZipError('Total decompressed size limit exceeded', 'limits');
  return out;
}

async function inflateCapped(data, cap) {
  if (typeof DecompressionStream === 'undefined') throw new ZipError('DecompressionStream not available', 'unsupported');
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  writer.write(data).catch(() => {});
  writer.close().catch(() => {});
  const reader = ds.readable.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > cap) { await reader.cancel().catch(() => {}); throw new ZipError('Decompressed data exceeds limit (possible ZIP bomb)', 'limits'); }
      chunks.push(value);
    }
  } catch (e) {
    if (e instanceof ZipError) throw e;
    throw new ZipError('Corrupt deflate stream: ' + e.message, 'corrupt');
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.length; }
  return out;
}

// Minimal ZIP writer (stored, no compression) used for building test fixtures and exports.
export function writeZipStored(files) {
  const enc = new TextEncoder();
  const parts = []; const central = []; let offset = 0;
  for (const [name, content] of files) {
    const data = typeof content === 'string' ? enc.encode(content) : content;
    const nameB = enc.encode(name);
    const crc = crc32(data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(8, 0, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true);
    lh.setUint16(26, nameB.length, true);
    parts.push(new Uint8Array(lh.buffer), nameB, data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true);
    ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true);
    ch.setUint16(28, nameB.length, true); ch.setUint32(42, offset, true);
    central.push(new Uint8Array(ch.buffer), nameB);
    offset += 30 + nameB.length + data.length;
  }
  const cdSize = central.reduce((a, b) => a + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
  let o = 0; for (const a of all) { out.set(a, o); o += a.length; }
  return out;
}

let CRC_TABLE;
export function crc32(data) {
  if (!CRC_TABLE) { CRC_TABLE = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC_TABLE[n] = c >>> 0; } }
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
