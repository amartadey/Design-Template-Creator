/// <reference lib="webworker" />
// Resizes, re-encodes and slices images off the main thread.

export type Job =
  | { kind: 'slices'; blob: Blob; width: number; mime: string; quality: number; cuts: number[] }
  | { kind: 'thumb'; blob: Blob; w: number; h: number; mime: string; quality: number };

const WEBP_MAX = 16383;

async function encode(c: OffscreenCanvas, mime: string, quality: number) {
  if (mime === 'image/webp' && c.height > WEBP_MAX) mime = 'image/jpeg';
  return c.convertToBlob({ type: mime, quality: quality / 100 });
}

function canvas(w: number, h: number, mime: string) {
  const c = new OffscreenCanvas(w, h);
  const ctx = c.getContext('2d')!;
  if (mime === 'image/jpeg') {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
  }
  ctx.imageSmoothingQuality = 'high';
  return { c, ctx };
}

async function run(job: Job): Promise<Blob[]> {
  const bmp = await createImageBitmap(job.blob);
  try {
    if (job.kind === 'thumb') {
      const { c, ctx } = canvas(job.w, job.h, job.mime);
      const sh = Math.min(bmp.height, (bmp.width * job.h) / job.w);
      ctx.drawImage(bmp, 0, 0, bmp.width, sh, 0, 0, job.w, (sh * job.w) / bmp.width);
      return [await encode(c, job.mime, job.quality)];
    }
    const scale = Math.min(1, job.width / bmp.width);
    const tw = Math.round(bmp.width * scale);
    const out: Blob[] = [];
    for (let i = 0; i < job.cuts.length - 1; i++) {
      const y = job.cuts[i];
      const h = job.cuts[i + 1] - y;
      const { c, ctx } = canvas(tw, Math.max(1, Math.round(h * scale)), job.mime);
      ctx.drawImage(bmp, 0, y, bmp.width, h, 0, 0, c.width, c.height);
      out.push(await encode(c, job.mime, job.quality));
    }
    return out;
  } finally {
    bmp.close();
  }
}

self.onmessage = async (e: MessageEvent<{ id: number; job: Job }>) => {
  try {
    self.postMessage({ id: e.data.id, blobs: await run(e.data.job) });
  } catch (err) {
    self.postMessage({ id: e.data.id, error: String(err) });
  }
};
