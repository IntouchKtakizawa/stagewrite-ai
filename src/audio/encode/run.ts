// Sends finished sound to the worker and brings the answer back.
import { perform, type Answers, type Job } from './index';
import type { Reply } from './worker';

export interface Watch { signal?: AbortSignal; onProgress?: (share: number) => void }
type Sound = Float32Array<ArrayBuffer>[];

const aborted = () => new DOMException('Cancelled', 'AbortError');
/** No worker can be loaded here. The page then does the work itself. */
let broken = typeof Worker === 'undefined';

/** A worker that has said it is there. Null when there is none to be had. */
function open(): Promise<Worker | null> {
  if (broken) return Promise.resolve(null);
  return new Promise((resolve) => {
    const none = () => { broken = true; resolve(null); };
    try {
      const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = () => resolve(w);
      w.onerror = () => { w.terminate(); none(); };
    } catch { none(); }
  });
}

/**
 * Do one job on a sound. The sound is handed over and not copied, because a long song hardly fits in memory
 * once: use the `channels` that come back, and none at all after an error.
 */
export async function process<K extends Job['kind']>(channels: Sound, job: Extract<Job, { kind: K }>, { signal, onProgress }: Watch = {}): Promise<{ answer: Answers[K]; channels: Sound }> {
  if (signal?.aborted) throw aborted();
  const w = await open();
  if (!w) {
    const answer = await perform<K>(channels, job, (x) => { if (signal?.aborted) throw aborted(); onProgress?.(x); });
    return { answer, channels };
  }
  try {
    return await new Promise((resolve, reject) => {
      if (signal?.aborted) reject(aborted());
      signal?.addEventListener('abort', () => reject(aborted()), { once: true });
      w.onerror = () => reject(new Error('Making the file stopped unexpectedly. It may need more memory than there is: export a shorter part.'));
      w.onmessage = ({ data }: MessageEvent<Reply>) => {
        if ('step' in data) onProgress?.(data.step);
        else if ('error' in data) reject(new Error(data.error));
        else if ('answer' in data) resolve({ answer: data.answer as Answers[K], channels: data.channels });
      };
      w.postMessage({ channels, job }, channels.map((c) => c.buffer));
    });
  } finally { w.terminate(); }
}
