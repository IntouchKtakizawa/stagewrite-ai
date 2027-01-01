// Synthesised singers for the tests: a pulse train through formant filters, with vibrato, glides,
// breath and consonants. What they sing is known exactly, which no recording can offer.
import { Biquad } from '../dsp';
import { fillParams, type KernelEffect } from '../types';

export const midiHz = (m: number) => 440 * 2 ** ((m - 69) / 12);
/** Repeatable noise between -1 and 1. */
export function noise(seed = 7) { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 1073741823.5 - 1; }; }

export const VOWELS = {
  aMale: [[730, 90, 1], [1090, 110, 0.5], [2440, 170, 0.28], [3400, 250, 0.2]],
  iMale: [[270, 60, 1], [2290, 100, 0.28], [3010, 170, 0.22], [3600, 250, 0.16]],
  uMale: [[300, 60, 1], [870, 90, 0.35], [2240, 170, 0.08], [3300, 250, 0.05]],
  aFemale: [[850, 90, 1], [1220, 110, 0.5], [2810, 170, 0.28], [3900, 250, 0.2]],
  iFemale: [[310, 70, 1], [2790, 120, 0.28], [3310, 170, 0.22], [4200, 250, 0.16]],
  uFemale: [[370, 70, 1], [950, 90, 0.35], [2670, 170, 0.08], [3900, 250, 0.05]],
} as const;
export type Vowel = keyof typeof VOWELS;

export interface Sung {
  /** Pitch in fractional MIDI notes at a time in seconds, or null where there is no voice. */
  pitch: (t: number) => number | null;
  seconds: number;
  vowel?: Vowel;
  /** Breath noise relative to the voice, 0..1. */
  breath?: number;
  /** Level of hiss where there is no voice, as in consonants. */
  hiss?: number;
  level?: number;
  seed?: number;
}

const SIZE = 16384, cycles = new Map<number, Float64Array>();
/** One turn of the voice with this many harmonics. */
function cycle(top: number): Float64Array {
  let c = cycles.get(top);
  if (!c) { c = new Float64Array(SIZE + 1); for (let k = 1; k <= top; k++) for (let i = 0; i <= SIZE; i++) c[i] += Math.sin((2 * Math.PI * k * i) / SIZE + 0.4 * k) * k ** -1.4; cycles.set(top, c); }
  return c;
}

/** Glottal pulses without aliasing (harmonics are added up to 10 kHz, falling 12 dB an octave) through parallel formants. */
export function sing(sr: number, o: Sung): Float32Array {
  const n = Math.round(o.seconds * sr), src = new Float64Array(n), rnd = noise(o.seed ?? 7);
  let phase = 0, amp = 0, lastHz = 200;
  const step = 1 / (0.006 * sr);
  const hiss = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const m = o.pitch(i / sr), r = rnd();
    amp = m === null ? Math.max(0, amp - step) : Math.min(1, amp + step);
    if (m !== null) lastHz = midiHz(m);
    phase = (phase + lastHz / sr) % 1;
    if (amp > 0) {
      const top = Math.min(80, Math.floor(10000 / lastHz));
      const wave = cycle(top), q = phase * SIZE, j = Math.floor(q), x = wave[j] + (wave[j + 1] - wave[j]) * (q - j);
      // Breath comes in puffs, in time with the voice.
      src[i] = amp * (x + r * (o.breath ?? 0) * (0.6 + 0.4 * Math.cos(2 * Math.PI * phase)) * 0.8);
    }
    hiss[i] = (1 - amp) * r * (o.hiss ?? 0);
  }
  const out = new Float32Array(n), bank = VOWELS[o.vowel ?? 'aMale'].map(([f, bw, a]) => { const b = new Biquad(sr); b.set('bandpass', f, f / bw); return { b, a }; });
  const hp = new Biquad(sr); hp.set('highpass', 3500);
  let peak = 0;
  for (let i = 0; i < n; i++) { let y = 0; for (const { b, a } of bank) y += b.left(src[i]) * a; out[i] = y; peak = Math.max(peak, Math.abs(y)); }
  const g = (o.level ?? 0.4) / (peak || 1);
  for (let i = 0; i < n; i++) out[i] = out[i] * g + hp.left(hiss[i]);
  return out;
}

