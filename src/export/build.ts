import { strToU8 } from 'fflate';
import type { ImageRef, Page, Project, Variant } from '../types';
import { VARIANTS, currentRevision, revisionNumber } from '../types';
import { processImage } from '../lib/pipeline';
import { db } from '../lib/db';
import { esc, sha256 } from '../lib/util';
import { computeCuts } from './layout';
import type { Mode, PageOut, Site, VariantOut } from './render';
import { hostFiles, renderMultiPage, renderSinglePage, siteCss, siteJs, siteJsConfig } from './render';

export type Target = 'html' | 'php' | 'spa' | 'single';

export interface BuildResult {
  files: Record<string, Uint8Array>;
  originalBytes: number;
  imageBytes: number;
}

export type Progress = (done: number, total: number) => void;

const EXT: Record<string, string> = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif' };
export const mimeOf = (f: Project['settings']['output']['format']) => `image/${f}`;

const short = async (b: Uint8Array) => (await sha256(b as BufferSource)).slice(0, 8);

function toDataUrl(b: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(b);
  });
}

export const homeOf = (p: Project) => p.pages.find((x) => x.isHome) ?? p.pages[0];

/** File names for every page and the cover, by mode. */
export function fileNames(p: Project, ext: string) {
  const o = p.settings.output;
  const landing = o.cover && o.coverAsLanding;
  const home = homeOf(p);
  const files = new Map<string, string>(p.pages.map((pg) => [pg.id, pg === home && !landing ? `index.${ext}` : `${pg.slug}.${ext}`]));
  const overview = o.cover ? (landing ? `index.${ext}` : `overview.${ext}`) : null;
  return { files, overview };
}

const thumbSource = (pg: Page): ImageRef | undefined => {
  const imgs = currentRevision(pg)?.images ?? {};
  return imgs.desktop ?? imgs.tablet ?? imgs.mobile;
};

function variantShell(pg: Page, v: Variant, ref: ImageRef): VariantOut {
  return { w: ref.w, h: ref.h, bg: ref.bg, tiles: [], sticky: pg.sticky[v], hotspots: pg.hotspots[v] };
}

/**
 * Fast in-memory build for the editor preview: original images, one tile each.
 * Images are referenced as `data-dtc="<hash>"`; the sandboxed preview frame receives the
 * blobs by postMessage (see PREVIEW_LOADER) because it cannot read the app's blob URLs.
 */
export async function buildPreview(p: Project, startSlug?: string): Promise<{ html: string; blobs: Record<string, Blob> }> {
  const hashes = new Set<string>();
  for (const pg of p.pages) for (const r of Object.values(currentRevision(pg)?.images ?? {})) if (r) hashes.add(r.hash);
  if (p.logo) hashes.add(p.logo.hash);
  const blobs: Record<string, Blob> = {};
  await Promise.all([...hashes].map(async (h) => { const b = await db.getBlob(h); if (b) blobs[h] = b; }));
  const ph = (h: string) => `dtc:${h}`;
  const { files, overview } = fileNames(p, 'html');
  const pages: PageOut[] = p.pages.map((pg) => {
    const rev = currentRevision(pg);
    const variants: PageOut['variants'] = {};
    for (const v of VARIANTS) {
      const ref = rev?.images[v];
      if (ref && blobs[ref.hash]) variants[v] = { ...variantShell(pg, v, ref), tiles: [{ src: ph(ref.hash), y: 0, h: ref.h }] };
    }
    const t = thumbSource(pg);
    return {
      page: pg, file: files.get(pg.id)!, variants, thumb: t && ph(t.hash),
      rev: revisionNumber(pg), updatedAt: rev?.createdAt ?? p.updatedAt, note: rev?.note ?? '',
    };
  });
  const site: Site = { project: p, pages, mode: 'spa', overviewFile: overview, logo: p.logo ? ph(p.logo.hash) : undefined };
  // Password gate stays off in the editor preview.
  const html = renderSinglePage(site, {
    css: `<style>${siteCss(p.settings)}</style>`,
    js: `<script>${PREVIEW_LOADER}</script><script>${siteJs({ ...siteJsConfig(site), home: startSlug ?? siteJsConfig(site).home })}</script>`,
  }).replace(/(src|href)="dtc:([0-9a-f]+)"/g, 'data-dtc="$2" data-attr="$1"');
  return { html, blobs };
}

const PREVIEW_LOADER = `addEventListener('message',function(e){var b=e.data&&e.data.dtcBlobs;if(!b)return;document.querySelectorAll('[data-dtc]').forEach(function(el){var x=b[el.getAttribute('data-dtc')];if(x)el.setAttribute(el.getAttribute('data-attr'),URL.createObjectURL(x))})})`;

