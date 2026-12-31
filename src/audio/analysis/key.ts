// The musical key of a recording: which of the twelve notes are heard, how strongly, and which key that fits best.
import { hann, makeFft } from './fft';

export interface KeyEstimate {
  /** Pitch class, 0 for C to 11 for B. */
  tonic: number;
  mode: 'major' | 'minor';
  /** How far to trust it, 0..1. */
  confidence: number;
  alternatives: { tonic: number; mode: 'major' | 'minor' }[];
}

// How strongly each step of the scale belongs to a key, from C. Published by Krumhansl and Kessler in 1982 from listening tests.
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

/** Keep every nth sample after smoothing, so the low notes can be told apart with a transform of moderate size. */
function thin(x: Float32Array, step: number): Float32Array {
  if (step < 2) return x;
  const taps = step * 8 + 1, middle = (taps - 1) / 2, cut = 0.42 / step, k = new Float32Array(taps);
  let sum = 0;
  for (let i = 0; i < taps; i++) { const t = i - middle, s = t === 0 ? 2 * cut : Math.sin(2 * Math.PI * cut * t) / (Math.PI * t); k[i] = s * (0.54 + 0.46 * Math.cos((Math.PI * t) / middle)); sum += k[i]; }
  const out = new Float32Array(Math.floor(x.length / step));
  for (let n = 0; n < out.length; n++) {
    let v = 0;
    const from = n * step - middle;
    for (let i = 0; i < taps; i++) { const at = from + i; if (at >= 0 && at < x.length) v += x[at] * k[i]; }
    out[n] = v / sum;
  }
  return out;
}

export interface Chroma {
  /** Strength of the twelve notes, adding up to 1, or all 0. */
  notes: Float32Array;
  /** The same for the lowest note at each moment. */
  bass: Float32Array;
  /** The same for the lowest note at the end of the sound, where a song usually comes home. */
  last: Float32Array;
  /** How much of the sound is in clear notes and not in noise, 0..1. */
  tonal: number;
  /** How far the recording is from A at 440 Hz, in cents. */
  cents: number;
}

