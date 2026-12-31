// What happens to a take of the microphone before it becomes a sound: the silence around it goes and it is made loud enough.

/** Below this there is nothing to keep: the noise of an input that nobody plays into. */
export const SILENT = 10 ** (-50 / 20);
const TOP = 10 ** (-1 / 20), MOST = 10 ** (30 / 20);
const WINDOW = 0.005, BEFORE = 0.005, AFTER = 0.08, FADE_IN = 0.002, FADE_OUT = 0.02;

/** The take from its first sound to its last, at a peak of -1 dB. Null when nothing was heard. The samples given are left alone. */
export function tidyTake(channels: readonly Float32Array[], rate: number): Float32Array<ArrayBuffer>[] | null {
  const length = channels[0]?.length ?? 0, step = Math.max(1, Math.round(WINDOW * rate)), peaks: number[] = [];
  for (let at = 0; at < length; at += step) {
    let peak = 0;
    for (const x of channels) for (let i = at; i < Math.min(length, at + step); i++) peak = Math.max(peak, Math.abs(x[i]));
    peaks.push(peak);
  }
  const loudest = peaks.reduce((a, b) => Math.max(a, b), 0);
  if (!(loudest >= SILENT)) return null;
  // The start is looked for nearer the top than the end, so breath before a hit goes and the ring after it stays.
  const first = peaks.findIndex((p) => p >= Math.max(SILENT, loudest * 10 ** (-32 / 20))), last = peaks.findLastIndex((p) => p >= Math.max(SILENT / 2, loudest * 10 ** (-46 / 20)));
  const from = Math.max(0, first * step - Math.round(BEFORE * rate)), to = Math.min(length, (last + 1) * step + Math.round(AFTER * rate));
  const gain = Math.min(MOST, TOP / loudest), rise = Math.min(Math.round(FADE_IN * rate), to - from), fall = Math.min(Math.round(FADE_OUT * rate), to - from);
  return channels.map((x) => {
    const out = x.slice(from, to), n = out.length;
    for (let i = 0; i < n; i++) out[i] *= gain * Math.min(1, i / rise, (n - 1 - i) / fall);
    return out;
  });
}
