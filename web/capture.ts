// Pictures for a new issue (#287). Coordinates say little: windows differ in size and pages change.
// Each pick gets a picture by itself, drawn from the page (redraw.ts, #292). Here is the other way,
// for when that is not exact enough: the browser takes it, after asking you to share this tab. Only
// this tab is accepted and only the part around each pick is kept. You see every picture before the
// issue is filed, and can add your own.

import type { PickRect } from './picker.ts';
import { newId } from './browser-safe.ts';
import { sure } from './sure.ts';

export const MAX_PICTURES = 4;
export const MAX_W = 1600;
const MAX_CHARS = 1_300_000; // a data URL of about 1 MB
const MARGIN = 140, MIN_W = 720, MIN_H = 420;

/** What takes a pick's picture: startCapture() here, or redraw.ts. */
export interface Camera { grab(rect: PickRect, hide?: (on: boolean) => unknown): Promise<string>; stop(): void }
/** Capture handles are Chrome's, not in the DOM types yet. */
type CaptureMedia = MediaDevices & { setCaptureHandleConfig(c: { handle: string; permittedOrigins: string[] }): void };
type HandleTrack = MediaStreamTrack & { getCaptureHandle?(): { handle?: string } | null };

export const canCapture = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia && 'setCaptureHandleConfig' in navigator.mediaDevices;

/** The part of the window to keep for a pick: the pick with some of what is around it. Pure. */
export function cropFor(r: PickRect, view: { w: number; h: number }): PickRect {
  const span = (at: number, size: number, min: number, total: number) => {
    const want = Math.min(total, Math.max(size + 2 * MARGIN, min));
    const from = Math.max(0, Math.min(total - want, at + size / 2 - want / 2));
    return [from, want] as const;
  };
  const [x, w] = span(r.x, r.w, MIN_W, view.w), [y, h] = span(r.y, r.h, MIN_H, view.h);
  return { x, y, w, h };
}

/** A canvas as a WebP (or JPEG) data URL small enough to send. */
export function encode(canvas: HTMLCanvasElement): string {
  let c = canvas;
  for (let i = 0; i < 5; i++) {
    let url = c.toDataURL('image/webp', 0.85);
    if (!url.startsWith('data:image/webp')) url = c.toDataURL('image/jpeg', 0.85);
    if (url.length <= MAX_CHARS) return url;
    const next = document.createElement('canvas');
    next.width = Math.round(c.width * 0.7); next.height = Math.round(c.height * 0.7);
    sure(next.getContext('2d'), 'a canvas to draw on').drawImage(c, 0, 0, next.width, next.height);
    c = next;
  }
  throw new Error('The picture is too large.');
}

/** Your own picture, drawn again so that it is small and carries nothing but its pixels. */
export async function fromFile(file: File): Promise<string> {
  if (!/^image\//.test(file?.type ?? '')) throw new Error('That is not a picture.');
  const img = await createImageBitmap(file).catch(() => { throw new Error('That picture could not be read.'); });
  const k = Math.min(1, MAX_W / img.width), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
  sure(c.getContext('2d'), 'a canvas to draw on').drawImage(img, 0, 0, c.width, c.height);
  return encode(c);
}

/**
 * Asks to share this tab. Must be called straight from a click or key press. → { grab, stop }, or
 * null if you said no. Throws, with what to do, if something other than this tab was shared.
 */
export async function startCapture(): Promise<Camera | null> {
  const media = navigator.mediaDevices as CaptureMedia, handle = `borderless-${newId()}`;
  media.setCaptureHandleConfig({ handle, permittedOrigins: [location.origin] });
  let stream: MediaStream;
  try {
    stream = await media.getDisplayMedia({ video: { displaySurface: 'browser' }, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include', surfaceSwitching: 'exclude' } as DisplayMediaStreamOptions);
  } catch { return null; }
  const [track] = stream.getVideoTracks() as HandleTrack[];
  const stop = () => stream.getTracks().forEach((t) => t.stop());
  // Another tab or the whole screen could show things that are not ours to publish.
  if (track?.getCaptureHandle?.()?.handle !== handle) { stop(); throw new Error('Pick “This tab” to add pictures. Nothing was taken.'); }
  const video = document.createElement('video');
  video.muted = true; video.srcObject = stream;
  await video.play();
  const frame = () => new Promise<void>((ok) => { const t = setTimeout(ok, 500); video.requestVideoFrameCallback?.(() => { clearTimeout(t); ok(); }); });

  /** The picture around `rect` (CSS pixels), with the pick outlined. `hide(on)` puts the picking tools away meanwhile. */
  async function grab(rect: PickRect, hide: (on: boolean) => unknown = () => {}) {
    const view = { w: innerWidth, h: innerHeight };
    hide(true);
    try {
      const next = frame();
      await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
      await next;
      const k = video.videoWidth / view.w, s = cropFor(rect, view), out = Math.min(1, MAX_W / (s.w * k)) * k;
      const c = document.createElement('canvas');
      c.width = Math.round(s.w * out); c.height = Math.round(s.h * out);
      const g = sure(c.getContext('2d'), 'a canvas to draw on');
      g.drawImage(video, s.x * k, s.y * k, s.w * k, s.h * k, 0, 0, c.width, c.height);
      g.strokeStyle = '#ff3b6b'; g.lineWidth = Math.max(2, 2 * out);
      g.strokeRect((rect.x - s.x) * out, (rect.y - s.y) * out, rect.w * out, rect.h * out);
      return encode(c);
    } finally { hide(false); }
  }
  return { grab, stop };
}
