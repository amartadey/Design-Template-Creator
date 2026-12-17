import { useEffect, useState } from 'react';
import { usePage, useProject, useStore } from '../store';
import type { ImageRef, Page, Project, Settings, Variant } from '../types';
import { FONTS, VARIANTS, currentRevision, revisionNumber } from '../types';
import { removeVariantImage, setVariantImage } from '../lib/actions';
import { extractPalette, importImage } from '../lib/image';
import { db } from '../lib/db';
import { formatBytes, formatDate, slugify, uniqueSlug } from '../lib/util';
import { Button, Field, Icon, IconButton, Section, Segmented, Select, TextInput, Thumb, Toggle, cx, inputCls, toast, useFilePicker } from './ui';

type Tab = 'page' | 'project' | 'menu' | 'output';

export function Inspector() {
  const [tab, setTab] = useState<Tab>('page');
  return (
    <aside className="flex min-h-0 flex-col border-l border-line bg-panel">
      <div role="tablist" aria-label="Settings" className="flex border-b border-line px-2">
        {(['page', 'project', 'menu', 'output'] as Tab[]).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={cx('h-10 flex-1 border-b-2 text-[13px] capitalize', tab === t ? 'border-accent font-medium text-ink' : 'border-transparent text-muted hover:text-ink')}
          >
            {t}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto scroll-thin">
        {tab === 'page' && <PageTab />}
        {tab === 'project' && <ProjectTab />}
        {tab === 'menu' && <MenuTab />}
        {tab === 'output' && <OutputTab />}
      </div>
    </aside>
  );
}

function useEditPage(page: Page) {
  const update = useStore((s) => s.update);
  return (fn: (p: Page) => void, key?: string) => update((d) => fn(d.pages.find((p) => p.id === page.id)!), key && `${page.id}-${key}`);
}

function PageTab() {
  const page = usePage();
  const project = useProject()!;
  const { device } = useStore();
  if (!page) return <p className="p-4 text-[13px] text-muted">Select a page to edit its details.</p>;
  return <PageFields key={page.id} page={page} project={project} device={device} />;
}

function PageFields({ page, project, device }: { page: Page; project: Project; device: Variant }) {
  const edit = useEditPage(page);
  const update = useStore((s) => s.update);
  const set = useStore((s) => s.set);
  const taken = project.pages.filter((p) => p.id !== page.id).map((p) => p.slug);
  const [slug, setSlug] = useState(page.slug);
  useEffect(() => setSlug(page.slug), [page.slug]);
  const commitSlug = (v: string) => {
    const s = uniqueSlug(v || page.name, taken);
    setSlug(s);
    if (s !== page.slug) edit((p) => { p.slug = s; });
  };
  const rev = currentRevision(page);
  const sticky = page.sticky[device];
  const ref = rev.images[device];

  return (
    <>
      <Section title="Page">
        <Field label="Menu label">{(id) => <TextInput id={id} value={page.name} onChange={(v) => edit((p) => { p.name = v; }, 'name')} />}</Field>
        <Field label="File name" hint={slugify(page.name) !== page.slug ? <button className="text-accent" onClick={() => commitSlug(page.name)}>Match the menu label</button> : undefined}>
          {(id) => <TextInput id={id} value={slug} onChange={setSlug} onBlur={() => commitSlug(slug)} onKeyDown={(e) => e.key === 'Enter' && commitSlug(slug)} />}
        </Field>
        <Field label="Browser tab title">{(id) => <TextInput id={id} value={page.title} onChange={(v) => edit((p) => { p.title = v; }, 'title')} />}</Field>
        <Field label="Description" hint="Shown in link previews and search results.">{(id) => <TextInput id={id} value={page.metaDesc} onChange={(v) => edit((p) => { p.metaDesc = v; }, 'desc')} />}</Field>
        <Field label="Image description" hint="Read aloud by screen readers. Defaults to the menu label.">{(id) => <TextInput id={id} value={page.alt} placeholder={page.name} onChange={(v) => edit((p) => { p.alt = v; }, 'alt')} />}</Field>
        <Field label="Menu group" hint="Pages in the same group share a dropdown.">{(id) => <TextInput id={id} list="dtc-groups" value={page.group} placeholder="None" onChange={(v) => edit((p) => { p.group = v; }, 'group')} />}</Field>
        <Toggle label="Homepage" checked={page.isHome} onChange={(v) => v && update((d) => d.pages.forEach((p) => { p.isHome = p.id === page.id; }))} />
        <Toggle label="Hide from menu" hint="Still reachable through hotspots." checked={page.hidden} onChange={(v) => edit((p) => { p.hidden = v; })} />
      </Section>

      <Section title="Designs">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
          {VARIANTS.map((v) => <Slot key={v} page={page} variant={v} img={rev.images[v]} />)}
        </div>
        <p className="text-xs text-muted">Missing devices fall back to the nearest design. Replacing a design saves a new version.</p>
      </Section>

      <Section title={`Versions (${page.revisions.length})`}>
        <ul className="grid gap-2">
          {[...page.revisions].reverse().map((r) => {
            const current = r.id === rev.id;
            const n = revisionNumber(page, r.id);
            return (
              <li key={r.id} className={cx('grid gap-1.5 rounded-md border p-2', current ? 'border-accent/50 bg-accent/5' : 'border-line')}>
                <div className="flex items-center gap-2 text-[13px]">
                  <Thumb hash={(r.images[device] ?? r.images.desktop ?? r.images.tablet ?? r.images.mobile)?.hash} className="h-7 w-10 rounded border border-line" />
                  <span className="flex-1"><b className="font-medium">v{n}</b> <span className="text-muted">{formatDate(r.createdAt)}</span></span>
                  {current ? <span className="text-xs text-accent">Current</span> : (
                    <>
                      <Button size="sm" variant="ghost" onClick={() => set({ mode: 'compare', compareWith: r.id })}>Compare</Button>
                      <Button size="sm" variant="ghost" onClick={() => edit((p) => { p.currentRevisionId = r.id; })}>Use</Button>
                      <IconButton label={`Delete version ${n}`} className="size-7" onClick={() => edit((p) => { p.revisions = p.revisions.filter((x) => x.id !== r.id); })}><Icon name="trash" size={14} /></IconButton>
                    </>
                  )}
                </div>
                <input
                  aria-label={`Note for version ${n}`}
                  value={r.note}
                  placeholder="What changed? Shown to the client"
                  onChange={(e) => edit((p) => { p.revisions.find((x) => x.id === r.id)!.note = e.target.value; }, `note-${r.id}`)}
                  className={cx(inputCls, 'h-7 text-xs')}
                />
              </li>
            );
          })}
        </ul>
      </Section>

      <Section title={`Pinned areas, ${device}`}>
        {ref ? (
          <>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Top (px)">{(id) => <input id={id} type="number" min={0} max={ref.h} value={sticky.top} onChange={(e) => edit((p) => { p.sticky[device].top = Math.max(0, +e.target.value); }, 'stickyTop')} className={inputCls} />}</Field>
              <Field label="Bottom (px)">{(id) => <input id={id} type="number" min={0} max={ref.h} value={sticky.bottom} onChange={(e) => edit((p) => { p.sticky[device].bottom = Math.max(0, +e.target.value); }, 'stickyBottom')} className={inputCls} />}</Field>
            </div>
            <p className="text-xs text-muted">Pixels of the design that stay on screen while scrolling, like a header or a cookie bar. Shown striped in Hotspots mode.</p>
          </>
        ) : <p className="text-xs text-muted">Upload a {device} design first.</p>}
      </Section>

      <Section title={`Hotspots, ${device} (${page.hotspots[device].length})`}>
        {page.hotspots[device].length ? (
          <ul className="grid gap-1">
            {page.hotspots[device].map((h, i) => (
              <li key={h.id} className="flex items-center gap-2 text-[13px]">
                <button className="flex-1 truncate text-left hover:text-accent" onClick={() => set({ mode: 'edit', hotspotId: h.id })}>
                  {i + 1}. {h.target.kind === 'page' ? `Opens ${project.pages.find((p) => p.id === (h.target as { pageId: string }).pageId)?.name ?? 'a deleted page'}` : h.target.url || 'No link set'}
                </button>
                <IconButton label="Delete hotspot" className="size-7" onClick={() => edit((p) => { p.hotspots[device] = p.hotspots[device].filter((x) => x.id !== h.id); })}><Icon name="trash" size={14} /></IconButton>
              </li>
            ))}
          </ul>
        ) : <p className="text-xs text-muted">Switch to Hotspots mode and drag on the design to link a button to another page.</p>}
      </Section>
    </>
  );
}

function Slot({ page, variant, img }: { page: Page; variant: Variant; img?: ImageRef }) {
  const pick = useFilePicker(([f]) => setVariantImage(page.id, variant, f), { accept: 'image/*' });
  const [over, setOver] = useState(false);
  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) setVariantImage(page.id, variant, f); }}
      className={cx('flex items-center gap-2 rounded-md border p-1.5', over ? 'border-accent bg-accent/5' : 'border-line')}
    >
      <div className="grid h-10 w-14 shrink-0 place-items-center overflow-hidden rounded bg-board text-muted">
        {img ? <Thumb hash={img.hash} className="size-full" /> : <Icon name={variant} />}
      </div>
      <div className="min-w-0 flex-1 text-xs">
        <div className="text-[13px] font-medium capitalize">{variant}</div>
        <div className="truncate text-muted">{img ? `${img.w} × ${img.h}, ${formatBytes(img.size)}` : 'Drop or choose an image'}</div>
      </div>
      <Button size="sm" variant="ghost" onClick={pick}>{img ? 'Replace' : 'Add'}</Button>
      {img && <IconButton label={`Remove ${variant} design`} className="size-7" onClick={() => removeVariantImage(page.id, variant)}><Icon name="x" size={14} /></IconButton>}
    </div>
  );
}

