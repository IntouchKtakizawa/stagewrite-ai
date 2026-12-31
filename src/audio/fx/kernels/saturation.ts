// Effects that bend the wave. Those with a smooth or a hard curve run at four times the sample rate,
// and their dry signal waits as long as that takes. The bitcrusher does not: what folds back there is
// the sound people want from it.
import { Biquad, CHUNK, DelayLine, dbToGain, flush, Knob, Noise, Phase, sine, Smooth } from '../dsp';
import { oversampleLatency, Oversampler } from '../oversample';
import type { KernelEffect, ParamDef, Params } from '../types';

const OVER = 4;
const LATE = oversampleLatency(OVER);
/** A sine that peaks here keeps its level whatever the drive, so turning up the drive is not just turning up. */
const STEADY = 0.25;

const DRIVE = (max: number, def: number): ParamDef => ({ id: 'drive', name: 'Drive', min: 0, max, def, unit: 'dB' });
const LEVEL: ParamDef = { id: 'level', name: 'Output', min: -24, max: 24, def: 0, unit: 'dB' };
const MIX: ParamDef = { id: 'mix', name: 'Mix', min: 0, max: 100, def: 100, unit: '%' };

/** How a wave is bent, and the area under that curve. */
interface Bend { curve(x: number): number; area(x: number): number }
const lnCosh = (x: number) => { const a = Math.abs(x); return a + Math.log1p(Math.exp(-2 * a)) - Math.LN2; };
const valve: Bend = { curve: Math.tanh, area: lnCosh };
/** Bends sooner and more gently than tanh, with almost only odd overtones, as magnetic tape does. */
const magnetic: Bend = { curve: (x) => x / Math.sqrt(1 + x * x), area: (x) => Math.sqrt(1 + x * x) };
/** Diodes: straight for quiet sounds, and one side gives in a little before the other. */
const UNEVEN = 0.82;
const diodes: Bend = { curve: (x) => (x > 0 ? Math.tanh(x) : Math.tanh(x * UNEVEN) / UNEVEN), area: (x) => (x > 0 ? lnCosh(x) : lnCosh(x * UNEVEN) / UNEVEN ** 2) };
/** A cubic corner between straight and flat. */
const corner: Bend = { curve: (x) => (x > 1.5 ? 1 : x < -1.5 ? -1 : x - (4 / 27) * x * x * x), area: (x) => { const a = Math.abs(x); return a > 1.5 ? a - 0.5625 : (x * x) / 2 - (x * x * x * x) / 27; } };

