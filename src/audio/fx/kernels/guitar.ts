// For guitars and basses: amplifiers, speaker cabinets, a wah and an octaver.
import { Biquad, dbToGain, flush, gainToDb, glide, Smooth } from '../dsp';
import type { NativeEffect } from '../native';
import type { KernelEffect, Params } from '../types';
import { listen, PitchTracker } from './pitch';

const choice = (v: number, count: number) => Math.max(0, Math.min(count - 1, Math.round(v)));

// ------------------------------------------------------------------------------------------- amplifiers

/** Distortion makes overtones without end. At four times the rate there is room for them, and they are filtered off on the way back. */
const OVER = 4, LATE = 24;
/**
 * Windowed sinc (Kaiser): flat to some 0.4 of the sample rate, 80 dB down from 0.6.
 * For 2 or 4 times the rate. The trip there and back takes `LATE` samples of the song either way.
 */
const lowpass = (times: number) => {
  const TAPS = LATE * times + 1;
  const bessel = (x: number) => { let sum = 1, term = 1; for (let k = 1; k < 30; k++) { term *= (x / (2 * k)) ** 2; sum += term; } return sum; };
  const h = Float64Array.from({ length: TAPS }, (_, i) => { const t = i - (TAPS - 1) / 2, x = t / times, w = bessel(8 * Math.sqrt(1 - ((2 * t) / (TAPS - 1)) ** 2)) / bessel(8); return (t === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x)) * w; });
  const sum = h.reduce((a, b) => a + b, 0);
  return h.map((v) => v / sum);
};
const LOWPASS = { 2: lowpass(2), 4: lowpass(OVER) };

/** To four times the rate and back, or twice where lighter work is asked for. */
class Oversampler {
  private x = new Float64Array(32); private i = 0;
  private y = new Float64Array(128); private j = 0;
  private times: 2 | 4; private taps: Float64Array;
  constructor(times: 2 | 4) { this.times = times; this.taps = LOWPASS[times]; }
  up(v: number, out: Float64Array) {
    const { times, taps } = this;
    this.i = (this.i + 1) & 31; this.x[this.i] = v;
    for (let p = 0; p < times; p++) { let s = 0; for (let k = p, q = this.i; k < taps.length; k += times, q--) s += taps[k] * this.x[q & 31]; out[p] = s * times; }
  }
  down(v: Float64Array): number {
    const { times, taps } = this;
    let s = 0;
    // The filter ends on the first of them, so that the whole trip takes a whole number of samples.
    this.j = (this.j + 1) & 127; this.y[this.j] = v[0];
    for (let k = 0, q = this.j; k < taps.length; k++, q--) s += taps[k] * this.y[q & 127];
    for (let p = 1; p < times; p++) { this.j = (this.j + 1) & 127; this.y[this.j] = v[p]; }
    return s;
  }
}

/**
 * One valve. Its curve is x / sqrt(1 + x²), moved off centre by `bias`, which makes even overtones. Instead of
 * the curve's value it gives the average of the curve between the last sample and this one, which has a
 * closed form here; that takes most of the sting out of what the oversampling leaves (first-order
 * antiderivative antialiasing).
 */
class Valve {
  private x = 0; private root = 1; private dc = 0; private low = 0; private high = 0;
  bias = 0; gain = 1; cut = 0; top = 1;
  /** `cut` and `top` are one-pole filters in front and behind, as the parts between two valves make them. */
  run(v: number): number {
    this.low = flush(this.low + (v - this.low) * this.cut);
    const x = (v - this.low) * this.gain + this.bias, root = Math.sqrt(1 + x * x), y = (x + this.x) / (root + this.root) - this.dc;
    this.x = x; this.root = root;
    this.high = flush(this.high + (y - this.high) * this.top);
    return this.high;
  }
  set(rate: number, gain: number, bias: number, cutHz: number, topHz: number) {
    if (bias !== this.bias) { this.bias = bias; this.dc = bias / Math.sqrt(1 + bias * bias); this.x = bias; this.root = Math.sqrt(1 + bias * bias); }
    this.gain = gain; this.cut = glide(1 / (2 * Math.PI * cutHz), rate); this.top = glide(1 / (2 * Math.PI * topHz), rate);
  }
}

/** Values of the parts in a passive tone stack: ohms and farads. */
export interface Stack { r1: number; r2: number; r3: number; r4: number; c1: number; c2: number; c3: number }

/**
 * Coefficients of s in the transfer function of the classic treble, middle and bass circuit, by nodal
 * analysis as published by D. Yeh and J. Smith (2006). Controls are 0..1. The three depend on each other,
 * which is why such an amplifier never feels like a mixing desk.
 */
