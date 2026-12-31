import type { Peaks } from '../../state/assets';

/** Samples behind one step of a waveform. Fine enough for a phrase to fill the screen; closer in, the samples are read. */
export const PEAK_STEP = 256;

export function makePeaks(channels: readonly Float32Array[], per = PEAK_STEP): Peaks {
  return {
    per,
    channels: channels.slice(0, 2).map((ch) => {
      const n = Math.ceil(ch.length / per), out = new Int8Array(n * 2);
      for (let i = 0; i < n; i++) {
        let lo = Infinity, hi = -Infinity;
        for (let k = i * per, end = Math.min(ch.length, k + per); k < end; k++) { const x = ch[k]; if (x < lo) lo = x; if (x > hi) hi = x; }
        out[i * 2] = Math.max(-127, Math.min(127, Math.floor(lo * 127)));
        out[i * 2 + 1] = Math.max(-127, Math.min(127, Math.ceil(hi * 127)));
      }
      return out;
    }),
  };
}

/** Lowest and highest value between two shares of the file, -1..1. */
export function peakRange(p: Peaks, channel: number, from: number, to: number): [number, number] {
  const ch = p.channels[Math.min(channel, p.channels.length - 1)];
  if (!ch) return [0, 0];
  const n = ch.length / 2;
  const a = Math.max(0, Math.min(n - 1, Math.floor(from * n))), b = Math.max(a + 1, Math.min(n, Math.ceil(to * n)));
  let lo = 127, hi = -127;
  for (let i = a; i < b; i++) { if (ch[i * 2] < lo) lo = ch[i * 2]; if (ch[i * 2 + 1] > hi) hi = ch[i * 2 + 1]; }
  return [lo / 127, hi / 127];
}