export function chroma(input: Float32Array, rate: number): Chroma {
  const step = Math.max(1, Math.floor(rate / 8000)), x = thin(input, step), r = rate / step;
  const size = Math.min(8192, 2 ** Math.max(10, Math.floor(Math.log2(Math.max(2, x.length))))), hop = size / 2;
  const fft = makeFft(size), window = hann(size), frame = new Float32Array(size);
  const lo = Math.max(2, Math.floor((50 * size) / r)), hi = Math.min(size / 2 - 1, Math.ceil((2100 * size) / r));
  // Long songs are looked at in up to 400 places spread over their whole length.
  const all = Math.max(1, Math.ceil((x.length - hop) / hop)), skip = Math.max(1, all / 400);
  const found: { frame: number; pitch: number; weight: number }[] = [];
  let peaky = 0, whole = 0, count = 0;
  for (let f = 0; f < all; f += skip, count++) {
    const from = Math.floor(f) * hop;
    let energy = 0;
    for (let i = 0; i < size; i++) { const v = x[from + i] ?? 0; frame[i] = v * window[i]; energy += v * v; }
    if (energy / size < 1e-8) continue;
    const m = fft.magnitudes(frame);
    let top = 0;
    for (let i = lo; i <= hi; i++) if (m[i] > top) top = m[i];
    const peaks: { hz: number; size: number }[] = [];
    let inPeaks = 0, total = 0;
    for (let i = lo; i <= hi; i++) {
      total += m[i] * m[i];
      if (m[i] < top * 0.03 || m[i] <= m[i - 1] || m[i] < m[i + 1]) continue;
      let around = 0;
      for (let k = 6; k <= 12; k++) around += (m[i - k] ?? 0) + (m[i + k] ?? 0);
      if (m[i] < (around / 14) * 4) continue;
      const a = Math.log(m[i - 1] + 1e-12), b = Math.log(m[i] + 1e-12), c = Math.log(m[i + 1] + 1e-12), shift = (0.5 * (a - c)) / (a - 2 * b + c || 1);
      peaks.push({ hz: ((i + Math.max(-0.5, Math.min(0.5, shift))) * r) / size, size: m[i] });
      for (let k = -2; k <= 2; k++) inPeaks += (m[i + k] ?? 0) ** 2;
    }
    peaky += Math.min(total, inPeaks); whole += total;
    for (const p of peaks) {
      // An overtone of a lower note that is also here says less than a note of its own.
      let weight = Math.sqrt(p.size / top);
      for (const q of peaks) { if (q.hz >= p.hz * 0.75) break; const n = p.hz / q.hz, near = Math.round(n); if (near >= 2 && near <= 6 && Math.abs(n / near - 1) < 0.006 && q.size > p.size * 0.5) { weight *= 0.35; break; } }
      if (p.hz > 1000) weight *= 0.6;
      found.push({ frame: count, pitch: 69 + 12 * Math.log2(p.hz / 440), weight });
    }
  }
  // Recordings are not always at 440: the average distance from the nearest note, taken round a circle.
  let sx = 0, sy = 0;
  for (const p of found) { sx += p.weight * Math.cos(2 * Math.PI * p.pitch); sy += p.weight * Math.sin(2 * Math.PI * p.pitch); }
  const off = found.length ? Math.atan2(sy, sx) / (2 * Math.PI) : 0;
  const notes = new Float32Array(12), bass = new Float32Array(12), last = new Float32Array(12);
  const end = found.at(-1)?.frame ?? 0, tail = Math.max(1, Math.min(4, Math.round(count * 0.06)));
  for (let i = 0; i < found.length;) {
    const own = new Float32Array(12), f = found[i].frame;
    let sum = 0, low: { note: number; pitch: number } | null = null;
    for (; i < found.length && found[i].frame === f; i++) {
      const p = found[i], semitone = Math.round(p.pitch - off), note = ((semitone % 12) + 12) % 12;
      const w = p.weight * Math.max(0, 1 - Math.abs(p.pitch - off - semitone) * 1.6);
      own[note] += w; sum += w;
      if (!low && w > 0.3) low = { note, pitch: p.pitch };
    }
    if (sum) for (let n = 0; n < 12; n++) notes[n] += own[n] / sum;
    if (low) { bass[low.note]++; if (f > end - tail) last[low.note]++; }
  }
  const tidy = (v: Float32Array) => { let s = 0; for (const n of v) s += n; if (s) for (let i = 0; i < 12; i++) v[i] /= s; return v; };
  return { notes: tidy(notes), bass: tidy(bass), last: tidy(last), tonal: whole ? peaky / whole : 0, cents: Math.round(off * 100) };
}

const correlate = (a: ArrayLike<number>, b: readonly number[], turn: number) => {
  let ma = 0, mb = 0;
  for (let i = 0; i < 12; i++) { ma += a[i] / 12; mb += b[i] / 12; }
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < 12; i++) { const x = a[(i + turn) % 12] - ma, y = b[i] - mb; ab += x * y; aa += x * x; bb += y * y; }
  return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
};

/** Null when the sound has no clear notes: drums, noise, silence. */
export function estimateKey(x: Float32Array, rate: number): KeyEstimate | null {
  const c = chroma(x, rate);
  if (c.tonal < 0.3 || !c.notes.some((n) => n > 0)) return null;
  const keys = ([['major', MAJOR], ['minor', MINOR]] as const).flatMap(([mode, profile]) => Array.from({ length: 12 }, (_, tonic) => ({
    // A major key and its relative minor share their notes. What tells them apart is the bass, most of all at the end.
    tonic, mode, fit: correlate(c.notes, profile, tonic) + 0.16 * c.bass[tonic] + 0.1 * c.bass[(tonic + 7) % 12] + 0.12 * c.last[tonic],
  }))).sort((a, b) => b.fit - a.fit);
  const [best, next] = keys;
  if (best.fit < 0.35) return null;
  const confidence = Math.max(0, Math.min(0.95, (0.35 * Math.min(1, best.fit) + 0.65 * Math.min(1, (best.fit - next.fit) / 0.3)) * Math.min(1, c.tonal / 0.6)));
  return { tonic: best.tonic, mode: best.mode, confidence, alternatives: keys.slice(1, 4).map(({ tonic, mode }) => ({ tonic, mode })) };
}