export function stackCurve({ r1, r2, r3, r4, c1, c2, c3 }: Stack, t: number, m: number, l: number, b: Float64Array, a: Float64Array) {
  const c123 = c1 * c2 * c3;
  b[0] = 0; a[0] = 1;
  b[1] = t * c1 * r1 + m * c3 * r3 + l * (c1 * r2 + c2 * r2) + c1 * r3 + c2 * r3;
  b[2] = t * (c1 * c2 * r1 * r4 + c1 * c3 * r1 * r4) - m * m * (c1 * c3 * r3 * r3 + c2 * c3 * r3 * r3) + m * (c1 * c3 * r1 * r3 + c1 * c3 * r3 * r3 + c2 * c3 * r3 * r3) + l * (c1 * c2 * r1 * r2 + c1 * c2 * r2 * r4 + c1 * c3 * r2 * r4) + l * m * (c1 * c3 * r2 * r3 + c2 * c3 * r2 * r3) + c1 * c2 * r1 * r3 + c1 * c2 * r3 * r4 + c1 * c3 * r3 * r4;
  b[3] = c123 * (l * m * (r1 * r2 * r3 + r2 * r3 * r4) + (m - m * m) * (r1 * r3 * r3 + r3 * r3 * r4) + (t - t * m) * r1 * r3 * r4 + t * l * r1 * r2 * r4);
  a[1] = c1 * r1 + c1 * r3 + c2 * r3 + c2 * r4 + c3 * r4 + m * c3 * r3 + l * (c1 * r2 + c2 * r2);
  a[2] = m * (c1 * c3 * r1 * r3 - c2 * c3 * r3 * r4 + c1 * c3 * r3 * r3 + c2 * c3 * r3 * r3) + l * m * (c1 * c3 * r2 * r3 + c2 * c3 * r2 * r3) - m * m * (c1 * c3 * r3 * r3 + c2 * c3 * r3 * r3) + l * (c1 * c2 * r2 * r4 + c1 * c2 * r1 * r2 + c1 * c3 * r2 * r4 + c2 * c3 * r2 * r4) + c1 * c2 * r1 * r4 + c1 * c3 * r1 * r4 + c1 * c2 * r3 * r4 + c1 * c2 * r1 * r3 + c1 * c3 * r3 * r4 + c2 * c3 * r3 * r4;
  a[3] = c123 * (l * m * (r1 * r2 * r3 + r2 * r3 * r4) - m * m * (r1 * r3 * r3 + r3 * r3 * r4) + m * (r3 * r3 * r4 + r1 * r3 * r3 - r1 * r3 * r4) + l * r1 * r2 * r4 + r1 * r3 * r4);
}
/** Gain of a stack at a frequency, 1 being no loss. */
export function stackGain(s: Stack, t: number, m: number, l: number, hz: number): number {
  const a = new Float64Array(4), b = new Float64Array(4), w = 2 * Math.PI * hz, size = (c: Float64Array) => Math.hypot(c[0] - c[2] * w * w, c[1] * w - c[3] * w ** 3);
  stackCurve(s, t, m, l, b, a);
  return size(b) / size(a);
}

/** The stack as a digital filter of the third order. */
class ToneStack {
  private b = new Float64Array(4); private a = new Float64Array(4); private z = new Float64Array(3);
  private t = -1; private m = -1; private l = -1; private parts: Stack | null = null;
  set(rate: number, parts: Stack, t: number, m: number, l: number, gain: number) {
    if (t === this.t && m === this.m && l === this.l && parts === this.parts) return;
    this.t = t; this.m = m; this.l = l; this.parts = parts;
    stackCurve(parts, t, m, l, this.b, this.a);
    ToneStack.digital(this.a, 2 * rate); ToneStack.digital(this.b, 2 * rate);
    const n = this.a[0];
    for (let i = 0; i < 4; i++) { this.a[i] /= n; this.b[i] *= gain / n; }
  }
  /** The bilinear transform. */
  private static digital(c: Float64Array, k: number) {
    const c0 = c[0], c1 = c[1] * k, c2 = c[2] * k * k, c3 = c[3] * k * k * k;
    c[0] = c0 + c1 + c2 + c3; c[1] = 3 * c0 + c1 - c2 - 3 * c3; c[2] = 3 * c0 - c1 - c2 + 3 * c3; c[3] = c0 - c1 + c2 - c3;
  }
  run(x: number): number {
    const { a, b, z } = this, y = b[0] * x + z[0];
    z[0] = flush(b[1] * x - a[1] * y + z[1]); z[1] = flush(b[2] * x - a[2] * y + z[2]); z[2] = flush(b[3] * x - a[3] * y);
    return y;
  }
}

interface AmpModel {
  name: string;
  /** Gain ahead of the first valve with the drive at 0 and at 10, in dB. */
  drive: readonly [number, number];
  /** Valves before and after the tone stack: gain, bias, low cut and high cut in Hz. The drive is shared among those marked. */
  before: readonly (readonly [number, number, number, number])[];
  stack: Stack;
  after: readonly [number, number, number, number];
  /** How hard the power stage is driven at full master, and how much it sags. */
  power: number; sag: number;
  /** Where the presence control begins, and a lift of the lows that a loudspeaker draws out of the amplifier. */
  presence: number; thump: number;
  /** Brings the usual settings of every model to the same loudness, in dB. */
  trim: number;
  /** Share of a change in drive that is taken back at the output, so that the knob changes the sound more than the loudness. */
  even: number;
}

