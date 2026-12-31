// Finds breaths in a recording of one voice: a soft rush of air between two phrases. An s is as noisy, but higher, and
// a word is sung at some pitch.
import { hann, makeFft } from './fft';

export interface Breath { /** Seconds. */ start: number; end: number }
/** Whether there was a voice at each of these moments, as the pitch tracker heard it. */
export interface Voicing { /** Seconds from one moment to the next, and the first of them. */ step: number; first: number; voiced: Uint8Array }

const STEP = 0.01;
/** Seconds that a breath may last. */
const SHORTEST = 0.09, LONGEST = 0.9;
/** Decibels: how far below the voice a breath is at least and at most, and how far above the hiss of the room. */
const BELOW = 9, FAR_BELOW = 50, ABOVE = 7;
/** Above this many Hz lies most of an s, and little of a breath. */
const SHARP = 5000;
/** Gaps in a breath, and ends that are worn off, in seconds. */
const GAP = 0.03, PAD = 0.01;

export function findBreaths(x: Float32Array, rate: number, v: Voicing): Breath[] {
  const size = 2 ** Math.round(Math.log2(rate * 0.02)), fft = makeFft(size), window = hann(size), frame = new Float32Array(size), count = Math.floor(x.length / rate / STEP);
  const level = new Float32Array(count), airy = new Uint8Array(count), sung = new Uint8Array(count), loud: number[] = [];
  const voicedAt = (t: number) => { const i = Math.round((t - v.first) / v.step); return i >= 0 && i < v.voiced.length && v.voiced[i] === 1; };
  for (let n = 0; n < count; n++) {
    const mid = (n + 0.5) * STEP, from = Math.round(mid * rate) - size / 2;
    let sum = 0;
    for (let i = 0; i < size; i++) { const s = x[from + i] ?? 0; frame[i] = s * window[i]; sum += s * s; }
    level[n] = 10 * Math.log10(sum / size + 1e-12);
    if (voicedAt(mid)) { sung[n] = 1; loud.push(level[n]); continue; }
    const mags = fft.magnitudes(frame);
    let all = 0, high = 0, low = 0;
    for (let i = 1; i < mags.length; i++) { const hz = (i * rate) / size, e = mags[i] * mags[i]; if (hz > 12000) break; all += e; if (hz > SHARP) high += e; if (hz < 250) low += e; }
    // Neither an s nor the rumble of a microphone that is handled.
    airy[n] = high < all * 0.5 && low < all * 0.6 ? 1 : 0;
  }
  if (loud.length < 10) return [];
  const voice = loud.sort((a, b) => a - b)[Math.floor(loud.length * 0.7)], room = level.slice().sort()[Math.floor(count * 0.05)], least = Math.max(room + ABOVE, voice - FAR_BELOW);
  const out: Breath[] = [];
  let start = -1, last = -1;
  const close = () => {
    if (start < 0) return;
    const from = start * STEP, to = (last + 1) * STEP;
    start = -1;
    if (to - from < SHORTEST || to - from > LONGEST) return;
    out.push({ start: Math.max(0, from - PAD), end: Math.min(x.length / rate, to + PAD) });
  };
  for (let n = 0; n < count; n++) {
    // The frame beside a voice still holds some of it.
    const alone = !sung[n] && !sung[n - 1] && !sung[n + 1];
    if (alone && airy[n] && level[n] > least && level[n] < voice - BELOW) { if (start < 0) start = n; last = n; } else if (start >= 0 && (sung[n] || (n - last) * STEP > GAP)) close();
  }
  close();
  return out;
}
