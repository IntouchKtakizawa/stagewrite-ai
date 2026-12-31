// Pitch: finding it, moving it and correcting it.
//
// `PitchTracker` finds the pitch of one voice from how well the sound matches itself one period later.
// `Shifter` moves the pitch by cutting the voice into single periods and laying them out closer together
// or further apart (pitch-synchronous overlap-add). A period sounds the same wherever it is laid, so the
// formants, which make a singer sound like that singer, stay where they are.
// `tune` joins the two. The functions at the end do the same for whole recordings.
import { Biquad, flush, Smooth } from '../dsp';
import type { KernelEffect } from '../types';

export const hzToMidi = (hz: number) => 69 + 12 * Math.log2(hz / 440);
export const midiToHz = (m: number) => 440 * 2 ** ((m - 69) / 12);

/** The last few moments of a sound, addressed by the number of the sample since the start. */
export class History {
  readonly data: Float32Array;
  readonly mask: number;
  constructor(samples: number) { const size = 2 ** Math.ceil(Math.log2(samples)); this.data = new Float32Array(size); this.mask = size - 1; }
}

// ---------------------------------------------------------------------------------------------- finding

/** Matches better than this start a voiced stretch; it ends when they fall below the second. */
const VOICED_ON = 0.8, VOICED_OFF = 0.62;
/** About -62 dB: quieter than this is not a voice. */
const QUIET = 0.0008 ** 2;
/** Of the matches this close to the best, the shortest period is the pitch; longer ones are octaves below it. */
const NEAR_BEST = 0.88;
/** What an octave above the pitch so far must reach instead before it is believed. */
const NEAR_BEST_JUMP = 0.96;
/** What is enough for the pitch so far to go on: in a rough voice every second period matches better than the next. */
const NEAR_BEST_SAME = 0.76;
/** A jump of more semitones than this must be seen twice. */
const JUMP = 3;

/** Pitch of one voice, measured every few milliseconds. */
export class PitchTracker {
  /** The voice without its hiss, for whoever needs to compare one period with another. */
  readonly smooth: History;
  /** Samples taken in so far. */
  now = 0;
  /** The latest measurement: samples per period (kept from before while unvoiced), whether it is a voice, and how well it matched (0..1). */
  period: number; voiced = false; clarity = 0;
  /** Samples between measurements, and by how many the middle of a measurement lies behind `now`. */
  readonly hop: number;
  lag = 0;

  private readonly sr: number;
  private readonly every: number;
  private low: History;
  private lp: [Biquad, Biquad];
  private frame: Float32Array;
  private match: Float32Array;
  private size = 0; private minLag = 0; private maxLag = 0;
  private energy = 0; private energyLow = 0;
  private jumped = 0; private age = 0;

  constructor(sampleRate: number, minHz: number, maxHz: number, hop = 256, lowestHz = minHz) {
    this.sr = sampleRate; this.hop = hop;
    this.every = Math.max(1, Math.round(sampleRate / 12000));
    const longest = Math.ceil((2.4 * sampleRate) / lowestHz);
    this.smooth = new History(longest * 2 + 4096);
    this.low = new History(longest / this.every + 64);
    this.frame = new Float32Array(Math.ceil(longest / this.every) + 8);
    this.match = new Float32Array(Math.ceil(sampleRate / lowestHz / this.every) + 8);
    this.lp = [new Biquad(sampleRate), new Biquad(sampleRate)];
    this.lp[0].set('lowpass', 2600, 0.541); this.lp[1].set('lowpass', 2600, 1.307);
    this.period = sampleRate / Math.sqrt(minHz * maxHz);
    this.setRange(minHz, maxHz);
  }

  setRange(minHz: number, maxHz: number) {
    const longest = this.sr / minHz / this.every;
    this.size = Math.min(this.frame.length, Math.round(2.3 * longest));
    this.maxLag = Math.min(this.match.length - 2, Math.ceil(longest) + 1);
    this.minLag = Math.max(2, Math.floor(this.sr / maxHz / this.every));
    this.lag = Math.round((this.size * this.every) / 2);
  }

  /** Takes in up to `hop` samples. True when there is a new measurement. */
  push(x: Float32Array, n: number): boolean {
    const { smooth: { data, mask }, low, lp, every } = this;
    let due = false;
    for (let i = 0; i < n; i++) {
      const y = lp[1].left(lp[0].left(x[i]));
      data[this.now & mask] = y;
      if (this.now % every === 0) low.data[(this.now / every) & low.mask] = y;
      this.energy = flush(this.energy + (x[i] * x[i] - this.energy) * 0.002); this.energyLow = flush(this.energyLow + (y * y - this.energyLow) * 0.002);
      if (++this.now % this.hop === 0) due = true;
    }
    if (due) this.measure();
    return due;
  }