const MODELS: readonly AmpModel[] = [
  { name: 'Clean', drive: [-14, 16], before: [[1.1, 0.35, 45, 16000]], stack: { r1: 250e3, r2: 250e3, r3: 10e3, r4: 100e3, c1: 250e-12, c2: 100e-9, c3: 47e-9 }, after: [0.9, 0.25, 40, 14000], power: 1.6, sag: 1.1, presence: 3200, thump: 1.5, trim: 24, even: 0.65 },
  { name: 'Crunch', drive: [4, 34], before: [[1.3, 0.5, 90, 11000], [1.6, 0.3, 110, 9000]], stack: { r1: 220e3, r2: 1e6, r3: 22e3, r4: 33e3, c1: 470e-12, c2: 22e-9, c3: 22e-9 }, after: [1.2, 0.2, 60, 11000], power: 2.4, sag: 1.4, presence: 2800, thump: 2, trim: 1.5, even: 0.3 },
  { name: 'High gain', drive: [14, 46], before: [[1.6, 0.4, 150, 9000], [3.2, 0.5, 130, 7500], [3.0, 0.25, 90, 6500]], stack: { r1: 220e3, r2: 1e6, r3: 25e3, r4: 47e3, c1: 470e-12, c2: 22e-9, c3: 22e-9 }, after: [1.1, 0.1, 50, 9500], power: 2, sag: 0.7, presence: 3000, thump: 4, trim: -3, even: 0 },
  { name: 'Bass', drive: [-12, 22], before: [[1.2, 0.45, 22, 9000]], stack: { r1: 250e3, r2: 1e6, r3: 25e3, r4: 56e3, c1: 500e-12, c2: 47e-9, c3: 47e-9 }, after: [1, 0.2, 20, 8000], power: 1.8, sag: 1, presence: 1800, thump: 2.5, trim: 17.5, even: 0.55 },
];
const MOST = 3;
/** What makes up for the loss of each stack with its controls in the middle. */
const MAKE_UP = MODELS.map((m) => 1 / stackGain(m.stack, 0.5, 0.5, 0.1, 700));

/** One side of an amplifier, at four times the rate. */
class AmpSide {
  private over: Oversampler; private four: Float64Array; private times: 2 | 4;
  private valves = Array.from({ length: MOST + 1 }, () => new Valve());
  private stack = new ToneStack(); private presence: Biquad; private thump: Biquad; private block: Biquad;
  private supply = 1; private load = 0; private x = 0; private root = 1;
  private readonly rate: number; private readonly attack: number; private readonly release: number;
  private count = 1; private sag = 0;
  constructor(sr: number, light = false) {
    this.times = light ? 2 : OVER; this.over = new Oversampler(this.times); this.four = new Float64Array(this.times);
    this.rate = sr * this.times; this.attack = glide(0.02, sr); this.release = glide(0.14, sr);
    this.presence = new Biquad(this.rate); this.thump = new Biquad(this.rate); this.block = new Biquad(sr);
    this.block.set('highpass', 18);
  }
  set(model: number, treble: number, middle: number, bass: number, presence: number, sag: number) {
    const { rate, valves } = this, m = MODELS[model];
    this.count = m.before.length; this.sag = sag * m.sag;
    for (let i = 0; i < m.before.length; i++) { const v = m.before[i]; valves[i].set(rate, v[0], v[1], v[2], v[3]); }
    valves[MOST].set(rate, m.after[0], m.after[1], m.after[2], m.after[3]);
    // The bass control is logarithmic, as it is on the circuit's usual parts.
    this.stack.set(rate, m.stack, treble, middle, 10 ** (2 * (bass - 1)), MAKE_UP[model]);
    this.presence.set('highshelf', m.presence, 0.7, presence * 14 - 5); this.thump.set('peak', 95, 0.8, m.thump);
  }
  /** `drive` is what the first valves see, `master` what the power stage does. */
  run(v: number, drive: number, master: number): number {
    const { four, valves, count, times } = this;
    this.over.up(v * drive, four);
    const low = this.supply, soft = Math.sqrt(low);
    let used = 0;
    for (let p = 0; p < times; p++) {
      let y = four[p];
      for (let k = 0; k < count; k++) y = valves[k].run(y);
      y = valves[MOST].run(this.stack.run(y));
      y = this.presence.left(this.thump.left(y)) * master;
      // The power stage is symmetrical. As its supply gives way it clips sooner and plays softer.
      const x = y / soft, root = Math.sqrt(1 + x * x), z = ((x + this.x) / (root + this.root)) * low;
      this.x = x; this.root = root;
      four[p] = z; used += Math.abs(z);
    }
    used /= times;
    this.load = flush(this.load + (used - this.load) * (used > this.load ? this.attack : this.release));
    this.supply = 1 - Math.min(0.6, this.sag * this.load);
    // Rounding alone keeps the valves busy for ever, 300 dB down. That is silence.
    const out = this.block.left(this.over.down(four));
    return Math.abs(out) < 1e-13 ? 0 : out;
  }
}

const knob = (id: string, name: string, def = 5) => ({ id, name, min: 0, max: 10, def, unit: '' as const });

