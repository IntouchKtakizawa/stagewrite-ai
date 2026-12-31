// The waves an oscillator can have, as the strength of each harmonic. The browser makes them without
// aliasing. Songs keep a wave by its place in this list: add new ones at the end only.
export interface Wave { name: string; /** Strength of harmonic `h`, counted from 1. Negative turns it over. */ at: (h: number) => number }

const odd = (h: number) => h % 2 === 1;
const table = (a: readonly number[]) => (h: number) => a[h - 1] ?? 0;
const only = (a: Record<number, number>) => (h: number) => a[h] ?? 0;
/** A hump in the spectrum around harmonic `c`. */
const hump = (h: number, c: number, w: number) => Math.exp(-(((h - c) / w) ** 2));
const pulse = (duty: number) => (h: number) => (Math.sin(Math.PI * h * duty) * 2) / (Math.PI * h);

export const WAVES: readonly Wave[] = [
  { name: 'Sine', at: (h) => (h === 1 ? 1 : 0) },
  { name: 'Triangle', at: (h) => (odd(h) ? (h % 4 === 1 ? 1 : -1) / (h * h) : 0) },
  { name: 'Saw', at: (h) => 1 / h },
  { name: 'Square', at: (h) => (odd(h) ? 1 / h : 0) },
  { name: 'Pulse 25%', at: pulse(0.25) },
  { name: 'Pulse 10%', at: pulse(0.1) },
  { name: 'Soft saw', at: (h) => h ** -1.7 },
  { name: 'Hollow', at: (h) => (odd(h) ? h ** -1.8 : 0.04 / h) },
  { name: 'Full drawbars', at: only({ 1: 0.7, 2: 1, 3: 0.75, 4: 0.8, 6: 0.55, 8: 0.6, 10: 0.35, 12: 0.4, 16: 0.45 }) },
  { name: 'Mellow drawbars', at: only({ 1: 0.8, 2: 1, 3: 0.55, 4: 0.12 }) },
  { name: 'Principal pipe', at: table([1, 0.62, 0.38, 0.27, 0.12, 0.09, 0.05, 0.04]) },
  { name: 'Mixture pipes', at: only({ 1: 0.6, 2: 0.75, 3: 0.4, 4: 0.7, 6: 0.55, 8: 0.6, 12: 0.45, 16: 0.4, 24: 0.25 }) },
  { name: 'Reed', at: (h) => (0.35 / h + hump(h, 6, 4) * 0.8) * (odd(h) ? 1 : 0.6) },
  { name: 'Brass', at: (h) => (0.5 / h ** 0.6 + hump(h, 5, 4) * 0.7) * (h < 28 ? 1 : 28 / h / h) },
  { name: 'Clarinet', at: (h) => (odd(h) ? 1 / h ** 1.15 : 0.1 * hump(h, 8, 5)) },
  { name: 'Voice ah', at: (h) => 0.5 / h + hump(h, 3.2, 1.2) + hump(h, 5.4, 1.2) * 0.55 + hump(h, 12, 2) * 0.16 },
  { name: 'Voice oo', at: (h) => 1 / h ** 1.6 + hump(h, 1.8, 0.8) * 0.8 + hump(h, 10, 2) * 0.03 },
  { name: 'Voice ee', at: (h) => 0.7 / h ** 1.2 + hump(h, 10.5, 1.8) * 0.55 + hump(h, 14, 2) * 0.35 },
  { name: 'Bowed', at: (h) => (1 / h) * (0.35 + hump(h, 2.2, 1.1) + hump(h, 6, 1.6) * 0.9 + hump(h, 11, 3) * 0.7) },
  { name: 'Glass', at: only({ 1: 1, 4: 0.28, 7: 0.2, 11: 0.16, 16: 0.1 }) },
  { name: 'Digital bells', at: only({ 1: 0.8, 3: 0.35, 8: 0.45, 11: 0.35, 14: 0.25, 19: 0.18 }) },
  { name: 'Digital grit', at: (h) => (h % 3 === 1 ? 0.8 / h ** 0.5 : h % 5 === 0 ? 0.5 / h ** 0.5 : 0) * (h < 40 ? 1 : 0) },
  { name: 'Fifths', at: only({ 2: 1, 3: 0.9, 4: 0.5, 6: 0.45, 8: 0.25, 9: 0.22, 12: 0.12 }) },
  { name: 'Octaves', at: only({ 1: 1, 2: 0.8, 4: 0.65, 8: 0.5, 16: 0.35, 32: 0.2 }) },
  { name: 'Comb', at: (h) => (1 / h ** 0.8) * Math.abs(Math.cos(h * 0.45)) },
  // Winds, by the places where the instrument itself resonates: a weak first harmonic and a hump above it.
  { name: 'Oboe', at: table([0.22, 0.5, 0.9, 1, 0.62, 0.2, 0.16, 0.3, 0.34, 0.24, 0.12, 0.07, 0.05, 0.03]) },
  { name: 'Bassoon', at: table([0.3, 0.8, 1, 0.75, 0.3, 0.12, 0.1, 0.12, 0.08, 0.04, 0.02]) },
  { name: 'Saxophone', at: (h) => (h === 1 ? 0.7 : h === 2 ? 1 : 0) + (h > 2 ? 1.1 / h ** 0.9 + hump(h, 9, 2) * 0.35 : 0) * (h < 26 ? 1 : 0) },
];

const HARMONICS = 512;
const cache = new WeakMap<BaseAudioContext, Map<string, PeriodicWave>>();
/** `turn` starts the wave part of the way round, 0..1, so that voices in unison do not all begin together with a crack. */
export function waveOf(ctx: BaseAudioContext, index: number, turn = 0): PeriodicWave {
  let all = cache.get(ctx);
  if (!all) cache.set(ctx, (all = new Map()));
  const key = `${index}|${turn}`;
  let w = all.get(key);
  if (!w) {
    const { at } = WAVES[Math.min(WAVES.length - 1, Math.max(0, Math.round(index)))];
    const real = new Float32Array(HARMONICS + 1), imag = new Float32Array(HARMONICS + 1);
    for (let h = 1; h <= HARMONICS; h++) { const a = at(h), x = 2 * Math.PI * h * turn; real[h] = a * Math.sin(x); imag[h] = a * Math.cos(x); }
    w = ctx.createPeriodicWave(real, imag);
    all.set(key, w);
  }
  return w;
}