interface Colour {
  bend: Bend;
  /** Sets the filters, every CHUNK samples. */
  set(p: Params): void;
  /** How far the wave is pushed off centre. */
  push?(p: Params): number;
  before?: Biquad[];
  after?: Biquad[];
}
/** What all of them share: filter, drive, bend at the higher rate, filter, level and mix. */
function bender(sr: number, c: Colour, light = false) {
  const times = light ? 2 : OVER;
  const { curve, area } = c.bend, last = new Float64Array(2), kept = [new Float64Array(128), new Float64Array(128)];
  const os = [new Oversampler(times, OVER), new Oversampler(times, OVER)], dry = [new DelayLine(LATE + 1), new DelayLine(LATE + 1)], buf = [new Float64Array(128), new Float64Array(128)];
  const gain = new Smooth(sr), push = new Smooth(sr / 128, 0.02), level = new Smooth(sr), wet = new Smooth(sr), before = c.before ?? [], after = c.after ?? [];
  // A curve that is not the same both ways leaves a constant behind.
  const block = new Biquad(sr); block.set('highpass', 8);
  let was = NaN;
  return (inL: Float32Array, inR: Float32Array, outL: Float32Array, outR: Float32Array, n: number, p: Params) => {
    const off = push.next(c.push?.(p) ?? 0), g = dbToGain(p.drive), rest = curve(off);
    if (Number.isNaN(was)) was = last[0] = last[1] = off;
    const makeup = (STEADY / Math.max(0.02, (Math.abs(curve(STEADY * g + off) - rest) + Math.abs(curve(off - STEADY * g) - rest)) / 2)) * dbToGain(p.level);
    for (let i = 0; i < n; i++) {
      if (i % CHUNK === 0) c.set(p);
      let l = inL[i], r = inR[i];
      dry[0].write(l); dry[1].write(r);
      kept[0][i] = dry[0].tap(LATE); kept[1][i] = dry[1].tap(LATE);
      for (const f of before) { l = f.left(l); r = f.right(r); }
      const k = gain.next(g);
      buf[0][i] = l * k; buf[1][i] = r * k;
    }
    for (let ch = 0; ch < 2; ch++) {
      const o = os[ch], { data } = o;
      o.raise(buf[ch], n);
      // Silence must stay silence while the bias moves, so what the push alone gives is taken away again.
      const from = curve(was), step = 1 / (n * times);
      // Instead of the curve at each sample, its average between this sample and the last: that is the area
      // between them over their distance. It takes most of the overtones that are too high even for the
      // higher rate, and costs an eighth of a sample of delay.
      let x0 = last[ch], a0 = area(x0);
      for (let i = 0; i < n * times; i++) {
        const x1 = data[i] + was + (off - was) * i * step, a1 = area(x1), d = x1 - x0;
        data[i] = (d > 1e-4 || d < -1e-4 ? (a1 - a0) / d : curve((x0 + x1) / 2)) - (from + (rest - from) * i * step);
        x0 = x1; a0 = a1;
      }
      last[ch] = x0;
      o.lower(buf[ch], n);
    }
    for (let i = 0; i < n; i++) {
      let l = block.left(buf[0][i]), r = block.right(buf[1][i]);
      const k = level.next(makeup), m = wet.next(p.mix / 100);
      l *= k; r *= k;
      for (const f of after) { l = f.left(l); r = f.right(r); }
      const x = kept[0][i], y = kept[1][i];
      outL[i] = x + (l - x) * m; outR[i] = y + (r - y) * m;
    }
    was = off;
  };
}

export const tapeFx: KernelEffect = {
  id: 'tape', name: 'Tape', category: 'Saturation', about: 'Rounds off peaks and warms the sound. Highs give in before lows, and the lowest notes get a little bump.',
  params: [
    DRIVE(30, 8),
    { id: 'speed', name: 'Speed', min: 0, max: 2, def: 1, unit: '', options: ['7.5 ips', '15 ips', '30 ips'] },
    { id: 'bump', name: 'Low bump', min: 0, max: 6, def: 1.5, unit: 'dB' },
    LEVEL, MIX,
  ],
  presets: [
    { name: 'Warm mix', params: { drive: 5, speed: 2, bump: 1 } },
    { name: 'Thick drums', params: { drive: 15, speed: 1, bump: 2.5 } },
    { name: 'Dark cassette', params: { drive: 18, speed: 0, bump: 3.5 } },
  ],
  latency: () => LATE,
  create(sr, light) {
    const lift = new Biquad(sr), drop = new Biquad(sr), head = new Biquad(sr), gap = new Biquad(sr), top = sr * 0.45, bump = new Knob(sr), headHz = new Knob(sr, true), gapHz = new Knob(sr, true);
    return { process: bender(sr, { bend: magnetic, before: [lift], after: [drop, head, gap], set(p) {
      const s = Math.round(p.speed);
      // Recording lifts the highs and playback lowers them again. In between, they reach the limits of the tape first.
      lift.set('highshelf', 3500, Math.SQRT1_2, 5); drop.set('highshelf', 3500, Math.SQRT1_2, -5);
      head.set('peak', headHz.next(s === 0 ? 55 : s === 1 ? 80 : 120), 0.9, bump.next(p.bump)); gap.set('lowpass', Math.min(top, gapHz.next(s === 0 ? 11000 : s === 1 ? 17000 : 22000)), 0.6);
    } }, light) };
  },
};

