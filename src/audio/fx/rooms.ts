// Impulse responses for the convolution reverb: rooms worked out from how they behave, and the
// user's own files made ready. Nothing here is a recording, and nothing touches the page.
import { Biquad, Noise } from './dsp';

interface Room {
  name: string;
  /** Seconds to fall by 60 dB for lows (below 400 Hz), mids and highs (above 3 kHz). */
  decay: readonly [number, number, number];
  /** First reflections: how many, over how many seconds, and how loud next to what follows. */
  early: readonly [count: number, seconds: number, level: number];
  /** Seconds until the sound arrives from everywhere at once. */
  build: number;
}
/** Songs save the position in this list, so new rooms go at the end. */
export const ROOMS: readonly Room[] = [
  { name: 'Studio', decay: [0.4, 0.35, 0.25], early: [14, 0.022, 2.4], build: 0.004 },
  { name: 'Living room', decay: [0.7, 0.55, 0.35], early: [16, 0.035, 2], build: 0.008 },
  { name: 'Chamber', decay: [1.5, 1.3, 0.9], early: [12, 0.03, 1.2], build: 0.006 },
  { name: 'Concert hall', decay: [2.8, 2.3, 1.3], early: [20, 0.09, 1.3], build: 0.035 },
  { name: 'Cathedral', decay: [5, 4.4, 1.9], early: [16, 0.16, 0.8], build: 0.08 },
  { name: 'Plate', decay: [1.7, 1.9, 1.5], early: [0, 0, 0], build: 0.001 },
];

/** Left to left, left to right, right to left, right to right: a sound on one side is answered from both. */
const PATHS = 4;
const made = new Map<string, Float32Array<ArrayBuffer>[]>();

/** The same room is the same every time, so an export can be repeated exactly. */
export function roomResponse(index: number, sampleRate: number): Float32Array<ArrayBuffer>[] {
  const key = `${index}|${sampleRate}`, known = made.get(key);
  if (known) return known;
  const room = ROOMS[index] ?? ROOMS[0], n = Math.ceil(Math.max(...room.decay) * sampleRate), nyquist = sampleRate * 0.45;
  const out = Array.from({ length: PATHS }, (_, path) => {
    const x = new Float32Array(n), straight = path === 0 || path === 3;
    const band = (seed: number, seconds: number, filters: Biquad[], level: number) => {
      const noise = new Noise(seed), fall = 0.001 ** (1 / (seconds * sampleRate));
      for (let i = 0, g = level; i < n; i++, g *= fall) { let v = noise.next() * 2 - 1; for (const f of filters) v = f.left(v); x[i] += v * g * Math.min(1, i / (room.build * sampleRate)); }
    };
    const filter = (kind: 'lowpass' | 'highpass', hz: number, q = Math.SQRT1_2) => { const f = new Biquad(sampleRate); f.set(kind, Math.min(hz, nyquist), q); return f; };
    const seed = 1009 * (index + 1) + 97 * path;
    // Noise has as much in every hertz, so the few hertz of the lows need lifting to sound even.
    band(seed, room.decay[0], [filter('lowpass', 400), filter('highpass', 40)], 1.6);
    // The mids last longer than the highs, so what is left of them up there must be very little.
    band(seed + 1, room.decay[1], [filter('highpass', 400), filter('lowpass', 3000, 0.5412), filter('lowpass', 3000, 1.3066)], 1);
    band(seed + 2, room.decay[2], [filter('highpass', 3000), filter('lowpass', 14000)], 0.55);
    const walls = new Noise(seed + 3), [count, spread, level] = room.early;
    for (let k = 0; k < count; k++) {
      // Reflections come closer together as time goes on, and each has travelled further.
      const t = spread * ((k + 0.3 + 0.7 * walls.next()) / count) ** 0.7, at = Math.round(t * sampleRate), g = (level * (walls.next() < 0.5 ? -1 : 1) * (straight ? 1 : 0.6) * (0.6 + 0.4 * walls.next())) / (1 + (3 * t) / spread);
      if (at + 2 < n) { x[at] += g * 0.25; x[at + 1] += g * 0.5; x[at + 2] += g * 0.25; }
    }
    return x;
  });
  made.set(key, out);
  return out;
}

/**
 * Cut to `seconds` with a soft end, and set to a level at which steady noise comes back a little quieter
 * than it went in, as it does from the other reverb, whatever the file's own level. Files may have one channel, two, or four as in `PATHS`.
 */
export function fitResponse(channels: readonly Float32Array[], sampleRate: number, seconds: number): Float32Array<ArrayBuffer>[] {
  const use = channels.length === 3 || channels.length > 4 ? channels.slice(0, 2) : channels;
  const n = Math.max(1, Math.min(use[0].length, Math.round(seconds * sampleRate))), fade = Math.min(n, Math.round(n * 0.25)), cut = n < use[0].length;
  let energy = 0;
  const out = use.map((ch) => {
    const x = new Float32Array(n);
    for (let i = 0; i < n; i++) { const left = n - i, v = Number.isFinite(ch[i]) ? ch[i] : 0; x[i] = cut && left <= fade ? v * Math.sin((Math.PI / 2) * (left / fade)) ** 2 : v; energy += x[i] * x[i]; }
    return x;
  });
  const per = energy / Math.min(2, use.length), g = per > 1e-12 ? 0.6 / Math.sqrt(per) : 0;
  for (const x of out) for (let i = 0; i < n; i++) x[i] *= g;
  return out;
}
