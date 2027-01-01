// Runs inside the page: plays single notes of patches on an offline context and measures them.
import { fillParams } from '/src/audio/fx/types.ts';
import { loadPatches, startPatch, synthParams } from '/src/audio/instruments/index.ts';
import { getPreset, PRESETS, presetPatch } from '/src/audio/instruments/presets/index.ts';
import type { Patch } from '../../src/state/daw';

export const RATE = 48000;
export type Hit = { pitch: number; time: number; dur: number; vel: number; offset?: number };

/** Notes of a patch as stereo samples, with nothing of the desk in between. */
export async function play(patch: Patch, notes: Hit[], seconds: number): Promise<Float32Array[]> {
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * RATE), RATE), dest = ctx.createGain();
  dest.connect(ctx.destination);
  const missing = await loadPatches([patch], ctx);
  if (missing.length) throw new Error(`missing ${missing}`);
  for (const n of notes) startPatch(ctx, dest, patch, n);
  const b = await ctx.startRendering();
  return [b.getChannelData(0), b.getChannelData(1)];
}

export const db = (x: number) => 20 * Math.log10(Math.max(1e-9, x));
export const rms = (x: Float32Array, a: number, b: number) => {
  const i0 = Math.max(0, Math.round(a * RATE)), i1 = Math.min(x.length, Math.round(b * RATE));
  let s = 0;
  for (let i = i0; i < i1; i++) s += x[i] * x[i];
  return Math.sqrt(s / Math.max(1, i1 - i0));
};
export const peak = (x: Float32Array, a = 0, b = Infinity) => { let p = 0; for (let i = Math.round(a * RATE); i < Math.min(x.length, b * RATE); i++) p = Math.max(p, Math.abs(x[i])); return p; };

/** Loudest 0.2 s, about as long as the ear takes to judge, after its weighting (the filters of ITU-R BS.1770 at 48 kHz). */
export function loudness(ch: Float32Array[]): number {
  const power = new Float64Array(ch[0].length);
  for (const x of ch) {
    let a1 = 0, a2 = 0, b1 = 0, b2 = 0, c1 = 0, c2 = 0;
    for (let i = 0; i < x.length; i++) {
      const y = 1.53512485958697 * x[i] - 2.69169618940638 * a1 + 1.19839281085285 * a2 + 1.69065929318241 * b1 - 0.73248077421585 * b2;
      a2 = a1; a1 = x[i];
      const z = y - 2 * b1 + b2 + 1.99004745483398 * c1 - 0.99007225036621 * c2;
      b2 = b1; b1 = y; c2 = c1; c1 = z;
      power[i] += z * z;
    }
  }
  const w = Math.round(0.2 * RATE);
  let s = 0, best = 0;
  for (let i = 0; i < power.length; i++) { s += power[i]; if (i >= w) s -= power[i - w]; best = Math.max(best, s / w); }
  return -0.691 + 10 * Math.log10(Math.max(1e-12, best));
}

/** Strength of one frequency between two times. */
export function strength(x: Float32Array, hz: number, a: number, b: number): number {
  const i0 = Math.round(a * RATE), n = Math.min(x.length, Math.round(b * RATE)) - i0, w = (2 * Math.PI * hz) / RATE, k = 2 * Math.cos(w);
  let s1 = 0, s2 = 0;
  for (let i = 0; i < n; i++) { const s = x[i0 + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n)) + k * s1 - s2; s2 = s1; s1 = s; }
  return (4 * Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - k * s1 * s2))) / n;
}
/** Cents from `hz` to where its harmonics really are, and how much they stand out from what lies half a tone beside them. */
export function tuning(x: Float32Array, hz: number, a: number, b: number, harmonics = 8): { cents: number; clear: number } {
  const score = (c: number) => { let s = 0; for (let k = 1; k <= harmonics; k++) { const f = hz * k * 2 ** (c / 1200); if (f < RATE * 0.45) s += strength(x, f, a, b); } return s; };
  let best = 0, cents = 0;
  for (let c = -72; c <= 72; c += 4) { const s = score(c); if (s > best) { best = s; cents = c; } }
  for (let c = cents - 3; c <= cents + 3; c++) { const s = score(c); if (s > best) { best = s; cents = c; } }
  return { cents, clear: db(best / Math.max(1e-9, (score(cents - 60) + score(cents + 60)) / 2)) };
}

const BANDS = Array.from({ length: 26 }, (_, i) => 50 * 2 ** (i / 3));
const band = (x: Float32Array, hz: number, i0: number, i1: number) => {
  const w = (2 * Math.PI * hz) / RATE, al = Math.sin(w) / (2 * 4.3), a0 = 1 + al, b0 = al / a0, c1 = (-2 * Math.cos(w)) / a0, c2 = (1 - al) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0, s = 0;
  for (let i = i0; i < i1; i++) { const y = b0 * x[i] - b0 * x2 - c1 * y1 - c2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = y; s += y * y; }
  return s;
};
/**
 * What the ear would compare: colour in third-octaves at five moments, loudness over time, how much it
 * wavers and how wide it is. All in dB, after both are brought to one loudness.
 */
