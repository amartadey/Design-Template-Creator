import { describe, expect, it } from 'vitest';
import { naturalCompare, parseImageFilename, uniqueSlug } from './lib/util';
import { assignRanges, computeCuts, placeHotspot, regions } from './export/layout';
import { planBulk } from './lib/bulk';

const f = (path: string) => ({ file: new File([], path.split('/').pop()!), path });

describe('filenames', () => {
  it('parses order prefix and variant suffix', () => {
    expect(parseImageFilename('03-about-us-mobile.png')).toEqual({ name: 'About Us', slug: 'about-us', variant: 'mobile' });
    expect(parseImageFilename('Home_Tablet.jpg')).toMatchObject({ slug: 'home', variant: 'tablet' });
    expect(parseImageFilename('contact.webp')).toMatchObject({ name: 'Contact', variant: 'desktop' });
  });
  it('sorts naturally', () => {
    expect(['10-c', '2-b', '1-a'].sort(naturalCompare)).toEqual(['1-a', '2-b', '10-c']);
  });
  it('avoids reserved and taken slugs', () => {
    expect(uniqueSlug('Index', [])).toBe('index-page');
    expect(uniqueSlug('About', ['about', 'about-2'])).toBe('about-3');
  });
});

describe('bulk plan', () => {
  it('merges variants, groups by folder, keeps natural order', () => {
    const plan = planBulk([f('10-contact.png'), f('services/web.png'), f('2-home-mobile.png'), f('2-home.png')], [], false);
    expect(plan.map((p) => p.slug)).toEqual(['home', 'contact', 'web']);
    expect(Object.keys(plan[0].files).sort()).toEqual(['desktop', 'mobile']);
    expect(plan[2].group).toBe('services');
  });
});

describe('layout', () => {
  const sticky = { top: 100, bottom: 50 };
  it('cuts at region edges and tile height', () => {
    expect(computeCuts(1000, sticky, 300)).toEqual([0, 100, 400, 700, 950, 1000]);
    expect(computeCuts(1000, { top: 0, bottom: 0 }, 0)).toEqual([0, 1000]);
  });
  it('places hotspots in the pinned region they sit in', () => {
    const regs = regions(1000, sticky);
    expect(placeHotspot({ id: 'a', x: 0.1, y: 0.02, w: 0.2, h: 0.05, target: { kind: 'url', url: '' } }, 1000, regs)).toMatchObject({ region: 0, top: 20, height: 50 });
    expect(placeHotspot({ id: 'b', x: 0, y: 0.5, w: 1, h: 0.1, target: { kind: 'url', url: '' } }, 1000, regs)).toMatchObject({ region: 1 });
    expect(placeHotspot({ id: 'c', x: 0, y: 0.96, w: 1, h: 0.02, target: { kind: 'url', url: '' } }, 1000, regs).region).toBe(2);
  });
  it('falls back to the nearest variant per screen range', () => {
    expect([...assignRanges(['desktop', 'mobile'])]).toEqual([['desktop', ['d', 't']], ['mobile', ['m']]]);
    expect([...assignRanges(['mobile'])]).toEqual([['mobile', ['d', 't', 'm']]]);
  });
});
