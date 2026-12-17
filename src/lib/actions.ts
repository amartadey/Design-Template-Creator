import type { Variant } from '../types';
import { currentRevision } from '../types';
import { useStore } from '../store';
import { importImage, isImage } from './image';
import { uid } from './util';
import { toast } from '../components/ui';

/**
 * Put an image into a page's device slot. Replacing an existing image starts a new
 * version so the old one stays in the history; filling an empty slot edits in place.
 */
export async function setVariantImage(pageId: string, variant: Variant, file: File) {
  if (!isImage(file)) return toast('Use a PNG, JPG, WebP, GIF or AVIF image.', 'error');
  const ref = await importImage(file, file.name);
  useStore.getState().update((d) => {
    const pg = d.pages.find((p) => p.id === pageId);
    if (!pg) return;
    const rev = currentRevision(pg);
    if (rev.images[variant]) {
      const id = uid();
      pg.revisions.push({ id, createdAt: Date.now(), note: '', images: { ...rev.images, [variant]: ref } });
      pg.currentRevisionId = id;
      toast(`Saved as version ${pg.revisions.length}. Earlier versions are under Versions.`);
    } else {
      rev.images[variant] = ref;
    }
  });
}

export function removeVariantImage(pageId: string, variant: Variant) {
  useStore.getState().update((d) => {
    const pg = d.pages.find((p) => p.id === pageId);
    if (pg) delete currentRevision(pg).images[variant];
  });
}
