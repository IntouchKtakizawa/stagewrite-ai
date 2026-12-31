// What the tests of the effects share: running a kernel on plain arrays, and measuring what came out.
import { Noise } from './dsp';
import { fillParams, type Kernel, type KernelEffect, type Params } from './types';

export const SR = 48000;
export const dB = (x: number) => 20 * Math.log10(Math.max(1e-12, x));

export const make = (seconds: number, f: (t: number, i: number) => number, sr = SR) => Float32Array.from({ length: Math.round(seconds * sr) }, (_, i) => f(i / sr, i));
export const tone = (hz: number, amp: number, seconds: number, sr = SR) => make(seconds, (t) => amp * Math.sin(2 * Math.PI * hz * t), sr);
export const click = (seconds: number, amp = 1, sr = SR) => make(seconds, (_, i) => (i ? 0 : amp), sr);
export const hiss = (seconds: number, amp: number, seed = 7, sr = SR) => { const n = new Noise(seed); return make(seconds, () => (n.next() * 2 - 1) * amp, sr); };

export interface Ran { l: Float32Array; r: Float32Array; kernel: Kernel; meter: number[] }
/** `params` may be a function of the block number, for knobs that move. */
export function run(fx: KernelEffect, params: Params | ((block: number) => Params), l: Float32Array, r = l, sr = SR, kernel = fx.create(sr)): Ran {
  const outL = new Float32Array(l.length), outR = new Float32Array(l.length), meter: number[] = [];
  const at = typeof params === 'function' ? (b: number) => fillParams(fx.params, params(b)) : ((p) => () => p)(fillParams(fx.params, params));
  const bl = new Float32Array(128), br = new Float32Array(128);
  for (let i = 0, b = 0; i < l.length; i += 128, b++) {
    const n = Math.min(128, l.length - i);
    kernel.process(l.subarray(i, i + n), r.subarray(i, i + n), bl, br, n, at(b));
    outL.set(bl.subarray(0, n), i); outR.set(br.subarray(0, n), i);
    if (kernel.meter) meter.push(kernel.meter());
  }
  return { l: outL, r: outR, kernel, meter };
}

const window = (x: ArrayLike<number>, a: number, b: number, sr: number) => [Math.round(a * sr), Math.min(x.length, Math.round(b * sr))];
export function rms(x: ArrayLike<number>, a = 0, b = Infinity, sr = SR): number { const [i0, i1] = window(x, a, b, sr); let s = 0; for (let i = i0; i < i1; i++) s += x[i] * x[i]; return Math.sqrt(s / (i1 - i0)); }
export function peak(x: ArrayLike<number>, a = 0, b = Infinity, sr = SR): number { const [i0, i1] = window(x, a, b, sr); let p = 0; for (let i = i0; i < i1; i++) p = Math.max(p, Math.abs(x[i])); return p; }
/** Loudness of one frequency between two times, as the peak of its sine. */
export function levelAt(x: ArrayLike<number>, hz: number, a: number, b: number, sr = SR): number {
  const [i0, i1] = window(x, a, b, sr), n = i1 - i0; let re = 0, im = 0, sum = 0;
  for (let i = 0; i < n; i++) { const h = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / n), w = (2 * Math.PI * hz * i) / sr; re += x[i0 + i] * Math.cos(w) * h; im += x[i0 + i] * Math.sin(w) * h; sum += h; }
  return (2 * Math.hypot(re, im)) / sum;
}
/** Gain at a frequency in dB, from the answer to a click of size 1. */
export function gainAt(ir: ArrayLike<number>, hz: number, sr = SR): number {
  let re = 0, im = 0; for (let i = 0; i < ir.length; i++) { const w = (2 * Math.PI * hz * i) / sr; re += ir[i] * Math.cos(w); im += ir[i] * Math.sin(w); }
  return dB(Math.hypot(re, im));
}
export const firstAbove = (x: ArrayLike<number>, v: number, from = 0) => { for (let i = from; i < x.length; i++) if (Math.abs(x[i]) > v) return i; return -1; };
export const loudest = (x: ArrayLike<number>, from = 0, to = x.length) => { let at = from; for (let i = from; i < to; i++) if (Math.abs(x[i]) > Math.abs(x[at])) at = i; return at; };
export const finite = (x: Float32Array) => x.every(Number.isFinite);
/** Largest step between neighbouring samples: a click is a step the sound itself does not have. */
export const step = (x: ArrayLike<number>, a = 0, b = Infinity, sr = SR) => { const [i0, i1] = window(x, a, b, sr); let m = 0; for (let i = i0 + 1; i < i1; i++) m = Math.max(m, Math.abs(x[i] - x[i - 1])); return m; };

/**
 * Loudest tone that is not an overtone of a steady sine, relative to the sine, in dB: what folded back
 * because the sample rate has no room for it. The sine must fit the 16384 samples a whole number of times.
 * Only what can be heard counts, up to 20 kHz: a half-band filter leaves some in the last bit above it.
 */
export function aliasLevel(x: ArrayLike<number>, bin: number, from: number, size = 16384, sr = SR): number {
  const re = new Float64Array(size), im = new Float64Array(size);
  for (let i = 0; i < size; i++) re[i] = x[from + i];
  for (let i = 1, j = 0; i < size; i++) { let b = size >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t; } }
  for (let len = 2; len <= size; len *= 2) for (let k = 0; k < len / 2; k++) {
    const c = Math.cos((2 * Math.PI * k) / len), s = -Math.sin((2 * Math.PI * k) / len);
    for (let i = k; i < size; i += len) { const j = i + len / 2, a = re[j] * c - im[j] * s, b = re[j] * s + im[j] * c; re[j] = re[i] - a; im[j] = im[i] - b; re[i] += a; im[i] += b; }
  }
  const mag = (k: number) => Math.hypot(re[k], im[k]);
  let worst = 0; for (let k = 1; k < (size * 20000) / sr; k++) if (k % bin) worst = Math.max(worst, mag(k));
  return dB(worst / mag(bin));
}
