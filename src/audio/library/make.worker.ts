// Moves recordings to another pitch away from the page.
import { resample, type Resampled, type ResampleOptions } from './resample';

export interface Job { channels: Float32Array<ArrayBuffer>[]; ratio: number; options: ResampleOptions }
const port = self as unknown as { onmessage: ((e: MessageEvent<Job>) => void) | null; postMessage: (m: Resampled, move: Transferable[]) => void };
port.onmessage = ({ data: { channels, ratio, options } }) => {
  const made = resample(channels, ratio, options);
  port.postMessage(made, made.channels.map((c) => c.buffer));
};
