import { useEffect, useMemo, useState } from 'react';
import { useProject, useStore, type CanvasMode } from '../store';
import type { Variant } from '../types';
import { buildPreviewPage } from '../export/build';
import { Button, Icon, IconButton, Segmented, toggleTheme, cx } from './ui';
import { PageList } from './PageList';
import { Canvas } from './Canvas';
import { Inspector } from './Inspector';
import { ExportDialog } from './ExportDialog';
import { BulkUpload } from './BulkUpload';
import { CommandPalette, type Command } from './CommandPalette';
import { Logo } from './Dashboard';

const DEVICES: { value: Variant; label: React.ReactNode; title: string }[] = [
  { value: 'desktop', label: <Icon name="desktop" />, title: 'Desktop design' },
  { value: 'tablet', label: <Icon name="tablet" />, title: 'Tablet design' },
  { value: 'mobile', label: <Icon name="mobile" />, title: 'Mobile design' },
];
const MODES: { value: CanvasMode; label: string; title: string }[] = [
  { value: 'preview', label: 'Preview', title: 'Click through the presentation as your client will' },
  { value: 'edit', label: 'Hotspots', title: 'Draw clickable areas and pinned regions' },
  { value: 'compare', label: 'Compare', title: 'Compare two versions of this page' },
];

export async function openPreviewTab() {
  const p = useStore.getState().projects.find((x) => x.id === useStore.getState().currentId);
  if (!p) return;
  const html = await buildPreviewPage(p);
  window.open(URL.createObjectURL(new Blob([html], { type: 'text/html' })), '_blank');
}

export function Editor() {
  const project = useProject()!;
  const { device, mode, past, future, set, undo, redo, update, open } = useStore();
  const [exportOpen, setExportOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const typing = (e.target as HTMLElement).closest('input,textarea,select,[contenteditable]');
      if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); setPaletteOpen(true); return; }
      if (mod && e.key.toLowerCase() === 'e') { e.preventDefault(); setExportOpen(true); return; }
      if (typing) return;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
      else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [undo, redo]);

  const commands = useMemo<Command[]>(() => [
    { id: 'export', label: 'Export…', hint: 'Ctrl E', run: () => setExportOpen(true) },
    { id: 'bulk', label: 'Upload designs in bulk', run: () => setBulkOpen(true) },
    { id: 'tab', label: 'Open preview in a new tab', run: openPreviewTab },
    ...MODES.map((m) => ({ id: `mode-${m.value}`, label: `Switch to ${m.label}`, run: () => set({ mode: m.value }) })),
    ...DEVICES.map((d) => ({ id: `dev-${d.value}`, label: `Show ${d.title.toLowerCase()}`, run: () => set({ device: d.value }) })),
    ...project.pages.map((p) => ({ id: `go-${p.id}`, label: `Go to ${p.name}`, run: () => set({ pageId: p.id }) })),
    { id: 'undo', label: 'Undo', hint: 'Ctrl Z', run: undo },
    { id: 'redo', label: 'Redo', hint: 'Ctrl Shift Z', run: redo },
    { id: 'theme', label: 'Switch light or dark theme', run: toggleTheme },
    { id: 'home', label: 'Back to all projects', run: () => open(null) },
  ], [project.pages, set, undo, redo, open]);

  return (
    <div className="grid h-full grid-rows-[48px_minmax(0,1fr)]">
      <header className="flex items-center gap-2 border-b border-line bg-panel px-2">
        <IconButton label="All projects" onClick={() => open(null)}><Logo /></IconButton>
        <input
          aria-label="Project name"
          value={project.name}
          onChange={(e) => update((d) => { d.name = e.target.value; }, 'name')}
          className="h-8 w-56 rounded-md bg-transparent px-2 font-semibold outline-none hover:bg-hover focus:bg-hover"
        />
        <div className="flex">
          <IconButton label="Undo (Ctrl Z)" disabled={!past.length} onClick={undo}><Icon name="undo" /></IconButton>
          <IconButton label="Redo (Ctrl Shift Z)" disabled={!future.length} onClick={redo}><Icon name="redo" /></IconButton>
        </div>
        <div className="flex flex-1 items-center justify-center gap-3">
          <Segmented label="Canvas mode" value={mode} onChange={(m) => set({ mode: m })} options={MODES} />
          <Segmented label="Device" value={device} onChange={(d) => set({ device: d })} options={DEVICES} />
        </div>
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          className="hidden h-8 items-center gap-2 rounded-md border border-line px-2.5 text-[13px] text-muted hover:bg-hover lg:flex"
        >
          <Icon name="search" />Commands<kbd className="font-mono text-[11px]">Ctrl K</kbd>
        </button>
        <IconButton label="Open preview in a new tab" onClick={openPreviewTab}><Icon name="play" /></IconButton>
        <IconButton label="Switch light or dark theme" onClick={toggleTheme}><Icon name="moon" className="dark:hidden" /><Icon name="sun" className="hidden dark:block" /></IconButton>
        <Button variant="primary" onClick={() => setExportOpen(true)}><Icon name="download" />Export</Button>
      </header>
      <div className={cx('grid min-h-0 grid-cols-[248px_minmax(0,1fr)_316px]')}>
        <PageList onBulk={() => setBulkOpen(true)} />
        <Canvas />
        <Inspector />
      </div>
      <ExportDialog open={exportOpen} onClose={() => setExportOpen(false)} />
      <BulkUpload open={bulkOpen} onClose={() => setBulkOpen(false)} />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} commands={commands} />
    </div>
  );
}
