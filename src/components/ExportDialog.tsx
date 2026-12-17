import { useEffect, useMemo, useState } from 'react';
import { strFromU8, zipSync, type Zippable } from 'fflate';
import { useProject } from '../store';
import { buildSite, type BuildResult, type Target } from '../export/build';
import { buildImagePack, buildPdf, exportProjectFile } from '../export/extras';
import { download, formatBytes, slugify } from '../lib/util';
import { Button, Dialog, Icon, cx, toast } from './ui';

type Kind = Target | 'pdf' | 'images' | 'project';

const KINDS: { id: Kind; name: string; desc: string }[] = [
  { id: 'html', name: 'Website, HTML', desc: 'One page per design. Upload to any host: Cloudflare Pages, Netlify, cPanel.' },
  { id: 'php', name: 'Website, PHP', desc: 'Same site as .php files with a shared menu include, for PHP hosting.' },
  { id: 'single', name: 'Single HTML file', desc: 'Everything in one file. Email it or send it in chat; it works offline.' },
  { id: 'spa', name: 'Single-page site', desc: 'One index.html with instant page switches. Smallest upload.' },
  { id: 'pdf', name: 'PDF', desc: 'One PDF page per design, with bookmarks and working hotspot links.' },
  { id: 'images', name: 'Image pack', desc: 'Optimised images numbered in page order, plus a contact sheet.' },
  { id: 'project', name: 'Project file', desc: 'A .dtc backup to move this project to another browser or computer.' },
];

const SITE: Kind[] = ['html', 'php', 'single', 'spa'];
const isText = (path: string) => !/\.(webp|jpe?g|png|gif|avif)$/i.test(path);
const lang = (path: string) => (path.endsWith('.css') ? 'css' : path.endsWith('.js') ? 'javascript' : path.endsWith('.json') ? 'json' : path.endsWith('.php') ? 'php' : path.endsWith('.html') ? 'xml' : 'plaintext');

