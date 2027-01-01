// The workers that move recordings to another pitch. They get copies, which are made only when one of them is free,
// so that there are never more copies than workers.
import { resample, type Resampled } from './resample';
import type { Job } from './make.worker';

const cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4;
/** One core is for the page and one for the sound. */
export const WORKERS = Math.min(4, Math.max(1, Math.floor((cores - 1) / 2)));
const IDLE_MS = 20_000;

const free: Worker[] = [], waiting: { take: (w: Worker | null) => void; first: boolean }[] = [];
let made = 0, broken = typeof Worker === 'undefined', rest: ReturnType<typeof setTimeout> | undefined;

/** A worker, as soon as there is one. Null when they cannot be had here. An export goes before what is made for later. */
function worker(first: boolean): Promise<Worker | null> {
  clearTimeout(rest);
  if (broken) return Promise.resolve(null);
  const w = free.pop();
  if (w) return Promise.resolve(w);
  if (made < WORKERS) {
    try { const x = new Worker(new URL('./make.worker.ts', import.meta.url), { type: 'module' }); made++; return Promise.resolve(x); } catch { broken = true; return Promise.resolve(null); }
  }
  return new Promise((take) => { const at = first ? waiting.findIndex((x) => !x.first) : -1; waiting.splice(at < 0 ? waiting.length : at, 0, { take, first }); });
}
function back(w: Worker) {
  const next = waiting.shift();
  if (next) { next.take(w); return; }
  free.push(w);
  clearTimeout(rest);
  rest = setTimeout(() => { for (const x of free.splice(0)) { x.terminate(); made--; } }, IDLE_MS);
}
function lost(w: Worker) {
  broken = true;
  w.terminate();
  made--;
  for (const x of waiting.splice(0)) x.take(null);
}

/**
 * `job` is asked for when its turn has come and may then say that it is not needed any more. With `must`, the page does
 * the work where there are no workers. Without it, nothing is made there, because playback must not be held up.
 */
export async function make(job: () => Job | null, must: boolean): Promise<Resampled | null> {
  const w = await worker(must), j = job();
  if (!j) { if (w) back(w); return null; }
  if (w) {
    const out = await new Promise<Resampled | null>((ok) => {
      w.onmessage = ({ data }: MessageEvent<Resampled>) => ok(data);
      w.onerror = () => ok(null);
      w.postMessage(j, j.channels.map((c) => c.buffer));
    });
    if (out) { back(w); return out; }
    lost(w);
  }
  const again = must ? w ? job() : j : null;
  return again && resample(again.channels, again.ratio, again.options);
}