/** Level in dB of a sine of this frequency, over a Hann window. */
export function levelAt(x: ArrayLike<number>, sr: number, hz: number, from = 0, to = x.length): number {
  // Two rotating pointers, one for the window and one for the tone, instead of a sine and cosine for every sample.
  const n = to - from, aw = (2 * Math.PI) / n, at = (2 * Math.PI * hz) / sr, cw = Math.cos(aw), sw = Math.sin(aw), ct = Math.cos(at), st = Math.sin(at);
  let re = 0, im = 0, sum = 0, wc = 1, ws = 0, c = 1, s = 0;
  for (let i = 0; i < n; i++) {
    const v = (0.5 - 0.5 * wc) * x[from + i]; re += v * c; im += v * s; sum += 0.5 - 0.5 * wc;
    let q = wc * cw - ws * sw; ws = wc * sw + ws * cw; wc = q; q = c * ct - s * st; s = c * st + s * ct; c = q;
  }
  return 20 * Math.log10(Math.max(1e-9, (2 * Math.hypot(re, im)) / sum));
}
export const rmsDb = (x: ArrayLike<number>, from = 0, to = x.length) => { let s = 0; for (let i = from; i < to; i++) s += x[i] * x[i]; return 10 * Math.log10(Math.max(1e-18, s / (to - from))); };

/** Runs a kernel over a whole sound. */
export function run(kernel: { process(a: Float32Array, b: Float32Array, c: Float32Array, d: Float32Array, n: number, p: Record<string, number>): void }, p: Record<string, number> | ((t: number) => Record<string, number>), l: Float32Array, r = l, block = 128, each?: (at: number) => void): [Float32Array, Float32Array] {
  const outL = new Float32Array(l.length), outR = new Float32Array(l.length), a = new Float32Array(128), b = new Float32Array(128), c = new Float32Array(128), d = new Float32Array(128);
  for (let at = 0; at < l.length; at += block) {
    const n = Math.min(block, l.length - at);
    a.set(l.subarray(at, at + n)); b.set(r.subarray(at, at + n));
    kernel.process(a, b, c, d, n, typeof p === 'function' ? p(at) : p);
    outL.set(c.subarray(0, n), at); outR.set(d.subarray(0, n), at);
    each?.(at + n);
  }
  return [outL, outR];
}

/** By how many cents a voice near a note is off it at each time, from how fast the phase of its fundamental turns. Independent of the tracker under test. */
export function centsOff(x: ArrayLike<number>, sr: number, note: number, times: readonly number[]): number[] {
  const hz = midiHz(note), size = Math.round((4 * sr) / hz), step = Math.round(sr / hz / 2);
  const phase = (from: number) => { let re = 0, im = 0; for (let i = 0; i < size; i++) { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size), a = (2 * Math.PI * hz * (from + i)) / sr; re += (x[from + i] ?? 0) * w * Math.cos(a); im -= (x[from + i] ?? 0) * w * Math.sin(a); } return Math.atan2(im, re); };
  return times.map((t) => {
    const mid = Math.round(t * sr - size / 2);
    let d = phase(mid + step) - phase(mid - step);
    d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
    return 1200 * Math.log2(Math.max(0.01, 1 + (d * sr) / (2 * Math.PI * 2 * step * hz)));
  });
}
export const span = (from: number, to: number, step = 0.01) => Array.from({ length: Math.floor((to - from) / step) }, (_, i) => from + i * step);

/** Loudest 2 ms of what lies above 14 kHz, in dB. Voices here end at 10 kHz, so a click stands out. */
export function clicks(x: Float32Array, sr: number, from = 0, to = x.length): number {
  const f = [0.541, 1.307, 0.541, 1.307].map((q) => { const b = new Biquad(sr); b.set('highpass', 14000, q); return b; }), size = Math.round(sr * 0.002);
  let worst = -200, sum = 0;
  for (let i = 0; i < to; i++) {
    let y = x[i]; for (const b of f) y = b.left(y);
    sum += y * y;
    if (i % size === size - 1) { if (i > from + size) worst = Math.max(worst, 10 * Math.log10(sum / size + 1e-20)); sum = 0; }
  }
  return worst;
}

/**
 * The controls of an effect that do nothing: every one is moved through its range (or its choices) and has
 * to change the sound by more than -50 dB of it. `where` sets the others so that it has something to do.
 */