export const tubeFx: KernelEffect = {
  id: 'tube', name: 'Tube', category: 'Saturation', about: 'Warmth from a valve pushed off centre, which adds even overtones.',
  params: [
    DRIVE(36, 10),
    { id: 'bias', name: 'Bias', min: 0, max: 100, def: 45, unit: '%' },
    { id: 'tone', name: 'Tone', min: -12, max: 12, def: 0, unit: 'dB' },
    LEVEL, MIX,
  ],
  presets: [
    { name: 'Vocal warmth', params: { drive: 7, bias: 55, mix: 70 } },
    { name: 'Bass growl', params: { drive: 20, bias: 40, tone: 2 } },
    { name: 'Pushed hard', params: { drive: 28, bias: 25, tone: -2 } },
  ],
  latency: () => LATE,
  create(sr, light) {
    const tone = new Biquad(sr), t = new Knob(sr, false, 0.08);
    return { process: bender(sr, { bend: valve, after: [tone], set(p) { tone.set('highshelf', 2500, 0.6, t.next(p.tone)); }, push: (p) => (p.bias / 100) * 0.9 }, light) };
  },
};

/** One knob from dark to bright: a low-pass that opens. */
const TONE: ParamDef = { id: 'tone', name: 'Tone', min: 500, max: 16000, def: 4500, unit: 'Hz', scale: 'log' };
const openTo = (f: Biquad, sr: number) => { const k = new Knob(sr, true); return (p: Params) => f.set('lowpass', Math.min(sr * 0.45, k.next(p.tone))); };

export const overdriveFx: KernelEffect = {
  id: 'overdrive', name: 'Overdrive', category: 'Saturation', about: 'Smooth and singing, with tight lows. Answers to how hard you play.',
  params: [
    DRIVE(45, 20),
    { ...TONE, def: 3800 },
    { id: 'tight', name: 'Tight', min: 20, max: 1000, def: 350, unit: 'Hz', scale: 'log' },
    LEVEL, MIX,
  ],
  presets: [
    { name: 'Edge of breakup', params: { drive: 12, tone: 5000 } },
    { name: 'Lead', params: { drive: 32, tone: 3500, tight: 500 } },
    { name: 'Dirty bass', params: { drive: 24, tone: 2500, tight: 200, mix: 55 } },
  ],
  latency: () => LATE,
  create(sr, light) {
    // One pole's worth of low cut: lows are held back, not removed.
    const cut = new Biquad(sr), tone = new Biquad(sr), open = openTo(tone, sr), tight = new Knob(sr, true);
    return { process: bender(sr, { bend: diodes, before: [cut], after: [tone], set(p) { cut.set('lowshelf', tight.next(p.tight), 0.6, -14); open(p); } }, light) };
  },
};

export const distortionFx: KernelEffect = {
  id: 'distortion', name: 'Distortion', category: 'Saturation', about: 'Dense and hard, for heavy guitars and broken drums.',
  params: [
    DRIVE(60, 34),
    { ...TONE, def: 5500 },
    { id: 'mids', name: 'Mids', min: -15, max: 15, def: 0, unit: 'dB' },
    LEVEL, MIX,
  ],
  presets: [
    { name: 'Crunch', params: { drive: 24, tone: 5500, mids: 3 } },
    { name: 'Scooped', params: { drive: 44, tone: 6500, mids: -9 } },
    { name: 'Drum bus dirt', params: { drive: 26, tone: 9000, mix: 30 } },
  ],
  latency: () => LATE,
  create(sr, light) {
    const cut = new Biquad(sr), mids = new Biquad(sr), tone = new Biquad(sr), open = openTo(tone, sr), m = new Knob(sr);
    return { process: bender(sr, { bend: corner, before: [cut], after: [mids, tone], set(p) { cut.set('highpass', 70, 0.6); mids.set('peak', 700, 0.7, m.next(p.mids)); open(p); } }, light) };
  },
};

