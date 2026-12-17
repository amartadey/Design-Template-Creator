import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { usePage, useProject, useStore } from '../store';
import type { Hotspot, Page, Variant } from '../types';
import { currentRevision, revisionNumber } from '../types';
import { buildPreview } from '../export/build';
import { setVariantImage } from '../lib/actions';
import { uid, formatDate } from '../lib/util';
import { Button, cx, inputCls, useBlobUrl, useFilePicker } from './ui';

const WIDTH: Record<Variant, number> = { desktop: 1440, tablet: 834, mobile: 390 };

function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(ref.current!);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

export function Canvas() {
  const mode = useStore((s) => s.mode);
  const page = usePage();
  return (
    <main className="relative min-h-0 bg-board" aria-label="Canvas">
      {mode === 'preview' ? <Preview /> : !page ? <Empty text="Add a page to start." /> : mode === 'edit' ? <HotspotEditor page={page} /> : <Compare page={page} />}
    </main>
  );
}

function Empty({ text, children }: { text: string; children?: React.ReactNode }) {
  return (
    <div className="grid h-full place-items-center p-8 text-center">
      <div className="grid max-w-sm gap-3 text-muted">
        <p>{text}</p>
        {children}
      </div>
    </div>
  );
}

function Preview() {
  const project = useProject()!;
  const { device, pageId, set } = useStore();
  const [ref, size] = useSize<HTMLDivElement>();
  const frame = useRef<HTMLIFrameElement>(null);
  const [preview, setPreview] = useState<{ html: string; blobs: Record<string, Blob> }>({ html: '', blobs: {} });
  const shown = useRef<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      // Reload on the page being edited, not the homepage.
      const start = project.pages.find((pg) => pg.id === useStore.getState().pageId)?.slug;
      buildPreview(project, start).then(setPreview);
    }, 250);
    return () => clearTimeout(t);
  }, [project]);

  const slugOf = (id: string | null) => project.pages.find((p) => p.id === id)?.slug;
  const onLoad = () => {
    frame.current?.contentWindow?.postMessage({ dtcBlobs: preview.blobs }, '*');
    goto();
  };
  const goto = () => {
    const slug = slugOf(useStore.getState().pageId);
    if (slug) frame.current?.contentWindow?.postMessage({ dtcGo: slug }, '*');
  };
  useEffect(() => {
    if (slugOf(pageId) !== shown.current) goto();
  }, [pageId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || !e.data?.dtcPage) return;
      shown.current = e.data.dtcPage;
      const pg = useStore.getState().projects.find((p) => p.id === useStore.getState().currentId)?.pages.find((p) => p.slug === e.data.dtcPage);
      if (pg && pg.id !== useStore.getState().pageId) set({ pageId: pg.id });
    };
    addEventListener('message', onMsg);
    return () => removeEventListener('message', onMsg);
  }, [set]);

  const w = WIDTH[device];
  const scale = size.w ? Math.min(1, (size.w - 48) / w) : 1;
  return (
    <div ref={ref} className="absolute inset-0 overflow-hidden">
      {!project.pages.length ? (
        <Empty text="Your presentation preview appears here once you add a page." />
      ) : (
        <div className="absolute top-6 left-1/2 origin-top overflow-hidden rounded-md bg-white shadow-[0_2px_24px_rgb(0_0_0/0.18)]" style={{ width: w, height: (size.h - 48) / scale, transform: `translateX(-50%) scale(${scale})` }}>
          <iframe ref={frame} title="Presentation preview" sandbox="allow-scripts" srcDoc={preview.html} onLoad={onLoad} className="size-full border-0" />
        </div>
      )}
      <p className="pointer-events-none absolute bottom-2 left-1/2 -translate-x-1/2 text-xs text-muted">{w}px wide{scale < 1 && `, shown at ${Math.round(scale * 100)}%`}</p>
    </div>
  );
}

function UploadSlot({ page, device }: { page: Page; device: Variant }) {
  const pick = useFilePicker(([f]) => setVariantImage(page.id, device, f), { accept: 'image/*' });
  return (
    <Empty text={`${page.name} has no ${device} design yet.`}>
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) setVariantImage(page.id, device, f); }}
        className="grid gap-3 rounded-xl border-2 border-dashed border-line px-8 py-10"
      >
        <p>Drop the image here</p>
        <Button variant="primary" onClick={pick} className="justify-self-center">Choose image</Button>
      </div>
    </Empty>
  );
}

