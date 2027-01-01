// Drums made by arithmetic: each is a handful of layers (tones that drop, noise, clusters of metal)
// described as data in kits.ts. The same name always gives the same samples.
import { Biquad, type FilterKind } from '../fx/dsp';
import { DRUMS } from './kits';

/** Something that swings: a skin, a shell, a bar. Its pitch falls from `from` to `hz`. */
export interface Tone { hz: number; from?: number; /** Seconds the fall takes. */ sweep?: number; decay: number; amp: number; attack?: number; wave?: 'sine' | 'triangle' | 'square' }
/** Noise through a filter: wires, breath, dust, hands. `bursts` are extra starts, for claps. */
export interface Noise { type: FilterKind; hz: number; /** Where the filter has moved to by the end of the sound. */ to?: number; q?: number; /** Also cut above or below this. */ and?: [FilterKind, number]; decay: number; amp: number; attack?: number; bursts?: readonly number[]; delay?: number }
/** Six square waves that do not fit each other: hi-hats, cymbals and bells. */
export interface Metal { hz: number; set?: 0 | 1 | 2; hp: number; lp?: number; decay: number; amp: number; attack?: number; /** A second, slower decay under the first, as cymbals have. */ tail?: [amp: number, decay: number] }
/** Tiny knocks at random moments, each ringing through the filter: dust on a record, drops of rain. `rate` is how many a second. */
export interface Grains { rate: number; hz: number; q: number; amp: number; seconds: number }
export interface DrumSpec {
  tones?: readonly Tone[]; noise?: readonly Noise[]; metal?: readonly Metal[]; grains?: readonly Grains[];
  /** 0 is clean. */
  drive?: number;
  lp?: number; hp?: number;
  /** Steps per side and samples held, for the sound of early samplers. */
  crush?: { bits: number; hold: number };
  /** Cut off hard after this long, as a noise gate would. */
  gate?: number;
  /** Seconds it takes to come and to go, for textures that have no beginning of their own. */
  fade?: readonly [number, number];
  /** Loudest 30 ms, in dB below full scale. Peaks stay under 0. */
  level: number;
}

/** Repeatable noise. */
export function noiseFrom(seed: string | number): () => number {
  let a = 2166136261;
  for (const c of String(seed)) a = Math.imul(a ^ c.charCodeAt(0), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2147483648 - 1;
  };
}

const CLUSTERS = [
  [1, 1.4471, 1.617, 1.9265, 2.5028, 2.6637],
  [1, 1.3420, 1.2312, 1.6532, 1.9523, 2.1523],
  [1, 1.5013, 2.0871, 2.7311, 3.3117, 4.1219],
];

/** Decays are the time it takes to fall by 60 dB. */
const fall = (seconds: number, rate: number) => Math.exp(-6.9078 / (Math.max(0.001, seconds) * rate));