export function print(ch: Float32Array[]): number[] {
  const mid = ch[0].map((v, i) => (v + ch[1][i]) / 2), side = ch[0].map((v, i) => (v - ch[1][i]) / 2);
  let total = 0;
  for (const v of mid) total += v * v;
  const out: number[] = [], dB = (p: number, floor: number) => Math.max(floor, 10 * Math.log10(Math.max(1e-12, p)));
  for (const [a, b] of [[0, 0.05], [0.05, 0.2], [0.2, 0.6], [0.6, 1.2], [1.25, 1.7]]) {
    const i0 = Math.round(a * RATE), i1 = Math.round(b * RATE), per = (total / mid.length) * (i1 - i0);
    for (const hz of BANDS) out.push(dB(band(mid, hz, i0, i1) / per, -45));
  }
  // Movement: level of 10 ms steps against their neighbours.
  const step = RATE / 100, levels = Array.from({ length: 170 }, (_, i) => dB(mid.subarray(i * step, (i + 1) * step).reduce((s, v) => s + v * v, 0) / step / (total / mid.length), -45));
  for (let from = 0; from < 170; from += 34) { let s = 0; for (let i = from + 1; i < from + 34; i++) s += Math.abs(levels[i] - levels[i - 1]); for (let r = 0; r < 4; r++) out.push((s / 33) * 6); }
  let sides = 0; for (const v of side) sides += v * v;
  for (let r = 0; r < 6; r++) out.push(dB(sides / total, -30));
  return out;
}

const rounded = (x: number, d = 2) => Number(x.toFixed(d));
/** Everything about one preset. The key is down for 1.2 s. */
export async function check(id: string) {
  const preset = getPreset(id), patch = { ...presetPatch(preset), params: {} }, p = fillParams(synthParams(patch), {});
  const seconds = 1.2 + Math.max(0.3, p.release) + 0.3, ch = await play(patch, [{ pitch: preset.home, time: 0, dur: 1.2, vel: 0.8 }], seconds);
  const loud = await play(patch, [0, 4, 7].map((i) => ({ pitch: preset.home + i, time: 0, dur: 1.2, vel: 1 })), 1.4);
  const all = [...ch[0], ...ch[1]];
  let sum = 0, step = 0;
  for (const x of ch) for (const v of x) sum += v;
  // Nothing may be left to jump at the end, and no step anywhere near it.
  const tail = Math.max(peak(ch[0], seconds - 0.05), peak(ch[1], seconds - 0.05));
  for (const x of ch) for (let i = Math.round((seconds - 0.29) * RATE); i < x.length; i++) step = Math.max(step, Math.abs(x[i] - x[i - 1]));
  const hz = 440 * 2 ** ((preset.home + p.tune - 69) / 12), longest = Math.max(1, ch[0].length);
  const from = p.pitchEnv ? Math.min(0.9, p.pitchTime * 2.5) : Math.min(0.5, p.attack * 0.6), still = await play({ ...patch, params: { lfoPitch: 0, lfoFilter: 0 } }, [{ pitch: preset.home, time: 0, dur: 1.2, vel: 0.8 }], 1.2);
  // The overtones of struck things are not harmonic, so only the note itself is looked for.
  const t = tuning(still[0], hz, from, Math.min(1.2, from + 0.8), preset.engine === 'modal' ? 1 : 8);
  return {
    id, trim: preset.trim, nan: all.some((v) => !Number.isFinite(v)), loudness: rounded(loudness(ch)), peak: rounded(db(peak(ch[0]))), chordPeak: rounded(db(Math.max(peak(loud[0]), peak(loud[1])))),
    dc: rounded(db(Math.abs(sum / 2 / longest))), tail: rounded(db(tail)), step: rounded(db(step)), cents: t.cents, spread: rounded(12 + 100 * (p.unison === 1 ? 0 : (p.detune ?? 0)) + 50 * (p.warble ?? 0) + 60 * Math.abs(p.fine2 ?? 0) + (p.pitchTime > 1 && p.pitchEnv ? 1200 : 0)), clear: rounded(t.clear, 1), first: rounded(db(Math.abs(ch[0][0]) + Math.abs(ch[0][1]))),
    print: print(await play(patch, [{ pitch: 48, time: 0, dur: 1.2, vel: 0.8 }], 1.8)).map((v) => rounded(v, 1)),
  };
}
/** Loudness of the built-in instruments of the band, to match. */
export async function bandLoudness(): Promise<Record<string, number>> {
  const { startNote } = await import('/src/audio/voices.ts'), { instrumentPaths, loadSamples } = await import('/src/audio/samples.ts'), { TRACK_INSTRUMENT_IDS, isBassInstrument } = await import('/src/audio/presets.ts');
  const out: Record<string, number> = {};
  for (const id of TRACK_INSTRUMENT_IDS) {
    const ctx = new OfflineAudioContext(2, RATE * 1.5, RATE);
    await loadSamples(instrumentPaths(id), ctx);
    startNote(ctx, ctx.destination, { instrument: id, pitch: isBassInstrument(id) ? 36 : 60, time: 0, dur: 1.2, vel: 0.8 });
    const b = await ctx.startRendering();
    out[id] = rounded(loudness([b.getChannelData(0), b.getChannelData(1)]), 1);
  }
  return out;
}
/** The same sound twice, the second time with its filter turned by what nobody would hear. */
export async function twins(): Promise<[number[], number[]]> {
  const one = async (cutoff: number) => print(await play({ type: 'synth', preset: 'lead-saw', name: '', params: { cutoff } }, [{ pitch: 48, time: 0, dur: 1.2, vel: 0.8 }], 1.8));
  return [await one(5200), await one(5000)];
}
export const presetIds = () => PRESETS.map((p) => p.id);