function HotspotEditor({ page }: { page: Page }) {
  const project = useProject()!;
  const { device, hotspotId, set, update } = useStore();
  const ref = currentRevision(page)?.images[device];
  const url = useBlobUrl(ref?.hash);
  const box = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const drag = useRef<{ id: string; kind: 'move' | 'size'; px: number; py: number; orig: Hotspot } | null>(null);

  const spots = page.hotspots[device];
  const sticky = page.sticky[device];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!hotspotId || (e.target as HTMLElement).closest('input,textarea,select')) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        update((d) => {
          const pg = d.pages.find((p) => p.id === page.id)!;
          pg.hotspots[device] = pg.hotspots[device].filter((h) => h.id !== hotspotId);
        });
        set({ hotspotId: null });
      }
      if (e.key === 'Escape') set({ hotspotId: null });
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [hotspotId, page.id, device, update, set]);

  if (!ref) return <UploadSlot page={page} device={device} />;

  const frac = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };

  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const { x, y } = frac(e);
    (e.target as Element).setPointerCapture(e.pointerId);
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-hs]');
    if (t) {
      const id = t.dataset.hs!;
      set({ hotspotId: id });
      drag.current = { id, kind: (e.target as HTMLElement).dataset.handle ? 'size' : 'move', px: x, py: y, orig: spots.find((h) => h.id === id)! };
      return;
    }
    set({ hotspotId: null });
    setDraft({ x0: x, y0: y, x1: x, y1: y });
  };
  const onMove = (e: React.PointerEvent) => {
    const { x, y } = frac(e);
    if (draft) return setDraft({ ...draft, x1: x, y1: y });
    const d = drag.current;
    if (!d) return;
    const dx = x - d.px, dy = y - d.py;
    update((p) => {
      const h = p.pages.find((pg) => pg.id === page.id)!.hotspots[device].find((s) => s.id === d.id)!;
      if (d.kind === 'move') {
        h.x = Math.min(1 - h.w, Math.max(0, d.orig.x + dx));
        h.y = Math.min(1 - h.h, Math.max(0, d.orig.y + dy));
      } else {
        h.w = Math.max(0.01, Math.min(1 - h.x, d.orig.w + dx));
        h.h = Math.max(0.002, Math.min(1 - h.y, d.orig.h + dy));
      }
    }, `hs-${d.id}`);
  };
  const onUp = () => {
    drag.current = null;
    if (!draft) return;
    const x = Math.min(draft.x0, draft.x1), y = Math.min(draft.y0, draft.y1);
    const w = Math.abs(draft.x1 - draft.x0), h = Math.abs(draft.y1 - draft.y0);
    setDraft(null);
    if (w < 0.01 || h * ref.h < 8) return;
    const other = project.pages.find((p) => p.id !== page.id);
    const hs: Hotspot = { id: uid(), x, y, w, h, target: other ? { kind: 'page', pageId: other.id } : { kind: 'url', url: '' } };
    update((p) => { p.pages.find((pg) => pg.id === page.id)!.hotspots[device].push(hs); });
    set({ hotspotId: hs.id });
  };

  const sel = spots.find((h) => h.id === hotspotId);
  const dw = project.settings.output.retina ? ref.w / 2 : ref.w;
  return (
    <div className="absolute inset-0 overflow-auto scroll-thin">
      <div className="sticky top-0 z-10 flex items-center justify-center gap-2 bg-board/90 py-2 text-xs text-muted backdrop-blur">
        Drag on the design to draw a hotspot. Select one to move, resize or delete it.
      </div>
      <div className="px-12 pt-6 pb-16">
        <div className="proof mx-auto" style={{ maxWidth: dw }}>
          <div
            ref={box}
            className="relative cursor-crosshair touch-none select-none shadow-[0_2px_24px_rgb(0_0_0/0.18)]"
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
          >
            {url && <img src={url} alt={page.alt || page.name} className="block w-full" draggable={false} />}
            {sticky.top > 0 && <Pinned top={0} height={(sticky.top / ref.h) * 100} label="Pinned to top" />}
            {sticky.bottom > 0 && <Pinned top={100 - (sticky.bottom / ref.h) * 100} height={(sticky.bottom / ref.h) * 100} label="Pinned to bottom" />}
            {spots.map((h) => (
              <div
                key={h.id}
                data-hs={h.id}
                className={cx('absolute cursor-move rounded-sm border-2 border-mark bg-mark/15', h.id === hotspotId && 'bg-mark/25 ring-2 ring-white/70')}
                style={{ left: `${h.x * 100}%`, top: `${h.y * 100}%`, width: `${h.w * 100}%`, height: `${h.h * 100}%` }}
              >
                <span className="pointer-events-none absolute -top-5 left-0 rounded bg-mark px-1 text-[10px] whitespace-nowrap text-white">
                  {h.target.kind === 'page' ? project.pages.find((p) => p.id === (h.target as { pageId: string }).pageId)?.name ?? 'Missing page' : h.target.url || 'Set a link'}
                </span>
                {h.id === hotspotId && <span data-handle="1" className="absolute -right-1.5 -bottom-1.5 size-3 cursor-nwse-resize rounded-sm border-2 border-white bg-mark" />}
              </div>
            ))}
            {draft && (
              <div className="pointer-events-none absolute border-2 border-dashed border-mark bg-mark/10" style={{ left: `${Math.min(draft.x0, draft.x1) * 100}%`, top: `${Math.min(draft.y0, draft.y1) * 100}%`, width: `${Math.abs(draft.x1 - draft.x0) * 100}%`, height: `${Math.abs(draft.y1 - draft.y0) * 100}%` }} />
            )}
          </div>
        </div>
      </div>
      {sel && <TargetPopover page={page} hs={sel} device={device} />}
    </div>
  );
}