export const ampFx: KernelEffect = {
  id: 'amp', name: 'Amplifier', category: 'Guitar and bass',
  about: 'Four valve amplifiers, from clean to high gain, and one for bass. It has no loudspeaker: put a cabinet after it.',
  params: [
    { id: 'model', name: 'Amplifier', min: 0, max: MODELS.length - 1, def: 0, unit: '', options: MODELS.map((m) => m.name) },
    knob('drive', 'Drive', 4), knob('bass', 'Bass'), knob('middle', 'Middle'), knob('treble', 'Treble'), knob('presence', 'Presence', 4), knob('master', 'Master', 4),
    { id: 'sag', name: 'Sag', min: 0, max: 100, def: 40, unit: '%' },
    { id: 'level', name: 'Level', min: -24, max: 12, def: 0, unit: 'dB' },
  ],
  presets: [
    { name: 'Clean, open', params: { model: 0, drive: 3, bass: 4, middle: 5, treble: 6, presence: 5, master: 3 } },
    { name: 'On the edge', params: { model: 0, drive: 8, bass: 4, middle: 6, treble: 6, master: 6, sag: 60 } },
    { name: 'Crunch rhythm', params: { model: 1, drive: 4, bass: 5, middle: 6, treble: 6, presence: 5, master: 5 } },
    { name: 'Lead', params: { model: 1, drive: 9, bass: 4, middle: 7, treble: 6, presence: 5, master: 6, sag: 60 } },
    { name: 'Tight and heavy', params: { model: 2, drive: 5, bass: 5, middle: 4, treble: 6, presence: 6, master: 4, sag: 15 } },
    { name: 'Round bass', params: { model: 3, drive: 3, bass: 6, middle: 5, treble: 4, presence: 3, master: 4 } },
    { name: 'Growling bass', params: { model: 3, drive: 8, bass: 6, middle: 7, treble: 6, presence: 6, master: 5 } },
  ],
  latency: () => LATE,
  create(sr, light) {
    const l = new AmpSide(sr, light), r = new AmpSide(sr, light), drive = new Smooth(sr), master = new Smooth(sr), level = new Smooth(sr);
    // Tone controls move in steps too small to hear. While they stand still nothing is worked out again.
    const EACH = 8, slow = () => new Smooth(sr / EACH, 0.03), treble = slow(), middle = slow(), bass = slow(), presence = slow(), sag = slow();
    let model = -1, moved = true, count = 0, open = 1, stereo = false, apart = 0, begun = false;
    const tone = new Float64Array(6).fill(NaN), put = (k: number, v: number) => { if (tone[k] !== v) { tone[k] = v; moved = true; } };
    return {
      process(inL, inR, outL, outR, n, p) {
        const want = choice(p.model, MODELS.length);
        if (model < 0) model = want;
        // Changing the amplifier: down, change, up again.
        const step = 1 / (0.006 * sr);
        if (want !== model && open <= 0) model = want;
        const m = MODELS[model];
        const d = dbToGain(m.drive[0] + (m.drive[1] - m.drive[0]) * (p.drive / 10)), w = m.power * 10 ** (1.6 * (p.master / 10 - 1));
        const g = dbToGain(p.level + m.trim - (p.drive - 4) * (m.drive[1] - m.drive[0]) * 0.1 * m.even - (p.master - 4) * 3.2 * 0.6);
        if (!stereo) for (let i = 0; i < n; i++) if (inL[i] !== inR[i]) { stereo = true; if (!begun) apart = 1; break; }
        begun = true;
        for (let i = 0; i < n; i++) {
          if (count++ % EACH === 0) {
            put(0, model); put(1, treble.next(p.treble / 10)); put(2, middle.next(p.middle / 10)); put(3, bass.next(p.bass / 10)); put(4, presence.next(p.presence / 10)); put(5, sag.next(p.sag / 100));
            if (moved) { l.set(tone[0], tone[1], tone[2], tone[3], tone[4], tone[5]); r.set(tone[0], tone[1], tone[2], tone[3], tone[4], tone[5]); moved = false; }
          }
          open = want !== model ? Math.max(0, open - step) : Math.min(1, open + step);
          const a = drive.next(d), c = master.next(w), e = level.next(g) * open;
          outL[i] = l.run(inL[i], a, c) * e;
          if (!stereo) { outR[i] = outL[i]; continue; }
          // The right side starts from rest when a sound in mono turns stereo, so it is brought in gently.
          apart = Math.min(1, apart + 1 / (0.02 * sr));
          outR[i] = r.run(inR[i], a, c) * e * apart + outL[i] * (1 - apart);
        }
      },
    };
  },
};

// ------------------------------------------------------------------------------------------------- pedals