export function renderDrum(spec: DrumSpec, rate: number, seed: string): Float32Array<ArrayBuffer> {
  const longest = Math.max(0.03,
    ...(spec.tones ?? []).map((t) => t.decay + (t.attack ?? 0)),
    ...(spec.noise ?? []).map((x) => x.decay + (x.attack ?? 0) + (x.delay ?? 0) + Math.max(0, ...(x.bursts ?? []))),
    ...(spec.metal ?? []).map((m) => Math.max(m.decay, m.tail?.[1] ?? 0)),
    ...(spec.grains ?? []).map((g) => g.seconds));
  const n = Math.ceil(Math.min(6, spec.gate ? spec.gate + 0.01 : longest * 1.02) * rate), out = new Float32Array(n);
  const random = noiseFrom(seed);

  for (const t of spec.tones ?? []) {
    const k = fall(t.decay, rate), up = Math.max(1, (t.attack ?? 0.0004) * rate), s = Math.exp(-1 / (Math.max(0.0005, (t.sweep ?? 0.03)) * rate));
    let phase = 0, env = 1, extra = (t.from ?? t.hz) - t.hz;
    for (let i = 0; i < n && env > 1e-5; i++) {
      phase += (t.hz + extra) / rate;
      extra *= s; env *= k;
      const x = phase - Math.floor(phase);
      const y = t.wave === 'square' ? (x < 0.5 ? 0.7 : -0.7) : t.wave === 'triangle' ? 1 - 4 * Math.abs(((x + 0.25) % 1) - 0.5) : Math.sin(2 * Math.PI * x);
      out[i] += y * env * t.amp * Math.min(1, i / up);
    }
  }
  for (const x of spec.noise ?? []) {
    const f = new Biquad(rate), g = x.and && new Biquad(rate), k = fall(x.decay, rate), up = Math.max(1, (x.attack ?? 0.0003) * rate), from = Math.round((x.delay ?? 0) * rate);
    f.set(x.type, x.hz, x.q); if (g) g.set(x.and![0], x.and![1]);
    const starts = (x.bursts ?? []).map((b) => from + Math.round(b * rate));
    let env = 1, since = 0;
    for (let i = from; i < n && (env > 1e-5 || starts.some((b) => b >= i)); i++) {
      // Each burst but the last is cut short, as the hands of a clap are.
      if (starts.includes(i)) { env = 1; since = 0; }
      const last = !starts.some((b) => b > i);
      env *= last ? k : fall(Math.min(x.decay, 0.045), rate);
      // A filter that moves is turned 750 times a second at 48 kHz, which is smooth enough for noise.
      if (x.to && i % 64 === 0) f.set(x.type, x.hz * (x.to / x.hz) ** (i / n), x.q);
      let y = f.left(random()); if (g) y = g.left(y);
      out[i] += y * env * x.amp * Math.min(1, ++since / up);
    }
  }
  for (const m of spec.metal ?? []) {
    const f = new Biquad(rate), f2 = new Biquad(rate), g = m.lp ? new Biquad(rate) : null, k = fall(m.decay, rate), k2 = m.tail ? fall(m.tail[1], rate) : 0, up = Math.max(1, (m.attack ?? 0.0003) * rate);
    f.set('highpass', m.hp, 0.9); f2.set('highpass', m.hp, 0.7); g?.set('lowpass', m.lp!);
    const ratios = CLUSTERS[m.set ?? 0], phases = ratios.map((_, i) => (i * 0.37) % 1);
    let env = 1, env2 = m.tail?.[0] ?? 0;
    for (let i = 0; i < n && env + env2 > 1e-5; i++) {
      let y = 0;
      for (let j = 0; j < ratios.length; j++) { phases[j] += (m.hz * ratios[j]) / rate; phases[j] -= Math.floor(phases[j]); y += phases[j] < 0.5 ? 0.166 : -0.166; }
      y = f2.left(f.left(y)); if (g) y = g.left(y);
      env *= k; env2 *= k2;
      out[i] += y * (env + env2) * m.amp * Math.min(1, i / up);
    }
  }
  for (const g of spec.grains ?? []) {
    const f = new Biquad(rate), chance = g.rate / rate;
    f.set('bandpass', g.hz, g.q);
    // Most are quiet and a few are loud, as specks of dust are.
    for (let i = 0; i < n && i < g.seconds * rate; i++) out[i] += f.left((random() + 1) / 2 < chance ? random() ** 3 * 40 : 0) * g.amp;
  }

  if (spec.drive) { const d = 1 + spec.drive * 6, k = 1 / Math.tanh(d); for (let i = 0; i < n; i++) out[i] = Math.tanh(out[i] * d) * k; }
  if (spec.crush) { const steps = 2 ** (spec.crush.bits - 1); let kept = 0; for (let i = 0; i < n; i++) { if (i % spec.crush.hold === 0) kept = Math.round(out[i] * steps) / steps; out[i] = kept; } }
  // Nothing below hearing, and no offset left by the drive.
  const hp = new Biquad(rate), lp = spec.lp ? new Biquad(rate) : null;
  hp.set('highpass', spec.hp ?? 22); lp?.set('lowpass', spec.lp!);
  for (let i = 0; i < n; i++) { let y = hp.left(out[i]); if (lp) y = lp.left(y); out[i] = y; }
  if (spec.fade) { const [a, b] = spec.fade.map((v) => v * rate); for (let i = 0; i < n; i++) out[i] *= Math.min(1, i / a) ** 2 * Math.min(1, (n - i) / b); }
  const tail = Math.min(n, Math.round((spec.gate ? 0.01 : 0.03) * rate));
  for (let i = 0; i < tail; i++) out[n - 1 - i] *= i / tail;
  levelTo(out, rate, spec.level);
  return out;
}

/** Bring the loudest 30 ms to `db`, or as near as peaks under full scale allow. */
export function levelTo(x: Float32Array, rate: number, db: number, seconds = 0.03, peakMax = 0.98) {
  const w = Math.max(1, Math.round(seconds * rate));
  let sum = 0, best = 0, peak = 0;
  for (let i = 0; i < x.length; i++) {
    sum += x[i] * x[i]; if (i >= w) sum -= x[i - w] * x[i - w];
    if (sum > best) best = sum;
    peak = Math.max(peak, Math.abs(x[i]));
  }
  if (!best || !peak) return;
  const g = Math.min(10 ** (db / 20) / Math.sqrt(best / w), peakMax / peak);
  for (let i = 0; i < x.length; i++) x[i] *= g;
}

export const isDrumSound = (name: string) => Object.hasOwn(DRUMS, name);

const buffers = new Map<string, AudioBuffer>();
/** All drums of all kits at one rate take about 60 MB, so what was not used for longest is dropped. */
const KEEP = 160;
export function drumBuffer(name: string, rate: number): AudioBuffer | null {
  const key = `${rate}|${name}`;
  let b = buffers.get(key);
  if (!b) {
    if (!isDrumSound(name)) return null;
    const x = renderDrum(DRUMS[name].spec, rate, name);
    b = new AudioBuffer({ numberOfChannels: 1, length: x.length, sampleRate: rate });
    b.copyToChannel(x, 0);
  }
  buffers.delete(key); buffers.set(key, b);
  if (buffers.size > KEEP) buffers.delete(buffers.keys().next().value!);
  return b;
}
