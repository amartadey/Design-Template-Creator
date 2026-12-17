// PDF, image pack and project-file exports, plus project import.
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import type { ImageRef, Page, Project, Settings } from '../types';
import { VARIANTS, currentRevision, defaultSettings, emptyHotspots, emptySticky } from '../types';
import { processImage } from '../lib/pipeline';
import { db } from '../lib/db';
import { importImage } from '../lib/image';
import { uid, uniqueSlug } from '../lib/util';
import { mimeOf, type Progress } from './build';

const PDF_MAX = 14400; // PDF page size limit in points
const firstImage = (pg: Page): ImageRef | undefined => {
  const i = currentRevision(pg)?.images ?? {};
  return i.desktop ?? i.tablet ?? i.mobile;
};

/** One PDF page per design page, sized to the design, with bookmarks and clickable hotspots. */
export async function buildPdf(p: Project, progress: Progress = () => {}): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const included = p.pages.filter(firstImage);
  if (!included.length) throw new Error('Upload at least one design before exporting a PDF.');
  const pageNo = new Map(included.map((pg, i) => [pg.id, i + 1]));
  let doc: InstanceType<typeof jsPDF> | undefined;
  for (const [i, pg] of included.entries()) {
    const ref = firstImage(pg)!;
    const variant = VARIANTS.find((v) => currentRevision(pg).images[v] === ref)!;
    const [blob] = await processImage(ref.hash, { kind: 'slices', width: Math.min(ref.w, 1800), mime: 'image/jpeg', quality: p.settings.output.quality, cuts: [0, ref.h] });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let pw = (p.settings.output.retina ? ref.w / 2 : ref.w) * 0.75;
    let ph = (pw * ref.h) / ref.w;
    if (ph > PDF_MAX) { pw *= PDF_MAX / ph; ph = PDF_MAX; }
    const orient = pw > ph ? 'l' : 'p';
    if (!doc) doc = new jsPDF({ unit: 'pt', format: [pw, ph], orientation: orient });
    else doc.addPage([pw, ph], orient);
    doc.addImage(bytes, 'JPEG', 0, 0, pw, ph, undefined, 'NONE');
    for (const hs of pg.hotspots[variant]) {
      const opts = hs.target.kind === 'url' ? { url: hs.target.url } : { pageNumber: pageNo.get(hs.target.pageId) };
      if (('url' in opts && opts.url) || ('pageNumber' in opts && opts.pageNumber)) doc.link(hs.x * pw, hs.y * ph, hs.w * pw, hs.h * ph, opts);
    }
    (doc as unknown as { outline: { add: (parent: null, title: string, o: { pageNumber: number }) => void } }).outline.add(null, pg.name, { pageNumber: i + 1 });
    progress(i + 1, included.length);
  }
  return doc!.output('blob');
}

/** Optimised images renamed in page order, plus a contact sheet. */
export async function buildImagePack(p: Project, progress: Progress = () => {}): Promise<Uint8Array> {
  const o = p.settings.output;
  const files: Zippable = {};
  const thumbs: { name: string; bmp: ImageBitmap }[] = [];
  const total = p.pages.length;
  for (const [i, pg] of p.pages.entries()) {
    const imgs = currentRevision(pg)?.images ?? {};
    for (const v of VARIANTS) {
      const ref = imgs[v];
      if (!ref) continue;
      const [b] = await processImage(ref.hash, { kind: 'slices', width: o.maxWidth || ref.w, mime: mimeOf(o.format), quality: o.quality, cuts: [0, ref.h] });
      const ext = b.type.split('/')[1].replace('jpeg', 'jpg');
      files[`${String(i + 1).padStart(2, '0')}-${pg.slug}-${v}.${ext}`] = [new Uint8Array(await b.arrayBuffer()), { level: 0 }];
    }
    const t = firstImage(pg);
    if (t) {
      const [b] = await processImage(t.hash, { kind: 'thumb', w: 640, h: 400, mime: 'image/jpeg', quality: 80 });
      thumbs.push({ name: `${i + 1}. ${pg.name}`, bmp: await createImageBitmap(b) });
    }
    progress(i + 1, total);
  }
  if (thumbs.length) {
    const cols = Math.min(4, thumbs.length);
    const cw = 320, chh = 200, label = 34, pad = 24;
    const rows = Math.ceil(thumbs.length / cols);
    const c = new OffscreenCanvas(pad + cols * (cw + pad), pad * 2 + 40 + rows * (chh + label + pad));
    const x = c.getContext('2d')!;
    x.fillStyle = '#fff';
    x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = '#111';
    x.font = '600 20px sans-serif';
    x.fillText(p.name, pad, pad + 22);
    x.font = '14px sans-serif';
    thumbs.forEach((t, i) => {
      const cx = pad + (i % cols) * (cw + pad);
      const cy = pad + 40 + Math.floor(i / cols) * (chh + label + pad);
      x.drawImage(t.bmp, cx, cy, cw, chh);
      x.strokeStyle = '#ddd';
      x.strokeRect(cx + 0.5, cy + 0.5, cw - 1, chh - 1);
      x.fillStyle = '#333';
      x.fillText(t.name, cx, cy + chh + 22, cw);
      t.bmp.close();
    });
    files['contact-sheet.jpg'] = [new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 })).arrayBuffer()), { level: 0 }];
  }
  return zipSync(files);
}

