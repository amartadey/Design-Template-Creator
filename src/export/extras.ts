// PDF, image pack and project-file exports, plus project import.
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import type { ImageRef, Page, Project, Settings } from '../types';
import { FONTS, VARIANTS, currentRevision, defaultSettings, emptyHotspots, emptySticky } from '../types';
import { processImage } from '../lib/pipeline';
import { db } from '../lib/db';
import { importImage } from '../lib/image';
import { safeUrl, sha256, uid, uniqueSlug } from '../lib/util';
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
      const opts = hs.target.kind === 'url' ? { url: safeUrl(hs.target.url) ?? '' } : { pageNumber: pageNo.get(hs.target.pageId) };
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

// Everything below validates project data at the import boundary: values end up inside
// generated HTML, CSS and PHP, so a hostile project file must not be able to inject code.
/* eslint-disable @typescript-eslint/no-explicit-any */
const HEX = /^#[0-9a-f]{6}$/i;
const str = (v: unknown, max = 2000) => (typeof v === 'string' ? v.slice(0, max) : '');
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const hex = (v: unknown, d: string) => (typeof v === 'string' && HEX.test(v) ? v : d);
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], d: T): T => (allowed.includes(v as T) ? (v as T) : d);
const id = (v: unknown) => (typeof v === 'string' && /^[\w-]{1,64}$/.test(v) ? v : uid());

function cleanSettings(s: any): Settings {
  const d = defaultSettings();
  const c = s?.colors ?? {}, m = s?.menu ?? {}, o = s?.output ?? {};
  return {
    font: FONTS.includes(s?.font) ? s.font : d.font,
    colors: { primary: hex(c.primary, d.colors.primary), secondary: hex(c.secondary, d.colors.secondary), bg: hex(c.bg, d.colors.bg), menuText: hex(c.menuText, d.colors.menuText) },
    menu: {
      position: oneOf(m.position, ['floating', 'top', 'bottom', 'side'], d.menu.position),
      style: oneOf(m.style, ['pills', 'underline', 'buttons'], d.menu.style),
      fontSize: num(m.fontSize, d.menu.fontSize, 8, 32),
      glass: bool(m.glass, d.menu.glass), autoHide: bool(m.autoHide, d.menu.autoHide), backToTop: bool(m.backToTop, d.menu.backToTop),
      pager: bool(m.pager, d.menu.pager), keyboard: bool(m.keyboard, d.menu.keyboard), hideChrome: bool(m.hideChrome, d.menu.hideChrome),
    },
    output: {
      format: oneOf(o.format, ['webp', 'jpeg', 'png'], d.output.format),
      quality: num(o.quality, d.output.quality, 1, 100),
      maxWidth: num(o.maxWidth, d.output.maxWidth, 0, 20000),
      tileHeight: num(o.tileHeight, d.output.tileHeight, 0, 20000),
      retina: bool(o.retina, d.output.retina), fullWidth: bool(o.fullWidth, d.output.fullWidth),
      transition: oneOf(o.transition, ['none', 'fade', 'slide'], d.output.transition),
      hotspotHints: bool(o.hotspotHints, d.output.hotspotHints), revisionBadge: bool(o.revisionBadge, d.output.revisionBadge),
      noindex: bool(o.noindex, d.output.noindex),
      host: oneOf(o.host, ['cloudflare', 'netlify', 'vercel', 'apache', 'nginx', 'all'], d.output.host),
      password: str(o.password, 200),
      cover: bool(o.cover, d.output.cover), coverAsLanding: bool(o.coverAsLanding, d.output.coverAsLanding),
    },
  };
}

function cleanRef(r: any): ImageRef | undefined {
  if (!r || typeof r.hash !== 'string' || !/^[0-9a-f]{16}$/.test(r.hash)) return undefined;
  return {
    hash: r.hash, name: str(r.name, 300), type: /^image\/[a-z0-9+.-]+$/.test(r.type) ? r.type : 'image/png',
    size: num(r.size, 0, 0, 1e10), w: num(r.w, 1, 1, 1e5), h: num(r.h, 1, 1, 1e6), bg: hex(r.bg, '#ffffff'),
  };
}

