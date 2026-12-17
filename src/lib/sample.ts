import type { Page } from '../types';
import { newPage, useStore } from '../store';
import { drawMockup, importImage } from './image';

/** A small demo project with generated mockups, a mobile variant, a menu group and hotspots. */
export async function createSampleProject() {
  const accent = '#2f6f4f';
  const specs = [
    { name: 'Home', cols: 3, h: 3400 },
    { name: 'About', cols: 2, h: 2600 },
    { name: 'Web Design', cols: 3, h: 2800, group: 'Services' },
    { name: 'Branding', cols: 2, h: 2400, group: 'Services' },
    { name: 'Contact', cols: 1, h: 2000 },
  ];
  const pages: Page[] = [];
  for (const s of specs) {
    const desktop = await importImage(await drawMockup({ w: 1440, h: s.h, accent, title: s.name, cols: s.cols }), `${s.name}.png`);
    const images: Page['revisions'][number]['images'] = { desktop };
    if (s.name === 'Home') images.mobile = await importImage(await drawMockup({ w: 390, h: 2200, accent, title: s.name, cols: 1 }), 'Home-mobile.png');
    pages.push(newPage(s.name, pages.map((p) => p.slug), images, { group: s.group ?? '', isHome: s.name === 'Home' }));
  }
  const [home, , , , contact] = pages;
  const u = 1440 / 100;
  home.sticky.desktop = { top: Math.round(8 * u), bottom: 0 };
  home.hotspots.desktop.push({ id: 'cta', x: 0.05, y: (41 * u) / 3400, w: 0.16, h: (5 * u) / 3400, target: { kind: 'page', pageId: contact.id } });
  return useStore.getState().createProject({ name: 'Sample: Greenleaf studio site', client: 'Greenleaf Studio', pages });
}
