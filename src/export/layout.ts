import type { Hotspot, Sticky, Variant } from '../types';

export interface Region {
  y: number;
  h: number;
  pin: 'top' | 'bottom' | null;
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(n) || 0));

/** Split an image of height H into pinned header, scrolling body, pinned footer. */
export function regions(H: number, sticky: Sticky): Region[] {
  const top = clamp(sticky.top, 0, H);
  const bottom = clamp(sticky.bottom, 0, H - top);
  const out: Region[] = [];
  if (top) out.push({ y: 0, h: top, pin: 'top' });
  if (H - top - bottom > 0) out.push({ y: top, h: H - top - bottom, pin: null });
  if (bottom) out.push({ y: H - bottom, h: bottom, pin: 'bottom' });
  return out;
}

/** Y positions to slice at: region edges, plus every `tileHeight` px inside the body. */
export function computeCuts(H: number, sticky: Sticky, tileHeight: number): number[] {
  const cuts = new Set<number>([0, H]);
  for (const r of regions(H, sticky)) {
    cuts.add(r.y);
    if (!r.pin && tileHeight > 0) for (let y = r.y + tileHeight; y < r.y + r.h - tileHeight / 4; y += tileHeight) cuts.add(y);
  }
  return [...cuts].sort((a, b) => a - b);
}

/** Region index a hotspot belongs to, and its rect in % of that region. */
export function placeHotspot(hs: Hotspot, H: number, regs: Region[]) {
  const y0 = hs.y * H;
  const y1 = (hs.y + hs.h) * H;
  let i = regs.findIndex((r) => r.pin === 'top' && y1 <= r.y + r.h);
  if (i < 0) i = regs.findIndex((r) => r.pin === 'bottom' && y0 >= r.y);
  if (i < 0) i = Math.max(0, regs.findIndex((r) => !r.pin));
  const r = regs[i];
  return { region: i, left: hs.x * 100, width: hs.w * 100, top: ((y0 - r.y) / r.h) * 100, height: ((y1 - y0) / r.h) * 100 };
}

export type Range = 'd' | 't' | 'm';

/** Which screen ranges each uploaded variant covers, falling back to the nearest one. */
export function assignRanges(available: Variant[]): Map<Variant, Range[]> {
  const has = new Set(available);
  const pick = (order: Variant[]) => order.find((v) => has.has(v));
  const out = new Map<Variant, Range[]>();
  const add = (v: Variant | undefined, r: Range) => v && out.set(v, [...(out.get(v) ?? []), r]);
  add(pick(['desktop', 'tablet', 'mobile']), 'd');
  add(pick(['tablet', 'desktop', 'mobile']), 't');
  add(pick(['mobile', 'tablet', 'desktop']), 'm');
  return out;
}
