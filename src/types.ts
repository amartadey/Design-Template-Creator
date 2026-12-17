export type Variant = 'desktop' | 'tablet' | 'mobile';
export const VARIANTS: Variant[] = ['desktop', 'tablet', 'mobile'];

/** An image stored in IndexedDB under `hash`. Width/height in source pixels. */
export interface ImageRef {
  hash: string;
  name: string;
  type: string;
  size: number;
  w: number;
  h: number;
  /** Colour sampled from the left edge, used to fill gutters on wide screens. */
  bg: string;
}

export interface Revision {
  id: string;
  createdAt: number;
  note: string;
  images: Partial<Record<Variant, ImageRef>>;
}

export type HotspotTarget = { kind: 'page'; pageId: string } | { kind: 'url'; url: string };

/** Rectangle in fractions (0..1) of the full image. */
export interface Hotspot {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  target: HotspotTarget;
}

export interface Sticky {
  top: number; // source px pinned at top
  bottom: number; // source px pinned at bottom
}

export interface Page {
  id: string;
  name: string;
  slug: string;
  title: string;
  metaDesc: string;
  alt: string;
  group: string;
  isHome: boolean;
  hidden: boolean;
  revisions: Revision[];
  currentRevisionId: string;
  hotspots: Record<Variant, Hotspot[]>;
  sticky: Record<Variant, Sticky>;
}

export type MenuPosition = 'floating' | 'top' | 'bottom' | 'side';
export type MenuStyle = 'pills' | 'underline' | 'buttons';
export type ImageFormat = 'webp' | 'jpeg' | 'png';
export type Transition = 'none' | 'fade' | 'slide';
export type Host = 'cloudflare' | 'netlify' | 'vercel' | 'apache' | 'nginx' | 'all';

export interface Settings {
  font: string;
  colors: { primary: string; secondary: string; bg: string; menuText: string };
  menu: {
    position: MenuPosition;
    style: MenuStyle;
    fontSize: number;
    glass: boolean;
    autoHide: boolean;
    backToTop: boolean;
    pager: boolean;
    keyboard: boolean;
    hideChrome: boolean;
  };
  output: {
    format: ImageFormat;
    quality: number;
    maxWidth: number;
    tileHeight: number;
    retina: boolean;
    fullWidth: boolean;
    transition: Transition;
    hotspotHints: boolean;
    revisionBadge: boolean;
    noindex: boolean;
    host: Host;
    password: string;
    cover: boolean;
    coverAsLanding: boolean;
  };
}

export interface Project {
  id: string;
  name: string;
  client: string;
  designer: string;
  createdAt: number;
  updatedAt: number;
  archived: boolean;
  logo: ImageRef | null;
  settings: Settings;
  pages: Page[];
}

export interface Preset {
  id: string;
  name: string;
  settings: Settings;
}

export const FONTS = [
  'Geist', 'Inter', 'Roboto', 'Outfit', 'Poppins', 'Montserrat', 'Open Sans', 'Lato', 'Raleway', 'Nunito',
  'Playfair Display', 'Merriweather', 'Source Sans 3', 'Work Sans', 'DM Sans', 'Plus Jakarta Sans',
  'Space Grotesk', 'Manrope', 'Urbanist', 'Lexend', 'IBM Plex Sans',
];

export const defaultSettings = (): Settings => ({
  font: 'Geist',
  colors: { primary: '#347419', secondary: '#0dac76', bg: '#ffffff', menuText: '#444444' },
  menu: {
    position: 'floating',
    style: 'pills',
    fontSize: 13,
    glass: true,
    autoHide: true,
    backToTop: true,
    pager: true,
    keyboard: true,
    hideChrome: false,
  },
  output: {
    format: 'webp',
    quality: 82,
    maxWidth: 2560,
    tileHeight: 2000,
    retina: false,
    fullWidth: false,
    transition: 'fade',
    hotspotHints: true,
    revisionBadge: true,
    noindex: true,
    host: 'cloudflare',
    password: '',
    cover: true,
    coverAsLanding: false,
  },
});

export const emptyHotspots = (): Record<Variant, Hotspot[]> => ({ desktop: [], tablet: [], mobile: [] });
export const emptySticky = (): Record<Variant, Sticky> => ({
  desktop: { top: 0, bottom: 0 },
  tablet: { top: 0, bottom: 0 },
  mobile: { top: 0, bottom: 0 },
});

export const currentRevision = (p: Page): Revision =>
  p.revisions.find((r) => r.id === p.currentRevisionId) ?? p.revisions[p.revisions.length - 1];

export const revisionNumber = (p: Page, id = p.currentRevisionId) => p.revisions.findIndex((r) => r.id === id) + 1;
