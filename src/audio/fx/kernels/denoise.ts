// Noise reduction. The sound is cut into short overlapping pieces and each piece into frequencies; a
// frequency that is no louder than the noise it was taught is turned down. What the noise is like is
// kept in the settings of the effect, as its level in 32 bands, so it is saved, undone and exported
// like any other setting.
import { type KernelEffect, type ParamDef, type Params } from '../types';

const BANDS = 32, LOW = 40, HIGH = 18000, NONE = -160;
/** Middle of each band. */
export const NOISE_HZ = Array.from({ length: BANDS }, (_, i) => LOW * (HIGH / LOW) ** (i / (BANDS - 1)));
export const NOISE_KEYS: readonly string[] = NOISE_HZ.map((_, i) => `n${i + 1}`);
/** Whether it has been taught a noise. Until then it changes nothing. */
export const knowsNoise = (p: Params) => NOISE_KEYS.some((k) => (p[k] ?? NONE) > NONE);

/** Samples in a piece, about 40 ms at any rate. */
const sizeOf = (sampleRate: number) => (sampleRate > 64000 ? 4096 : 2048);

/** Fourier transform in place, for one size. Tables are made once and nothing is allocated afterwards. */
class Fourier {
  private cos: Float64Array; private sin: Float64Array; private swap: Uint32Array; private size: number;
  constructor(size: number) {
    this.size = size;
    this.cos = Float64Array.from({ length: size / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / size));
    this.sin = Float64Array.from({ length: size / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / size));
    const bits = Math.log2(size);
    this.swap = Uint32Array.from({ length: size }, (_, i) => { let r = 0; for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b); return r; });
  }
  /** `way` -1 goes to frequencies, 1 back, without dividing by the size. */
  run(re: Float64Array, im: Float64Array, way: 1 | -1) {
    const { size, cos, sin, swap } = this;
    for (let i = 0; i < size; i++) { const j = swap[i]; if (j > i) { const a = re[i], b = im[i]; re[i] = re[j]; im[i] = im[j]; re[j] = a; im[j] = b; } }
    for (let half = 1; half < size; half *= 2) {
      const step = size / (2 * half);
      for (let k = 0; k < half; k++) {
        const c = cos[k * step], s = way * sin[k * step];
        for (let i = k; i < size; i += 2 * half) { const j = i + half, a = re[j] * c - im[j] * s, b = re[j] * s + im[j] * c; re[j] = re[i] - a; im[j] = im[i] - b; re[i] += a; im[i] += b; }
      }
    }
  }
}
/** Root of a raised cosine: used once before and once after, four pieces over each other add up to 2. */
const windowOf = (size: number) => Float64Array.from({ length: size }, (_, i) => Math.sin((Math.PI * i) / size));
/** Power of a bin for a noise of one unit of power for each hertz, summed over both sides. */
const perHertz = (size: number, sampleRate: number) => (size / 2) * (sampleRate / 2) * 2;

/**
 * What a passage of nothing but noise is like: the settings that teach it to the effect. Decibels for each
 * hertz, averaged over both sides, so it means the same at every sample rate. Null when it is too short.
 */
export function learnNoise(left: Float32Array, right: Float32Array, sampleRate: number, from = 0, to = left.length): Record<string, number> | null {
  const size = sizeOf(sampleRate), fft = new Fourier(size), win = windowOf(size), re = new Float64Array(size), im = new Float64Array(size), power = new Float64Array(size / 2 + 1);
  let pieces = 0;
  for (let at = from; at + size <= to; at += size / 4, pieces++) {
    for (let i = 0; i < size; i++) { re[i] = left[at + i] * win[i]; im[i] = right[at + i] * win[i]; }
    fft.run(re, im, -1);
    for (let k = 0; k <= size / 2; k++) { const m = (size - k) % size; power[k] += (re[k] * re[k] + im[k] * im[k] + re[m] * re[m] + im[m] * im[m]) / 2; }
  }
  if (pieces < 4) return null;
  const bin = sampleRate / size, half = (HIGH / LOW) ** (0.5 / (BANDS - 1)), scale = 1 / (pieces * perHertz(size, sampleRate));
  return Object.fromEntries(NOISE_HZ.map((hz, b) => {
    const a = Math.ceil(hz / half / bin), z = Math.min(size / 2 - 1, Math.floor((hz * half) / bin));
    let sum = 0, n = 0;
    for (let k = a; k <= z; k++) { sum += power[k]; n++; }
    // The lowest bands are narrower than a bin.
    if (!n) { const at = hz / bin, i = Math.floor(at), f = at - i; sum = power[i] * (1 - f) + power[i + 1] * f; n = 1; }
    return [NOISE_KEYS[b], Math.round(Math.min(-20, Math.max(NONE + 1, 10 * Math.log10((sum / n) * scale + 1e-30))) * 10) / 10];
  }));
}

const noiseParams = NOISE_HZ.map((hz, i): ParamDef => ({ id: NOISE_KEYS[i], name: `Noise at ${Math.round(hz)} Hz`, min: NONE, max: -20, def: NONE, unit: 'dB', hidden: true }));
/** Even hiss, 72 dB under the loudest possible sound, that falls away towards the bass. */
const HISS = Object.fromEntries(NOISE_HZ.map((hz, i) => [NOISE_KEYS[i], Math.round(-116 - 14 * Math.max(0, Math.log10(1000 / hz)))]));

