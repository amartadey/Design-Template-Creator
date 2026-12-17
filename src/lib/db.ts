import { createStore, get, set, del, values, keys, delMany } from 'idb-keyval';
import type { Project, Preset } from '../types';

const projects = createStore('dtc-projects', 'projects');
const blobs = createStore('dtc-blobs', 'blobs');
const presets = createStore('dtc-presets', 'presets');

export const db = {
  allProjects: () => values<Project>(projects),
  saveProject: (p: Project) => set(p.id, p, projects),
  deleteProject: (id: string) => del(id, projects),

  getBlob: (hash: string) => get<Blob>(hash, blobs),
  putBlob: (hash: string, b: Blob) => set(hash, b, blobs),

  allPresets: () => values<Preset>(presets),
  savePreset: (p: Preset) => set(p.id, p, presets),
  deletePreset: (id: string) => del(id, presets),

  /** Delete image blobs no project references any more. */
  async gcBlobs() {
    const used = new Set<string>();
    for (const p of await values<Project>(projects)) {
      if (p.logo) used.add(p.logo.hash);
      for (const pg of p.pages) for (const r of pg.revisions) for (const i of Object.values(r.images)) if (i) used.add(i.hash);
    }
    const orphans = (await keys<string>(blobs)).filter((k) => !used.has(k));
    if (orphans.length) await delMany(orphans, blobs);
  },
};

// In-memory object URLs for stored blobs, shared by the whole app.
const urls = new Map<string, string>();
const pending = new Map<string, Promise<string | undefined>>();

export const cachedUrl = (hash: string) => urls.get(hash);

export function blobUrl(hash: string): Promise<string | undefined> {
  const u = urls.get(hash);
  if (u) return Promise.resolve(u);
  let p = pending.get(hash);
  if (!p) {
    p = db.getBlob(hash).then((b) => {
      if (!b) return undefined;
      const url = URL.createObjectURL(b);
      urls.set(hash, url);
      return url;
    });
    pending.set(hash, p);
  }
  return p;
}

export function rememberUrl(hash: string, b: Blob) {
  if (!urls.has(hash)) urls.set(hash, URL.createObjectURL(b));
}
