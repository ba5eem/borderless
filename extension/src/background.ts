// The extension's background part. It holds one approved application at a time, in memory only, and
// gives it to one page: the form it was made for, in the tab opened for it. Once that form is filled, only
// the page itself still has it (filler.ts). Nothing is stored on disk and nothing is sent anywhere: this file makes no request.

import { AGAIN_MS, KEEP_MS, formAt, formUrl, sameForm, type Packet } from '../../web/apply/packet.ts';
import { isPacket, isReport, type FillAnswer, type TakeAnswer, type ToBridge } from './messages.ts';

/** packet: gone once the form is filled. The rest says which form and tab it was, for a later report. dropAt: when a packet that was given back goes again. */
interface Held { packet?: Packet; form: Pick<Packet, 'key' | 'system' | 'board' | 'job'>; tab: number; from: number; until: number; dropAt?: number }
const KEY = 'held';
const keep = (h: Held) => chrome.storage.session.set({ [KEY]: h });
const held = async (): Promise<Held | null> => {
  const h = (await chrome.storage.session.get(KEY))[KEY] as Held | undefined;
  if (!h) return null;
  if (Date.now() > h.until) { await chrome.storage.session.remove(KEY); return null; }
  return h.packet && h.dropAt !== undefined && Date.now() >= h.dropAt ? dropPacket(h) : h;
};
/** The application goes; which form it was for stays. */
async function dropPacket({ packet: _, dropAt: __, ...rest }: Held): Promise<Held> { await keep(rest); return rest; }

/** The Borderless sites this extension was built for: only their pages may hand over an application. */
const sites = () => (chrome.runtime.getManifest().content_scripts ?? []).filter((c) => (c.js ?? []).includes('bridge.js')).flatMap((c) => c.matches ?? []).map((m) => m.replace(/\/\*$/, ''));
/** The same address, port included. Built for a plain http address of this computer, any port of it counts (scripts/build-extension.ts). */
const sameSite = (site: URL, at: URL) => site.origin === at.origin || (site.protocol === 'http:' && at.protocol === 'http:' && !site.port && /^(localhost|127\.0\.0\.1)$/.test(site.hostname) && site.hostname === at.hostname);
const fromSite = (url: string | undefined) => { try { const u = new URL(url ?? ''); return sites().some((s) => sameSite(new URL(s), u)); } catch { return false; } };

async function fill(message: { packet?: unknown }, sender: ChromeSender): Promise<FillAnswer> {
  if (sender.tab?.id === undefined || sender.frameId !== 0 || !fromSite(sender.url)) return { ok: false, why: 'Only Borderless can hand over an application.' };
  if (!isPacket(message.packet)) return { ok: false, why: 'The application could not be read by the extension.' };
  const { key, system, board, job } = message.packet;
  const tab = await chrome.tabs.create({ url: formUrl(message.packet), openerTabId: sender.tab.id, index: sender.tab.index + 1 });
  if (tab.id === undefined) return { ok: false, why: 'The form could not be opened.' };
  try { await keep({ packet: message.packet, form: { key, system, board, job }, tab: tab.id, from: sender.tab.id, until: Date.now() + KEEP_MS }); } catch (err) {
    // The tab comes first because its number is part of what is kept. Without the application it would only be an empty form, so it goes again (#561).
    console.warn(err);
    await chrome.tabs.remove(tab.id).catch(() => {});
    return { ok: false, why: 'The browser did not let the extension hold this application: its files may be too large together. Open the form yourself and attach them there.' };
  }
  return { ok: true };
}
/** What is held, where the one that asks is its form, in its tab: the page itself, or a frame of it that shows the form. Chrome says which page asks, not the page. */
async function heldFor(sender: ChromeSender): Promise<Held | null> {
  const h = await held();
  return h && sender.tab?.id === h.tab && sameForm(h.form, formAt(sender.url ?? '')) ? h : null;
}
/** It is not dropped here: the page that asks may be on its way to the next (a posting before its form), and only a filled form has surely got it. */
async function take(sender: ChromeSender): Promise<TakeAnswer> {
  const h = await heldFor(sender);
  return h?.packet ? { packet: h.packet } : { none: true };
}
async function done(message: { report?: unknown }, sender: ChromeSender) {
  const h = await heldFor(sender);
  if (!h || !isReport(message.report) || message.report.key !== h.form.key) return { ok: false };
  if (h.packet) await dropPacket(h);
  await chrome.tabs.sendMessage(h.from, { type: 'filled', report: message.report } satisfies ToBridge).catch(() => {});
  return { ok: true };
}
/** A filled form goes away and gives its application back: an error or a next step loads it again, and that page asks for it. None does after a form that was sent, so it is not kept for long. */
async function back(message: { packet?: unknown }, sender: ChromeSender) {
  const h = await heldFor(sender), p = message.packet;
  if (!h || !isPacket(p) || p.key !== h.form.key || !sameForm(h.form, p)) return { ok: false };
  if (h.packet && h.dropAt === undefined) return { ok: true }; // not filled yet: it is still here
  await keep({ ...h, packet: p, dropAt: Date.now() + AGAIN_MS });
  setTimeout(() => { held().catch((err) => console.warn(err)); }, AGAIN_MS + 50);
  return { ok: true };
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  const m = (message && typeof message === 'object' ? message : {}) as { type?: string; packet?: unknown; report?: unknown };
  const work = m.type === 'fill' ? fill(m, sender) : m.type === 'take' ? take(sender) : m.type === 'done' ? done(m, sender) : m.type === 'back' ? back(m, sender) : Promise.resolve(null);
  work.then(respond, (err) => { console.warn(err); respond(m.type === 'fill' ? { ok: false, why: 'The extension could not open the form.' } : null); });
  return true;
});
// The form's tab is closed: what was held for it is dropped.
chrome.tabs.onRemoved.addListener((id) => { held().then((h) => (h && h.tab === id ? chrome.storage.session.remove(KEY) : undefined)).catch(() => {}); });