export const denoiseFx: KernelEffect = {
  id: 'denoise', name: 'Noise reduction', category: 'Dynamics', about: 'Takes away a steady noise such as hiss, hum or a fan, also under the voice. It has to hear the noise by itself once to know it. Sounds that change, such as traffic or other people, stay.',
  params: [
    { id: 'reduce', name: 'Reduction', min: 0, max: 30, def: 9, unit: 'dB' },
    { id: 'sense', name: 'Sensitivity', min: -10, max: 15, def: 3, unit: 'dB' },
    { id: 'smooth', name: 'Smoothing', min: 0, max: 100, def: 50, unit: '%' },
    { id: 'hear', name: 'Listen to', min: 0, max: 1, def: 0, unit: '', options: ['Result', 'Removed'] },
    ...noiseParams,
  ],
  presets: [
    { name: 'Gentle', params: { reduce: 6, sense: 2, smooth: 60 } },
    { name: 'Spoken voice', params: { reduce: 14, sense: 4, smooth: 60 } },
    { name: 'Strong', params: { reduce: 22, sense: 6, smooth: 75 } },
    { name: 'Soft hiss, without learning', params: { reduce: 9, sense: 3, ...HISS } },
  ],
  meter: { name: 'Taken away', unit: 'dB', min: 0, max: 30 },
  latency: sizeOf,
  tail: () => 0.05,
  create(sr) {
    const size = sizeOf(sr), hop = size / 4, half = size / 2, mask = size - 1, fft = new Fourier(size), win = windowOf(size);
    const heardL = new Float64Array(size), heardR = new Float64Array(size), readyL = new Float64Array(size), readyR = new Float64Array(size), re = new Float64Array(size), im = new Float64Array(size);
    const noise = new Float64Array(half + 1), was = new Float64Array(half + 1), power = new Float64Array(half + 1), gain = new Float64Array(half + 1), taught = new Float64Array(BANDS).fill(NaN);
    // Which two bands a bin lies between, and how far along.
    const under = new Uint8Array(half + 1), share = new Float64Array(half + 1);
    for (let k = 0; k <= half; k++) { const at = Math.min(BANDS - 1, Math.max(0, (Math.log(Math.max(1, (k * sr) / size) / LOW) / Math.log(HIGH / LOW)) * (BANDS - 1))), i = Math.min(BANDS - 2, Math.floor(at)); under[k] = i; share[k] = at - i; }
    const unit = perHertz(size, sr);
    let at = 0, known = false, taken = 0;

    const learn = (p: Params) => {
      let same = true;
      for (let b = 0; b < BANDS; b++) { const v = p[NOISE_KEYS[b]]; if (v !== taught[b]) { taught[b] = v; same = false; } }
      if (same) return;
      known = false;
      for (let b = 0; b < BANDS; b++) if (taught[b] > NONE) known = true;
      for (let k = 0; k <= half; k++) { const i = under[k], db = taught[i] + (taught[i + 1] - taught[i]) * share[k]; noise[k] = 10 ** (db / 10) * unit; }
    };

    const piece = (p: Params) => {
      let any = false;
      for (let i = 0; i < size; i++) { const k = (at + i) & mask; re[i] = heardL[k] * win[i]; im[i] = heardR[k] * win[i]; if (heardL[k] !== 0 || heardR[k] !== 0) any = true; }
      if (!any) { was.fill(0); taken = 0; return; }
      learn(p);
      const floor = known ? 10 ** (-p.reduce / 20) : 1, over = 10 ** (p.sense / 10), hold = 0.9 + 0.08 * (p.smooth / 100), blur = p.smooth / 100, removed = p.hear >= 0.5;
      fft.run(re, im, -1);
      // Left is the real part and right the imaginary one. Both are turned down alike, so they need not be taken apart.
      let before = 0, after = 0;
      for (let k = 0; k <= half; k++) {
        const m = (size - k) & mask;
        power[k] = (re[k] * re[k] + im[k] * im[k] + re[m] * re[m] + im[m] * im[m]) / 2;
        // How far the sound stands above the noise, mostly judged by what came out just before (Ephraim and Malah). Judged by
        // this piece alone, single frequencies would flicker in and out and chirp.
        const n = noise[k] * over, now = n > 0 ? power[k] / n : 1e9, above = hold * (n > 0 ? was[k] / n : 1e9) + (1 - hold) * Math.max(0, now - 1);
        const g = above / (1 + above);
        was[k] = g * g * power[k];
        gain[k] = Math.max(floor, g);
      }
      let left = gain[0];
      for (let k = 0; k <= half; k++) {
        const own = gain[k], right = gain[Math.min(half, k + 1)], mean = (left + own + right) / 3; left = own;
        const g = own + (mean - own) * blur, m = (size - k) & mask, f = (removed ? 1 - g : g) / (2 * size);
        before += power[k]; after += power[k] * g * g;
        re[k] *= f; im[k] *= f;
        if (m !== k) { re[m] *= f; im[m] *= f; }
      }
      taken = after > 0 ? Math.max(0, 10 * Math.log10(before / after)) : 0;
      fft.run(re, im, 1);
      for (let i = 0; i < size; i++) { const k = (at + i) & mask; readyL[k] += re[i] * win[i]; readyR[k] += im[i] * win[i]; }
    };

    return {
      process(inL, inR, outL, outR, n, p) {
        for (let i = 0; i < n; i++) {
          outL[i] = readyL[at]; outR[i] = readyR[at]; readyL[at] = 0; readyR[at] = 0;
          heardL[at] = inL[i]; heardR[at] = inR[i];
          at = (at + 1) & mask;
          if (at % hop === 0) piece(p);
        }
      },
      meter: () => taken,
    };
  },
};