export const wahFx: KernelEffect = {
  id: 'wah', name: 'Wah', category: 'Guitar and bass', about: 'A sharp filter that speaks. Move the pedal by hand or by automation, or let the playing move it.',
  params: [
    { id: 'mode', name: 'Moved by', min: 0, max: 1, def: 0, unit: '', options: ['Pedal', 'Playing'] },
    { id: 'position', name: 'Pedal', min: 0, max: 100, def: 40, unit: '%' },
    { id: 'sense', name: 'Sensitivity', min: -100, max: 100, def: 70, unit: '%' },
    { id: 'decay', name: 'Fall time', min: 20, max: 800, def: 160, unit: 'ms', scale: 'log' },
    { id: 'low', name: 'Heel', min: 150, max: 900, def: 380, unit: 'Hz', scale: 'log' },
    { id: 'high', name: 'Toe', min: 1000, max: 5000, def: 2200, unit: 'Hz', scale: 'log' },
    { id: 'q', name: 'Sharpness', min: 1, max: 12, def: 4.5, unit: '' },
    { id: 'mix', name: 'Mix', min: 0, max: 100, def: 100, unit: '%' },
  ],
  presets: [
    { name: 'Auto-wah', params: { mode: 1, position: 5, sense: 80, decay: 140 } },
    { name: 'Downward', params: { mode: 1, position: 90, sense: -80, decay: 220 } },
    { name: 'Bass', params: { mode: 1, position: 0, sense: 75, low: 160, high: 1100, q: 3, mix: 70 } },
    { name: 'Parked', params: { mode: 0, position: 55, q: 3 } },
  ],
  create(sr) {
    // The filter is set anew every eight samples, which is faster than any foot.
    const EACH = 8, follow = glide(0.012, sr / EACH), attack = glide(0.004, sr), mix = new Smooth(sr), sharp = new Smooth(sr), z = new Float64Array(4);
    let env = 0, g = 0.1, count = 0, at = NaN;
    return {
      process(inL, inR, outL, outR, n, p) {
        const fall = glide(p.decay / 1000, sr), auto = p.mode >= 0.5, ratio = Math.log(p.high / p.low);
        for (let i = 0; i < n; i++) {
          const v = Math.max(Math.abs(inL[i]), Math.abs(inR[i]));
          env = flush(env + (v - env) * (v > env ? attack : fall));
          const q = sharp.next(p.q), m = mix.next(p.mix / 100);
          if (count++ % EACH === 0) {
            // Playing from very soft (-42 dB) to loud (-8 dB) covers the whole way.
            const loud = auto ? Math.max(0, Math.min(1, (gainToDb(env) + 42) / 34)) * (p.sense / 100) : 0, to = Math.max(0, Math.min(1, p.position / 100 + loud));
            at = Number.isNaN(at) ? to : at + (to - at) * follow;
            g = Math.tan((Math.PI * Math.min(sr * 0.45, p.low * Math.exp(ratio * at))) / sr);
          }
          const damp = 1 / q, a = 1 / (1 + g * (g + damp));
          outL[i] = side(inL[i], 0, a, damp, m); outR[i] = side(inR[i], 2, a, damp, m);
        }
      },
    };
    /** A state-variable filter (V. Zavalishin), which stays well behaved while it moves. */
    function side(x: number, s: number, a: number, damp: number, m: number): number {
      const high = (x - (g + damp) * z[s] - z[s + 1]) * a, v1 = g * high, band = v1 + z[s], v2 = g * band, low = v2 + z[s + 1];
      z[s] = flush(band + v1); z[s + 1] = flush(low + v2);
      // The peak stands some 10 dB over the lows that a real pedal lets through.
      return x * (1 - m) + (band * damp * 2.2 + low * 0.3) * m;
    }
  },
};

export const octaverFx: KernelEffect = {
  id: 'octaver', name: 'Octaver', category: 'Guitar and bass', about: 'Adds the octave below and the octave above to single notes, in the old way: by counting the swings of the string. Chords confuse it.',
  params: [
    { id: 'down', name: 'Octave below', min: 0, max: 100, def: 60, unit: '%' },
    { id: 'up', name: 'Octave above', min: 0, max: 100, def: 0, unit: '%' },
    { id: 'dry', name: 'Direct', min: 0, max: 100, def: 100, unit: '%' },
    { id: 'tone', name: 'Tone', min: 0, max: 100, def: 30, unit: '%' },
  ],
  presets: [{ name: 'Bass under a guitar', params: { down: 80, tone: 15 } }, { name: 'Bright octaves', params: { down: 0, up: 70 } }],
  meter: { name: 'Pitch (MIDI note, 0 for none)', unit: '', min: 0, max: 96 },
  create(sr) {
    const tracker = new PitchTracker(sr, 30, 1200, 512), mid = new Float32Array(128);
    const only = [new Biquad(sr), new Biquad(sr)], soft = [new Biquad(sr), new Biquad(sr)], block = new Biquad(sr), smooth = new Biquad(sr);
    const down = new Smooth(sr), up = new Smooth(sr), dry = new Smooth(sr), gate = new Smooth(sr, 0.006), follow = glide(0.02, sr / 128);
    let hz = 110, flip = 1, armed = false, size = 0;
    return {
      process(inL, inR, outL, outR, n, p) {
        listen(inL, inR, mid, n);
        tracker.push(mid, n);
        if (tracker.voiced) { const f = sr / tracker.period; hz = Math.abs(Math.log2(f / hz)) > 0.3 ? f : hz + (f - hz) * follow; }
        // The fundamental alone, whatever the overtones do.
        only[0].set('lowpass', hz * 1.15, 0.8); only[1].set('lowpass', hz * 1.15, 1.1);
        const cut = hz * (0.55 + (p.tone / 100) * 3.5);
        soft[0].set('lowpass', cut, 0.6); soft[1].set('lowpass', cut, 0.6); block.set('highpass', hz * 1.4, 0.8); smooth.set('lowpass', hz * (2.2 + (p.tone / 100) * 6), 0.7);
        const on = tracker.voiced ? 1 : 0;
        for (let i = 0; i < n; i++) {
          const x = only[1].left(only[0].left(mid[i]));
          size = flush(size + (Math.abs(x) - size) * 0.0015);
          // One turn for every whole swing, at the moment it passes through nothing, so the turn makes no click.
          if (x < -0.3 * size) armed = true; else if (armed && x >= 0) { armed = false; flip = -flip; }
          const g = gate.next(on), a = soft[1].left(soft[0].left(x * flip)) * 2.4 * down.next(p.down / 100) * g, b = smooth.left(block.left(Math.abs(x))) * 2.6 * up.next(p.up / 100) * g, d = dry.next(p.dry / 100);
          outL[i] = inL[i] * d + a + b; outR[i] = inR[i] * d + a + b;
        }
      },
      meter: () => (tracker.voiced ? 69 + 12 * Math.log2(sr / tracker.period / 440) : 0),
    };
  },
};