export function idleControls(fx: KernelEffect, sr: number, x: Float32Array, where: Record<string, Record<string, number>> = {}, base: Record<string, number> = {}): string[] {
  const idle: string[] = [];
  for (const d of fx.params) {
    const values = d.options ? d.options.map((_, i) => i) : [d.min, d.max];
    const outs = values.map((v) => run(fx.create(sr), fillParams(fx.params, { ...base, ...where[d.id], [d.id]: v }), x));
    for (let i = 1; i < outs.length; i++) {
      const diff = Math.max(...[0, 1].map((c) => rmsDb(outs[i][c].map((y, k) => y - outs[i - 1][c][k])))) - Math.max(rmsDb(outs[i][0]), rmsDb(outs[i - 1][0]));
      if (!(diff > -50)) idle.push(`${d.id} ${values[i - 1]} to ${values[i]}: ${diff.toFixed(0)} dB`);
    }
  }
  return idle;
}

/** Strings plucked together and again every `every` seconds, as a guitar gives them straight into the desk: peaks near -8 dB. */
export function pluck(sr: number, notes: readonly number[], seconds: number, every = seconds): Float32Array {
  const out = new Float32Array(Math.round(sr * seconds));
  let peak = 0;
  for (let i = 0; i < out.length; i++) {
    const t = (i / sr) % every;
    let y = 0;
    for (const m of notes) { const f = midiHz(m); for (let k = 1; k <= 24 && k * f < 6000; k++) y += (Math.sin(k * 0.55) / k) * Math.exp(-t * (1.2 + k * 0.7)) * Math.sin(2 * Math.PI * k * f * t * (1 + k * k * 4e-5)); }
    out[i] = y * Math.min(1, t / 0.002); peak = Math.max(peak, Math.abs(out[i]));
  }
  return out.map((v) => (v / peak) * 0.4);
}

/** Kick, snare and hats, two beats in a second and a half. */
export function beat(sr: number, seconds: number): Float32Array {
  const out = new Float32Array(Math.round(sr * seconds)), hiss = noise();
  for (let i = 0; i < out.length; i++) {
    const kick = (i / sr) % 0.75, snare = (i / sr + 0.375) % 0.75, hat = (i / sr) % 0.1875;
    out[i] = 0.6 * Math.sin(2 * Math.PI * (50 * kick - 8 * Math.exp(-kick * 25))) * Math.exp(-kick * 9) + hiss() * (0.3 * Math.exp(-snare * 18) + 0.08 * Math.exp(-hat * 60));
  }
  return out;
}
/** Saws in a row of overtones that fall off above `bright`, each chord swelling in over `rise` seconds. */
function saws(sr: number, notes: readonly number[], seconds: number, every: number, rise: number, bright: number, apart: number): Float32Array {
  const out = new Float32Array(Math.round(sr * seconds));
  for (const m of notes) for (const by of [-apart, apart]) { const hz = midiHz(m + by / 100); for (let k = 1; k * hz < 12000; k++) { const g = 1 / k / (1 + (k * hz / bright) ** 2), w = (2 * Math.PI * k * hz) / sr; for (let i = 0; i < out.length; i++) out[i] += g * Math.sin(w * i); } }
  let peak = 0;
  for (let i = 0; i < out.length; i++) { const t = (i / sr) % every; out[i] *= Math.min(1, t / rise, (every - t) / 0.05); peak = Math.max(peak, Math.abs(out[i])); }
  return out.map((v) => (v / peak) * 0.5);
}
/** Something for every kind of channel to play. */
export const played = (sr: number, seconds: number): Record<'voice' | 'guitar' | 'bass' | 'keys' | 'synth' | 'strings' | 'drums', Float32Array> => ({
  voice: sing(sr, { seconds, vowel: 'aFemale', breath: 0.1, hiss: 0.05, level: 0.4, pitch: (t) => (t % 0.7 < 0.1 ? null : 60 + (Math.floor(t * 2) % 5)) }),
  guitar: pluck(sr, [40, 47, 52, 56], seconds, 0.75), bass: pluck(sr, [28], seconds, 0.75), keys: pluck(sr, [48, 55, 60, 64], seconds, 0.75), drums: beat(sr, seconds),
  synth: saws(sr, [48, 60, 63, 67], seconds, 0.75, 0.01, 2500, 8), strings: saws(sr, [43, 55, 62, 67, 71], seconds, 1.5, 0.25, 1800, 5),
});
