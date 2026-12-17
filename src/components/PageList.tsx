import { useState } from 'react';
import { newPage, useProject, useStore } from '../store';
import { VARIANTS, currentRevision, revisionNumber } from '../types';
import { applyBulk, filesFromDrop, filesFromInput, planBulk } from '../lib/bulk';
import { fileNames } from '../export/build';
import { Button, Icon, IconButton, Thumb, cx, inputCls, toast, useFilePicker } from './ui';

export function PageList({ onBulk }: { onBulk: () => void }) {
  const project = useProject()!;
  const { pageId, selection, set, update } = useStore();
  const [dragId, setDragId] = useState<string | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);
  const [fileOver, setFileOver] = useState(false);
  const [groupName, setGroupName] = useState<string | null>(null);
  const names = fileNames(project, 'html').files;

  const addFiles = async (files: File[]) => {
    const items = filesFromInput(files);
    if (!items.length) return;
    const r = await applyBulk(planBulk(items, project.pages, false));
    toast(`Added ${r.added} page${r.added === 1 ? '' : 's'}${r.duplicates ? `, skipped ${r.duplicates} duplicate${r.duplicates === 1 ? '' : 's'}` : ''}`);
  };
  const pick = useFilePicker(addFiles, { accept: 'image/*', multiple: true });

  const addBlank = () => {
    let id = '';
    update((d) => {
      const pg = newPage('New page', d.pages.map((p) => p.slug));
      if (!d.pages.length) pg.isHome = true;
      id = pg.id;
      d.pages.push(pg);
    });
    set({ pageId: id });
  };

  const move = (from: string, to: number) =>
    update((d) => {
      const i = d.pages.findIndex((p) => p.id === from);
      const [pg] = d.pages.splice(i, 1);
      d.pages.splice(to > i ? to - 1 : to, 0, pg);
    });

  const toggleSel = (id: string) => set({ selection: selection.includes(id) ? selection.filter((x) => x !== id) : [...selection, id] });

  const bulkEdit = (fn: (ids: Set<string>) => void, msg: string) => {
    fn(new Set(selection));
    set({ selection: [] });
    toast(msg);
  };

  async function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setFileOver(false);
    if (dragId) {
      if (overIdx !== null) move(dragId, overIdx);
      setDragId(null);
      setOverIdx(null);
      return;
    }
    const items = await filesFromDrop(e.dataTransfer);
    if (!items.length) return;
    const r = await applyBulk(planBulk(items, project.pages, false));
    toast(`Added ${r.added} page${r.added === 1 ? '' : 's'}`);
  }

  return (
    <aside
      className={cx('flex min-h-0 flex-col border-r border-line bg-panel', fileOver && 'bg-accent/5 outline-2 -outline-offset-2 outline-dashed outline-accent')}
      onDragOver={(e) => { e.preventDefault(); if (!dragId) setFileOver(true); }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setFileOver(false)}
      onDrop={onDrop}
    >
      <div className="flex items-center gap-1 border-b border-line px-3 py-2">
        <h2 className="flex-1 text-[13px] font-semibold">Pages <span className="font-normal text-muted">{project.pages.length}</span></h2>
        <IconButton label="Add blank page" onClick={addBlank}><Icon name="plus" /></IconButton>
        <IconButton label="Add pages from images" onClick={pick}><Icon name="upload" /></IconButton>
        <IconButton label="Upload designs in bulk" onClick={onBulk}><Icon name="folder" /></IconButton>
      </div>

      {selection.length > 0 && (
        <div className="grid gap-2 border-b border-line bg-hover px-3 py-2 text-[13px]">
          <div className="flex items-center justify-between">
            <span>{selection.length} selected</span>
            <button className="text-muted hover:text-ink" onClick={() => set({ selection: [] })}>Clear</button>
          </div>
          {groupName === null ? (
            <div className="flex flex-wrap gap-1">
              <Button size="sm" onClick={() => bulkEdit((ids) => update((d) => d.pages.forEach((p) => ids.has(p.id) && (p.hidden = !p.hidden))), 'Menu visibility switched')}>Show / hide</Button>
              <Button size="sm" onClick={() => setGroupName('')}>Set group</Button>
              <Button size="sm" variant="danger" onClick={() => bulkEdit((ids) => update((d) => {
                d.pages = d.pages.filter((p) => !ids.has(p.id));
                if (d.pages.length && !d.pages.some((p) => p.isHome)) d.pages[0].isHome = true;
              }), `Deleted ${selection.length} page${selection.length === 1 ? '' : 's'}. Press Ctrl Z to undo.`)}>Delete</Button>
            </div>
          ) : (
            <form className="flex gap-1" onSubmit={(e) => { e.preventDefault(); const g = groupName; bulkEdit((ids) => update((d) => d.pages.forEach((p) => ids.has(p.id) && (p.group = g))), g ? `Moved into ${g}` : 'Removed from group'); setGroupName(null); }}>
              <input autoFocus list="dtc-groups" value={groupName} onChange={(e) => setGroupName(e.target.value)} placeholder="Group name, empty for none" aria-label="Group name" className={cx(inputCls, 'h-7')} />
              <Button size="sm" variant="primary" type="submit">Set</Button>
            </form>
          )}
        </div>
      )}

      <ul className="min-h-0 flex-1 overflow-auto p-1.5 scroll-thin" onDragLeave={() => setOverIdx(null)}>
        {project.pages.map((p, i) => {
          const rev = currentRevision(p);
          const img = rev?.images.desktop ?? rev?.images.tablet ?? rev?.images.mobile;
          const nVariants = VARIANTS.filter((v) => rev?.images[v]).length;
          const prevGroup = project.pages[i - 1]?.group;
          return (
            <li key={p.id}>
              {p.group && p.group !== prevGroup && <div className="px-2 pt-2.5 pb-1 text-xs font-medium text-muted">{p.group}</div>}
              {overIdx === i && dragId && <div className="mx-2 h-0.5 rounded bg-accent" />}
              <div
                draggable
                onDragStart={(e) => { setDragId(p.id); e.dataTransfer.effectAllowed = 'move'; }}
                onDragEnd={() => { setDragId(null); setOverIdx(null); }}
                onDragOver={(e) => {
                  if (!dragId) return;
                  e.preventDefault();
                  const r = e.currentTarget.getBoundingClientRect();
                  setOverIdx(e.clientY > r.top + r.height / 2 ? i + 1 : i);
                }}
                onClick={() => set({ pageId: p.id, hotspotId: null })}
                className={cx(
                  'group flex cursor-pointer items-center gap-2 rounded-md py-1.5 pr-1.5 pl-1',
                  p.group && 'ml-2',
                  pageId === p.id ? 'bg-accent/10' : 'hover:bg-hover',
                  dragId === p.id && 'opacity-40',
                )}
              >
                <input
                  type="checkbox"
                  aria-label={`Select ${p.name}`}
                  checked={selection.includes(p.id)}
                  onClick={(e) => e.stopPropagation()}
                  onChange={() => toggleSel(p.id)}
                  className={cx('size-3.5 shrink-0 accent-accent', !selection.length && 'opacity-0 group-hover:opacity-100 focus:opacity-100')}
                />
                <Thumb hash={img?.hash} className="h-8 w-12 shrink-0 rounded border border-line" />
                <div className="min-w-0 flex-1">
                  <div className={cx('flex items-center gap-1 truncate text-[13px] font-medium', p.hidden && 'text-muted')}>
                    {p.isHome && <Icon name="home" size={12} className="shrink-0 text-accent" />}
                    <span className="truncate">{p.name}</span>
                    {p.hidden && <Icon name="eyeOff" size={12} className="shrink-0" />}
                  </div>
                  <div className="truncate text-xs text-muted">
                    {names.get(p.id)}
                    {p.revisions.length > 1 && `, v${revisionNumber(p)}`}
                    {nVariants > 1 && `, ${nVariants} devices`}
                    {!img && ', no design yet'}
                  </div>
                </div>
              </div>
            </li>
          );
        })}
        {overIdx === project.pages.length && dragId && <li className="mx-2 h-0.5 rounded bg-accent" />}
        {!project.pages.length && (
          <li className="grid gap-3 px-3 py-10 text-center text-[13px] text-muted">
            <p>Drop page designs here, or a folder of them.</p>
            <Button variant="primary" onClick={pick} className="justify-self-center">Choose images</Button>
          </li>
        )}
      </ul>
      <datalist id="dtc-groups">
        {[...new Set(project.pages.map((p) => p.group).filter(Boolean))].map((g) => <option key={g} value={g} />)}
      </datalist>
    </aside>
  );
}