function Pinned({ top, height, label }: { top: number; height: number; label: string }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 border-y border-mark/60 bg-[repeating-linear-gradient(135deg,rgb(214_36_110/0.12)_0_8px,transparent_8px_16px)]" style={{ top: `${top}%`, height: `${height}%` }}>
      <span className="absolute right-1 bottom-1 rounded bg-mark px-1 text-[10px] text-white">{label}</span>
    </div>
  );
}

export function TargetPopover({ page, hs, device }: { page: Page; hs: Hotspot; device: Variant }) {
  const project = useProject()!;
  const update = useStore((s) => s.update);
  const set = (fn: (h: Hotspot) => void) =>
    update((d) => { fn(d.pages.find((p) => p.id === page.id)!.hotspots[device].find((h) => h.id === hs.id)!); }, `target-${hs.id}`);
  const value = hs.target.kind === 'page' ? hs.target.pageId : '__url';
  return (
    <div className="fixed right-[332px] bottom-4 z-20 grid w-64 gap-2 rounded-lg border border-line bg-panel p-3 shadow-xl">
      <label className="text-[13px] font-medium" htmlFor="hs-target">Hotspot opens</label>
      <select
        id="hs-target"
        className={inputCls}
        value={value}
        onChange={(e) => set((h) => { h.target = e.target.value === '__url' ? { kind: 'url', url: '' } : { kind: 'page', pageId: e.target.value }; })}
      >
        {project.pages.map((p) => <option key={p.id} value={p.id}>{p.name}{p.id === page.id ? ' (this page)' : ''}</option>)}
        <option value="__url">A web address</option>
      </select>
      {hs.target.kind === 'url' && (
        <input
          className={inputCls}
          placeholder="https://"
          aria-label="Web address"
          value={hs.target.url}
          onChange={(e) => set((h) => { h.target = { kind: 'url', url: e.target.value }; })}
        />
      )}
      <p className="text-xs text-muted">Press Delete to remove it.</p>
    </div>
  );
}

function Compare({ page }: { page: Page }) {
  const { device, compareWith, set } = useStore();
  const [pos, setPos] = useState(50);
  const cur = currentRevision(page);
  const others = page.revisions.filter((r) => r.id !== cur.id);
  const other = others.find((r) => r.id === compareWith) ?? others[others.length - 1];
  const a = useBlobUrl(other?.images[device]?.hash);
  const b = useBlobUrl(cur?.images[device]?.hash);
  if (!other) return <Empty text={`${page.name} has one version. Upload a new design from the Page panel to compare versions.`} />;
  if (!a || !b) return <Empty text={`Both versions need a ${device} design to compare. Switch device or pick another version.`} />;
  const label = (id: string) => `v${revisionNumber(page, id)}, ${formatDate(page.revisions.find((r) => r.id === id)!.createdAt)}`;
  return (
    <div className="absolute inset-0 overflow-auto scroll-thin">
      <div className="sticky top-0 z-10 flex items-center justify-center gap-3 bg-board/90 py-2 text-[13px] backdrop-blur">
        <select aria-label="Earlier version" value={other.id} onChange={(e) => set({ compareWith: e.target.value })} className={cx(inputCls, 'h-7 w-auto')}>
          {others.map((r) => <option key={r.id} value={r.id}>{label(r.id)}</option>)}
        </select>
        <input type="range" min={0} max={100} value={pos} onChange={(e) => setPos(+e.target.value)} aria-label="Comparison divider" className="w-56 accent-accent" />
        <span>{label(cur.id)} (current)</span>
      </div>
      <div className="px-12 pt-6 pb-16">
        <div className="proof relative mx-auto max-w-[1440px] shadow-[0_2px_24px_rgb(0_0_0/0.18)]">
          <img src={b} alt={`${page.name}, current version`} className="block w-full" />
          <img src={a} alt={`${page.name}, earlier version`} className="absolute inset-0 block w-full" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }} />
          <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-accent" style={{ left: `${pos}%` }} />
        </div>
      </div>
    </div>
  );
}