  private measure() {
    const { frame, match, size, low, minLag, maxLag, every } = this;
    // A consonant has nearly all of its energy in the hiss that the low-pass took away.
    if (this.energy < QUIET || this.energyLow < this.energy * 0.04) { this.unvoiced(0); return; }
    const end = Math.floor((this.now - 1) / every);
    let sum = 0;
    for (let i = 0; i < size; i++) { const v = low.data[(end - size + 1 + i) & low.mask]; frame[i] = v; sum += v * v; }
    if (sum < 1e-9) { this.unvoiced(0); return; }
    // Normalised square difference (P. McLeod and G. Wyvill): 1 where the sound repeats exactly.
    let m = 2 * sum;
    for (let lag = 1; lag <= maxLag + 1; lag++) {
      m -= frame[lag - 1] * frame[lag - 1] + frame[size - lag] * frame[size - lag];
      if (lag < minLag - 1) continue;
      let r = 0;
      for (let i = 0, k = size - lag; i < k; i++) r += frame[i] * frame[i + lag];
      match[lag] = m > 1e-12 ? (2 * r) / m : 0;
    }
    let best = 0;
    for (let lag = minLag; lag <= maxLag; lag++) best = Math.max(best, this.top(lag));
    // Early in a voice the pitch so far may itself be the mistake.
    const before = this.voiced && this.age > 8 ? this.period / every : 0;
    let found = 0;
    for (let lag = minLag; lag <= maxLag && !found; lag++) {
      const x = before > 0 ? lag / before : 0, height = this.top(lag);
      if (height > 0 && height >= best * (x === 0 || x > 1.15 ? NEAR_BEST : x < 0.85 ? NEAR_BEST_JUMP : NEAR_BEST_SAME)) found = lag;
    }
    const clarity = Math.min(1, best);
    if (!found || clarity < (this.voiced ? VOICED_OFF : VOICED_ON)) { this.unvoiced(clarity); return; }
    const period = this.refine(found * every);
    if (this.voiced && Math.abs(Math.log2(period / this.period)) * 12 > JUMP && !this.jumped) { this.jumped = 1; this.clarity = clarity; return; }
    this.jumped = 0; this.age++; this.period = period; this.voiced = true; this.clarity = clarity;
  }

  /** Height of the peak at this lag, read between the samples, or 0 when there is no peak here. */
  private top(lag: number): number {
    const a = this.match[lag - 1], b = this.match[lag], c = this.match[lag + 1], bend = a - 2 * b + c;
    return b <= 0 || b < a || b < c ? 0 : bend < 0 ? b - ((a - c) * (a - c)) / (8 * bend) : b;
  }

  private unvoiced(clarity: number) { this.voiced = false; this.clarity = clarity; this.jumped = this.age = 0; }

  /** The same comparison at the full rate, near the period already found, over the middle of the frame. */
  private refine(near: number): number {
    const { smooth: { data, mask }, every } = this, reach = every + 1, span = this.size * every;
    const length = Math.min(Math.max(Math.round(near * 2), Math.round(this.sr * 0.008)), span - near - reach);
    const from = this.now - this.lag - ((length + near) >> 1);
    let at = near, top = -1, left = 0, right = 0, last = 0;
    for (let lag = Math.max(2, near - reach); lag <= near + reach; lag++) {
      let r = 0, e = 1e-12;
      for (let i = 0; i < length; i++) { const a = data[(from + i) & mask], b = data[(from + i + lag) & mask]; r += a * b; e += a * a + b * b; }
      const v = (2 * r) / e;
      if (at === lag - 1 && top > -1) right = v;
      if (v > top) { top = v; at = lag; left = last; right = -2; }
      last = v;
    }
    const bend = left - 2 * top + right;
    return right > -2 && left !== 0 && bend < 0 ? at + Math.max(-0.5, Math.min(0.5, (left - right) / (2 * bend))) : at;
  }
}

/** What the shifter is told about a moment. */
export interface Moment { voiced: boolean; period: number; /** Semitones to move. */ shift: number; /** Period of the result in samples, or 0 to follow the voice's own. */ exact: number }

/** Measurements in a row, read between them. `lag` is how far the first lies behind the count. */
export class PitchTrack {
  private readonly size = 256;
  private voiced = new Uint8Array(256); private period = new Float64Array(256); private shift = new Float64Array(256); private exact = new Uint8Array(256);
  private last = -1;
  private readonly hop: number;
  constructor(hop: number) { this.hop = hop; }
  /** `middle` is the sample the measurement belongs to. */
  add(k: number, voiced: boolean, period: number, shift: number, exact: boolean) { const i = k & (this.size - 1); this.voiced[i] = voiced ? 1 : 0; this.period[i] = period; this.shift[i] = shift; this.exact[i] = exact ? 1 : 0; this.last = k; }
  /** `at` is in measurements. */
  read(at: number, out: Moment) {
    const x = Math.max(0, Math.min(this.last, at / this.hop)), a = Math.floor(x), b = Math.min(this.last, a + 1), i = a & (this.size - 1), j = b & (this.size - 1), f = x - a;
    if (this.last < 0) { out.voiced = false; return; }
    const near = f < 0.5 ? i : j;
    out.voiced = this.voiced[near] === 1;
    // A pitch is only halfway between two others when they belong to one note.
    const joined = this.voiced[i] && this.voiced[j] && Math.abs(this.period[i] - this.period[j]) < this.period[i] * 0.12;
    out.period = joined ? this.period[i] + (this.period[j] - this.period[i]) * f : this.period[near];
    out.shift = joined ? this.shift[i] + (this.shift[j] - this.shift[i]) * f : this.shift[near];
    out.exact = this.exact[near] ? out.period / 2 ** (out.shift / 12) : 0;
  }
}