function useSettings() {
  const project = useProject()!;
  const update = useStore((s) => s.update);
  return [project.settings, (fn: (s: Settings) => void, key?: string) => update((d) => fn(d.settings), key && `set-${key}`)] as const;
}

function ProjectTab() {
  const project = useProject()!;
  const page = usePage();
  const { update, presets, savePreset, deletePreset } = useStore();
  const [s, edit] = useSettings();
  const [palette, setPalette] = useState<string[]>([]);
  const [applyTo, setApplyTo] = useState<'primary' | 'secondary' | 'bg' | 'menuText'>('primary');
  const [presetName, setPresetName] = useState('');
  const pickLogo = useFilePicker(async ([f]) => {
    const ref = await importImage(f, f.name);
    update((d) => { d.logo = ref; });
  }, { accept: 'image/*' });

  const sampleHash = project.logo?.hash ?? (page && Object.values(currentRevision(page)?.images ?? {})[0]?.hash);
  async function readPalette(hash?: string) {
    const b = hash && (await db.getBlob(hash));
    if (b) setPalette(await extractPalette(b));
  }

  return (
    <>
      <Section title="Presentation">
        <Field label="Project name">{(id) => <TextInput id={id} value={project.name} onChange={(v) => update((d) => { d.name = v; }, 'name')} />}</Field>
        <Field label="Client">{(id) => <TextInput id={id} value={project.client} onChange={(v) => update((d) => { d.client = v; }, 'client')} />}</Field>
        <Field label="Designed by" hint="Shown on the cover page.">{(id) => <TextInput id={id} value={project.designer} onChange={(v) => update((d) => { d.designer = v; }, 'designer')} />}</Field>
        <div className="flex items-center gap-2">
          <div className="grid h-12 w-20 place-items-center overflow-hidden rounded border border-line bg-board">
            {project.logo ? <Thumb hash={project.logo.hash} className="max-h-full max-w-full object-contain" /> : <span className="text-xs text-muted">No logo</span>}
          </div>
          <div className="grid gap-1">
            <Button size="sm" onClick={pickLogo}>{project.logo ? 'Replace logo' : 'Add client logo'}</Button>
            {project.logo && <Button size="sm" variant="ghost" onClick={() => update((d) => { d.logo = null; })}>Remove</Button>}
          </div>
        </div>
        <p className="text-xs text-muted">The logo appears on the cover and as the browser tab icon.</p>
      </Section>

      <Section title="Colours">
        <div className="grid grid-cols-2 gap-3">
          {([['primary', 'Primary'], ['secondary', 'Secondary'], ['bg', 'Page background'], ['menuText', 'Menu text']] as const).map(([k, l]) => (
            <Field key={k} label={l}>{(id) => (
              <div className="flex items-center gap-2">
                <input id={id} type="color" value={s.colors[k]} onChange={(e) => edit((x) => { x.colors[k] = e.target.value; }, k)} className="h-7 w-9" />
                <span className="font-mono text-xs text-muted">{s.colors[k]}</span>
              </div>
            )}</Field>
          ))}
        </div>
        <div className="grid gap-2 rounded-md bg-hover p-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[13px]">Pick from {project.logo ? 'logo' : 'design'}</span>
            <Button size="sm" disabled={!sampleHash} onClick={() => readPalette(sampleHash)}>Find colours</Button>
          </div>
          {palette.length > 0 && (
            <>
              <Select value={applyTo} onChange={setApplyTo} options={[['primary', 'Click a swatch to set primary'], ['secondary', 'Click a swatch to set secondary'], ['bg', 'Click a swatch to set background'], ['menuText', 'Click a swatch to set menu text']]} />
              <div className="flex flex-wrap gap-1.5">
                {palette.map((c) => (
                  <button key={c} title={c} aria-label={`Use ${c}`} onClick={() => edit((x) => { x.colors[applyTo] = c; })} className="size-7 rounded border border-line" style={{ background: c }} />
                ))}
              </div>
            </>
          )}
        </div>
        <Field label="Menu font">{(id) => <Select id={id} value={s.font} onChange={(v) => edit((x) => { x.font = v; })} options={FONTS.map((f) => [f, f] as [string, string])} />}</Field>
      </Section>

      <Section title="Cover page">
        <Toggle label="Add a cover page" hint="Logo, project name, what changed, and a grid of every page." checked={s.output.cover} onChange={(v) => edit((x) => { x.output.cover = v; })} />
        {s.output.cover && <Toggle label="Open on the cover" hint="Otherwise the homepage opens first and the cover is one click away." checked={s.output.coverAsLanding} onChange={(v) => edit((x) => { x.output.coverAsLanding = v; })} />}
      </Section>

      <Section title="Password">
        <Field label="Password" hint="Shows a password prompt before the designs. It keeps casual visitors out, but it is not real security: anyone who knows the image addresses can still open them.">
          {(id) => <TextInput id={id} value={s.output.password} placeholder="No password" autoComplete="off" onChange={(v) => edit((x) => { x.output.password = v; }, 'pw')} />}
        </Field>
      </Section>

      <Section title="Presets">
        <form className="flex gap-1.5" onSubmit={(e) => { e.preventDefault(); if (!presetName.trim()) return; savePreset(presetName.trim()); setPresetName(''); toast('Preset saved. Pick it when you start a new presentation.'); }}>
          <TextInput value={presetName} onChange={setPresetName} placeholder="Preset name" aria-label="Preset name" />
          <Button type="submit">Save</Button>
        </form>
        <p className="text-xs text-muted">Saves colours, font, menu and output settings for reuse.</p>
        {presets.map((p) => (
          <div key={p.id} className="flex items-center gap-2 text-[13px]">
            <span className="flex-1 truncate">{p.name}</span>
            <Button size="sm" variant="ghost" onClick={() => edit((x) => { const pw = x.output.password; Object.assign(x, structuredClone(p.settings)); x.output.password = pw; })}>Apply</Button>
            <IconButton label={`Delete preset ${p.name}`} className="size-7" onClick={() => deletePreset(p.id)}><Icon name="trash" size={14} /></IconButton>
          </div>
        ))}
      </Section>
    </>
  );
}

