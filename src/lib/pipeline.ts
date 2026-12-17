import type { Job } from './process.worker';

type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;
import { db } from './db';

type Waiter = { resolve: (b: Blob[]) => void; reject: (e: Error) => void };

const size = Math.max(1, Math.min(4, Math.floor((navigator.hardwareConcurrency || 2) / 2)));
let workers: Worker[] = [];
const idle: Worker[] = [];
const queue: { job: Job; w: Waiter }[] = [];
const waiting = new Map<number, Waiter>();
let nextId = 1;

function ensureWorkers() {
  if (workers.length) return;
  workers = Array.from({ length: size }, () => {
    const w = new Worker(new URL('./process.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<{ id: number; blobs?: Blob[]; error?: string }>) => {
      const t = waiting.get(e.data.id)!;
      waiting.delete(e.data.id);
      if (e.data.error) t.reject(new Error(e.data.error));
      else t.resolve(e.data.blobs!);
      idle.push(w);
      pump();
    };
    return w;
  });
  idle.push(...workers);
}

function pump() {
  while (idle.length && queue.length) {
    const w = idle.pop()!;
    const { job, w: waiter } = queue.shift()!;
    const id = nextId++;
    waiting.set(id, waiter);
    w.postMessage({ id, job });
  }
}

const cache = new Map<string, Promise<Blob[]>>();

/** Run a processing job for a stored image, memoised for the session. */
export function processImage(hash: string, job: DistributiveOmit<Job, 'blob'>): Promise<Blob[]> {
  const key = hash + JSON.stringify(job);
  let p = cache.get(key);
  if (!p) {
    p = db.getBlob(hash).then((blob) => {
      if (!blob) throw new Error(`Image ${hash} is missing from storage`);
      ensureWorkers();
      return new Promise<Blob[]>((resolve, reject) => {
        queue.push({ job: { ...job, blob } as Job, w: { resolve, reject } });
        pump();
      });
    });
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return p;
}
