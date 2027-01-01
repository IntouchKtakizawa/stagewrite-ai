// Moves a recording to another pitch once, and well, so that it can be played back at its own speed. Browsers draw
// straight lines between samples when they play one faster or slower, which dulls and roughens the treble.
// Pure, so that it runs in a worker, on the page and in tests alike.

/** Samples of the recording that make one of the result: more of them when it goes up, in the same measure. */
const TAPS = 32;
const PHASES = 512;
const BETA = 9;
/** Middle of the slope of the filter, as a share of the highest frequency there can be. Flat to 18 kHz at 48 kHz. */
const EDGE = 0.94;
/** Fewest samples of a loop: rounding it to whole ones then moves the pitch by less than a quarter of a cent. */
const LOOP_MIN = 4096;
/** Samples kept after the end of a loop, for players that look ahead. */
const GUARD = 16;

const bessel = (x: number) => { let sum = 1, term = 1; for (let k = 1; k < 60 && term > sum * 1e-12; k++) { term *= (x / (2 * k)) ** 2; sum += term; } return sum; };
/** The window from its middle to its edge. It is read by interpolation: there are far too many places to calculate each. */
const WINDOW = Float64Array.from({ length: 4098 }, (_, i) => bessel(BETA * Math.sqrt(Math.max(0, 1 - (i / 4096) ** 2))) / bessel(BETA));

interface Kernel { taps: number; /** One row for each phase and one more, so that there is always a next one. */ rows: Float32Array }
const kernels = new Map<number, Kernel>();
function kernelFor(ratio: number): Kernel {
  const wide = Math.max(1, ratio), known = kernels.get(wide);
  if (known) return known;
  const half = Math.ceil((TAPS / 2) * wide), taps = half * 2, rows = new Float32Array((PHASES + 1) * taps), cut = EDGE / wide;
  for (let p = 0; p <= PHASES; p++) {
    let sum = 0;
    for (let i = 0; i < taps; i++) {
      const x = i - (half - 1) - p / PHASES, w = Math.min(1, Math.abs(x) / half) * 4096, at = Math.floor(w), y = Math.PI * cut * x;
      const v = (Math.abs(y) < 1e-9 ? 1 : Math.sin(y) / y) * (WINDOW[at] + (WINDOW[at + 1] - WINDOW[at]) * (w - at));
      rows[p * taps + i] = v;
      sum += v;
    }
    // Every phase lets the same through at 0 Hz, or a steady level would whistle.
    for (let i = 0; i < taps; i++) rows[p * taps + i] /= sum;
  }
  const k = { taps, rows };
  if (kernels.size > 24) kernels.clear();
  kernels.set(wide, k);
  return k;
}

/** `count` samples of `from`, which has `pad` samples of something before its first, one every `ratio`. */
function read(from: readonly Float32Array[], pad: number, ratio: number, count: number, { taps, rows }: Kernel, start = 0): Float32Array<ArrayBuffer>[] {
  const out = from.map(() => new Float32Array(count)), row = new Float64Array(taps), before = taps / 2 - 1;
  for (let m = 0; m < count; m++) {
    const t = start + m * ratio, whole = Math.floor(t), phase = (t - whole) * PHASES, p = Math.floor(phase), f = phase - p, a = p * taps, first = pad + whole - before;
    for (let i = 0; i < taps; i++) { const u = rows[a + i]; row[i] = u + (rows[a + taps + i] - u) * f; }
    for (let c = 0; c < from.length; c++) {
      const x = from[c];
      let sum = 0;
      for (let i = 0; i < taps; i++) sum += x[first + i] * row[i];
      out[c][m] = sum;
    }
  }
  return out;
}

export interface Resampled { channels: Float32Array<ArrayBuffer>[]; /** In samples, both whole. */ loop: [from: number, to: number] | null }
export interface ResampleOptions {
  /** In samples of the recording, with fractions. What comes after its end is not kept. */
  loop?: readonly [from: number, to: number] | null;
  /** Most samples to make. Cut short, it fades out. Loops are always whole. */
  length?: number;
  /** Samples of that fade. */
  fade?: number;
}
/** How many samples a recording of `length` takes up after it was moved. */
export const lengthAfter = (length: number, ratio: number) => Math.ceil(length / ratio - 1e-6);
/** How a loop is made to fit: how many times it goes round inside the new one, how long that is, and the speed this takes. */
export function fitLoop(round: number, ratio: number): { rounds: number; length: number; ratio: number } {
  const rounds = Math.max(1, Math.ceil((LOOP_MIN * ratio) / round)), length = Math.round((rounds * round) / ratio);
  return { rounds, length, ratio: (rounds * round) / length };
}

/** The recording, `ratio` times as fast: 2 is an octave up. */
export function resample(channels: readonly Float32Array[], ratio: number, { loop, length = Infinity, fade = 0 }: ResampleOptions = {}): Resampled {
  const n = channels[0]?.length ?? 0;
  if (!n) return { channels: channels.map(() => new Float32Array(0)), loop: null };
  const end = loop ? Math.min(loop[1], n) : n;
  if (loop && loop[0] >= 0 && end - loop[0] >= TAPS * 2) {
    const round = end - loop[0], fit = fitLoop(round, ratio), from = Math.ceil(loop[0] / fit.ratio - 1e-9), count = from + fit.length + GUARD;
    const kernel = kernelFor(fit.ratio), pad = kernel.taps, real = Math.ceil(end - 1e-9), long = pad + Math.ceil(count * fit.ratio) + kernel.taps + 2;
    const whole = Number.isInteger(round), plain = kernelFor(1);
    const src = channels.map((c) => { const x = new Float32Array(Math.max(long, pad + real)); x.set(c.subarray(0, real), pad); return x; });
    // After its end the loop goes on with its beginning, so that the seam is calculated from the sound that is heard there.
    for (let i = real; pad + i < long; i++) {
      if (whole) for (const x of src) x[pad + i] = x[pad + i - round];
      else read(src, pad, 1, 1, plain, i - round).forEach((v, c) => { src[c][pad + i] = v[0]; });
    }
    return { channels: read(src, pad, fit.ratio, count, kernel), loop: [from, from + fit.length] };
  }
  const all = lengthAfter(n, ratio), count = Math.min(all, Math.max(1, Math.ceil(length))), kernel = kernelFor(ratio), pad = kernel.taps;
  const src = channels.map((c) => { const x = new Float32Array(n + pad * 2 + Math.ceil(ratio)); x.set(c, pad); return x; });
  const out = read(src, pad, ratio, count, kernel);
  if (count < all) { const k = Math.min(fade, count); for (const x of out) for (let i = 0; i < k; i++) x[count - 1 - i] *= i / k; }
  return { channels: out, loop: null };
}
