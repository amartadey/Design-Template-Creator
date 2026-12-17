import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { blobUrl, cachedUrl } from '../lib/db';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
export { cx };

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'outline' | 'danger'; size?: 'sm' | 'md' };
export function Button({ variant = 'outline', size = 'md', className, ...p }: BtnProps) {
  return (
    <button
      type="button"
      {...p}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded-md font-medium whitespace-nowrap transition-colors disabled:opacity-40 disabled:pointer-events-none',
        size === 'sm' ? 'h-7 px-2 text-[13px]' : 'h-8 px-3',
        variant === 'primary' && 'bg-accent text-white hover:bg-[#2459bd]',
        variant === 'outline' && 'border border-line bg-panel hover:bg-hover',
        variant === 'ghost' && 'hover:bg-hover',
        variant === 'danger' && 'text-[#c2263b] hover:bg-[#c2263b]/10',
        className,
      )}
    />
  );
}

export function IconButton({ label, className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...p}
      className={cx('inline-grid place-items-center size-8 rounded-md text-muted hover:text-ink hover:bg-hover disabled:opacity-30 disabled:pointer-events-none', className)}
    />
  );
}

const PATHS: Record<string, string> = {
  plus: 'M8 3v10M3 8h10',
  undo: 'M5 4L2 7l3 3M2 7h8a4 4 0 010 8H8',
  redo: 'M11 4l3 3-3 3M14 7H6a4 4 0 000 8h2',
  back: 'M10 3L5 8l5 5',
  upload: 'M8 11V2M4.5 5.5L8 2l3.5 3.5M2.5 11v2.5h11V11',
  download: 'M8 2v9M4.5 7.5L8 11l3.5-3.5M2.5 11v2.5h11V11',
  trash: 'M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 9h5.8l.6-9',
  eye: 'M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8zM8 10a2 2 0 100-4 2 2 0 000 4z',
  eyeOff: 'M2 2l12 12M6.6 6.6A2 2 0 009.4 9.4M4.2 4.7C2.6 5.9 1.5 8 1.5 8S4 12.5 8 12.5c1.3 0 2.4-.4 3.4-1M7 3.6c.3 0 .7-.1 1-.1 4 0 6.5 4.5 6.5 4.5s-.5 1-1.5 2',
  home: 'M2.5 7.5L8 3l5.5 4.5V13h-4V9.5h-3V13h-4z',
  desktop: 'M2 3h12v8H2zM6 14h4M8 11v3',
  tablet: 'M4 2h8v12H4zM7.5 12h1',
  mobile: 'M5 2h6v12H5zM7.5 12h1',
  sun: 'M8 11a3 3 0 100-6 3 3 0 000 6zM8 1v1.5M8 13.5V15M1 8h1.5M13.5 8H15M3 3l1 1M12 12l1 1M3 13l1-1M12 4l1-1',
  moon: 'M13.5 9.5A6 6 0 016.5 2.5a6 6 0 107 7z',
  search: 'M7 12A5 5 0 107 2a5 5 0 000 10zM14 14l-3.5-3.5',
  copy: 'M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3',
  grip: 'M6 4h.01M10 4h.01M6 8h.01M10 8h.01M6 12h.01M10 12h.01',
  x: 'M4 4l8 8M12 4l-8 8',
  layers: 'M8 2l6 3.5L8 9 2 5.5zM2 8.5L8 12l6-3.5M2 11.5L8 15l6-3.5',
  cursor: 'M3 2l9 5-4 1.2L6.5 12z',
  compare: 'M8 2v12M2.5 3.5h11v9h-11z',
  play: 'M5 3l8 5-8 5z',
  folder: 'M2 4h4l1.5 1.5H14V13H2z',
  more: 'M3.5 8h.01M8 8h.01M12.5 8h.01',
  check: 'M3 8.5L6.5 12 13 4.5',
};
export function Icon({ name, size = 16, className }: { name: keyof typeof PATHS | string; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" className={className}>
      <path d={PATHS[name]} fill="none" stroke="currentColor" strokeWidth={name === 'grip' || name === 'more' ? 2.6 : 1.5} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Field({ label, hint, children, inline }: { label: string; hint?: ReactNode; children: (id: string) => ReactNode; inline?: boolean }) {
  const id = useId();
  return (
    <div className={cx(inline ? 'flex items-center justify-between gap-3' : 'grid gap-1')}>
      <label htmlFor={id} className="text-[13px] text-muted">{label}</label>
      {children(id)}
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
}

export const inputCls = 'h-8 w-full rounded-md border border-line bg-panel px-2.5 text-[13px] outline-none focus:border-accent';

export function TextInput({ value, onChange, ...p }: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange'> & { value: string; onChange: (v: string) => void }) {
  return <input {...p} value={value} onChange={(e) => onChange(e.target.value)} className={cx(inputCls, p.className)} />;
}

export function Select<T extends string>({ id, value, onChange, options }: { id?: string; value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value as T)} className={inputCls}>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
}

export function Toggle({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  const id = useId();
  return (
    <div className="grid gap-0.5">
      <label htmlFor={id} className="flex items-center justify-between gap-3 cursor-pointer text-[13px]">
        <span>{label}</span>
        <input id={id} type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="relative h-[18px] w-8 shrink-0 rounded-full bg-line transition-colors peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-accent after:absolute after:top-[2px] after:left-[2px] after:size-[14px] after:rounded-full after:bg-white after:shadow after:transition-transform peer-checked:after:translate-x-[14px]" />
      </label>
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
}

export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; title?: string }[]; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-md border border-line bg-paper p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          title={o.title}
          onClick={() => onChange(o.value)}
          className={cx('inline-flex h-6 items-center gap-1 rounded px-2 text-[13px]', value === o.value ? 'bg-panel shadow-sm text-ink' : 'text-muted hover:text-ink')}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Dialog({ open, onClose, title, children, wide, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className={cx('m-auto max-h-[88vh] rounded-xl border border-line bg-panel p-0 shadow-2xl', wide ? 'w-[min(1040px,94vw)]' : 'w-[min(520px,94vw)]')}
    >
      {open && (
        <div className="flex max-h-[88vh] flex-col">
          <header className="flex items-center justify-between border-b border-line px-5 py-3">
            <h2 className="text-[15px] font-semibold">{title}</h2>
            <IconButton label="Close" onClick={onClose}><Icon name="x" /></IconButton>
          </header>
          <div className="min-h-0 flex-1 overflow-auto scroll-thin p-5">{children}</div>
          {footer && <footer className="flex items-center justify-end gap-2 border-t border-line px-5 py-3">{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}

export function useBlobUrl(hash?: string) {
  const [url, setUrl] = useState(() => (hash ? cachedUrl(hash) : undefined));
  useEffect(() => {
    if (!hash) return setUrl(undefined);
    let live = true;
    blobUrl(hash).then((u) => live && setUrl(u));
    return () => { live = false; };
  }, [hash]);
  return url;
}

export function Thumb({ hash, className, alt = '' }: { hash?: string; className?: string; alt?: string }) {
  const url = useBlobUrl(hash);
  return url ? <img src={url} alt={alt} className={cx('object-cover object-top', className)} draggable={false} /> : <div className={cx('bg-board', className)} />;
}

export function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="grid grid-cols-[minmax(0,1fr)] gap-3 border-b border-line px-4 py-4 last:border-0">
      <div className="flex items-center justify-between">
        <h3 className="text-[13px] font-semibold">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Hidden file input triggered by a callback. */
export function useFilePicker(onFiles: (f: File[]) => void, opts: { accept?: string; multiple?: boolean; folder?: boolean } = {}) {
  return () => {
    const i = document.createElement('input');
    i.type = 'file';
    if (opts.accept) i.accept = opts.accept;
    i.multiple = !!opts.multiple;
    if (opts.folder) i.webkitdirectory = true;
    i.onchange = () => i.files && onFiles([...i.files]);
    i.click();
  };
}

/** Lightweight toast. */
let toastFn: ((m: string, kind?: 'ok' | 'error') => void) | null = null;
export const toast = (m: string, kind: 'ok' | 'error' = 'ok') => toastFn?.(m, kind);
export function Toaster() {
  const [items, setItems] = useState<{ id: number; m: string; kind: string }[]>([]);
  useEffect(() => {
    toastFn = (m, kind = 'ok') => {
      const id = Date.now() + Math.random();
      setItems((x) => [...x, { id, m, kind }]);
      setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), kind === 'error' ? 7000 : 3200);
    };
    return () => { toastFn = null; };
  }, []);
  return (
    <div className="fixed bottom-4 left-1/2 z-[100] grid -translate-x-1/2 gap-2" role="status" aria-live="polite">
      {items.map((i) => (
        <div key={i.id} className={cx('rounded-lg px-4 py-2.5 text-[13px] shadow-lg', i.kind === 'error' ? 'bg-[#b4233a] text-white' : 'bg-ink text-paper')}>{i.m}</div>
      ))}
    </div>
  );
}

export function toggleTheme() {
  const dark = document.documentElement.classList.toggle('dark');
  localStorage.setItem('dtc-theme', dark ? 'dark' : 'light');
}
