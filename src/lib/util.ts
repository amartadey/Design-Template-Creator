import type { Variant } from '../types';

export const uid = () => crypto.randomUUID().slice(0, 8);

export const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'page';

const RESERVED = new Set(['index', 'overview', 'assets', 'images', 'inc']);

/** Unique slug among `taken`, avoiding file names the exporter uses itself. */
export function uniqueSlug(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  let s = slugify(base);
  if (RESERVED.has(s)) s += '-page';
  let out = s;
  for (let i = 2; used.has(out); i++) out = `${s}-${i}`;
  return out;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
export const naturalCompare = (a: string, b: string) => collator.compare(a, b);

const VARIANT_RE = /[-_ @.](mobile|mob|phone|tablet|tab|ipad|desktop|web)$/i;
const VARIANT_MAP: Record<string, Variant> = {
  mobile: 'mobile', mob: 'mobile', phone: 'mobile',
  tablet: 'tablet', tab: 'tablet', ipad: 'tablet',
  desktop: 'desktop', web: 'desktop',
};

/** `03-about-us-mobile.png` → { name: 'About Us', slug: 'about-us', variant: 'mobile' } */
export function parseImageFilename(file: string): { name: string; slug: string; variant: Variant } {
  let base = file.replace(/\.[^.]+$/, '').trim();
  let variant: Variant = 'desktop';
  const m = base.match(VARIANT_RE);
  if (m) {
    variant = VARIANT_MAP[m[1].toLowerCase()];
    base = base.slice(0, m.index);
  }
  base = base.replace(/^\d+[-_. ]+/, '') || base;
  const name = base
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
  return { name: name || 'Page', slug: slugify(name), variant };
}

export const formatBytes = (n: number) =>
  n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`;

export async function sha256(data: BufferSource): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function download(data: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(data);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

export const formatDate = (t: number) =>
  new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export function timeAgo(t: number) {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return formatDate(t);
}

/** Only web, mail and phone links may leave a presentation; anything else (javascript:, data:) is dropped. */
export function safeUrl(u: string): string | null {
  try {
    const url = new URL(u.trim());
    return ['http:', 'https:', 'mailto:', 'tel:'].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}