// --------------------------------------------------------------------------------------------- cabinets

/** In place, forwards; `n` a power of two. */
function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let len = 2; len <= n; len <<= 1) {
    const w = (-2 * Math.PI) / len, half = len >> 1;
    for (let k = 0; k < half; k++) {
      const c = Math.cos(w * k), s = Math.sin(w * k);
      for (let i = k; i < n; i += len) { const j = i + half, a = re[j] * c - im[j] * s, b = re[j] * s + im[j] * c; re[j] = re[i] - a; im[j] = im[i] - b; re[i] += a; im[i] += b; }
    }
  }
}

/** Frequency in Hz, height in dB and sharpness of a hill or a dip. */
type Hill = readonly [number, number, number];
interface Cabinet { name: string; /** Resonance of the box and how strong it is, and slope below it in dB an octave. */ low: number; q: number; slope: number; hills: readonly Hill[]; /** Where the cone stops following, and slope above in dB an octave. */ high: number; fall: number; /** Seconds by which the sound of a second loudspeaker comes later, and its share. */ second: readonly [number, number]; /** Decides the small unevenness of this cone. */ seed: number }

const CABINETS: readonly Cabinet[] = [
  { name: 'Small open, one 10-inch', low: 125, q: 1, slope: 12, hills: [[420, -3, 0.9], [1500, 2, 1], [2700, 5, 1.6], [4000, 3, 2.5]], high: 5600, fall: 26, second: [0, 0], seed: 11 },
  { name: 'Open, two 12-inch', low: 100, q: 0.9, slope: 12, hills: [[350, -2.5, 0.8], [1200, -1.5, 1], [2400, 5, 1.5], [3600, 4, 2.4]], high: 5200, fall: 30, second: [0.00022, 0.35], seed: 23 },
  { name: 'Closed, four 12-inch', low: 85, q: 1.35, slope: 14, hills: [[130, 2.5, 1.2], [420, -4, 0.8], [1700, 2.5, 1.2], [2900, 6, 1.8], [3900, 2, 3]], high: 4700, fall: 36, second: [0.00026, 0.4], seed: 37 },
  { name: 'Closed, dark four 12-inch', low: 78, q: 1.5, slope: 14, hills: [[115, 3, 1.1], [550, -2, 0.8], [1300, 2, 1], [2200, 4, 1.5]], high: 3900, fall: 34, second: [0.00028, 0.4], seed: 53 },
  { name: 'Bass, one 15-inch', low: 48, q: 1.1, slope: 16, hills: [[95, 2.5, 1], [500, -3, 0.8], [1600, 3, 1.3]], high: 3000, fall: 26, second: [0, 0], seed: 71 },
  { name: 'Bass, four 10-inch', low: 58, q: 1.05, slope: 16, hills: [[110, 2, 1], [650, -2, 0.7], [2200, 5, 1.4], [3300, 3, 2]], high: 4600, fall: 22, second: [0.00021, 0.35], seed: 89 },
];
interface Mic { name: string; hills: readonly Hill[]; /** Lift of the lows right in front of the cone, dB. */ near: number; low: number; high: number; fall: number }
const MICS: readonly Mic[] = [
  { name: 'Dynamic', hills: [[300, -1.5, 0.8], [5200, 6, 1.3]], near: 5, low: 65, high: 13000, fall: 14 },
  { name: 'Ribbon', hills: [[1800, 1, 0.6], [4500, -3, 0.8]], near: 8, low: 35, high: 9000, fall: 9 },
  { name: 'Condenser', hills: [[9000, 2.5, 0.9]], near: 3, low: 25, high: 18000, fall: 12 },
];

/** Size of the spectrum a response is worked out in, and its length in seconds. */
const LENGTH = 0.045;
const hill = (hz: number, [f, height, q]: Hill) => { const x = Math.log2(hz / f) * q * 1.4; return height * Math.exp(-x * x); };

/** Makes responses equally loud for a guitar: pink noise from 80 Hz to 6 kHz keeps its level. */
export function evenLoudness(channels: readonly Float32Array[], sr: number): number {
  let power = 0, weight = 0;
  for (const c of channels) {
    const n = 2 ** Math.ceil(Math.log2(Math.max(2048, c.length))), re = new Float64Array(n), im = new Float64Array(n);
    re.set(c); fft(re, im);
    for (let k = 1; k < n / 2; k++) { const f = (k * sr) / n; if (f > 80 && f < 6000) { power += (re[k] * re[k] + im[k] * im[k]) / f; weight += 1 / f; } }
  }
  return power > 1e-12 ? Math.sqrt(weight / power) : 1;
}

