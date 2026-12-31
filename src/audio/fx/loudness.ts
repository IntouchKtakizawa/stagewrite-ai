// Loudness as broadcasters and streaming services measure it: ITU-R BS.1770-4 for loudness and true
// peak, EBU Tech 3342 for loudness range. Mastering and export use the functions here on finished
// sound; the loudness meter in kernels/ and the meters in audio/metering use the same filters while the song plays.
import { Biquad } from './dsp';

/** Loudness of a mean square, in LUFS. The constant makes a 997 Hz sine at full scale in one channel read -3.01. */
export const toLufs = (power: number) => (power > 0 ? -0.691 + 10 * Math.log10(power) : -Infinity);
const toPower = (lufs: number) => 10 ** ((lufs + 0.691) / 10);

/**
 * The two filters that stand for the head and for how little the lowest notes add to loudness. The
 * standard prints them for 48 kHz only; these are the analogue filters behind its numbers, worked out
 * for any rate, and they give those very numbers at 48 kHz.
 */
export function kWeighting(sampleRate: number): [Biquad, Biquad] {
  const shelf = new Biquad(sampleRate), cut = new Biquad(sampleRate);
  {
    const k = Math.tan((Math.PI * 1681.974450955533) / sampleRate), q = 0.7071752369554196, vh = 10 ** (3.999843853973347 / 20), vb = vh ** 0.4996667741545416, a0 = 1 + k / q + k * k;
    shelf.b0 = (vh + (vb * k) / q + k * k) / a0; shelf.b1 = (2 * (k * k - vh)) / a0; shelf.b2 = (vh - (vb * k) / q + k * k) / a0;
    shelf.a1 = (2 * (k * k - 1)) / a0; shelf.a2 = (1 - k / q + k * k) / a0;
  }
  {
    const k = Math.tan((Math.PI * 38.13547087602444) / sampleRate), q = 0.5003270373238773, a0 = 1 + k / q + k * k;
    cut.b0 = 1; cut.b1 = -2; cut.b2 = 1; cut.a1 = (2 * (k * k - 1)) / a0; cut.a2 = (1 - k / q + k * k) / a0;
  }
  return [shelf, cut];
}

/** Four readings per 400 ms, as the standard's 75% overlap asks. */
export const STEP_SECONDS = 0.1;
const MOMENT = 4, SHORT = 30;

const TAPS = 24;
/** Windowed sinc at a quarter, a half and three quarters of a sample. */
const BETWEEN = [0.25, 0.5, 0.75].map((f) => {
  const taps = Array.from({ length: TAPS }, (_, i) => { const x = i - TAPS / 2 + 1 - f; return (Math.sin(Math.PI * x) / (Math.PI * x)) * Math.cos((Math.PI * x) / TAPS) ** 2; });
  const sum = taps.reduce((a, b) => a + b, 0);
  return Float64Array.from(taps, (t) => t / sum);
});
/** The most these filters can raise anything. */
const MOST = Math.max(...BETWEEN.map((taps) => taps.reduce((a, t) => a + Math.abs(t), 0)));

/** Highest sample, where 1 is full scale. */
export function samplePeak(channels: readonly Float32Array[]): number { let p = 0; for (const x of channels) for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > p) p = a; } return p; }

/** Highest point of the wave between the samples too, read at four times the rate, where 1 is full scale. */
export function truePeak(channels: readonly Float32Array[]): number {
  let top = samplePeak(channels);
  for (const x of channels) for (let from = -TAPS / 2, end = x.length + TAPS / 2; from < end; from += 64) {
    // Between samples the wave can only be so much higher than the samples around it, so most of the
    // sound needs no closer look.
    const to = Math.min(end, from + 64);
    let near = 0;
    for (let i = Math.max(0, from - TAPS / 2 + 1); i < Math.min(x.length, to + TAPS / 2); i++) near = Math.max(near, Math.abs(x[i]));
    if (near * MOST <= top) continue;
    for (let i = from; i < to; i++) for (const taps of BETWEEN) {
      let sum = 0;
      for (let t = 0, k = i - TAPS / 2 + 1; t < TAPS; t++, k++) if (k >= 0 && k < x.length) sum += x[k] * taps[t];
      top = Math.max(top, Math.abs(sum));
    }
  }
  return top;
}