function cleanPage(pg: any, taken: string[]): Page {
  const name = str(pg?.name, 200) || 'Page';
  const revisions = (Array.isArray(pg?.revisions) ? pg.revisions : []).map((r: any) => {
    const images: Page['revisions'][number]['images'] = {};
    for (const v of VARIANTS) { const ref = cleanRef(r?.images?.[v]); if (ref) images[v] = ref; }
    return { id: id(r?.id), createdAt: num(r?.createdAt, Date.now(), 0, 1e14), note: str(r?.note, 500), images };
  });
  if (!revisions.length) revisions.push({ id: uid(), createdAt: Date.now(), note: '', images: {} });
  const hotspots = emptyHotspots();
  const sticky = emptySticky();
  for (const v of VARIANTS) {
    for (const h of Array.isArray(pg?.hotspots?.[v]) ? pg.hotspots[v] : []) {
      const t = h?.target;
      const target = t?.kind === 'page' ? { kind: 'page' as const, pageId: id(t.pageId) } : { kind: 'url' as const, url: str(t?.url, 2000) };
      hotspots[v].push({ id: id(h?.id), x: num(h?.x, 0, 0, 1), y: num(h?.y, 0, 0, 1), w: num(h?.w, 0.1, 0, 1), h: num(h?.h, 0.05, 0, 1), target });
    }
    sticky[v] = { top: num(pg?.sticky?.[v]?.top, 0, 0, 1e6), bottom: num(pg?.sticky?.[v]?.bottom, 0, 0, 1e6) };
  }
  const slug = uniqueSlug(str(pg?.slug, 100) || name, taken);
  taken.push(slug);
  const rid = revisions.some((r: { id: string }) => r.id === pg?.currentRevisionId) ? pg.currentRevisionId : revisions[revisions.length - 1].id;
  return {
    id: id(pg?.id), name, slug, title: str(pg?.title, 300), metaDesc: str(pg?.metaDesc, 500), alt: str(pg?.alt, 500), group: str(pg?.group, 100),
    isHome: bool(pg?.isHome, false), hidden: bool(pg?.hidden, false), revisions, currentRevisionId: rid, hotspots, sticky,
  };
}

/** Validate a stored or imported project and fill in fields older files lack. */
export function normalizeProject(p: any): Project {
  const taken: string[] = [];
  const now = Date.now();
  return {
    id: id(p?.id), name: str(p?.name, 300) || 'Untitled presentation', client: str(p?.client, 300), designer: str(p?.designer, 300),
    createdAt: num(p?.createdAt, now, 0, 1e14), updatedAt: num(p?.updatedAt, now, 0, 1e14), archived: bool(p?.archived, false),
    logo: cleanRef(p?.logo) ?? null, settings: cleanSettings(p?.settings),
    pages: (Array.isArray(p?.pages) ? p.pages : []).map((pg: any) => cleanPage(pg, taken)),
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
  const p = normalizeProject(JSON.parse(strFromU8(z['project.json'])));
  const refs = [p.logo, ...p.pages.flatMap((pg) => pg.revisions.flatMap((r) => Object.values(r.images)))].filter(Boolean) as ImageRef[];
  const remap = new Map<string, string>();
  for (const r of refs) {
    if (remap.has(r.hash)) continue;
    const data = z[`images/${r.hash}`];
    if (!data) continue;
    // Store under the real content hash so a crafted file cannot replace other projects' images.
    const real = (await sha256(data as BufferSource)).slice(0, 16);
    remap.set(r.hash, real);
    if (!(await db.getBlob(real))) await db.putBlob(real, new Blob([data as BlobPart], { type: r.type }));
  }
  for (const r of refs) r.hash = remap.get(r.hash) ?? r.hash;
  const now = Date.now();
  return { ...p, id: uid(), updatedAt: now };
}