// ----------------------------------------------------------------------------------------------- moving

/** The lowest pitch that can be moved. It decides how late the result is. */
export const LOWEST_HZ = 65;
const TAPS = 16, PHASES = 1024;
/** Pieces are centred this much of a period after the strongest moment, where the voice is still ringing: measured to keep formants best. */
const CENTRE = 0.06;
/** Windowed sinc for reading between samples. */
const SINC = (() => {
  const t = new Float32Array(TAPS * (PHASES + 1));
  for (let p = 0; p <= PHASES; p++) {
    let sum = 0;
    for (let i = 0; i < TAPS; i++) { const x = i - TAPS / 2 + 1 - p / PHASES, w = 0.42 + 0.5 * Math.cos((2 * Math.PI * x) / TAPS) + 0.08 * Math.cos((4 * Math.PI * x) / TAPS); const v = Math.abs(x) < 1e-9 ? 1 : (Math.sin(Math.PI * x) / (Math.PI * x)) * w; t[p * TAPS + i] = v; sum += v; }
    for (let i = 0; i < TAPS; i++) t[p * TAPS + i] /= sum;
  }
  return t;
})();

/** The sound between samples. Needs `TAPS / 2` samples on both sides. */
export function readBetween(h: History, x: number): number {
  let i = Math.floor(x), p = Math.round((x - i) * PHASES), y = 0;
  if (p === PHASES) { i++; p = 0; }
  for (let k = 0, q = p * TAPS, j = i - TAPS / 2 + 1; k < TAPS; k++, q++, j++) y += SINC[q] * h.data[j & h.mask];
  return y;
}

/** Samples by which a shifter's result is late: enough for two and a half of the longest periods. */
export const shifterLatency = (sampleRate: number) => Math.ceil((2.5 * sampleRate) / LOWEST_HZ) + TAPS;

/**
 * Lays periods out again at another pitch. Sound without a pitch goes through the same machinery in
 * pieces of fixed length that stay where they are, so there is no seam between the two.
 */
export class Shifter {
  private l: History; private r: History;
  private outL: Float32Array; private outR: Float32Array; private mask: number;
  private now = 0;
  private readonly late: number;
  private readonly piece: number;
  /** Where the last piece was laid, the place in the voice it came from, and whether it was one period of a voice. */
  private s = 0; private a = 0; private voiced = false;
  private height = 1; private speed = 1;
  private readonly m: Moment = { voiced: false, period: 0, shift: 0, exact: 0 };
  /** For the tests: the smallest number of samples left between the newest one read and the newest one there is. */
  spare = Infinity;

  constructor(sampleRate: number) {
    this.late = shifterLatency(sampleRate); this.piece = Math.round(sampleRate * 0.004);
    this.l = new History(this.late * 3); this.r = new History(this.late * 3);
    this.outL = new Float32Array(this.l.data.length); this.outR = new Float32Array(this.l.data.length); this.mask = this.l.mask;
  }

  /** The untouched sound, as late as the result. */
  dryL(i: number, n: number) { return this.l.data[(this.now - n + i - this.late) & this.mask]; }
  dryR(i: number, n: number) { return this.r.data[(this.now - n + i - this.late) & this.mask]; }

  /**
   * `guide` holds the voice as the tracker smoothed it, `track` what to do, `lag` how far behind the
   * newest sample its measurements are. `formants` 1 keeps them, 0 lets them move with the pitch;
   * `throat` moves them by that many semitones.
   */
  process(inL: Float32Array, inR: Float32Array, outL: Float32Array, outR: Float32Array, n: number, guide: History, track: PitchTrack, lag: number, formants = 1, throat = 0) {
    const { l, r, mask, m } = this;
    for (let i = 0; i < n; i++) { l.data[(this.now + i) & mask] = inL[i]; r.data[(this.now + i) & mask] = inR[i]; }
    this.now += n;
    const due = this.now - this.late;
    for (;;) {
      // The rising half of the next piece may begin before the middle of the last one.
      track.read(this.s + this.piece + lag, m);
      const ahead = m.voiced ? Math.max(0, this.half(m, formants, throat) - m.period / 2 ** (m.shift / 12)) : 0;
      if (due <= this.s - ahead) break;
      this.lay(guide, formants, throat);
    }
    for (let i = 0; i < n; i++) { const k = (due - n + i) & mask; outL[i] = this.outL[k]; outR[i] = this.outR[k]; this.outL[k] = this.outR[k] = 0; }
  }