export const fuzzFx: KernelEffect = {
  id: 'fuzz', name: 'Fuzz', category: 'Saturation', about: 'Square, woolly and uneven. Notes splutter as they die away.',
  params: [
    { ...DRIVE(60, 40), min: 10 },
    { ...TONE, def: 3200 },
    { id: 'starve', name: 'Starve', min: 0, max: 100, def: 25, unit: '%' },
    LEVEL, MIX,
  ],
  presets: [
    { name: 'Sixties', params: { drive: 38, tone: 3600, starve: 20 } },
    { name: 'Dying battery', params: { drive: 26, tone: 2800, starve: 85 } },
    { name: 'Wall of wool', params: { drive: 56, tone: 1800, starve: 10 } },
  ],
  latency: () => LATE,
  create(sr, light) {
    const cut = new Biquad(sr), tone = new Biquad(sr), open = openTo(tone, sr), starve = new Knob(sr);
    let dead = 0;
    // Two starved transistors: nothing until the wave is big enough, then flat almost at once, and unevenly.
    const under = (u: number, flat: number) => (u <= 0 ? 0 : u < flat ? (u * u) / 2 : flat * u - (flat * flat) / 2);
    const bend: Bend = { curve: (x) => (x > dead ? Math.min(1, x - dead) : x < -dead ? Math.max(-0.62, x + dead) : 0), area: (x) => (x > 0 ? under(x - dead, 1) : under(-x - dead, 0.62)) };
    return { process: bender(sr, { bend, before: [cut], after: [tone], set(p) { cut.set('highpass', 40, 0.6); open(p); dead = 0.02 + (starve.next(p.starve) / 100) * 0.5; } }, light) };
  },
};

export const bitcrusherFx: KernelEffect = {
  id: 'bitcrusher', name: 'Bitcrusher', category: 'Saturation', about: 'Fewer bits and a lower sample rate, as in early samplers and game consoles.',
  params: [
    { id: 'bits', name: 'Bits', min: 1, max: 16, def: 8, unit: '' },
    { id: 'rate', name: 'Sample rate', min: 500, max: 48000, def: 12000, unit: 'Hz', scale: 'log' },
    { id: 'smooth', name: 'Smoothing', min: 0, max: 1, def: 0, unit: '', options: ['Off', 'On'] },
    MIX,
  ],
  presets: [
    { name: 'Early sampler', params: { bits: 12, rate: 26000, smooth: 1 } },
    { name: 'Game console', params: { bits: 4, rate: 11000 } },
    { name: 'Wrecked', params: { bits: 3, rate: 3000 } },
  ],
  create(sr) {
    const wet = new Smooth(sr), bits = new Smooth(sr), soft = new Smooth(sr), lp = [new Biquad(sr), new Biquad(sr)];
    let clock = 1, l = 0, r = 0;
    return {
      process(inL, inR, outL, outR, n, p) {
        const step = Math.min(1, p.rate / sr);
        for (const f of lp) f.set('lowpass', Math.min(sr * 0.45, p.rate * 0.42));
        for (let i = 0; i < n; i++) {
          const size = 2 ** (bits.next(p.bits) - 1);
          clock += step;
          if (clock >= 1) { clock -= 1; l = Math.round(inL[i] * size) / size; r = Math.round(inR[i] * size) / size; }
          const a = lp[1].left(lp[0].left(l)), b = lp[1].right(lp[0].right(r)), s = soft.next(p.smooth), m = wet.next(p.mix / 100);
          outL[i] = inL[i] + (l + (a - l) * s - inL[i]) * m; outR[i] = inR[i] + (r + (b - r) * s - inR[i]) * m;
        }
      },
    };
  },
};

