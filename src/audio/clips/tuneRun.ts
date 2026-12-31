// Finds and moves the notes of recordings beside the page, one worker for each task, so a task can be given up at once.
import type { TuneNote } from '../../state/daw';
import type { PitchCurve } from '../fx/kernels/pitch';
import type { TuneAnswer, TuneJob } from './tune';

const channelsOf = (b: AudioBuffer) => Array.from({ length: Math.min(2, b.numberOfChannels) }, (_, c) => b.getChannelData(c));
const aborted = () => new DOMException('Cancelled', 'AbortError');
let broken = typeof Worker === 'undefined';

function run(job: TuneJob, signal: AbortSignal, onProgress: (share: number) => void): Promise<TuneAnswer> {
  const here = async () => (await import('./tune')).perform(job);
  if (broken) return here();
  return new Promise<TuneAnswer>((ok, no) => {
    let worker: Worker, answered = false;
    try { worker = new Worker(new URL('./tuneWorker.ts', import.meta.url), { type: 'module' }); } catch { broken = true; ok(here()); return; }
    const stop = () => { worker.terminate(); no(aborted()); };
    const end = () => { signal.removeEventListener('abort', stop); worker.terminate(); };
    if (signal.aborted) { stop(); return; }
    signal.addEventListener('abort', stop);
    worker.onmessage = ({ data }: MessageEvent<{ share?: number; answer?: TuneAnswer; error?: string }>) => {
      answered = true;
      if (data.share !== undefined) { onProgress(data.share); return; }
      end();
      if (data.answer) ok(data.answer); else no(new Error(data.error));
    };
    // A worker that never answered cannot be loaded here. The page then does the work itself.
    worker.onerror = () => { end(); if (answered) no(new Error('Finding the notes stopped unexpectedly.')); else { broken = true; ok(here()); } };
    worker.postMessage(job);
  });
}

// ---------- the pitch of files, found once ----------

interface Reading { promise: Promise<PitchCurve>; stop: AbortController; users: number; listeners: Set<(share: number) => void>; done: boolean }
const curves = new Map<string, Reading>();
/** Curves to hold on to. One of a long recording takes a few megabytes. */
const KEPT = 6;

/** The pitch of a file along its length. The work stops when everybody who asked for it has given up. */
export function curveOf(asset: string, b: AudioBuffer, signal?: AbortSignal, onProgress?: (share: number) => void): Promise<PitchCurve> {
  const key = `${asset}|${b.sampleRate}`;
  let r = curves.get(key);
  if (!r) {
    const stop = new AbortController(), listeners: Reading['listeners'] = new Set();
    const made: Reading = { stop, listeners, users: 0, done: false, promise: run({ channels: channelsOf(b), rate: b.sampleRate }, stop.signal, (x) => listeners.forEach((l) => l(x))).then((a) => { made.done = true; return a.curve; }) };
    made.promise.catch(() => { if (curves.get(key) === made) curves.delete(key); });
    r = made;
  }
  curves.delete(key); curves.set(key, r);
  for (const [k, x] of curves) if (curves.size > KEPT && x.done) curves.delete(k);
  const mine = r;
  mine.users++;
  if (onProgress) mine.listeners.add(onProgress);
  return new Promise<PitchCurve>((ok, no) => {
    const leave = () => { mine.users--; if (onProgress) mine.listeners.delete(onProgress); signal?.removeEventListener('abort', gone); };
    const gone = () => { leave(); if (!mine.users && !mine.done) { curves.delete(key); mine.stop.abort(); } no(aborted()); };
    if (signal?.aborted) { gone(); return; }
    signal?.addEventListener('abort', gone);
    mine.promise.then((c) => { if (!signal?.aborted) { leave(); ok(c); } }, (e: unknown) => { if (!signal?.aborted) { leave(); no(e as Error); } });
  });
}

/** A file with its notes moved. */
export async function tuneBuffer(asset: string, b: AudioBuffer, notes: readonly TuneNote[]): Promise<AudioBuffer> {
  const curve = await curveOf(asset, b);
  const { channels } = await run({ channels: channelsOf(b), rate: b.sampleRate, curve, notes }, new AbortController().signal, () => { /* short */ });
  const out = new AudioBuffer({ numberOfChannels: channels!.length, length: b.length, sampleRate: b.sampleRate });
  channels!.forEach((x, c) => out.copyToChannel(x, c));
  return out;
}
