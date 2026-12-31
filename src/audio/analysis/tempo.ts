// The tempo of a recording. First the spacing at which attacks repeat, then a grid of beats laid over the attacks themselves,
// which is far more exact. Any answer is an estimate: the same rhythm can be counted at half or at double the speed.
import { detectOnsets, spectralFlux, type Flux, type Onset } from './onsets';

export interface TempoEstimate {
  bpm: number;
  /** How far to trust it, 0..1. */
  confidence: number;
  /** Other tempos the same sound could be counted at, the likeliest first. Half and double are always here when they are in range. */
  alternatives: number[];
  /** Seconds from the start of the sound to the first beat that is played. */
  firstBeat: number;
}

export const TEMPO_RANGE = { min: 55, max: 205 };
const inRange = (bpm: number) => bpm >= TEMPO_RANGE.min && bpm <= TEMPO_RANGE.max;

/** How well the flux agrees with itself moved by each number of steps, 1 at no move. */
function repetition(values: Float32Array, longest: number): Float32Array {
  const out = new Float32Array(longest + 1);
  let mean = 0;
  for (const v of values) mean += v;
  mean /= values.length || 1;
  // Levels are compressed, or one loud crash would decide everything.
  const x = values.map((v) => Math.sqrt(Math.max(0, v)) - Math.sqrt(mean));
  for (let lag = 0; lag <= longest; lag++) {
    let sum = 0;
    for (let i = lag; i < x.length; i++) sum += x[i] * x[i - lag];
    out[lag] = sum / Math.max(1, x.length - lag * 0.5);
  }
  const whole = out[0] || 1;
  for (let lag = 0; lag <= longest; lag++) out[lag] /= whole;
  return out;
}

/** The best value within a few steps of a place between two steps. */
const near = (a: Float32Array, at: number, reach: number) => {
  let best = -1;
  for (let i = Math.max(1, Math.floor(at - reach)); i <= Math.min(a.length - 1, Math.ceil(at + reach)); i++) if (a[i] > best) best = a[i];
  return best;
};

interface Grid { period: number; first: number; /** Share of the strength of all attacks that falls on beats. */ on: number; /** The same halfway between beats. */ between: number; /** Strength of the weaker of odd and even beats against the stronger, 0..1. */ even: number; error: number }

/** Lay beats over the attacks: find where they start, then let the attacks near them correct the spacing, over a longer and longer stretch. */
function fitGrid(onsets: readonly Onset[], rate: number, guess: number): Grid {
  const times = onsets.map((o) => o.at / rate), total = onsets.reduce((s, o) => s + o.strength, 0) || 1;
  const width = Math.min(0.045, guess * 0.09);
  let period = guess, first = 0, best = -1;
  // The start is tried at every attack in the first stretch.
  const early = times.filter((t) => t <= times[0] + guess * 8);
  for (const phase of early) {
    let score = 0;
    for (let i = 0; i < early.length; i++) { const n = Math.round((times[i] - phase) / period), d = Math.abs(times[i] - phase - n * period); if (d < width * 1.5) score += onsets[i].strength * (1 - d / (width * 1.5)) + 1e-6; }
    if (score > best) { best = score; first = phase; }
  }
  let error = width;
  for (let beats = 4; ; beats *= 2) {
    for (let pass = 0; pass < 3; pass++) {
      let w = 0, n1 = 0, n2 = 0, t1 = 0, nt = 0, off = 0;
      for (let i = 0; i < times.length; i++) {
        const n = Math.round((times[i] - first) / period), d = times[i] - first - n * period;
        if (Math.abs(n) > beats || Math.abs(d) > width) continue;
        const k = onsets[i].strength;
        w += k; n1 += k * n; n2 += k * n * n; t1 += k * times[i]; nt += k * n * times[i]; off += k * Math.abs(d);
      }
      const spread = w * n2 - n1 * n1;
      if (!w || spread < 1e-9) break;
      const slope = (w * nt - n1 * t1) / spread;
      if (Math.abs(slope / guess - 1) > 0.06) break;
      period = slope; first = (t1 - slope * n1) / w; error = off / w;
    }
    if (beats * period > (times.at(-1) ?? 0)) break;
  }
  const share = (shift: number) => onsets.reduce((s, o, i) => { const at = (times[i] - first) / period - shift, d = Math.abs(at - Math.round(at)) * period; return d < width ? s + o.strength : s; }, 0) / total;
  const turns = [0, 0];
  onsets.forEach((o, i) => { const n = Math.round((times[i] - first) / period); if (Math.abs(times[i] - first - n * period) < width) turns[Math.abs(n) % 2] += o.strength; });
  return { period, first, on: share(0), between: share(0.5), even: Math.min(...turns) / (Math.max(...turns) || 1), error };
}

