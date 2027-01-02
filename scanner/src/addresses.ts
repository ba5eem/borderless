// Which IP addresses the server must never connect to. One list for every outgoing request: the
// scanner's fetches (http.ts) and the checks of MCP servers (mcp.ts).

import net from 'node:net';
import { itemAt } from './sure.ts';

const v4 = (ip: string) => ip.split('.').map(Number);
function blockedV4(ip: string) {
  const [a, b, c] = v4(ip);
  if (a === undefined || b === undefined || c === undefined) return true; // not an address: never connected to
  return a === 0 || a === 10 || a === 127 || a >= 224 // this network, private, loopback, multicast + reserved
    || (a === 100 && b >= 64 && b <= 127)              // CGNAT
    || (a === 169 && b === 254)                        // link-local, cloud metadata
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || (a === 192 && b === 0 && (c === 0 || c === 2))  // IETF, TEST-NET-1
    || (a === 192 && b === 88 && c === 99)             // 6to4 relay
    || (a === 198 && (b === 18 || b === 19))           // benchmarking
    || (a === 198 && b === 51 && c === 100)            // TEST-NET-2
    || (a === 203 && b === 0 && c === 113);            // TEST-NET-3
}
function expandV6(ip: string) {
  let s = itemAt(ip.toLowerCase().split('%'), 0);
  if (s.includes('.')) { // trailing dotted IPv4
    const i = s.lastIndexOf(':');
    const [a, b, c, d] = v4(s.slice(i + 1));
    if (a === undefined || b === undefined || c === undefined || d === undefined) return []; // refused below, for its length
    s = `${s.slice(0, i)}:${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head, tail] = s.split('::');
  const h = head ? head.split(':') : [];
  const t = tail !== undefined ? (tail ? tail.split(':') : []) : [];
  const fill = tail !== undefined ? Array(8 - h.length - t.length).fill('0') : [];
  return [...h, ...fill, ...t].map((x) => parseInt(x || '0', 16));
}
function blockedV6(ip: string) {
  const w = expandV6(ip);
  const [w0, w1, w2, w3, w4, w5, w6, w7] = w;
  if (w.length !== 8 || w.some((x) => Number.isNaN(x)) || w0 === undefined || w6 === undefined || w7 === undefined) return true;
  if (w.every((x) => x === 0)) return true;                                   // ::
  if (w.slice(0, 7).every((x) => x === 0) && w7 === 1) return true;           // ::1
  if (w.slice(0, 5).every((x) => x === 0) && w5 === 0xffff) {               // ::ffff:a.b.c.d
    return blockedV4(`${w6 >> 8}.${w6 & 255}.${w7 >> 8}.${w7 & 255}`);
  }
  if (w.slice(0, 4).every((x) => x === 0) && w4 === 0xffff && w5 === 0) return true; // ::ffff:0:0/96 IPv4-translated
  if (w.slice(0, 6).every((x) => x === 0)) return true;                       // IPv4-compatible (deprecated)
  if ((w0 & 0xfe00) === 0xfc00) return true;                                  // fc00::/7 unique local
  if ((w0 & 0xffc0) === 0xfe80) return true;                                  // fe80::/10 link-local
  if ((w0 & 0xffc0) === 0xfec0) return true;                                  // fec0::/10 site-local (deprecated)
  if (w0 === 0x0100 && w1 === 0 && w2 === 0 && w3 === 0) return true;         // 100::/64 discard-only
  if ((w0 & 0xff00) === 0xff00) return true;                                  // multicast
  if (w0 === 0x2001 && w1 === 0x0db8) return true;                            // documentation
  if (w0 === 0x0064 && w1 === 0xff9b) return true;                            // NAT64
  if (w0 === 0x2002) return true;                                             // 6to4 (embeds IPv4)
  if (w0 === 0x2001 && w1 === 0) return true;                                 // Teredo
  return false;
}
/** True if an address must not be reached from the server. */
export function blockedAddress(ip: string): boolean {
  const fam = net.isIP(ip);
  if (fam === 4) return blockedV4(ip);
  if (fam === 6) return blockedV6(ip);
  return true;
}
