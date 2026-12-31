// Level, silence and zero crossings. Positions go in and come out in samples of the array that is given.

/** One channel from any number, without touching the originals. */
export function toMono(channels: readonly Float32Array[]): Float32Array<ArrayBuffer> {
  const out = new Float32Array(channels[0]?.length ?? 0);
  for (const c of channels) for (let i = 0; i < out.length; i++) out[i] += c[i] / channels.length;
  return out;
}

export interface Levels {
  /** The largest sample, 0 and up. */
  peak: number;
  /** The root of the mean square over all channels. */
  rms: number;
}

export function levels(channels: readonly Float32Array[]): Levels {
  let peak = 0, sum = 0, count = 0;
  for (const c of channels) { for (let i = 0; i < c.length; i++) { const v = Math.abs(c[i]); if (v > peak) peak = v; sum += v * v; } count += c.length; }
  return { peak, rms: count ? Math.sqrt(sum / count) : 0 };
}

export interface Region { start: number; end: number }

export interface SilenceOptions {
  /** Quieter than this is silence, in dB below full scale. */
  floor?: number;
  /** Shorter gaps than this, in seconds, belong to the sound around them. */
  shortest?: number;
  /** Seconds kept before and after each sound, so attacks and tails are not cut. */
  keep?: number;
}

/** The parts of a sound that can be heard, in order, with the silence between them left out. */
export function soundingRegions(x: Float32Array, rate: number, { floor = -48, shortest = 0.15, keep = 0.008 }: SilenceOptions = {}): Region[] {
  const limit = 10 ** (floor / 20), gap = Math.round(shortest * rate), pad = Math.round(keep * rate);
  const found: Region[] = [];
  let last = -1;
  for (let i = 0; i < x.length; i++) {
    if (Math.abs(x[i]) < limit) continue;
    const open = found.at(-1);
    if (open && i - last <= gap) open.end = i + 1; else found.push({ start: i, end: i + 1 });
    last = i;
  }
  const out: Region[] = [];
  for (const r of found) {
    const start = Math.max(0, r.start - pad), end = Math.min(x.length, r.end + pad), before = out.at(-1);
    if (before && start <= before.end) before.end = end; else out.push({ start, end });
  }
  return out;
}

/** The silent parts: what `soundingRegions` leaves out. */
export function silences(x: Float32Array, rate: number, options?: SilenceOptions): Region[] {
  const out: Region[] = [];
  let at = 0;
  for (const r of soundingRegions(x, rate, options)) { if (r.start > at) out.push({ start: at, end: r.start }); at = r.end; }
  if (at < x.length) out.push({ start: at, end: x.length });
  return out;
}

/** The nearest place where the wave crosses zero, so a cut there does not click. The place itself when there is none within reach. */
export function nearestZero(x: Float32Array, at: number, reach: number): number {
  const from = Math.max(0, Math.min(x.length, Math.round(at)));
  if (from === 0 || from === x.length) return from;
  const crosses = (i: number) => i > 0 && i < x.length && (x[i] === 0 || (x[i - 1] < 0) !== (x[i] < 0));
  // Of the two samples around a crossing, the one nearer to zero.
  const pick = (i: number) => (i > 1 && Math.abs(x[i - 1]) < Math.abs(x[i]) ? i - 1 : i);
  for (let d = 0; d <= reach; d++) {
    if (crosses(from - d)) return pick(from - d);
    if (crosses(from + d)) return pick(from + d);
  }
  return from;
}