/** Null when there is no beat to find: a single hit, a held note, or fewer than four attacks. */
export function estimateTempo(x: Float32Array, rate: number, given?: { flux?: Flux; onsets?: Onset[] }): TempoEstimate | null {
  const flux = given?.flux ?? spectralFlux(x, rate), onsets = given?.onsets ?? detectOnsets(x, rate, 0.5, flux);
  if (onsets.length < 4 || (onsets.at(-1)!.at - onsets[0].at) / rate < 1) return null;
  const perBeat = (bpm: number) => (60 / bpm) * flux.rate;
  // Two minutes are enough for the spacing, and keep long songs quick. The grid still uses every attack.
  const middle = flux.values.length > flux.rate * 120 ? flux.values.subarray(Math.floor(flux.values.length / 2 - flux.rate * 60), Math.floor(flux.values.length / 2 + flux.rate * 60)) : flux.values;
  const same = repetition(middle, Math.min(middle.length - 1, Math.ceil(perBeat(TEMPO_RANGE.min) * 4) + 4));

  const scored: { bpm: number; score: number }[] = [];
  for (let bpm = TEMPO_RANGE.min; bpm <= TEMPO_RANGE.max; bpm *= 1.004) {
    const lag = perBeat(bpm);
    let sum = 0, weight = 0;
    for (const [times, w] of [[1, 1], [2, 0.8], [3, 0.35], [4, 0.6]] as const) {
      if (lag * times >= same.length - 1) continue;
      sum += w * near(same, lag * times, 0.6 + times * 0.3); weight += w;
    }
    // People tap most easily near two beats a second, so of two equal answers the one nearer to that is likelier.
    scored.push({ bpm, score: (sum / (weight || 1)) * Math.exp(-0.5 * (Math.log2(bpm / 118) / 0.95) ** 2) });
  }
  const peaks = scored.filter((s, i) => s.score > 0.02 && s.score >= (scored[i - 1]?.score ?? -1) && s.score > (scored[i + 1]?.score ?? -1)).sort((a, b) => b.score - a.score);
  if (!peaks.length) return null;

  const seconds = x.length / rate;
  const judged = peaks.slice(0, 6).map((p) => {
    const grid = fitGrid(onsets, rate, 60 / p.bpm), bpm = 60 / grid.period;
    let score = p.score * (0.8 + grid.on);
    // As much between the beats as on them: these are two beats, not one.
    if (inRange(bpm * 2) && grid.between > grid.on * 0.88) score *= 0.6;
    // Every other beat much weaker: these are half beats, the off-beat hats of a slower tempo.
    if (inRange(bpm / 2) && grid.even < 0.8) score *= 0.35 + 0.5 * grid.even;
    // A loop is nearly always cut to whole bars.
    const beats = seconds / grid.period, bars = Math.round(beats / 4) * 4;
    if (seconds < 40 && bars > 0 && Math.abs(beats - bars) < 0.03) score *= 1.25;
    return { bpm, grid, score, same: p.score };
  }).sort((a, b) => b.score - a.score);

  const best = judged[0], { grid } = best;
  // A tempo within a hair of a whole number was almost certainly set to it.
  const tidy = (v: number) => (Math.abs(v - Math.round(v)) < 0.06 ? Math.round(v) : Math.round(v * 100) / 100);
  const bpm = tidy(best.bpm);
  const alternatives: number[] = [];
  const add = (v: number) => { const t = tidy(v); if (inRange(t) && Math.abs(t / bpm - 1) > 0.03 && !alternatives.some((a) => Math.abs(a / t - 1) < 0.03)) alternatives.push(t); };
  const other = [best.bpm / 2, best.bpm * 2].map((v) => ({ v, score: judged.find((j) => Math.abs(j.bpm / v - 1) < 0.03)?.score ?? 0 })).sort((a, b) => b.score - a.score);
  other.forEach((o) => add(o.v));
  judged.slice(1).filter((j) => j.score > best.score * 0.55).forEach((j) => add(j.bpm));

  const lag = perBeat(best.bpm), repeats = Math.max(0, near(same, lag, 1), near(same, lag * 2, 1), near(same, lag * 4, 1));
  const exact = 1 - Math.min(1, grid.error / 0.03), played = Math.min(1, onsets.length / 12);
  const confidence = Math.max(0, Math.min(1, (0.55 * Math.min(1, repeats * 1.4) + 0.3 * exact + 0.15 * Math.min(1, grid.on * 1.6)) * (0.4 + 0.6 * played)));

  // The first beat that an attack falls on.
  const reach = Math.min(0.045, grid.period * 0.09);
  let firstBeat = grid.first;
  for (const o of onsets) { const n = Math.round((o.at / rate - grid.first) / grid.period), t = grid.first + n * grid.period; if (Math.abs(o.at / rate - t) < reach) { firstBeat = t; break; } }
  return { bpm, confidence, alternatives: alternatives.slice(0, 4), firstBeat: Math.max(0, firstBeat) };
}
