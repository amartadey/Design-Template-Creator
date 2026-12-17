import { create } from 'zustand';
import type { ImageRef, Page, Preset, Project, Variant } from './types';
import { defaultSettings, emptyHotspots, emptySticky } from './types';
import { db } from './lib/db';
import { uid, uniqueSlug } from './lib/util';
import { normalizeProject } from './export/extras';

export type CanvasMode = 'preview' | 'edit' | 'compare';

interface State {
  loaded: boolean;
  projects: Project[];
  presets: Preset[];
  currentId: string | null;
  past: Project[];
  future: Project[];
  lastKey: string;
  lastAt: number;

  pageId: string | null;
  selection: string[];
  device: Variant;
  mode: CanvasMode;
  hotspotId: string | null;
  compareWith: string | null;

  load(): Promise<void>;
  open(id: string | null): void;
  createProject(o?: { name?: string; preset?: Preset; pages?: Page[]; client?: string }): Project;
  addProject(p: Project): void;
  duplicate(id: string): void;
  remove(id: string): void;
  setMeta(id: string, patch: Partial<Pick<Project, 'archived' | 'name'>>): void;
  /** Mutate a copy of the open project. Edits with the same `key` within a second merge into one undo step. */
  update(recipe: (draft: Project) => void, key?: string): void;
  undo(): void;
  redo(): void;
  set(patch: Partial<Pick<State, 'pageId' | 'selection' | 'device' | 'mode' | 'hotspotId' | 'compareWith'>>): void;
  savePreset(name: string): void;
  deletePreset(id: string): void;
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();
function persist(p: Project) {
  clearTimeout(timers.get(p.id));
  timers.set(p.id, setTimeout(() => db.saveProject(p), 400));
}

export const newPage = (name: string, taken: string[], images: Partial<Record<Variant, ImageRef>> = {}, extra: Partial<Page> = {}): Page => {
  const rid = uid();
  return {
    id: uid(), name, slug: uniqueSlug(name, taken), title: name, metaDesc: '', alt: '', group: '', isHome: false, hidden: false,
    revisions: [{ id: rid, createdAt: Date.now(), note: '', images }], currentRevisionId: rid,
    hotspots: emptyHotspots(), sticky: emptySticky(), ...extra,
  };
};

export const useStore = create<State>()((set, get) => {
  const replace = (p: Project) => set({ projects: get().projects.map((x) => (x.id === p.id ? p : x)) });
  const current = () => get().projects.find((p) => p.id === get().currentId);

  return {
    loaded: false, projects: [], presets: [], currentId: null, past: [], future: [], lastKey: '', lastAt: 0,
    pageId: null, selection: [], device: 'desktop', mode: 'preview', hotspotId: null, compareWith: null,

    async load() {
      const [projects, presets] = await Promise.all([db.allProjects(), db.allPresets()]);
      set({ projects: projects.map(normalizeProject).sort((a, b) => b.updatedAt - a.updatedAt), presets, loaded: true });
      const last = sessionStorage.getItem('dtc-open');
      if (last && get().projects.some((p) => p.id === last)) get().open(last);
      db.gcBlobs();
    },

    open(id) {
      if (id) sessionStorage.setItem('dtc-open', id);
      else sessionStorage.removeItem('dtc-open');
      const p = get().projects.find((x) => x.id === id);
      set({ currentId: id, past: [], future: [], pageId: p?.pages[0]?.id ?? null, selection: [], mode: 'preview', hotspotId: null, compareWith: null });
    },

    createProject(o = {}) {
      const now = Date.now();
      const p: Project = {
        id: uid(), name: o.name || 'Untitled presentation', client: o.client ?? '', designer: '', createdAt: now, updatedAt: now,
        archived: false, logo: null, settings: o.preset ? structuredClone(o.preset.settings) : defaultSettings(), pages: o.pages ?? [],
      };
      if (p.pages.length && !p.pages.some((x) => x.isHome)) p.pages[0].isHome = true;
      get().addProject(p);
      return p;
    },

    addProject(p) {
      set({ projects: [p, ...get().projects] });
      db.saveProject(p);
    },

    duplicate(id) {
      const src = get().projects.find((p) => p.id === id);
      if (!src) return;
      const now = Date.now();
      get().addProject({ ...structuredClone(src), id: uid(), name: `${src.name} copy`, createdAt: now, updatedAt: now });
    },

    remove(id) {
      set({ projects: get().projects.filter((p) => p.id !== id) });
      db.deleteProject(id).then(() => db.gcBlobs());
    },

    setMeta(id, patch) {
      const p = get().projects.find((x) => x.id === id);
      if (!p) return;
      const next = { ...p, ...patch };
      replace(next);
      persist(next);
    },

    update(recipe, key) {
      const cur = current();
      if (!cur) return;
      const draft = structuredClone(cur);
      recipe(draft);
      draft.updatedAt = Date.now();
      const { lastKey, lastAt, past } = get();
      const merge = key && key === lastKey && draft.updatedAt - lastAt < 1000;
      set({ past: merge ? past : [...past.slice(-99), cur], future: [], lastKey: key ?? '', lastAt: draft.updatedAt });
      replace(draft);
      persist(draft);
    },

    undo() {
      const { past, future } = get();
      const cur = current();
      if (!past.length || !cur) return;
      const prev = past[past.length - 1];
      set({ past: past.slice(0, -1), future: [cur, ...future], lastKey: '' });
      replace(prev);
      persist(prev);
    },

    redo() {
      const { past, future } = get();
      const cur = current();
      if (!future.length || !cur) return;
      const next = future[0];
      set({ past: [...past, cur], future: future.slice(1), lastKey: '' });
      replace(next);
      persist(next);
    },

    set: (patch) => set(patch),

    savePreset(name) {
      const cur = current();
      if (!cur) return;
      const preset: Preset = { id: uid(), name, settings: structuredClone(cur.settings) };
      preset.settings.output.password = '';
      set({ presets: [...get().presets, preset] });
      db.savePreset(preset);
    },

    deletePreset(id) {
      set({ presets: get().presets.filter((p) => p.id !== id) });
      db.deletePreset(id);
    },
  };
});

export const useProject = () => useStore((s) => s.projects.find((p) => p.id === s.currentId));
export const usePage = () =>
  useStore((s) => s.projects.find((p) => p.id === s.currentId)?.pages.find((pg) => pg.id === s.pageId));