  private half(m: Moment, formants: number, throat: number) { return Math.min(m.period / 2 ** ((m.shift * (1 - formants) + throat) / 12), this.late - 1.6 * m.period - TAPS); }

  private lay(guide: History, formants: number, throat: number) {
    const { m, piece } = this;
    let voiced = m.voiced && m.period > 0, s = this.s + piece, a = s, height = 1, speed = 1, half = piece, tight = true;
    const period = m.period;
    if (voiced && !this.voiced) {
      // A voice begins: its first piece goes around its first strong pulse, which stays where it is.
      const from = Math.round(this.s + Math.max(piece / 2, period / 2));
      if (from + period * 2 + TAPS > this.now) voiced = false;
      else { a = s = this.peak(guide, from, Math.round(period)); half = period; }
    }
    if (voiced) {
      speed = 2 ** ((m.shift * (1 - formants) + throat) / 12);
      const still = Math.abs(m.shift) < 1e-6 && Math.abs(speed - 1) < 1e-6;
      if (still) speed = 1;
      half = this.half(m, formants, throat);
      if (this.voiced) {
        const pitch = 2 ** (m.shift / 12);
        a = this.follow(guide, this.a, period);
        const own = a - this.a;
        // Slowly towards the strongest point of each period, moving the piece as well so that nothing is heard of it.
        const pull = Math.max(-0.01 * period, Math.min(0.01 * period, 0.03 * (this.peak(guide, Math.round(a - period / 2 - CENTRE * period), Math.round(period)) + CENTRE * period - a)));
        s = this.s + (still ? own : m.exact > 0 ? m.exact : own / pitch);
        while (a + period * 0.5 < s && a + 2.1 * period + TAPS <= this.now) a = this.follow(guide, a, period);
        if (this.a + period * 0.5 >= s && !still) a = this.a;
        else { a += pull; s += pull; }
        tight = still;
        // The same energy, whether the periods lie closer together or further apart.
        height = 1 / Math.sqrt(pitch);
      }
    } else if (this.voiced) {
      s = this.s + Math.max(piece, Math.min(this.late / 3, period || piece));
      a = s;
    }
    const gap = s - this.s;
    // Between two periods each keeps its natural length. Everywhere else the two halves fill the gap exactly.
    const both = voiced && this.voiced && !tight;
    this.add(this.s, this.a, both ? half : gap, this.height, this.speed, 1);
    this.add(s, a, both ? half : gap, height, speed, -1);
    this.s = s; this.a = a; this.voiced = voiced; this.height = height; this.speed = speed;
  }

  /** Adds one half of a piece: the falling one after its middle, or the rising one before it. */
  private add(s: number, a: number, half: number, height: number, speed: number, side: 1 | -1) {
    const { l, r, outL, outR, mask } = this;
    const from = side > 0 ? Math.ceil(s) : Math.floor(s - half) + 1, to = side > 0 ? Math.floor(s + half) : Math.ceil(s) - 1;
    const turn = Math.PI / half;
    for (let t = from; t <= to; t++) {
      const w = (0.5 + 0.5 * Math.cos(turn * (t - s))) * height, x = a + (t - s) * speed;
      let i = Math.floor(x), p = Math.round((x - i) * PHASES);
      if (p === PHASES) { i++; p = 0; }
      if (this.now - 1 - i < this.spare) this.spare = this.now - 1 - i;
      if (p === 0) { outL[t & mask] += l.data[i & mask] * w; outR[t & mask] += r.data[i & mask] * w; continue; }
      let y = 0, z = 0;
      for (let k = 0, q = p * TAPS, j = i - TAPS / 2 + 1; k < TAPS; k++, q++, j++) { y += SINC[q] * l.data[j & mask]; z += SINC[q] * r.data[j & mask]; }
      outL[t & mask] += y * w; outR[t & mask] += z * w;
    }
  }

  /** The strongest moment within one period. */
  private peak(guide: History, from: number, length: number): number {
    let at = from, top = -1;
    for (let i = from; i < from + length; i++) { const v = Math.abs(guide.data[i & guide.mask]); if (v > top) { top = v; at = i; } }
    return at;
  }

  /** The same point of the wave one period after `a`, found by comparing the sound around both. */
  private follow(guide: History, a: number, period: number): number {
    const { data, mask } = guide, c = Math.round(a), reach = Math.max(2, Math.ceil(period * 0.04)), near = Math.round(period), h = Math.round(period / 2);
    let top = -2, at = near, left = 0, right = -3, last = 0;
    for (let lag = near - reach; lag <= near + reach; lag++) {
      let r = 0, e = 1e-12;
      for (let i = -h; i < h; i++) { const x = data[(c + i) & mask], y = data[(c + i + lag) & mask]; r += x * y; e += x * x + y * y; }
      const v = (2 * r) / e;
      if (lag === at + 1 && top > -2) right = v;
      if (v > top) { top = v; at = lag; left = last; right = -3; }
      last = v;
    }
    if (top < 0.3) return a + period;
    const bend = left - 2 * top + right;
    return a + at + (at > near - reach && right > -3 && bend < 0 ? Math.max(-0.5, Math.min(0.5, (left - right) / (2 * bend))) : 0);
  }
}