/** Zip of project.json + the original image files. */
export async function exportProjectFile(p: Project): Promise<Uint8Array> {
  const files: Zippable = { 'project.json': strToU8(JSON.stringify(p, null, 2)) };
  const refs = [p.logo, ...p.pages.flatMap((pg) => pg.revisions.flatMap((r) => Object.values(r.images)))].filter(Boolean) as ImageRef[];
  for (const r of refs) {
    const b = await db.getBlob(r.hash);
    if (b) files[`images/${r.hash}`] = [new Uint8Array(await b.arrayBuffer()), { level: 0 }];
  }
  return zipSync(files);
}

const merge = <T extends object>(base: T, over: unknown): T => {
  if (!over || typeof over !== 'object') return base;
  const out = { ...base } as Record<string, unknown>;
  for (const [k, v] of Object.entries(over)) {
    const b = (base as Record<string, unknown>)[k];
    out[k] = b && typeof b === 'object' && !Array.isArray(b) ? merge(b as object, v) : v;
  }
  return out as T;
};

/** Fill any fields an older project file lacks. */
export function normalizeProject(p: Project): Project {
  return {
    ...p,
    settings: merge(defaultSettings(), p.settings),
    pages: p.pages.map((pg) => ({
      ...pg,
      alt: pg.alt ?? '',
      group: pg.group ?? '',
      hidden: !!pg.hidden,
      hotspots: merge(emptyHotspots(), pg.hotspots),
      sticky: merge(emptySticky(), pg.sticky),
    })),
  };
}

interface LegacyConfig {
  project?: { siteName?: string; font?: string };
  pages?: { name: string; slug: string; title?: string; metaDesc?: string; isHomepage?: boolean; imageData?: string; imageName?: string }[];
  menu?: { style?: string; autoHide?: boolean; backToTop?: boolean; fontSize?: number; color?: string };
  colors?: { primary?: string; secondary?: string; bg?: string };
}

async function fromLegacy(c: LegacyConfig): Promise<Project> {
  const s: Settings = defaultSettings();
  if (c.project?.font) s.font = c.project.font;
  if (c.colors) Object.assign(s.colors, { primary: c.colors.primary ?? s.colors.primary, secondary: c.colors.secondary ?? s.colors.secondary, bg: c.colors.bg ?? s.colors.bg });
  if (c.menu) {
    s.menu.position = 'top';
    if (c.menu.style === 'pills' || c.menu.style === 'underline' || c.menu.style === 'buttons') s.menu.style = c.menu.style;
    s.menu.autoHide = c.menu.autoHide ?? true;
    s.menu.backToTop = c.menu.backToTop ?? true;
    s.menu.fontSize = c.menu.fontSize ?? s.menu.fontSize;
    if (c.menu.color) s.colors.menuText = c.menu.color;
  }
  const slugs: string[] = [];
  const pages: Page[] = [];
  for (const lp of c.pages ?? []) {
    const images: Page['revisions'][number]['images'] = {};
    if (lp.imageData) {
      const blob = await (await fetch(lp.imageData)).blob();
      images.desktop = await importImage(blob, lp.imageName || `${lp.slug}.jpg`);
    }
    const rid = uid();
    const slug = uniqueSlug(lp.slug || lp.name, slugs);
    slugs.push(slug);
    pages.push({
      id: uid(), name: lp.name, slug, title: lp.title || lp.name, metaDesc: lp.metaDesc ?? '', alt: '', group: '',
      isHome: !!lp.isHomepage, hidden: false, revisions: [{ id: rid, createdAt: Date.now(), note: '', images }],
      currentRevisionId: rid, hotspots: emptyHotspots(), sticky: emptySticky(),
    });
  }
  const now = Date.now();
  return { id: uid(), name: c.project?.siteName || 'Imported project', client: '', designer: '', createdAt: now, updatedAt: now, archived: false, logo: null, settings: s, pages };
}

/** Read a .dtc project file or a config JSON from the old version. Returns a project with a fresh id. */
export async function importProjectFile(file: File): Promise<Project> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] === 0x7b) return fromLegacy(JSON.parse(strFromU8(bytes)));
  const z = unzipSync(bytes);
  if (!z['project.json']) throw new Error('This file is not a Template Creator project. Choose a .dtc file or an old config .json.');
  const p = normalizeProject(JSON.parse(strFromU8(z['project.json'])) as Project);
  const refs = [p.logo, ...p.pages.flatMap((pg) => pg.revisions.flatMap((r) => Object.values(r.images)))].filter(Boolean) as ImageRef[];
  for (const r of refs) {
    const data = z[`images/${r.hash}`];
    if (data) await db.putBlob(r.hash, new Blob([data as BlobPart], { type: r.type }));
  }
  const now = Date.now();
  return { ...p, id: uid(), updatedAt: now };
}