/** Tape and records run around this delay, which never changes. */
const DRIFT_CENTRE = 0.008;
export const lofiFx: KernelEffect = {
  id: 'lofi', name: 'Lo-fi', category: 'Saturation', about: 'A worn tape or an old record: unsteady pitch, hiss, crackle and lost highs and lows.',
  params: [
    { id: 'wow', name: 'Wow', min: 0, max: 100, def: 35, unit: '%' },
    { id: 'flutter', name: 'Flutter', min: 0, max: 100, def: 25, unit: '%' },
    { id: 'hiss', name: 'Hiss', min: 0, max: 100, def: 20, unit: '%' },
    { id: 'crackle', name: 'Crackle', min: 0, max: 100, def: 15, unit: '%' },
    { id: 'lowcut', name: 'Low cut', min: 20, max: 1000, def: 120, unit: 'Hz', scale: 'log' },
    { id: 'highcut', name: 'High cut', min: 1000, max: 20000, def: 6500, unit: 'Hz', scale: 'log' },
    { id: 'mono', name: 'Narrow', min: 0, max: 100, def: 40, unit: '%' },
    MIX,
  ],
  presets: [
    { name: 'Study beats', params: { wow: 45, flutter: 20, hiss: 18, crackle: 30, highcut: 5500 } },
    { name: 'Worn cassette', params: { wow: 60, flutter: 55, hiss: 45, crackle: 0, highcut: 7500, lowcut: 60 } },
    { name: 'Old radio', params: { wow: 5, flutter: 5, hiss: 40, crackle: 20, lowcut: 450, highcut: 3000, mono: 100 } },
    { name: 'Only the wobble', params: { hiss: 0, crackle: 0, lowcut: 20, highcut: 20000, mono: 0 } },
  ],
  latency: (sr) => Math.round(DRIFT_CENTRE * sr),
  create(sr) {
    const late = Math.round(DRIFT_CENTRE * sr), l = new DelayLine(late * 2 + 4), r = new DelayLine(late * 2 + 4), slow = new Phase(sr), slower = new Phase(sr, 0.3), quick = new Phase(sr), lo = new Biquad(sr), hi = [new Biquad(sr), new Biquad(sr)];
    const wow = new Smooth(sr, 0.05), flutter = new Smooth(sr, 0.05), hiss = new Smooth(sr), crackle = new Smooth(sr), narrow = new Smooth(sr), wet = new Smooth(sr), noise = new Noise(4242), pops = new Noise(977), hush = new Biquad(sr), lowHz = new Knob(sr, true), highHz = new Knob(sr, true);
    hush.set('highshelf', 3000, Math.SQRT1_2, -8);
    let pop = 0, popSide = 0;
    // At full, wow bends the pitch by about 1.5% and flutter by about 0.6%.
    const wide = (0.015 / (2 * Math.PI * 0.55)) * sr, fine = (0.006 / (2 * Math.PI * 7.3)) * sr;
    return {
      process(inL, inR, outL, outR, n, p) {
        for (let i = 0; i < n; i++) {
          if (i % CHUNK === 0) { const top = Math.min(sr * 0.45, highHz.next(p.highcut)); lo.set('highpass', lowHz.next(p.lowcut)); hi[0].set('lowpass', top); hi[1].set('lowpass', top); }
          l.write(inL[i]); r.write(inR[i]);
          const d = late + wow.next(p.wow / 100) * wide * (0.75 * sine(slow.next(0.55)) + 0.25 * sine(slower.next(0.83))) + flutter.next(p.flutter / 100) * fine * sine(quick.next(7.3));
          const h = hiss.next(p.hiss / 100) ** 2 * 0.03, c = crackle.next(p.crackle / 100);
          // Dust comes at random, now louder, now softer, and each speck is over in a moment.
          if (pops.next() < (c * 14) / sr) { pop = (pops.next() * 2 - 1) * 0.35 * c * pops.next(); popSide = pops.next(); }
          pop = flush(pop * 0.82);
          let a = l.curve(d) + hush.left((noise.next() * 2 - 1) * h) + pop * (1 - popSide * 0.7), b = r.curve(d) + hush.right((noise.next() * 2 - 1) * h) + pop * (0.3 + popSide * 0.7);
          const side = ((a - b) / 2) * narrow.next(p.mono / 100); a -= side; b += side;
          a = hi[1].left(hi[0].left(lo.left(a))); b = hi[1].right(hi[0].right(lo.right(b)));
          const m = wet.next(p.mix / 100), x = l.tap(late), y = r.tap(late);
          outL[i] = x + (a - x) * m; outR[i] = y + (b - y) * m;
        }
      },
    };
  },
};
