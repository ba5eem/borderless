// Runs on the Borderless page only. It passes window messages between the page and the extension:
// the page cannot reach an extension by itself, and the extension reads nothing of the page but these.

import { CHANNEL, type FromExtension, type FromPage } from '../../web/apply/packet.ts';
import type { FillAnswer, ToBridge, ToPage, WhereAnswer } from './messages.ts';

type Say = FromExtension extends infer M ? (M extends { channel: string; from: string } ? Omit<M, 'channel' | 'from'> : never) : never;
const say = (m: Say) => window.postMessage({ channel: CHANNEL, from: 'extension', ...m }, location.origin);
const here = () => say({ type: 'here', version: chrome.runtime.getManifest().version });

window.addEventListener('message', (e) => {
  const m = e.data as Partial<FromPage> | null;
  if (e.source !== window || e.origin !== location.origin || !m || m.channel !== CHANNEL || m.from !== 'page') return;
  if (m.type === 'hello') { try { here(); } catch { /* the extension was taken out or updated: the page hears nothing */ } return; }
  if (m.type !== 'fill' || !m.packet) return;
  const key = String(m.packet.key ?? '');
  chrome.runtime.sendMessage({ type: 'fill', packet: m.packet }).then(
    (a) => { const r = a as FillAnswer | null; say(r?.ok ? { type: 'opened', key } : { type: 'refused', key, why: r && !r.ok ? r.why : 'The extension did not answer.' }); },
    () => say({ type: 'refused', key, why: 'The extension was updated or switched off. Reload this page and try again.' }));
});
chrome.runtime.onMessage.addListener((message, _sender, respond) => {
  const m = message as ToBridge | ToPage | null;
  if (m?.type === 'where') respond({ at: 'borderless' } satisfies WhereAnswer);
  if (m?.type === 'filled') say({ type: 'filled', report: m.report });
});
try { here(); } catch { /* as above */ }