function MenuTab() {
  const [s, edit] = useSettings();
  const m = s.menu;
  return (
    <>
      <Section title="Layout">
        <Field label="Position">{() => (
          <Segmented label="Menu position" value={m.position} onChange={(v) => edit((x) => { x.menu.position = v; })} options={[{ value: 'floating', label: 'Floating' }, { value: 'top', label: 'Top' }, { value: 'bottom', label: 'Bottom' }, { value: 'side', label: 'Side' }]} />
        )}</Field>
        <Field label="Style">{(id) => <Select id={id} value={m.style} onChange={(v) => edit((x) => { x.menu.style = v; })} options={[['pills', 'Pills'], ['underline', 'Underline'], ['buttons', 'Buttons']]} />}</Field>
        <Field label={`Text size, ${m.fontSize}px`}>{(id) => <input id={id} type="range" min={10} max={20} value={m.fontSize} onChange={(e) => edit((x) => { x.menu.fontSize = +e.target.value; }, 'fs')} className="accent-accent" />}</Field>
        <Toggle label="Frosted glass background" checked={m.glass} onChange={(v) => edit((x) => { x.menu.glass = v; })} />
      </Section>
      <Section title="Behaviour">
        <Toggle label="Hide while scrolling down" checked={m.autoHide} onChange={(v) => edit((x) => { x.menu.autoHide = v; })} />
        <Toggle label="Back to top button" checked={m.backToTop} onChange={(v) => edit((x) => { x.menu.backToTop = v; })} />
        <Toggle label="Previous, next and page count" checked={m.pager} onChange={(v) => edit((x) => { x.menu.pager = v; })} />
        <Toggle label="Keyboard shortcuts" hint="Arrow keys change page, G opens the cover, H hides the menu." checked={m.keyboard} onChange={(v) => edit((x) => { x.menu.keyboard = v; })} />
        <Toggle label="Start with the menu hidden" hint="For presenting on a call. Press H to show it." checked={m.hideChrome} onChange={(v) => edit((x) => { x.menu.hideChrome = v; })} />
      </Section>
    </>
  );
}

