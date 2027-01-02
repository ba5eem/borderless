// The extension's background part. It holds one approved application at a time, in memory only, and
// gives it to one page: the form it was made for, in the tab opened for it. Nothing is stored on
// disk and nothing is sent anywhere: this file makes no request.

import { KEEP_MS, formAt, formUrl, sameForm, type Packet } from '../../web/apply/packet.ts';
import { isPacket, isReport, type FillAnswer, type TakeAnswer, type ToBridge } from './messages.ts';

interface Held { packet: Packet; tab: number; from: number; until: number }
const KEY = 'held';
const held = async (): Promise<Held | null> => {
  const h = (await chrome.storage.session.get(KEY))[KEY] as Held | undefined;
  if (h && Date.now() > h.until) { await chrome.storage.session.remove(KEY); return null; }
  return h ?? null;
};

/** The Borderless sites this extension was built for: only their pages may hand over an application. */
const sites = () => (chrome.runtime.getManifest().content_scripts ?? []).filter((c) => (c.js ?? []).includes('bridge.js')).flatMap((c) => c.matches ?? []).map((m) => m.replace(/\/\*$/, ''));
const fromSite = (url: string | undefined) => { try { const u = new URL(url ?? ''); return sites().some((s) => { const x = new URL(s); return x.protocol === u.protocol && x.hostname === u.hostname; }); } catch { return false; } };

async function fill(message: { packet?: unknown }, sender: ChromeSender): Promise<FillAnswer> {
  if (sender.tab?.id === undefined || !fromSite(sender.url)) return { ok: false, why: 'Only Borderless can hand over an application.' };
  if (!isPacket(message.packet)) return { ok: false, why: 'The application could not be read by the extension.' };
  const tab = await chrome.tabs.create({ url: formUrl(message.packet), openerTabId: sender.tab.id, index: sender.tab.index + 1 });
  if (tab.id === undefined) return { ok: false, why: 'The form could not be opened.' };
  try { await chrome.storage.session.set({ [KEY]: { packet: message.packet, tab: tab.id, from: sender.tab.id, until: Date.now() + KEEP_MS } satisfies Held }); } catch (err) {
    // The tab comes first because its number is part of what is kept. Without the application it would only be an empty form, so it goes again (#561).
    console.warn(err);
    await chrome.tabs.remove(tab.id).catch(() => {});
    return { ok: false, why: 'The browser did not let the extension hold this application: its files may be too large together. Open the form yourself and attach them there.' };
  }
  return { ok: true };
}
/** Only the form the application was made for gets it, and only in the tab opened for it. Chrome says which page asks, not the page. */
async function take(sender: ChromeSender): Promise<TakeAnswer> {
  const h = await held();
  return h && sender.tab?.id === h.tab && sameForm(h.packet, formAt(sender.url ?? '')) ? { packet: h.packet } : { none: true };
}
async function done(message: { report?: unknown }, sender: ChromeSender) {
  const h = await held();
  if (!h || sender.tab?.id !== h.tab || !isReport(message.report) || message.report.key !== h.packet.key) return { ok: false };
  await chrome.tabs.sendMessage(h.from, { type: 'filled', report: message.report } satisfies ToBridge).catch(() => {});
  return { ok: true };
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  const m = (message && typeof message === 'object' ? message : {}) as { type?: string; packet?: unknown; report?: unknown };
  const work = m.type === 'fill' ? fill(m, sender) : m.type === 'take' ? take(sender) : m.type === 'done' ? done(m, sender) : Promise.resolve(null);
  work.then(respond, (err) => { console.warn(err); respond(m.type === 'fill' ? { ok: false, why: 'The extension could not open the form.' } : null); });
  return true;
});
// The form's tab is closed: what was held for it is dropped.
chrome.tabs.onRemoved.addListener((id) => { held().then((h) => (h && h.tab === id ? chrome.storage.session.remove(KEY) : undefined)).catch(() => {}); });