/** Preview as a standalone page with real blob URLs, for opening in a new tab. */
export async function buildPreviewPage(p: Project): Promise<string> {
  const { html, blobs } = await buildPreview(p);
  // Inline images as data URLs and run the page in a sandboxed frame, so the
  // tab cannot touch the app's origin (it shares it, being a blob: URL).
  const data = new Map(await Promise.all(Object.entries(blobs).map(async ([h, b]) => [h, await toDataUrl(b)] as const)));
  const inner = html.replace(/data-dtc="([0-9a-f]+)" data-attr="(src|href)"/g, (_, h, a) => `${a}="${data.get(h) ?? ''}"`);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(p.name)}</title><style>html,body,iframe{margin:0;border:0;width:100%;height:100%;display:block}</style></head><body><iframe sandbox="allow-scripts" srcdoc="${esc(inner)}"></iframe></body></html>`;
}

/** Full export: processes images, hashes file names, renders every file. */
export async function buildSite(p: Project, target: Target, progress: Progress = () => {}): Promise<BuildResult> {
  const o = p.settings.output;
  const mode: Mode = target === 'php' ? 'php' : target === 'html' ? 'mpa' : 'spa';
  const inline = target === 'single';
  const { files: names, overview } = fileNames(p, target === 'php' ? 'php' : 'html');
  const out: Record<string, Uint8Array> = {};
  let originalBytes = 0;
  let imageBytes = 0;

  const jobs = p.pages.reduce((n, pg) => n + Object.values(currentRevision(pg)?.images ?? {}).filter(Boolean).length + (o.cover ? 1 : 0), 0);
  let done = 0;
  const tick = () => progress(++done, jobs);

  const emit = async (b: Blob, base: string): Promise<string> => {
    imageBytes += b.size;
    if (inline) return toDataUrl(b);
    const bytes = new Uint8Array(await b.arrayBuffer());
    const path = `images/${base}.${await short(bytes)}.${EXT[b.type] ?? 'bin'}`;
    out[path] = bytes;
    return path;
  };

  const mime = mimeOf(o.format);
  const pages: PageOut[] = [];
  for (const pg of p.pages) {
    const rev = currentRevision(pg);
    const variants: PageOut['variants'] = {};
    for (const v of VARIANTS) {
      const ref = rev?.images[v];
      if (!ref) continue;
      originalBytes += ref.size;
      const cuts = computeCuts(ref.h, pg.sticky[v], o.tileHeight);
      const blobs = await processImage(ref.hash, { kind: 'slices', width: o.maxWidth || ref.w, mime, quality: o.quality, cuts });
      const tiles = [];
      for (let i = 0; i < blobs.length; i++) {
        tiles.push({ src: await emit(blobs[i], `${pg.slug}-${v}${blobs.length > 1 ? `-${i + 1}` : ''}`), y: cuts[i], h: cuts[i + 1] - cuts[i] });
      }
      variants[v] = { ...variantShell(pg, v, ref), tiles };
      tick();
    }
    let thumb: string | undefined;
    const t = thumbSource(pg);
    if (o.cover && t) {
      const [b] = await processImage(t.hash, { kind: 'thumb', w: 640, h: 400, mime: 'image/webp', quality: 78 });
      thumb = await emit(b, `${pg.slug}-thumb`);
    }
    if (o.cover) tick();
    pages.push({ page: pg, file: names.get(pg.id)!, variants, thumb, rev: revisionNumber(pg), updatedAt: rev?.createdAt ?? p.updatedAt, note: rev?.note ?? '' });
  }

  let logo: string | undefined;
  if (p.logo) {
    const b = await db.getBlob(p.logo.hash);
    if (b) logo = await emit(b, 'logo');
  }

  const pwHash = o.password ? await sha256(new TextEncoder().encode(o.password)) : undefined;
  const site: Site = { project: p, pages, mode, overviewFile: overview, logo, pwHash };
  const css = siteCss(p.settings);
  const js = siteJs(siteJsConfig(site));

  const text: Record<string, string> = {};
  if (inline) {
    text['index.html'] = renderSinglePage(site, { css: `<style>${css}</style>`, js: `<script>${js}</script>` });
  } else {
    const cssU8 = strToU8(css);
    const jsU8 = strToU8(js);
    const cssPath = `assets/style.${await short(cssU8)}.css`;
    const jsPath = `assets/app.${await short(jsU8)}.js`;
    out[cssPath] = cssU8;
    out[jsPath] = jsU8;
    const a = { css: `<link rel="stylesheet" href="${cssPath}">`, js: `<script src="${jsPath}" defer></script>` };
    Object.assign(text, mode === 'spa' ? { 'index.html': renderSinglePage(site, a) } : renderMultiPage(site, a));
    Object.assign(text, hostFiles(o.host, o.noindex, target === 'php'));
    if (o.noindex) text['robots.txt'] = 'User-agent: *\nDisallow: /\n';
  }
  for (const [k, v] of Object.entries(text)) out[k] = strToU8(v);
  return { files: out, originalBytes, imageBytes };
}