/**
 * What a microphone hears of a loudspeaker, as an impulse response. The loudness at each frequency is put
 * together from the box, the cone and the microphone; the timing follows from it, because a loudspeaker
 * is very nearly a minimum-phase system. `position` goes from the middle of the cone (0) to its edge (1),
 * `distance` is in metres. These are original designs, not measurements of products.
 */
export function cabinetResponse(sr: number, cabinet: number, mic: number, position: number, distance: number): Float32Array {
  const c = CABINETS[choice(cabinet, CABINETS.length)], m = MICS[choice(mic, MICS.length)], n = 2 ** Math.ceil(Math.log2(sr * LENGTH * 4)), re = new Float64Array(n), im = new Float64Array(n);
  let s = c.seed; const chance = () => { s = (s * 16807) % 2147483647; return s / 1073741823.5 - 1; };
  for (let i = 0; i < 5; i++) chance();
  // A cone breaks up into many small resonances above 1 kHz. Away from its middle they are weaker.
  const cone: Hill[] = Array.from({ length: 16 }, () => [700 * 2 ** ((chance() + 1) * 1.55), chance() * 2.6, 9 + chance() * 5]);
  const near = m.near * Math.max(0, 1 - Math.log2(1 + distance / 0.05) / 3.5);
  for (let k = 0; k <= n / 2; k++) {
    const f = Math.max(10, (k * sr) / n), r = f / c.low;
    let db = -10 * Math.log10((1 - 1 / (r * r)) ** 2 + 1 / (r * r * c.q * c.q)) * (c.slope / 12);
    db -= (c.fall / 6) * 5 * Math.log10(1 + (f / c.high) ** 4) * 0.6 + Math.max(0, Math.log2(f / (c.high * 2))) * c.fall * 0.25;
    for (const h of c.hills) db += hill(f, h) * (h[0] > 2000 ? 1 - position * 0.55 : 1);
    for (const h of cone) db += hill(f, h) * (1 - position * 0.4);
    // The high end beams straight out of the middle of the cone, and the air takes some with the distance.
    db -= position * 9 * (1 - 1 / (1 + (f / 2600) ** 2)) + distance * 3 * (f / 8000) ** 1.5;
    for (const h of m.hills) db += hill(f, h);
    db += near * (1 / (1 + (f / 210) ** 2)) - 5 * Math.log10(1 + (m.low / f) ** 4) - (m.fall / 12) * 5 * Math.log10(1 + (f / m.high) ** 4);
    re[k] = Math.max(-90, db) * (Math.LN10 / 20);
    if (k && k < n / 2) re[n - k] = re[k];
  }
  // Minimum phase from the loudness alone, by folding the cepstrum.
  fft(re, im);
  for (let k = 0; k < n; k++) { const fold = k === 0 || k === n / 2 ? 1 : k < n / 2 ? 2 : 0; re[k] = (re[k] / n) * fold; im[k] = 0; }
  fft(re, im);
  for (let k = 0; k < n; k++) { const e = Math.exp(re[k]), a = im[k]; re[k] = e * Math.cos(a); im[k] = -e * Math.sin(a); }
  fft(re, im);
  const size = Math.ceil(LENGTH * sr), direct = Float64Array.from({ length: size }, (_, i) => re[i] / n), out = new Float32Array(size);
  // Later arrivals: the loudspeaker next to it, then the floor and the box behind, heard more from further away.
  const arrivals: [number, number][] = [[0, 1]];
  if (c.second[1]) arrivals.push([c.second[0] / (1 + distance * 3), c.second[1] * Math.min(1, 0.25 + distance * 2)]);
  if (distance > 0.02) { const floor = 0.45, path = Math.hypot(distance, 2 * floor); arrivals.push([(path - distance) / 343, 0.45 * (distance / path)], [0.0061, 0.12 * Math.min(1, distance)], [0.0113, 0.09 * Math.min(1, distance)]); }
  for (const [late, level] of arrivals) {
    const d = late * sr, whole = Math.floor(d), part = d - whole;
    for (let i = 0; i + whole < size; i++) out[i + whole] += level * (direct[i] * (1 - part) + (i ? direct[i - 1] : 0) * part);
  }
  for (let i = 0, fade = Math.round(size / 4); i < fade; i++) out[size - 1 - i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / fade);
  const g = evenLoudness([out], sr);
  for (let i = 0; i < size; i++) out[i] *= g;
  return out;
}

/** The longest response taken from a file, in seconds. */
const LONGEST = 1;

