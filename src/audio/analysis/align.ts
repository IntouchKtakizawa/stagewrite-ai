// Finds how one performance lies against another of the same part, such as a double against its lead. The two
// are laid along each other by what they sound like, and then hits of the one are paired with hits of the other.
import { hann, makeFft } from './fft';
import { detectOnsets } from './onsets';

export interface Pair { /** Seconds in the one that follows, and in the guide. */ at: number; goes: number }
export interface Alignment { pairs: Pair[]; /** How many hits the one that follows has. */ of: number; /** How alike the two are where they were laid together, 0..1. */ alike: number }

const STEP = 0.01, BANDS = 20, LOW = 90, HIGH = 9000;
/** The furthest one may be from the other, in seconds. */
export const REACH = 0.3;
/** Hits further apart than this once the two lie together are not the same. */
const PAIR = 0.06;

interface Frames { count: number; /** The shape of the spectrum at each moment, of length 1, without its level. */ shape: Float32Array[]; loud: Float32Array }
function framesOf(x: Float32Array, rate: number): Frames {
  const size = 2 ** Math.round(Math.log2(rate * 0.03)), fft = makeFft(size), window = hann(size), frame = new Float32Array(size), count = Math.floor(x.length / rate / STEP) + 1;
  const edges = Array.from({ length: BANDS + 1 }, (_, b) => (LOW * (HIGH / LOW) ** (b / BANDS) * size) / rate), shape: Float32Array[] = [], loud = new Float32Array(count);
  for (let n = 0; n < count; n++) {
    const from = Math.round(n * STEP * rate) - size / 2;
    let sum = 0;
    for (let i = 0; i < size; i++) { const v = x[from + i] ?? 0; frame[i] = v * window[i]; sum += v * v; }
    loud[n] = Math.sqrt(sum / size);
    const mags = fft.magnitudes(frame), bands = new Float32Array(BANDS);
    for (let b = 0; b < BANDS; b++) { const lo = Math.max(1, Math.floor(edges[b])), hi = Math.max(lo + 1, Math.floor(edges[b + 1])); let e = 0; for (let i = lo; i < hi && i < mags.length; i++) e += mags[i] * mags[i]; bands[b] = Math.log(Math.sqrt(e / (hi - lo)) + 1e-4 * size); }
    const mean = bands.reduce((a, v) => a + v, 0) / BANDS;
    let norm = 0;
    for (let b = 0; b < BANDS; b++) { bands[b] -= mean; norm += bands[b] * bands[b]; }
    if (norm > 0) for (let b = 0; b < BANDS; b++) bands[b] /= Math.sqrt(norm);
    shape.push(bands);
  }
  const top = loud.slice().sort()[Math.floor(count * 0.95)] || 1;
  for (let n = 0; n < count; n++) loud[n] = Math.min(1, loud[n] / top);
  return { count, shape, loud };
}
const SILENT = 0.03;

/** Both sounds begin at the same moment of the song. */
export function align(guide: Float32Array, x: Float32Array, rate: number): Alignment {
  const a = framesOf(guide, rate), b = framesOf(x, rate), reach = Math.round(REACH / STEP), wide = 2 * reach + 1;
  const apart = (i: number, j: number) => {
    const p = a.loud[i], q = b.loud[j];
    if (p < SILENT && q < SILENT) return 0;
    if (p < SILENT || q < SILENT) return 1;
    let dot = 0; for (let k = 0; k < BANDS; k++) dot += a.shape[i][k] * b.shape[j][k];
    return 0.75 * (1 - dot) + 0.5 * Math.abs(Math.sqrt(p) - Math.sqrt(q));
  };
  // The cheapest way along both, one row for each moment of `x`. Standing still in either costs a little more.
  const cost = new Float64Array(b.count * wide).fill(Infinity), back = new Int8Array(b.count * wide);
  for (let j = 0; j < b.count; j++) for (let w = 0; w < wide; w++) {
    const i = j + w - reach;
    if (i < 0 || i >= a.count) continue;
    const d = apart(i, j), here = j * wide + w;
    if (!j) { cost[here] = d + Math.abs(i) * 0.02; continue; }
    let best = cost[here - wide], from = 0;
    if (w + 1 < wide && cost[here - wide + 1] + 0.12 < best) { best = cost[here - wide + 1] + 0.12; from = 1; }
    if (w && cost[here - 1] + 0.12 < best) { best = cost[here - 1] + 0.12; from = 2; }
    cost[here] = best + d; back[here] = from;
  }
  let w = 0;
  const end = (b.count - 1) * wide;
  for (let k = 1; k < wide; k++) if (cost[end + k] < cost[end + w]) w = k;
  const place = new Float32Array(b.count);
  let alike = 0, heard = 0;
  for (let j = b.count - 1; j >= 0;) {
    const i = j + w - reach;
    place[j] = i;
    // The likeness counts only where something sounds.
    if (a.loud[i] >= SILENT || b.loud[j] >= SILENT) { alike += 1 - Math.min(1, apart(i, j)); heard++; }
    const from = back[j * wide + w];
    if (from === 2) { w--; continue; }
    if (from === 1) w++;
    j--;
  }
  const mine = detectOnsets(x, rate, 0.5).map((o) => o.at / rate), theirs = detectOnsets(guide, rate, 0.6).map((o) => o.at / rate);
  const close = mine.flatMap((at) => {
    const n = Math.min(b.count - 2, Math.floor(at / STEP)), about = n < 0 ? at : (place[n] + (place[n + 1] - place[n]) * (at / STEP - n)) * STEP;
    return theirs.map((goes) => ({ at, goes, off: Math.abs(goes - about) })).filter((q) => q.off <= PAIR && Math.abs(q.goes - at) <= REACH);
  }).sort((p, q) => p.off - q.off);
  const pairs: Pair[] = [];
  // The nearest first. A hit is used once, and no pair crosses another.
  for (const { at, goes } of close) if (pairs.every((p) => (p.at - at) * (p.goes - goes) > 0)) pairs.push({ at, goes });
  return { pairs: pairs.sort((p, q) => p.at - q.at), of: mine.length, alike: heard ? alike / heard : 0 };
}
/** Whether the two are the same part clearly enough to move anything. */
export const isSure = (r: Alignment) => r.pairs.length >= 2 && r.pairs.length >= r.of * 0.5 && r.alike >= 0.7;