// ------------------------------------------------------------------------------------------- correcting

export const KEYS = ['C', 'C sharp', 'D', 'E flat', 'E', 'F', 'F sharp', 'G', 'A flat', 'A', 'B flat', 'B'] as const;
/** Saved in songs by position: only ever add to the end. */
export const TUNE_SCALES: readonly { name: string; steps: readonly number[] }[] = [
  { name: 'Chromatic', steps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
  { name: 'Major', steps: [0, 2, 4, 5, 7, 9, 11] },
  { name: 'Minor', steps: [0, 2, 3, 5, 7, 8, 10] },
  { name: 'Harmonic minor', steps: [0, 2, 3, 5, 7, 8, 11] },
  { name: 'Major pentatonic', steps: [0, 2, 4, 7, 9] },
  { name: 'Minor pentatonic', steps: [0, 3, 5, 7, 10] },
  { name: 'Blues', steps: [0, 3, 5, 6, 7, 10] },
];
const ALLOWED = TUNE_SCALES.map((s) => Uint8Array.from({ length: 12 }, (_, i) => (s.steps.includes(i) ? 1 : 0)));
export const VOICE_RANGES: readonly { name: string; low: number; high: number }[] = [
  { name: 'Soprano', low: 160, high: 1400 }, { name: 'Alto and tenor', low: 85, high: 1000 }, { name: 'Bass', low: 62, high: 600 },
];

const pick = (v: number, count: number) => Math.max(0, Math.min(count - 1, Math.round(v)));
export const inScale = (note: number, key: number, scale: number) => ALLOWED[pick(scale, ALLOWED.length)][(((note - pick(key, 12)) % 12) + 12) % 12] === 1;
/** The note of a scale nearest to a pitch. */
export function nearestNote(pitch: number, key: number, scale: number): number {
  const base = Math.round(pitch), up = pitch >= base ? 1 : -1;
  for (let d = 0; d < 12; d++) { if (inScale(base + d * up, key, scale)) return base + d * up; if (inScale(base - d * up, key, scale)) return base - d * up; }
  return base;
}

/** How far past the middle between two notes a pitch must go before the other note is meant, in semitones. */
const STICKY = [0.2, 0.2, 0.05];
/** For how many seconds it must stay there: briefly when it has arrived at the other note, long enough to outlast a swing of vibrato when it is in between. */
const ARRIVED = [0.03, 0.015, 0.005], BETWEEN = [0.12, 0.1, 0.015];
/** Closer than this to the other note, or further than the second from the one before, counts as arrived: vibrato does not reach that far. In semitones. */
const AT_NOTE = 0.15, FAR = 1.2;
/** At first the pitch is still settling, and the nearest note is taken as it comes. In seconds. */
const OPENING = 0.06;
/** A voice that is back within this many seconds goes on with the same note. */
const BLINK = 0.04;
/** Longest stretch averaged to find the middle of a vibrato, in seconds: a whole swing of a slow one. */
const SWING = 0.19;
/** A natural correction leaves slides and the start of a note alone, and takes hold over this many seconds. */
const SETTLE = 0.16;

/** Decides how far to move each measured pitch. */
export class Corrector {
  /** The note it is correcting to. */
  note = NaN;
  private readonly step: number;
  private swing: Float64Array; private count = 0; private sum = 0;
  private age = 0; private offset = 0; private place = 0; private other = 0; private agree = 0; private gap = 0; private since = 0;
  constructor(seconds: number) { this.step = seconds; this.swing = new Float64Array(Math.round(SWING / seconds)); }

  /** No voice for one measurement. */
  rest() { this.gap += this.step; if (this.gap > BLINK) { this.note = NaN; this.count = this.sum = this.age = this.offset = this.agree = this.since = 0; } }

  /** Semitones to add to `pitch`. `mode` is 0 natural, 1 modern, 2 hard; `speed` is seconds to nine tenths of the way. */
  next(pitch: number, key: number, scale: number, mode: number, speed: number, vibrato: number): number {
    const { swing, step } = this, rate = speed > 0 ? 1 - Math.exp((-2.303 * step) / speed) : 1;
    this.gap = 0; this.since += step;
    const near = nearestNote(pitch, key, scale);
    if (Number.isNaN(this.note)) { this.note = this.place = near; this.offset = 0; }
    else if (near !== this.note) {
      if (!inScale(this.note, key, scale)) this.move(near);
      else if (this.since < OPENING) { this.move(near); this.place = near; }
      else if (Math.abs(pitch - near) + STICKY[mode] * 2 < Math.abs(pitch - this.note)) {
        this.agree = near === this.other ? this.agree + step : step; this.other = near;
        if (this.agree >= (Math.abs(pitch - near) < AT_NOTE || Math.abs(pitch - this.note) > FAR ? ARRIVED : BETWEEN)[mode]) this.move(near);
      } else this.agree = 0;
    } else this.agree = 0;
    // The middle of the vibrato, from this note's pitches so far.
    const k = this.count % swing.length;
    if (this.count >= swing.length) this.sum -= swing[k];
    swing[k] = pitch; this.sum += pitch; this.count++;
    const held = Math.min(this.count, swing.length), wave = (pitch - this.sum / held) * Math.min(1, held / swing.length);
    const keep = Math.max(-vibrato, Math.min(vibrato, wave));
    this.age += step;
    if (mode === 2) { this.place += (this.note - this.place) * rate; return this.place + keep - pitch; }
    const grip = mode > 0 ? 1 : this.agree > 0 ? 0 : Math.min(1, this.age / SETTLE) ** 3;
    this.offset += (this.note + keep - pitch - this.offset) * rate * grip;
    return this.offset;
  }
  private move(note: number) { this.note = note; this.count = this.sum = this.age = this.agree = 0; }
}

export const tuneFx: KernelEffect = {
  id: 'tune', name: 'Pitch correction', category: 'Pitch and voice',
  about: 'Brings one sung or played line to the notes of a scale, from a light touch to the hard, stepped effect. For one voice at a time: chords confuse it.',
  params: [
    { id: 'key', name: 'Key', min: 0, max: 11, def: 0, unit: '', options: KEYS, group: 'Scale' },
    { id: 'scale', name: 'Scale', min: 0, max: TUNE_SCALES.length - 1, def: 0, unit: '', options: TUNE_SCALES.map((s) => s.name), group: 'Scale' },
    { id: 'range', name: 'Voice', min: 0, max: 2, def: 1, unit: '', options: VOICE_RANGES.map((r) => r.name), group: 'Scale' },
    { id: 'mode', name: 'Mode', min: 0, max: 2, def: 0, unit: '', options: ['Natural', 'Modern', 'Hard'], group: 'Correction' },
    { id: 'strength', name: 'Strength', min: 0, max: 100, def: 100, unit: '%', group: 'Correction' },
    { id: 'speed', name: 'Retune time', min: 0, max: 400, def: 60, unit: 'ms', group: 'Correction' },
    { id: 'vibrato', name: 'Keep vibrato (cents)', min: 0, max: 100, def: 50, unit: '', group: 'Correction' },
    { id: 'transpose', name: 'Transpose', min: -12, max: 12, def: 0, unit: 'st', step: 1, group: 'Voice' },
    { id: 'detune', name: 'Detune (cents)', min: -100, max: 100, def: 0, unit: '', step: 1, group: 'Voice' },
    { id: 'formants', name: 'Keep formants', min: 0, max: 100, def: 100, unit: '%', group: 'Voice' },
    { id: 'throat', name: 'Formant shift', min: -12, max: 12, def: 0, unit: 'st', group: 'Voice' },
    { id: 'mix', name: 'Mix', min: 0, max: 100, def: 100, unit: '%' },
  ],
  presets: [
    { name: 'Gentle', params: { mode: 0, strength: 80, speed: 120, vibrato: 70 } },
    { name: 'Pop', params: { mode: 1, strength: 100, speed: 25, vibrato: 30 } },
    { name: 'Hard', params: { mode: 2, strength: 100, speed: 0, vibrato: 0 } },
    { name: 'Octave down', params: { strength: 0, transpose: -12 } },
  ],
  // The pitch heard now as a MIDI note with its fraction, or 0 while there is none.
  meter: { name: 'Pitch (MIDI note, 0 for none)', unit: '', min: 0, max: 96 },
  latency: shifterLatency,
  create(sr) {
    let range = -1;
    const tracker = new PitchTracker(sr, VOICE_RANGES[1].low, VOICE_RANGES[1].high, 256, VOICE_RANGES[2].low);
    const track = new PitchTrack(tracker.hop), shifter = new Shifter(sr), fix = new Corrector(tracker.hop / sr), mix = new Smooth(sr), mid = new Float32Array(128);
    let heard = 0;
    return {
      process(inL, inR, outL, outR, n, p) {
        const r = pick(p.range, 3);
        if (r !== range) { range = r; tracker.setRange(VOICE_RANGES[r].low, VOICE_RANGES[r].high); }
        listen(inL, inR, mid, n);
        if (tracker.push(mid, n)) {
          let shift = p.transpose + p.detune / 100;
          const mode = pick(p.mode, 3);
          if (tracker.voiced) {
            heard = hzToMidi(sr / tracker.period);
            shift += fix.next(heard, p.key, p.scale, mode, p.speed / 1000, p.vibrato / 100) * (p.strength / 100);
          } else { heard = 0; fix.rest(); }
          track.add(tracker.now / tracker.hop, tracker.voiced, tracker.period, shift, mode > 0 && p.strength > 0);
        }
        shifter.process(inL, inR, outL, outR, n, tracker.smooth, track, tracker.lag, p.formants / 100, p.throat);
        for (let i = 0; i < n; i++) {
          const m = mix.next(p.mix / 100);
          if (m < 1) { outL[i] = outL[i] * m + shifter.dryL(i, n) * (1 - m); outR[i] = outR[i] * m + shifter.dryR(i, n) * (1 - m); }
        }
      },
      meter: () => heard,
    };
  },
};

/** What the tracker listens to: both sides together, or their difference where they would cancel each other out. */
export function listen(l: Float32Array, r: Float32Array, out: Float32Array, n: number) {
  let sum = 0, diff = 0;
  for (let i = 0; i < n; i++) { const a = l[i] + r[i], b = l[i] - r[i]; sum += a * a; diff += b * b; out[i] = a / 2; }
  if (diff > sum * 8) for (let i = 0; i < n; i++) out[i] = (l[i] - r[i]) / 2;
}

// ------------------------------------------------------------------------------------- whole recordings

export interface PitchPoint { /** Seconds. */ time: number; /** MIDI note with its fraction; while there is no voice, the last one. */ midi: number; voiced: boolean; /** How well the sound repeats itself, 0..1. */ clarity: number }
export interface PitchCurve { sampleRate: number; /** Samples between points. */ hop: number; points: PitchPoint[] }

/** Shorter voiced stretches than this are chance, in seconds. */
const SHORTEST = 0.03;

/** The pitch of a whole recording of one voice, for drawing and for editing notes. */
export function pitchCurve(x: Float32Array, sampleRate: number, low = VOICE_RANGES[2].low, high = VOICE_RANGES[0].high, onProgress?: (share: number) => void): PitchCurve {
  const t = new PitchTracker(sampleRate, low, high), points: PitchPoint[] = [], block = new Float32Array(128);
  for (let at = 0; at < x.length + t.lag; at += 128) {
    if (onProgress && at % 65536 === 0) onProgress(Math.min(1, at / x.length));
    block.fill(0); if (at < x.length) block.set(x.subarray(at, Math.min(x.length, at + 128)));
    if (t.push(block, 128)) points.push({ time: (t.now - t.lag) / sampleRate, midi: hzToMidi(sampleRate / t.period), voiced: t.voiced, clarity: t.clarity });
  }
  // With the whole recording known, a leap of an octave that comes straight back is a mistake, and so is a blink of voice.
  const step = t.hop / sampleRate, few = Math.round(SHORTEST / step);
  for (let i = 0; i < points.length;) {
    let j = i; while (j < points.length && points[j].voiced) j++;
    if (j > i && j - i < few) for (let k = i; k < j; k++) points[k].voiced = false;
    for (let k = i; k < j; k++) {
      const around = points.slice(Math.max(i, k - 8), Math.min(j, k + 9)).map((p) => p.midi).sort((a, b) => a - b), usual = around[around.length >> 1], off = points[k].midi - usual;
      if (Math.abs(Math.abs(off) - 12) < 1.5) points[k].midi -= Math.sign(off) * 12;
    }
    i = j + 1;
  }
  return { sampleRate, hop: t.hop, points: points.filter((p) => p.time >= 0) };
}

/** The pitch of one note. Its ends slide to and from other notes, so they do not count. */
function middle(p: readonly PitchPoint[]): number {
  const edge = Math.floor(p.length * 0.2), part = p.slice(edge, p.length - edge);
  return part.reduce((sum, x) => sum + x.midi, 0) / (part.length || 1);
}

/** The pitch of the voice between two moments, in seconds, or null where there is none. */
export function noteCentre(curve: PitchCurve, start: number, end: number): number | null {
  const mine = between(curve.points, start, end).filter((p) => p.voiced);
  return mine.length ? middle(mine) : null;
}
/** Points from one moment up to another. */
function between(points: readonly PitchPoint[], start: number, end: number): readonly PitchPoint[] {
  const first = (t: number) => { let a = 0, b = points.length; while (a < b) { const m = (a + b) >> 1; if (points[m].time < t) a = m + 1; else b = m; } return a; };
  return points.slice(first(start), first(end));
}

export interface SungNote { /** Seconds. */ start: number; end: number; /** The pitch it was meant to have. */ note: number; /** The pitch it has: the middle of its vibrato. */ midi: number }

/**
 * Cuts a curve into notes. Of all ways to explain the curve with steady notes it takes the best one, where
 * every change of note costs something, so vibrato does not break a note up. Two equal notes are only
 * told apart when there is a gap between them. `scale` limits the notes that can be meant.
 */
export function sungNotes(curve: PitchCurve, scale?: { key: number; scale: number }): SungNote[] {
  const { points, hop, sampleRate } = curve, step = hop / sampleRate, out: SungNote[] = [], change = 0.05 / step;
  for (let i = 0; i < points.length;) {
    if (!points[i].voiced) { i++; continue; }
    let j = i; while (j < points.length && points[j].voiced) j++;
    let low = Infinity, high = -Infinity;
    for (let k = i; k < j; k++) { low = Math.min(low, points[k].midi); high = Math.max(high, points[k].midi); }
    const notes: number[] = [];
    for (let m = Math.floor(low) - 2; m <= Math.ceil(high) + 2; m++) if (!scale || inScale(m, scale.key, scale.scale)) notes.push(m);
    let cost = notes.map(() => 0);
    const from: Int16Array[] = [];
    for (let k = i; k < j; k++) {
      let cheapest = 0; for (let a = 1; a < cost.length; a++) if (cost[a] < cost[cheapest]) cheapest = a;
      const back = new Int16Array(notes.length), best = cost[cheapest] + change;
      cost = cost.map((c, a) => { const stay = k === i || c <= best; back[a] = stay ? a : cheapest; return (stay ? c : best) + Math.min(2, Math.abs(points[k].midi - notes[a])); });
      from.push(back);
    }
    let at = cost.indexOf(Math.min(...cost));
    const path = new Array<number>(j - i);
    for (let k = j - i - 1; k >= 0; k--) { path[k] = at; at = from[k][at]; }
    for (let a = 0; a < path.length;) {
      let b = a; while (b < path.length && path[b] === path[a]) b++;
      out.push({ start: points[i + a].time - step / 2, end: points[i + b - 1].time + step / 2, note: notes[path[a]], midi: middle(points.slice(i + a, i + b)) });
      a = b;
    }
    i = j;
  }
  return out;
}

/** Longer than one swing of a vibrato, in seconds: what is left after this much smoothing is the slow wandering of a note. */
const SLOW = 0.2;
/** The slow part of a note's movement. */
function wander(p: readonly PitchPoint[]): number[] {
  return p.map((x) => {
    let sum = 0, weight = 0;
    for (const y of between(p, x.time - SLOW, x.time + SLOW)) { const w = 1 + Math.cos((Math.PI * (y.time - x.time)) / SLOW); sum += y.midi * w; weight += w; }
    return weight ? sum / weight : x.midi;
  });
}

export interface NoteEdit { /** How much stays of slow wandering and of vibrato, 0..1. */ drift?: number; vibrato?: number; /** Seconds. */ start: number; end: number; /** Semitones to move the note. */ shift: number; /** 0 leaves the singer's movement around the note as it is, 1 irons it flat. */ steady?: number }

/**
 * Renders a recording with single notes moved, formants kept. `curve` must be the curve of this recording.
 * Sound outside the edits comes back as it was. The result is as long as the recording and not late.
 */
export function renderNotes(channels: readonly Float32Array[], curve: PitchCurve, edits: readonly NoteEdit[]): Float32Array[] {
  const { sampleRate: sr, hop, points } = curve, left = channels[0], right = channels[1] ?? left, length = left.length, late = shifterLatency(sr);
  const shifts = new Float64Array(points.length);
  // Notes are looked up by place: a long recording has thousands of them.
  const place = new Map(points.map((p, i) => [p, i]));
  for (const e of edits) {
    const mine = between(points, e.start, e.end).filter((p) => p.voiced), centre = middle(mine), slow = wander(mine);
    mine.forEach((p, k) => {
      shifts[place.get(p)!] = e.shift + (centre - p.midi) * (e.steady ?? 0) + (centre - slow[k]) * (1 - (e.drift ?? 1)) + (slow[k] - p.midi) * (1 - (e.vibrato ?? 1));
    });
  }
  // From one note to the next over some 25 ms, as a voice does.
  const soft = shifts.map((s, i) => { let sum = s, n = 1; for (const d of [-1, 1]) for (let k = 1; k <= 2 && points[i + d * k]?.voiced; k++) { sum += shifts[i + d * k]; n++; } return points[i].voiced ? sum / n : 0; });
  const guide = new PitchTracker(sr, VOICE_RANGES[2].low, VOICE_RANGES[0].high, hop), track = new PitchTrack(hop), shifter = new Shifter(sr);
  const first = points.length ? Math.round(points[0].time * sr / hop) : 0;
  const out = [new Float32Array(length + late + 128), new Float32Array(length + late + 128)], a = new Float32Array(128), b = new Float32Array(128), mid = new Float32Array(128), ahead = Math.ceil(late / hop);
  let added = 0;
  const offset = points.length ? Math.round(points[0].time * sr) - first * hop : 0;
  for (let at = 0; at < length + late; at += 128) {
    a.fill(0); b.fill(0);
    if (at < length) { a.set(left.subarray(at, Math.min(length, at + 128))); b.set(right.subarray(at, Math.min(length, at + 128))); }
    listen(a, b, mid, 128);
    guide.push(mid, 128);
    for (; added < points.length && first + added <= at / hop + ahead; added++) { const p = points[added]; track.add(first + added, p.voiced, sr / midiToHz(p.midi), soft[added], false); }
    shifter.process(a, b, out[0].subarray(at, at + 128), out[1].subarray(at, at + 128), 128, guide.smooth, track, -offset);
  }
  return channels.map((_, c) => out[Math.min(c, 1)].slice(late, late + length));
}
