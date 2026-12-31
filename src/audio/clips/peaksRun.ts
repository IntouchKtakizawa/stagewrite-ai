// Draws up the waveform of a sound without holding the page still. A short one is done at once, because that
// is quicker than asking. A long one goes to a worker in parts, so that no second copy of it is ever held.
import type { Peaks } from '../../state/assets';
import { makePeaks, PEAK_STEP } from './peaks';

/** About eleven seconds. A whole number of steps, so the parts join without a seam. */
const PART = PEAK_STEP * 2048;
type Sound = Pick<AudioBuffer, 'length' | 'numberOfChannels' | 'getChannelData'>;

export async function peaksOf(b: Sound): Promise<Peaks> {
  const channels = Array.from({ length: Math.min(2, b.numberOfChannels) }, (_, c) => b.getChannelData(c));
  if (b.length <= PART * 2 || typeof Worker === 'undefined') return makePeaks(channels);
  let worker: Worker | null = null;
  try {
    const w = worker = new Worker(new URL('./peaks.worker.ts', import.meta.url), { type: 'module' });
    const out = channels.map((c) => new Int8Array(Math.ceil(c.length / PEAK_STEP) * 2));
    for (let at = 0; at < b.length; at += PART) {
      const part = channels.map((c) => c.slice(at, at + PART));
      const made = await new Promise<Int8Array[]>((ok, no) => {
        w.onmessage = ({ data }: MessageEvent<Int8Array[]>) => ok(data);
        w.onerror = () => no(new Error('The worker stopped'));
        w.postMessage(part, part.map((x) => x.buffer));
      });
      made.forEach((x, c) => out[c].set(x, (at / PEAK_STEP) * 2));
    }
    return { per: PEAK_STEP, channels: out };
  } catch {
    // The worker could not be loaded here, so the page does the work.
    return makePeaks(channels);
  } finally { worker?.terminate(); }
}