/** The same reading for sound that comes in pieces, a dozen samples late. */
export class PeakReader {
  private near = new Float32Array(TAPS - 1);
  private line = new Float32Array(0);
  /** The higher of `top` and what this piece brings. */
  read(x: Float32Array, top = 0): number {
    const kept = TAPS - 1, n = x.length;
    if (this.line.length !== kept + n) this.line = new Float32Array(kept + n);
    const { line } = this;
    line.set(this.near); line.set(x, kept);
    let most = 0;
    for (const v of line) { const a = Math.abs(v); if (a > most) most = a; }
    // The samples themselves, up to the same place as the points between them.
    for (let i = 0; i < n; i++) { const a = Math.abs(line[i + TAPS / 2 - 1]); if (a > top) top = a; }
    if (most * MOST > top) for (let i = 0; i < n; i++) for (const taps of BETWEEN) {
      let sum = 0;
      for (let t = 0; t < TAPS; t++) sum += line[i + t] * taps[t];
      const a = Math.abs(sum);
      if (a > top) top = a;
    }
    this.near.set(line.subarray(n));
    return top;
  }
}

export interface Loudness {
  /** Of the whole sound without its pauses, in LUFS. -Infinity when there is nothing but silence. */
  integrated: number;
  /** Loudest 400 ms and loudest three seconds, in LUFS. */
  momentaryMax: number;
  shortTermMax: number;
  /** Distance between the quiet and the loud passages, in LU. */
  range: number;
  /** In dB below full scale. */
  samplePeak: number;
  truePeak: number;
  /** One reading every 100 ms, for drawing; the first when 400 ms and three seconds have been heard. */
  momentary: Float32Array;
  shortTerm: Float32Array;
}

/** Mean of the powers that are above a limit. */
const meanAbove = (powers: Float64Array, limit: number) => { let sum = 0, n = 0; for (const p of powers) if (p > limit) { sum += p; n++; } return n ? sum / n : 0; };
const lowest = toPower(-70);

/** Integrated loudness from the powers of overlapping 400 ms blocks: silence is left out, then what is 10 LU quieter than the rest. */
export function gated(blocks: Float64Array): number {
  const first = meanAbove(blocks, lowest);
  return first ? toLufs(meanAbove(blocks, Math.max(lowest, first / 10))) : -Infinity;
}
/** EBU Tech 3342: between the 10th and the 95th percentile of the three-second readings, without silence and what is 20 LU below the rest. */
export function loudnessRange(shorts: Float64Array): number {
  const first = meanAbove(shorts, lowest), kept = shorts.filter((p) => p > Math.max(lowest, first / 100)).sort();
  if (kept.length < 2) return 0;
  const at = (share: number) => toLufs(kept[Math.round((kept.length - 1) * share)]);
  return at(0.95) - at(0.1);
}

/** Measures one or two channels. One channel counts as it is, not as if it came from both sides. */
export function measureLoudness(channels: readonly Float32Array[], sampleRate: number): Loudness {
  const step = Math.round(STEP_SECONDS * sampleRate), steps = Math.floor((channels[0]?.length ?? 0) / step), power = new Float64Array(steps);
  for (const x of channels.slice(0, 2)) {
    const [shelf, cut] = kWeighting(sampleRate);
    for (let s = 0, i = 0; s < steps; s++) { let sum = 0; for (const end = i + step; i < end; i++) { const y = cut.left(shelf.left(x[i])); sum += y * y; } power[s] += sum / step; }
  }
  const over = (n: number) => { const out = new Float64Array(Math.max(0, steps - n + 1)); for (let i = 0; i < out.length; i++) { let sum = 0; for (let k = 0; k < n; k++) sum += power[i + k]; out[i] = sum / n; } return out; };
  const moments = over(MOMENT), shorts = over(SHORT), max = (p: Float64Array) => { let m = 0; for (const v of p) if (v > m) m = v; return toLufs(m); }, dB = (v: number) => (v > 0 ? 20 * Math.log10(v) : -Infinity);
  return { integrated: gated(moments), momentaryMax: max(moments), shortTermMax: max(shorts), range: loudnessRange(shorts), samplePeak: dB(samplePeak(channels)), truePeak: dB(truePeak(channels)), momentary: Float32Array.from(moments, toLufs), shortTerm: Float32Array.from(shorts, toLufs) };
}

/** Decibels to add so that a sound of this loudness reaches `target`, without its true peak passing `ceiling`. */
export const gainToTarget = (m: Pick<Loudness, 'integrated' | 'truePeak'>, target: number, ceiling: number) => (Number.isFinite(m.integrated) ? Math.min(target - m.integrated, ceiling - m.truePeak) : 0);
