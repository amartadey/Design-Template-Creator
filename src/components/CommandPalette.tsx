import { useEffect, useRef, useState } from 'react';
import { cx } from './ui';

export interface Command { id: string; label: string; hint?: string; run: () => void }

export function CommandPalette({ open, onClose, commands }: { open: boolean; onClose: () => void; commands: Command[] }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  useEffect(() => {
    const d = ref.current!;
    if (open && !d.open) { setQ(''); setI(0); d.showModal(); }
    if (!open && d.open) d.close();
  }, [open]);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = commands.filter((c) => words.every((w) => c.label.toLowerCase().includes(w))).slice(0, 12);
  const run = (c?: Command) => { if (!c) return; onClose(); c.run(); };
  return (
    <dialog ref={ref} onClose={onClose} onClick={(e) => e.target === ref.current && onClose()} className="mx-auto mt-[14vh] w-[min(560px,92vw)] rounded-xl border border-line bg-panel p-0 shadow-2xl">
      {open && (
        <div>
          <input
            autoFocus
            value={q}
            onChange={(e) => { setQ(e.target.value); setI(0); }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setI((i + 1) % Math.max(1, list.length)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setI((i - 1 + list.length) % Math.max(1, list.length)); }
              if (e.key === 'Enter') run(list[i]);
            }}
            placeholder="Type a command or page name"
            aria-label="Command"
            role="combobox"
            aria-expanded="true"
            aria-controls="cmd-list"
            className="h-12 w-full border-b border-line bg-transparent px-4 text-[15px] outline-none"
          />
          <ul id="cmd-list" role="listbox" className="max-h-80 overflow-auto p-1.5 scroll-thin">
            {list.map((c, n) => (
              <li key={c.id} role="option" aria-selected={n === i}>
                <button
                  type="button"
                  onMouseEnter={() => setI(n)}
                  onClick={() => run(c)}
                  className={cx('flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-[13px]', n === i && 'bg-hover')}
                >
                  {c.label}
                  {c.hint && <kbd className="font-mono text-[11px] text-muted">{c.hint}</kbd>}
                </button>
              </li>
            ))}
            {!list.length && <li className="px-3 py-6 text-center text-[13px] text-muted">No command matches “{q}”.</li>}
          </ul>
        </div>
      )}
    </dialog>
  );
}
