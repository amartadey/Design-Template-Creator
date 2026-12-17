import { useEffect, useMemo, useState } from 'react';
import { useProject } from '../store';
import { VARIANTS } from '../types';
import { applyBulk, filesFromDrop, filesFromInput, planBulk, type Incoming } from '../lib/bulk';
import { Button, Dialog, Icon, Toggle, cx, toast, useFilePicker } from './ui';

export function BulkUpload({ open, onClose }: { open: boolean; onClose: () => void }) {
  const project = useProject()!;
  const [items, setItems] = useState<Incoming[]>([]);
  const [match, setMatch] = useState(true);
  const [over, setOver] = useState(false);
  const [progress, setProgress] = useState<[number, number] | null>(null);
  useEffect(() => { if (open) { setItems([]); setProgress(null); } }, [open]);

  const plan = useMemo(() => planBulk(items, project.pages, match), [items, project.pages, match]);
  const add = (more: Incoming[]) => setItems((x) => [...x, ...more.filter((m) => !x.some((i) => i.path === m.path))]);
  const pickFiles = useFilePicker((f) => add(filesFromInput(f)), { accept: 'image/*', multiple: true });
  const pickFolder = useFilePicker((f) => add(filesFromInput(f)), { folder: true });

  async function create() {
    setProgress([0, 1]);
    const r = await applyBulk(plan, (d, t) => setProgress([d, t]));
    onClose();
    const parts = [r.added && `added ${r.added} page${r.added === 1 ? '' : 's'}`, r.revised && `saved new versions of ${r.revised}`, r.duplicates && `skipped ${r.duplicates} duplicate image${r.duplicates === 1 ? '' : 's'}`].filter(Boolean);
    toast(parts.length ? `Done: ${parts.join(', ')}.` : 'Nothing new to add: every image is already in this project.');
  }

  const newCount = plan.filter((p) => !p.existingId).length;
  const revCount = plan.length - newCount;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Upload designs in bulk"
      wide
      footer={
        <>
          {progress && <span className="mr-auto text-[13px] text-muted">Importing {progress[0]} of {progress[1]}…</span>}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!plan.length || !!progress} onClick={create}>
            {revCount && newCount ? `Add ${newCount} pages, update ${revCount}` : revCount ? `Update ${revCount} page${revCount === 1 ? '' : 's'}` : `Add ${newCount} page${newCount === 1 ? '' : 's'}`}
          </Button>
        </>
      }
    >
      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={async (e) => { e.preventDefault(); setOver(false); add(await filesFromDrop(e.dataTransfer)); }}
        className={cx('grid gap-3 rounded-xl border-2 border-dashed px-6 py-8 text-center', over ? 'border-accent bg-accent/5' : 'border-line')}
      >
        <p className="font-medium">Drop images or folders here</p>
        <p className="mx-auto max-w-xl text-[13px] text-muted">
          Pages follow file name order, so 2-about comes before 10-contact. Number prefixes are removed from names. Subfolders become menu groups. Files ending in -mobile or -tablet attach to the page with the same name.
        </p>
        <div className="flex justify-center gap-2">
          <Button onClick={pickFiles}><Icon name="upload" />Choose images</Button>
          <Button onClick={pickFolder}><Icon name="folder" />Choose a folder</Button>
        </div>
      </div>

      {plan.length > 0 && (
        <div className="mt-5 grid gap-3">
          <div className="flex items-center justify-between gap-4">
            <h3 className="font-medium">{plan.length} page{plan.length === 1 ? '' : 's'} from {items.length} image{items.length === 1 ? '' : 's'}</h3>
            <div className="w-80"><Toggle label="Update pages with the same name" hint="Saves the upload as a new version instead of a duplicate page." checked={match} onChange={setMatch} /></div>
          </div>
          <ol className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-2">
            {plan.map((p, i) => (
              <li key={p.key} className="flex items-center gap-2 rounded-md border border-line p-2 text-[13px]">
                <span className="w-5 text-right text-xs text-muted">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{p.name}</div>
                  <div className="truncate text-xs text-muted">
                    {[p.group, VARIANTS.filter((v) => p.files[v]).join(' + '), p.existingId && 'new version'].filter(Boolean).join(', ')}
                  </div>
                </div>
                <button className="text-muted hover:text-ink" aria-label={`Remove ${p.name}`} onClick={() => setItems((x) => x.filter((it) => !Object.values(p.files).includes(it)))}>
                  <Icon name="x" size={14} />
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}
    </Dialog>
  );
}