export const cabFx: NativeEffect = {
  id: 'cab', name: 'Cabinet', category: 'Guitar and bass',
  about: 'A loudspeaker and the microphone in front of it. Load an impulse response of your own to use that instead of the built-in cabinet and microphone.',
  asset: 'Impulse response',
  params: [
    { id: 'cabinet', name: 'Cabinet', min: 0, max: CABINETS.length - 1, def: 1, unit: '', options: CABINETS.map((c) => c.name) },
    { id: 'mic', name: 'Microphone', min: 0, max: MICS.length - 1, def: 0, unit: '', options: MICS.map((m) => m.name) },
    { id: 'position', name: 'Towards the edge', min: 0, max: 100, def: 30, unit: '%' },
    { id: 'distance', name: 'Distance (cm)', min: 0, max: 100, def: 4, unit: '' },
    { id: 'lowcut', name: 'Low cut', min: 20, max: 500, def: 60, unit: 'Hz', scale: 'log' },
    { id: 'highcut', name: 'High cut', min: 1500, max: 20000, def: 12000, unit: 'Hz', scale: 'log' },
    { id: 'level', name: 'Level', min: -24, max: 12, def: 0, unit: 'dB' },
  ],
  presets: [
    { name: 'Clean combo', params: { cabinet: 1, mic: 0, position: 35, distance: 4 } },
    { name: 'Rock stack', params: { cabinet: 2, mic: 0, position: 25, distance: 3, lowcut: 75 } },
    { name: 'Smooth lead', params: { cabinet: 3, mic: 1, position: 30, distance: 10 } },
    { name: 'In the room', params: { cabinet: 1, mic: 2, position: 40, distance: 80 } },
    { name: 'Deep bass', params: { cabinet: 4, mic: 0, position: 40, distance: 6, lowcut: 30 } },
    { name: 'Punchy bass', params: { cabinet: 5, mic: 2, position: 30, distance: 8, lowcut: 35 } },
  ],
  tail: () => 0.1,
  build(ctx, first, file) {
    const input = ctx.createGain(), low = ctx.createBiquadFilter(), high = ctx.createBiquadFilter(), output = ctx.createGain();
    low.type = 'highpass'; high.type = 'lowpass'; low.Q.value = high.Q.value = -3.01;
    low.connect(high).connect(output);
    const own = file ? trimmed(ctx, file) : null;
    const shape = (p: Params) => [p.cabinet, p.mic, p.position, p.distance].join();
    const buffer = (p: Params) => { if (own) return own; const r = cabinetResponse(ctx.sampleRate, p.cabinet, p.mic, p.position / 100, p.distance / 100), b = ctx.createBuffer(1, r.length, ctx.sampleRate); b.getChannelData(0).set(r); return b; };
    const start = (p: Params) => { const c = ctx.createConvolver(), g = ctx.createGain(); c.normalize = false; c.buffer = buffer(p); input.connect(c).connect(g).connect(low); return { c, g }; };
    let p: Record<string, number> = { ...first }, now = start(p), made = shape(p), timer: ReturnType<typeof setTimeout> | undefined;
    const drop = (x: typeof now) => { input.disconnect(x.c); x.c.disconnect(); x.g.disconnect(); };
    low.frequency.value = p.lowcut; high.frequency.value = p.highcut; output.gain.value = dbToGain(p.level);
    /** Fades from one response to the next. */
    const change = () => {
      timer = undefined;
      if (own || shape(p) === made) return;
      const before = now, t = ctx.currentTime;
      made = shape(p); now = start(p);
      now.g.gain.setValueAtTime(0, t); now.g.gain.linearRampToValueAtTime(1, t + 0.03);
      before.g.gain.cancelScheduledValues(t); before.g.gain.setValueAtTime(1, t); before.g.gain.linearRampToValueAtTime(0, t + 0.03);
      setTimeout(() => drop(before), 200);
    };
    return {
      input, output,
      update(next, time) {
        // Values that automation is moving are left out.
        p = { ...p, ...next };
        if (next.lowcut !== undefined) low.frequency.setTargetAtTime(next.lowcut, time, 0.01);
        if (next.highcut !== undefined) high.frequency.setTargetAtTime(next.highcut, time, 0.01);
        if (next.level !== undefined) output.gain.setTargetAtTime(dbToGain(next.level), time, 0.01);
        // A knob that is being turned asks for many responses; the newest is made some twelve times a second, always after the last fade has ended.
        if (!own && shape(p) !== made) timer ??= setTimeout(change, 80);
      },
      automatable: { lowcut: low.frequency, highcut: high.frequency },
      dispose() { clearTimeout(timer); drop(now); for (const n of [input, low, high]) n.disconnect(); },
    };
  },
};

/** The user's response: from its first sound on, no longer than it needs to be, and as loud as the built-in ones. */
function trimmed(ctx: BaseAudioContext, file: AudioBuffer): AudioBuffer {
  const channels = Array.from({ length: Math.min(2, file.numberOfChannels) }, (_, i) => file.getChannelData(i));
  let peak = 0; for (const c of channels) for (const v of c) peak = Math.max(peak, Math.abs(v));
  let from = 0; while (from < file.length - 1 && channels.every((c) => Math.abs(c[from]) < peak * 0.01)) from++;
  from = Math.max(0, from - 8);
  const length = Math.max(1, Math.min(file.length - from, Math.round(LONGEST * file.sampleRate))), out = ctx.createBuffer(channels.length, length, file.sampleRate);
  const cut = channels.map((c) => c.slice(from, from + length)), fade = Math.min(length >> 2, Math.round(0.05 * file.sampleRate));
  const g = evenLoudness(cut, file.sampleRate);
  cut.forEach((c, k) => { const d = out.getChannelData(k); for (let i = 0; i < length; i++) d[i] = c[i] * g * (from + length < file.length && i > length - fade ? (length - i) / fade : 1); });
  return out;
}
