import type { ImageRef } from '../types';
import { db, rememberUrl } from './db';
import { sha256 } from './util';

const ACCEPT = /^image\/(png|jpe?g|webp|gif|avif|bmp)$/;
export const isImage = (f: File) => ACCEPT.test(f.type);

const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');

/** Decode, hash and store an image. Returns its ref; identical files share one blob. */
export async function importImage(file: Blob, name: string): Promise<ImageRef> {
  const hash = (await sha256(await file.arrayBuffer())).slice(0, 16);
  const bmp = await createImageBitmap(file);
  // Most common colour down the left edge fills the gutters on wide screens.
  const c = new OffscreenCanvas(1, 200);
  const ctx = c.getContext('2d')!;
  ctx.drawImage(bmp, 0, 0, Math.min(2, bmp.width), bmp.height, 0, 0, 1, 200);
  const d = ctx.getImageData(0, 0, 1, 200).data;
  const counts = new Map<string, number>();
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 128) continue;
    const k = hex(d[i] & 0xfc, d[i + 1] & 0xfc, d[i + 2] & 0xfc);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const bg = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '#ffffff';
  const ref: ImageRef = { hash, name, type: file.type, size: file.size, w: bmp.width, h: bmp.height, bg };
  bmp.close();
  await db.putBlob(hash, file);
  rememberUrl(hash, file);
  return ref;
}

/** Up to `n` dominant, mutually distinct colours. */
export async function extractPalette(blob: Blob, n = 6): Promise<string[]> {
  const bmp = await createImageBitmap(blob, { resizeWidth: 64, resizeHeight: 64 });
  const c = new OffscreenCanvas(64, 64);
  const ctx = c.getContext('2d')!;
  ctx.drawImage(bmp, 0, 0);
  const d = ctx.getImageData(0, 0, 64, 64).data;
  const counts = new Map<number, number>();
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 200) continue;
    const key = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const picked: number[][] = [];
  for (const [key] of [...counts].sort((a, b) => b[1] - a[1])) {
    const rgb = [(key >> 8) & 15, (key >> 4) & 15, key & 15].map((v) => v * 16 + 8);
    if (picked.every((p) => Math.abs(p[0] - rgb[0]) + Math.abs(p[1] - rgb[1]) + Math.abs(p[2] - rgb[2]) > 60)) picked.push(rgb);
    if (picked.length >= n) break;
  }
  return picked.map(([r, g, b]) => hex(r, g, b));
}

/** Draw a placeholder website mockup, for the sample project. */
export async function drawMockup(o: { w: number; h: number; accent: string; title: string; cols: number }): Promise<Blob> {
  const c = new OffscreenCanvas(o.w, o.h);
  const x = c.getContext('2d')!;
  const u = o.w / 100;
  x.fillStyle = '#ffffff';
  x.fillRect(0, 0, o.w, o.h);
  x.fillStyle = '#ffffff';
  x.fillRect(0, 0, o.w, 8 * u);
  x.fillStyle = '#e8e8e8';
  x.fillRect(0, 8 * u - 2, o.w, 2);
  x.fillStyle = o.accent;
  x.fillRect(5 * u, 2.6 * u, 10 * u, 2.8 * u);
  x.fillStyle = '#9a9a9a';
  for (let i = 0; i < (o.cols > 1 ? 4 : 1); i++) x.fillRect(o.w - (12 + i * 10) * u, 3.4 * u, 6 * u, 1.2 * u);
  x.fillStyle = o.accent;
  x.globalAlpha = 0.1;
  x.fillRect(0, 8 * u, o.w, 45 * u);
  x.globalAlpha = 1;
  x.fillStyle = '#1d1d1f';
  x.font = `600 ${6 * u}px sans-serif`;
  x.fillText(o.title, 5 * u, 26 * u);
  x.fillStyle = '#8a8a8a';
  x.fillRect(5 * u, 32 * u, 50 * u, 1.6 * u);
  x.fillRect(5 * u, 35 * u, 40 * u, 1.6 * u);
  x.fillStyle = o.accent;
  x.fillRect(5 * u, 41 * u, 16 * u, 5 * u);
  const cw = (90 - (o.cols - 1) * 3) / o.cols;
  let y = 60 * u;
  while (y < o.h - 30 * u) {
    for (let i = 0; i < o.cols; i++) {
      x.fillStyle = '#f1f1f1';
      x.fillRect((5 + i * (cw + 3)) * u, y, cw * u, 28 * u);
      x.fillStyle = '#c9c9c9';
      x.fillRect((7 + i * (cw + 3)) * u, y + 20 * u, cw * 0.6 * u, 1.6 * u);
    }
    y += 34 * u;
  }
  x.fillStyle = '#1d1d1f';
  x.fillRect(0, o.h - 18 * u, o.w, 18 * u);
  x.fillStyle = '#6a6a6a';
  x.fillRect(5 * u, o.h - 11 * u, 20 * u, 1.4 * u);
  return c.convertToBlob({ type: 'image/png' });
}
