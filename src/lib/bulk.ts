import type { ImageRef, Page, Variant } from '../types';
import { currentRevision } from '../types';
import { importImage, isImage } from './image';
import { naturalCompare, parseImageFilename, uid } from './util';
import { newPage, useStore } from '../store';

export interface Incoming { file: File; path: string }

export interface PlanItem {
  key: string;
  name: string;
  slug: string;
  group: string;
  files: Partial<Record<Variant, Incoming>>;
  /** Existing page this upload becomes a new revision of. */
  existingId?: string;
}

/** Group files into pages: natural sort, subfolder = menu group, `-mobile`/`-tablet` suffix = variant. */
export function planBulk(items: Incoming[], existing: Page[], matchExisting: boolean): PlanItem[] {
  const sorted = [...items].sort((a, b) => naturalCompare(a.path, b.path));
  const map = new Map<string, PlanItem>();
  for (const it of sorted) {
    const parts = it.path.split('/');
    const group = parts.length > 1 ? parts[parts.length - 2] : '';
    const { name, slug, variant } = parseImageFilename(parts[parts.length - 1]);
    const key = `${group}/${slug}`;
    let item = map.get(key);
    if (!item) {
      const match = matchExisting ? existing.find((p) => p.slug === slug) : undefined;
      item = { key, name: match?.name ?? name, slug, group: match?.group ?? group.replace(/^\d+[-_. ]+/, ''), files: {}, existingId: match?.id };
      map.set(key, item);
    }
    item.files[variant] = it;
  }
  return [...map.values()];
}

export const usedHashes = (pages: Page[]) =>
  new Set(pages.flatMap((p) => Object.values(currentRevision(p)?.images ?? {}).map((i) => i!.hash)));

async function walk(entry: FileSystemEntry, prefix: string, out: Incoming[]) {
  if (entry.isFile) {
    const file = await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej));
    if (isImage(file)) out.push({ file, path: prefix + file.name });
  } else if (entry.isDirectory) {
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej));
      if (!batch.length) break;
      for (const e of batch) await walk(e, `${prefix}${entry.name}/`, out);
    }
  }
}

/** Files from a drop, recursing into folders. A dropped folder's own name is not used as a group. */
export async function filesFromDrop(dt: DataTransfer): Promise<Incoming[]> {
  const entries = [...dt.items].map((i) => i.webkitGetAsEntry()).filter(Boolean) as FileSystemEntry[];
  const out: Incoming[] = [];
  for (const e of entries) {
    const found: Incoming[] = [];
    await walk(e, '', found);
    // Strip the dropped folder's name from paths.
    out.push(...found.map((f) => ({ ...f, path: e.isDirectory ? f.path.split('/').slice(1).join('/') : f.path })));
  }
  return out;
}

export function filesFromInput(list: FileList | File[]): Incoming[] {
  return [...list].filter(isImage).map((file) => ({
    file,
    path: file.webkitRelativePath ? file.webkitRelativePath.split('/').slice(1).join('/') : file.name,
  }));
}

/** Import a plan's images and add them as pages or new revisions of the open project. */
export async function applyBulk(plan: PlanItem[], onProgress: (done: number, total: number) => void = () => {}) {
  const project = useStore.getState().projects.find((p) => p.id === useStore.getState().currentId);
  if (!project) return { added: 0, revised: 0, duplicates: 0 };
  const seen = usedHashes(project.pages);
  const total = plan.reduce((n, it) => n + Object.keys(it.files).length, 0);
  let done = 0, duplicates = 0;
  const ready: { item: PlanItem; images: Partial<Record<Variant, ImageRef>> }[] = [];
  for (const item of plan) {
    const images: Partial<Record<Variant, ImageRef>> = {};
    for (const [v, inc] of Object.entries(item.files) as [Variant, Incoming][]) {
      const ref = await importImage(inc.file, inc.file.name);
      onProgress(++done, total);
      if (seen.has(ref.hash)) { duplicates++; continue; }
      seen.add(ref.hash);
      images[v] = ref;
    }
    if (Object.keys(images).length) ready.push({ item, images });
  }
  let added = 0, revised = 0;
  useStore.getState().update((d) => {
    for (const { item, images } of ready) {
      const existing = item.existingId && d.pages.find((p) => p.id === item.existingId);
      if (existing) {
        const rid = uid();
        existing.revisions.push({ id: rid, createdAt: Date.now(), note: '', images: { ...currentRevision(existing)?.images, ...images } });
        existing.currentRevisionId = rid;
        revised++;
      } else {
        d.pages.push(newPage(item.name, d.pages.map((p) => p.slug), images, { group: item.group }));
        added++;
      }
    }
    if (d.pages.length && !d.pages.some((p) => p.isHome)) d.pages[0].isHome = true;
  });
  return { added, revised, duplicates };
}
