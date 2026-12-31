// Where sounds begin. The spectrum is compared from one moment to the next: a new sound makes many bands louder at once.
import { hann, makeFft } from './fft';

export interface Flux {
  /** How much louder the spectrum became at each step, 0 and up, scaled so the strongest attacks are about 1. */
  values: Float32Array;
  /** Steps in a second. */
  rate: number;
  /** Samples in a step. */
  hop: number;
}

export interface Onset {
  /** The first sample of the attack. */
  at: number;
  /** How strong the attack is against the strongest ones in the sound, 0..1. */
  strength: number;
}

const BANDS = 32;

/** Rise in level over 32 bands, on a scale close to how loudness is heard, so a quiet hat beside a loud kick still counts. */
export function spectralFlux(x: Float32Array, rate: number): Flux {
  const size = 2 ** Math.round(Math.log2(rate * 0.0225)), hop = Math.max(1, Math.round(rate * 0.005));
  const count = Math.max(1, Math.ceil(x.length / hop) + 1), values = new Float32Array(count);
  let peak = 0;
  for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); if (v > peak) peak = v; }
  // Nothing but noise far below hearing has no attacks.
  if (peak < 1e-4) return { values, rate: rate / hop, hop };

  const fft = makeFft(size), window = hann(size), frame = new Float32Array(size), half = size / 2;
  // Bands are evenly spaced in pitch from 40 Hz up, but never narrower than one bin.
  const top = Math.min(16000, rate / 2), edges: number[] = [1];
  for (let b = 1; b <= BANDS; b++) edges.push(Math.min(half + 1, Math.max(edges[b - 1] + 1, Math.round((40 * (top / 40) ** (b / BANDS) * size) / rate))));
  const scale = 400 / (peak * size), history = [new Float32Array(BANDS), new Float32Array(BANDS), new Float32Array(BANDS)];
  for (let n = 0; n < count; n++) {
    const from = n * hop - half;
    for (let i = 0; i < size; i++) { const at = from + i; frame[i] = at >= 0 && at < x.length ? x[at] * window[i] : 0; }
    const mags = fft.magnitudes(frame), now = history[n % 3], before = history[(n + 1) % 3];
    let rise = 0;
    for (let b = 0; b < BANDS; b++) {
      let sum = 0;
      for (let i = edges[b]; i < edges[b + 1]; i++) sum += mags[i] * mags[i];
      now[b] = Math.log1p(Math.sqrt(sum) * scale);
      // Compared with two steps ago. The first steps are compared with silence, because `history` starts empty.
      rise += Math.max(0, now[b] - before[b]);
    }
    values[n] = n === 1 ? Math.max(0, rise - values[0]) : rise;
  }
  const sorted = values.slice().sort(), strong = sorted[Math.min(count - 1, Math.floor(count * 0.995))] || sorted[count - 1];
  const whole = Math.max(strong, sorted[count - 1] * 0.4, 6);
  for (let i = 0; i < count; i++) values[i] /= whole;
  return { values, rate: rate / hop, hop };
}

/** The middle value of a stretch around every step: what counts as ordinary there. */
function medians(values: Float32Array, reach: number): Float32Array {
  const out = new Float32Array(values.length), sorted: number[] = [];
  const place = (v: number) => { let lo = 0, hi = sorted.length; while (lo < hi) { const m = (lo + hi) >> 1; if (sorted[m] < v) lo = m + 1; else hi = m; } return lo; };
  for (let i = -reach; i < values.length; i++) {
    if (i + reach < values.length) sorted.splice(place(values[i + reach]), 0, values[i + reach]);
    if (i - reach - 1 >= 0) sorted.splice(place(values[i - reach - 1]), 1);
    if (i >= 0) out[i] = sorted[sorted.length >> 1];
  }
  return out;
}

/** The first sample of an attack that the spectrum placed near `near`. */
export function refineOnset(x: Float32Array, rate: number, near: number): number {
  const block = Math.max(8, Math.round(rate * 0.0007)), reach = Math.round(rate * 0.018);
  const from = Math.max(0, near - reach), blocks = Math.floor((Math.min(x.length, near + reach) - from) / block);
  if (blocks < 4) return Math.max(0, Math.min(x.length, near));
  // The difference between samples brings a hat or a click out from under a low note that is still ringing.
  const loud = new Float32Array(blocks), edge = (i: number) => Math.abs(x[i] - 0.9 * (i > 0 ? x[i - 1] : 0));
  for (let b = 0; b < blocks; b++) { let m = 0; for (let i = from + b * block; i < from + (b + 1) * block; i++) m = Math.max(m, edge(i)); loud[b] = m; }
  let best = 0, at = 0;
  for (let b = 0; b < blocks; b++) {
    let before = 0, after = 0;
    for (let k = Math.max(0, b - 6); k < b; k++) before = Math.max(before, loud[k]);
    for (let k = b; k < Math.min(blocks, b + 5); k++) after = Math.max(after, loud[k]);
    // The rise from the level just before, weighed by how large it is against that level.
    const rise = (after - before) * Math.min(4, after / (before + 1e-5));
    if (rise > best * 1.02) { best = rise; at = b; }
  }
  if (!best) return near;
  let before = 0, after = 0;
  for (let k = Math.max(0, at - 6); k < at; k++) before = Math.max(before, loud[k]);
  for (let k = at; k < Math.min(blocks, at + 5); k++) after = Math.max(after, loud[k]);
  const line = before + (after - before) * 0.12, start = from + at * block;
  for (let i = start; i < Math.min(x.length, start + block * 5); i++) if (edge(i) > line) return i;
  return start;
}

/** Attacks in order. `sensitivity` runs from 0, only the strongest, to 1, every small change. */
export function detectOnsets(x: Float32Array, rate: number, sensitivity = 0.5, flux = spectralFlux(x, rate)): Onset[] {
  const { values, hop } = flux, usual = medians(values, Math.round(flux.rate * 0.12));
  const s = Math.max(0, Math.min(1, sensitivity));
  const step = 0.45 * (1 - s) ** 2 + 0.035, times = 1.25 + (1 - s) * 1.1;
  // Nearer together than this is heard as one attack.
  const gap = Math.round(rate * 0.035), reach = Math.round(flux.rate * 0.03);
  const out: Onset[] = [];
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v <= usual[i] * times + step) continue;
    let top = true;
    for (let k = Math.max(0, i - reach); k <= Math.min(values.length - 1, i + reach) && top; k++) if (values[k] > v || (values[k] === v && k < i)) top = false;
    if (!top) continue;
    const at = refineOnset(x, rate, i * hop), last = out.at(-1), strength = Math.min(1, v);
    if (last && at - last.at < gap) { if (strength > last.strength) last.strength = strength; continue; }
    if (at < x.length) out.push({ at, strength });
  }
  return out;
}