function OutputTab() {
  const [s, edit] = useSettings();
  const o = s.output;
  return (
    <>
      <Section title="Images">
        <div className="grid grid-cols-2 gap-2">
          <Field label="Format">{(id) => <Select id={id} value={o.format} onChange={(v) => edit((x) => { x.output.format = v; })} options={[['webp', 'WebP'], ['jpeg', 'JPEG'], ['png', 'PNG']]} />}</Field>
          <Field label={`Quality, ${o.quality}`}>{(id) => <input id={id} type="range" min={40} max={100} value={o.quality} disabled={o.format === 'png'} onChange={(e) => edit((x) => { x.output.quality = +e.target.value; }, 'q')} className="mt-2 accent-accent" />}</Field>
          <Field label="Max width (px)">{(id) => <input id={id} type="number" min={0} step={10} value={o.maxWidth} onChange={(e) => edit((x) => { x.output.maxWidth = Math.max(0, +e.target.value); }, 'mw')} className={inputCls} />}</Field>
          <Field label="Slice height (px)">{(id) => <input id={id} type="number" min={0} step={100} value={o.tileHeight} onChange={(e) => edit((x) => { x.output.tileHeight = Math.max(0, +e.target.value); }, 'th')} className={inputCls} />}</Field>
        </div>
        <p className="text-xs text-muted">Long designs are cut into slices that load as the client scrolls. 0 turns slicing off, and 0 max width keeps the original size.</p>
        <Toggle label="Designs are @2x" hint="Shows them at half size so they stay sharp on retina screens." checked={o.retina} onChange={(v) => edit((x) => { x.output.retina = v; })} />
        <Toggle label="Stretch to full window width" checked={o.fullWidth} onChange={(v) => edit((x) => { x.output.fullWidth = v; })} />
      </Section>
      <Section title="Presentation">
        <Field label="Page transition">{(id) => <Select id={id} value={o.transition} onChange={(v) => edit((x) => { x.output.transition = v; })} options={[['none', 'None'], ['fade', 'Fade'], ['slide', 'Slide']]} />}</Field>
        <Toggle label="Flash hotspots on a missed click" checked={o.hotspotHints} onChange={(v) => edit((x) => { x.output.hotspotHints = v; })} />
        <Toggle label="Version badge" hint="Small “v3, Updated 12 Dec” label in the corner." checked={o.revisionBadge} onChange={(v) => edit((x) => { x.output.revisionBadge = v; })} />
      </Section>
      <Section title="Hosting">
        <Field label="Where will you upload it?" hint="Adds the matching cache file so new versions show up at once. PHP exports always include .htaccess.">
          {(id) => <Select id={id} value={o.host} onChange={(v) => edit((x) => { x.output.host = v; })} options={[['cloudflare', 'Cloudflare Pages'], ['netlify', 'Netlify'], ['vercel', 'Vercel'], ['apache', 'Apache or cPanel'], ['nginx', 'Nginx'], ['all', 'Include all']]} />}
        </Field>
        <Toggle label="Keep out of search engines" checked={o.noindex} onChange={(v) => edit((x) => { x.output.noindex = v; })} />
      </Section>
    </>
  );
}
