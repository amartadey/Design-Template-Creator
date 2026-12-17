import { useState } from 'react';
import { useStore } from '../store';
import type { Project } from '../types';
import { currentRevision } from '../types';
import { createSampleProject } from '../lib/sample';
import { applyBulk, filesFromDrop, planBulk } from '../lib/bulk';
import { download, timeAgo } from '../lib/util';
import { exportProjectFile, importProjectFile } from '../export/extras';
import { Button, Dialog, Icon, IconButton, Segmented, Thumb, cx, inputCls, toast, toggleTheme, useFilePicker } from './ui';

const cover = (p: Project) => {
  const i = p.pages[0] && currentRevision(p.pages[0])?.images;
  return i ? (i.desktop ?? i.tablet ?? i.mobile)?.hash : undefined;
};

export function Dashboard() {
  const { projects, presets, open, createProject, duplicate, remove, setMeta, addProject } = useStore();
  const [q, setQ] = useState('');
  const [view, setView] = useState<'active' | 'archived'>('active');
  const [confirm, setConfirm] = useState<Project | null>(null);
  const [busy, setBusy] = useState('');
  const [drag, setDrag] = useState(false);

  const list = projects
    .filter((p) => (view === 'archived') === p.archived)
    .filter((p) => !q || `${p.name} ${p.client}`.toLowerCase().includes(q.toLowerCase()));

  const pickProject = useFilePicker(async ([f]) => {
    try {
      setBusy('Importing project…');
      const p = await importProjectFile(f);
      addProject(p);
      toast(`Imported ${p.name}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'error');
    } finally {
      setBusy('');
    }
  }, { accept: '.dtc,.zip,.json' });

  async function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDrag(false);
    const items = await filesFromDrop(e.dataTransfer);
    if (!items.length) return toast('Drop PNG, JPG or WebP mockups, or a folder of them.', 'error');
    const folder = e.dataTransfer.items[0]?.webkitGetAsEntry();
    const p = createProject({ name: folder?.isDirectory ? folder.name : 'Untitled presentation' });
    open(p.id);
    const r = await applyBulk(planBulk(items, [], false));
    toast(`Created ${r.added} page${r.added === 1 ? '' : 's'}${r.duplicates ? `, skipped ${r.duplicates} duplicate image${r.duplicates === 1 ? '' : 's'}` : ''}`);
  }

  async function sample() {
    setBusy('Drawing sample mockups…');
    const p = await createSampleProject();
    setBusy('');
    open(p.id);
  }

  return (
    <div
      className="min-h-full"
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
      onDragLeave={(e) => e.currentTarget === e.target && setDrag(false)}
      onDrop={onDrop}
    >
      <header className="sticky top-0 z-10 border-b border-line bg-paper/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-6">
          <Logo />
          <h1 className="text-[15px] font-semibold">Template Creator</h1>
          <div className="flex-1" />
          <IconButton label="Switch light or dark theme" onClick={toggleTheme}><Icon name="moon" className="dark:hidden" /><Icon name="sun" className="hidden dark:block" /></IconButton>
          <Button onClick={pickProject}><Icon name="upload" />Import project</Button>
          <NewButton presets={presets.map((p) => [p.id, p.name])} onCreate={(presetId) => open(createProject({ preset: presets.find((p) => p.id === presetId) }).id)} />
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-8">
        {projects.length === 0 ? (
          <section className={cx('grid place-items-center rounded-2xl border-2 border-dashed px-6 py-24 text-center transition-colors', drag ? 'border-accent bg-accent/5' : 'border-line')}>
            <div className="grid max-w-md gap-4">
              <h2 className="text-2xl font-semibold tracking-tight">Turn mockups into a clickable client presentation</h2>
              <p className="text-muted">Drop a folder of page designs here. Each image becomes a page, subfolders become menu groups, and files ending in -mobile or -tablet become device versions.</p>
              <div className="flex justify-center gap-2">
                <Button variant="primary" onClick={() => open(createProject().id)}>New presentation</Button>
                <Button onClick={sample}>Open a sample</Button>
              </div>
            </div>
          </section>
        ) : (
          <>
            <div className="mb-6 flex flex-wrap items-center gap-3">
              <div className="relative w-72">
                <Icon name="search" className="absolute top-2 left-2.5 text-muted" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by project or client" aria-label="Search projects" className={cx(inputCls, 'pl-8')} />
              </div>
              <Segmented label="Show" value={view} onChange={setView} options={[{ value: 'active', label: 'Active' }, { value: 'archived', label: 'Archived' }]} />
              <div className="flex-1" />
              <p className="text-[13px] text-muted">Drop a folder anywhere to start a new presentation</p>
            </div>
            {list.length === 0 && <p className="py-16 text-center text-muted">{q ? `No projects match “${q}”.` : 'Nothing archived. Archive a project from its menu to tidy this list.'}</p>}
            <ul className={cx('grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-6 rounded-xl', drag && 'outline-2 outline-dashed outline-accent outline-offset-8')}>
              {list.map((p) => (
                <li key={p.id} className="group relative">
                  <button type="button" onClick={() => open(p.id)} className="block w-full text-left">
                    <Thumb hash={cover(p)} className="aspect-[16/10] w-full rounded-lg border border-line shadow-sm transition-transform group-hover:-translate-y-0.5" />
                    <div className="mt-2.5 pr-8">
                      <div className="truncate font-medium">{p.name}</div>
                      <div className="truncate text-[13px] text-muted">
                        {[p.client, `${p.pages.length} page${p.pages.length === 1 ? '' : 's'}`, `edited ${timeAgo(p.updatedAt)}`].filter(Boolean).join(', ')}
                      </div>
                    </div>
                  </button>
                  <ProjectMenu
                    archived={p.archived}
                    onDuplicate={() => duplicate(p.id)}
                    onArchive={() => setMeta(p.id, { archived: !p.archived })}
                    onExport={async () => download(new Blob([await exportProjectFile(p) as BlobPart]), `${p.name}.dtc`)}
                    onDelete={() => setConfirm(p)}
                  />
                </li>
              ))}
            </ul>
          </>
        )}
      </main>

      {busy && <div className="fixed inset-0 z-50 grid place-items-center bg-black/30"><p className="rounded-lg bg-panel px-5 py-3 shadow-xl">{busy}</p></div>}

      <Dialog
        open={!!confirm}
        onClose={() => setConfirm(null)}
        title="Delete project?"
        footer={<><Button onClick={() => setConfirm(null)}>Keep it</Button><Button variant="primary" className="bg-[#c2263b] hover:bg-[#a51f31]" onClick={() => { remove(confirm!.id); setConfirm(null); }}>Delete project</Button></>}
      >
        <p>{confirm?.name} and its images will be removed from this browser. Export a project file first if you might need it again.</p>
      </Dialog>
    </div>
  );
}

function NewButton({ presets, onCreate }: { presets: [string, string][]; onCreate: (presetId?: string) => void }) {
  if (!presets.length) return <Button variant="primary" onClick={() => onCreate()}><Icon name="plus" />New presentation</Button>;
  return (
    <div className="flex">
      <Button variant="primary" className="rounded-r-none" onClick={() => onCreate()}><Icon name="plus" />New presentation</Button>
      <select aria-label="New from preset" value="" onChange={(e) => e.target.value && onCreate(e.target.value)} className="h-8 w-7 rounded-r-md border-l border-white/30 bg-accent text-white">
        <option value="" disabled>From preset</option>
        {presets.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </div>
  );
}

function ProjectMenu(p: { archived: boolean; onDuplicate: () => void; onArchive: () => void; onExport: () => void; onDelete: () => void }) {
  const [open, setOpen] = useState(false);
  const item = 'block w-full rounded px-2.5 py-1.5 text-left text-[13px] hover:bg-hover';
  return (
    <div className="absolute right-0 bottom-3" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <IconButton label="Project actions" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="more" /></IconButton>
      {open && (
        <div className="absolute right-0 bottom-9 z-20 w-44 rounded-lg border border-line bg-panel p-1 shadow-xl">
          <button className={item} onClick={() => { p.onDuplicate(); setOpen(false); }}>Duplicate</button>
          <button className={item} onClick={() => { p.onExport(); setOpen(false); }}>Export project file</button>
          <button className={item} onClick={() => { p.onArchive(); setOpen(false); }}>{p.archived ? 'Restore' : 'Archive'}</button>
          <button className={cx(item, 'text-[#c2263b]')} onClick={() => { p.onDelete(); setOpen(false); }}>Delete</button>
        </div>
      )}
    </div>
  );
}

export function Logo() {
  return (
    <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="7" fill="#2D6CDF" />
      <path d="M9 9h14v14H9z" fill="none" stroke="white" strokeWidth="2" />
      <path d="M4 9h3M9 4v3M25 23h3M23 25v3" stroke="white" strokeWidth="2" />
    </svg>
  );
}