export function ExportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const project = useProject()!;
  const [kind, setKind] = useState<Kind>('html');
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const [result, setResult] = useState<BuildResult | null>(null);
  const [file, setFile] = useState<string | null>(null);
  useEffect(() => { setResult(null); setFile(null); }, [kind, project]);

  const base = slugify(project.name);
  const o = project.settings.output;

  async function run() {
    setProgress([0, 1]);
    try {
      const prog = (d: number, t: number) => setProgress([d, t]);
      if (kind === 'pdf') download(await buildPdf(project, prog), `${base}.pdf`);
      else if (kind === 'images') download(new Blob([(await buildImagePack(project, prog)) as BlobPart]), `${base}-images.zip`);
      else if (kind === 'project') download(new Blob([(await exportProjectFile(project)) as BlobPart]), `${base}.dtc`);
      else {
        const r = await buildSite(project, kind, prog);
        setResult(r);
        setFile(Object.keys(r.files).find((f) => f.endsWith('.html') || f.endsWith('.php')) ?? null);
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'error');
    } finally {
      setProgress(null);
    }
  }

  function save() {
    if (!result) return;
    if (kind === 'single') return download(new Blob([result.files['index.html'] as BlobPart], { type: 'text/html' }), `${base}.html`);
    const z: Zippable = {};
    for (const [k, v] of Object.entries(result.files)) z[k] = [v, { level: isText(k) ? 6 : 0 }];
    download(new Blob([zipSync(z) as BlobPart]), `${base}-${kind}.zip`);
  }

  const files = result ? Object.entries(result.files).sort(([a], [b]) => Number(a.includes('/')) - Number(b.includes('/')) || a.localeCompare(b)) : [];
  const total = files.reduce((n, [, v]) => n + v.length, 0);

  return (
    <Dialog open={open} onClose={onClose} title="Export" wide>
      <div className="grid gap-5 md:grid-cols-[260px_minmax(0,1fr)]">
        <div role="radiogroup" aria-label="Export format" className="grid content-start gap-1">
          {KINDS.map((k) => (
            <button
              key={k.id}
              role="radio"
              aria-checked={kind === k.id}
              onClick={() => setKind(k.id)}
              className={cx('rounded-md border px-3 py-2 text-left', kind === k.id ? 'border-accent bg-accent/5' : 'border-transparent hover:bg-hover')}
            >
              <div className="text-[13px] font-medium">{k.name}</div>
              <div className="text-xs text-muted">{k.desc}</div>
            </button>
          ))}
        </div>

        <div className="grid min-w-0 content-start gap-4">
          {!project.pages.length ? (
            <p className="text-muted">Add a page before exporting.</p>
          ) : !result ? (
            <div className="grid gap-4 rounded-lg bg-hover p-4 text-[13px]">
              {SITE.includes(kind) || kind === 'images' ? (
                <p>
                  {project.pages.length} pages. Images as {o.format.toUpperCase()}{o.format !== 'png' && ` at quality ${o.quality}`}
                  {o.maxWidth ? `, at most ${o.maxWidth}px wide` : ''}{o.tileHeight && kind !== 'images' ? `, sliced every ${o.tileHeight}px` : ''}.
                  {SITE.includes(kind) && kind !== 'single' && ` File names include a content fingerprint, so clients always see the newest version without clearing their cache.`}
                  {' '}Change this in the Output tab.
                </p>
              ) : kind === 'pdf' ? (
                <p>Uses each page's desktop design, or the nearest device if there is none.</p>
              ) : (
                <p>Includes every version of every design, so the file can be large.</p>
              )}
              <div className="flex items-center gap-3">
                <Button variant="primary" disabled={!!progress} onClick={run}>
                  <Icon name={SITE.includes(kind) ? 'play' : 'download'} />{SITE.includes(kind) ? 'Build' : 'Build and download'}
                </Button>
                {progress && (
                  <div className="flex flex-1 items-center gap-2">
                    <progress max={progress[1]} value={progress[0]} className="h-1.5 flex-1 accent-accent" />
                    <span className="text-xs text-muted">{progress[0]} of {progress[1]}</span>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg bg-hover p-4 text-[13px]">
                <Stat label="Images" value={`${formatBytes(result.originalBytes)} → ${formatBytes(result.imageBytes)}`} />
                <Stat label="Saved" value={result.originalBytes ? `${Math.max(0, Math.round((1 - result.imageBytes / result.originalBytes) * 100))}%` : '–'} />
                <Stat label="Files" value={`${files.length}, ${formatBytes(total)}`} />
                <div className="flex-1" />
                <Button onClick={() => setResult(null)}>Rebuild</Button>
                <Button variant="primary" onClick={save}><Icon name="download" />{kind === 'single' ? 'Download HTML' : 'Download ZIP'}</Button>
              </div>
              <FileBrowser files={files} selected={file} onSelect={setFile} />
            </>
          )}
        </div>
      </div>
    </Dialog>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return <div><div className="text-xs text-muted">{label}</div><div className="font-medium">{value}</div></div>;
}

function FileBrowser({ files, selected, onSelect }: { files: [string, Uint8Array][]; selected: string | null; onSelect: (f: string) => void }) {
  const data = files.find(([f]) => f === selected)?.[1];
  return (
    <div className="grid h-[52vh] grid-cols-[220px_minmax(0,1fr)] overflow-hidden rounded-lg border border-line">
      <ul className="overflow-auto border-r border-line p-1 scroll-thin">
        {files.map(([f, v]) => (
          <li key={f}>
            <button onClick={() => onSelect(f)} className={cx('flex w-full justify-between gap-2 rounded px-2 py-1 text-left font-mono text-[11px]', f === selected ? 'bg-accent/10 text-ink' : 'text-muted hover:bg-hover')}>
              <span className="truncate">{f}</span><span className="shrink-0">{formatBytes(v.length)}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="min-w-0 overflow-auto scroll-thin">{selected && data && <FileView path={selected} data={data} />}</div>
    </div>
  );
}

function FileView({ path, data }: { path: string; data: Uint8Array }) {
  const text = useMemo(() => (isText(path) ? strFromU8(data) : null), [path, data]);
  const [html, setHtml] = useState('');
  const url = useMemo(() => (text === null ? URL.createObjectURL(new Blob([data as BlobPart])) : ''), [text, data]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  useEffect(() => {
    setHtml('');
    if (text === null || text.length > 400_000) return;
    let live = true;
    (async () => {
      const { default: hljs } = await import('highlight.js/lib/core');
      const langs = await Promise.all([import('highlight.js/lib/languages/xml'), import('highlight.js/lib/languages/css'), import('highlight.js/lib/languages/javascript'), import('highlight.js/lib/languages/json'), import('highlight.js/lib/languages/php')]);
      ['xml', 'css', 'javascript', 'json', 'php'].forEach((n, i) => hljs.registerLanguage(n, langs[i].default));
      if (live) setHtml(hljs.highlight(text, { language: lang(path) === 'plaintext' ? 'xml' : lang(path) }).value);
    })();
    return () => { live = false; };
  }, [text, path]);
  if (text === null) return <div className="grid min-h-full place-items-center bg-board p-4"><img src={url} alt={path} className="max-h-[48vh] max-w-full shadow" /></div>;
  return (
    <div className="relative">
      <Button size="sm" className="absolute top-2 right-2" onClick={() => navigator.clipboard.writeText(text).then(() => toast('Copied'))}><Icon name="copy" />Copy</Button>
      <pre className="hljs-view p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-all">
        {html ? <code dangerouslySetInnerHTML={{ __html: html }} /> : <code>{text.length > 400_000 ? `${text.slice(0, 400_000)}\n…` : text}</code>}
      </pre>
    </div>
  );
}
