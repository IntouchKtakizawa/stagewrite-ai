// Echoes: a stereo delay, ping-pong and slapback.
import { Biquad, CHUNK, DelayLine, Knob, Phase, sine, Smooth } from '../dsp';
import type { KernelEffect, ParamDef, Params } from '../types';

const LONGEST = 2;

/** Reads a delay line at a time that can change. The old and the new time are blended, so turning the knob neither clicks nor bends the pitch. */
class Tap {
  private from = -1; private to = -1; private share = 1; private rate: number;
  constructor(sampleRate: number) { this.rate = 1 / (0.04 * sampleRate); }
  read(line: DelayLine, samples: number): number {
    if (this.to < 0) this.from = this.to = samples;
    if (this.share >= 1 && samples !== this.to) { this.from = this.to; this.to = samples; this.share = 0; }
    if (this.share >= 1) return line.tap(this.to);
    this.share += this.rate;
    const a = line.tap(this.from), b = line.tap(this.to);
    return a + (b - a) * Math.min(1, this.share);
  }
}
/** Read before writing, so the last sample written is already one late. */
const samplesOf = (ms: number, sr: number) => Math.max(0, Math.round((ms / 1000) * sr) - 1);

/** Seconds until echoes are 60 dB down. */
const ring = (ms: number, feedback: number) => (ms / 1000) * (feedback > 0 ? 1 + Math.log(0.001) / Math.log(feedback / 100) : 1) + 0.05;

const TONE: ParamDef[] = [
  { id: 'lowcut', name: 'Low cut', min: 20, max: 2000, def: 100, unit: 'Hz', scale: 'log', group: 'Echoes' },
  { id: 'highcut', name: 'High cut', min: 500, max: 20000, def: 8000, unit: 'Hz', scale: 'log', group: 'Echoes' },
];
const mixOf = (def: number): ParamDef => ({ id: 'mix', name: 'Mix', min: 0, max: 100, def, unit: '%' });

/** Every trip round darkens and thins the echoes, as tape and old boxes did. */
class Tone {
  private lo: Biquad; private hi: Biquad; private sr: number; private low: Knob; private high: Knob;
  constructor(sampleRate: number) { this.sr = sampleRate; this.lo = new Biquad(sampleRate); this.hi = new Biquad(sampleRate); this.low = new Knob(sampleRate, true); this.high = new Knob(sampleRate, true); }
  set(p: Params) { this.lo.set('highpass', this.low.next(p.lowcut)); this.hi.set('lowpass', Math.min(this.high.next(p.highcut), this.sr * 0.45)); }
  left(x: number) { return this.hi.left(this.lo.left(x)); }
  right(x: number) { return this.hi.right(this.lo.right(x)); }
}

export const delayFx: KernelEffect = {
  id: 'delay', name: 'Stereo delay', category: 'Reverb and delay', about: 'Echoes with a time for each side.',
  params: [
    { id: 'left', name: 'Left time', min: 1, max: LONGEST * 1000, def: 375, unit: 'ms', scale: 'log' },
    { id: 'right', name: 'Right time', min: 1, max: LONGEST * 1000, def: 500, unit: 'ms', scale: 'log' },
    { id: 'feedback', name: 'Feedback', min: 0, max: 95, def: 35, unit: '%' },
    { id: 'cross', name: 'Cross-feed', min: 0, max: 100, def: 0, unit: '%' },
    ...TONE, mixOf(25),
  ],
  presets: [
    { name: 'Quarter notes at 120', params: { left: 500, right: 500, feedback: 35 } },
    { name: 'Dotted eighths at 120', params: { left: 375, right: 375, feedback: 40 } },
    { name: 'Wide eighths at 120', params: { left: 250, right: 375, feedback: 30, cross: 30 } },
    { name: 'Dark and long', params: { left: 600, right: 640, feedback: 65, cross: 25, highcut: 2600, lowcut: 180 } },
    { name: 'Doubling', params: { left: 18, right: 27, feedback: 0, highcut: 14000, mix: 40 } },
    { name: 'For sending to', params: { mix: 100 } },
  ],
  tail: (p) => ring(Math.max(p.left, p.right), p.feedback),
  create(sr) {
    const l = new DelayLine(LONGEST * sr), r = new DelayLine(LONGEST * sr), tl = new Tap(sr), tr = new Tap(sr), tone = new Tone(sr), fb = new Smooth(sr), cross = new Smooth(sr), wet = new Smooth(sr);
    return {
      process(inL, inR, outL, outR, n, p) {
        const dl = samplesOf(p.left, sr), dr = samplesOf(p.right, sr);
        for (let i = 0; i < n; i++) {
          if (i % CHUNK === 0) tone.set(p);
          const a = tone.left(tl.read(l, dl)), b = tone.right(tr.read(r, dr)), f = fb.next(p.feedback / 100), c = cross.next(p.cross / 100), m = wet.next(p.mix / 100);
          l.write(inL[i] + (a + (b - a) * c) * f); r.write(inR[i] + (b + (a - b) * c) * f);
          outL[i] = inL[i] + (a - inL[i]) * m; outR[i] = inR[i] + (b - inR[i]) * m;
        }
      },
    };
  },
};

export const pingpongFx: KernelEffect = {
  id: 'pingpong', name: 'Ping-pong delay', category: 'Reverb and delay', about: 'Echoes that jump from side to side.',
  params: [
    { id: 'time', name: 'Time', min: 10, max: LONGEST * 1000, def: 250, unit: 'ms', scale: 'log' },
    { id: 'feedback', name: 'Feedback', min: 0, max: 95, def: 50, unit: '%' },
    { id: 'width', name: 'Width', min: 0, max: 100, def: 100, unit: '%' },
    { id: 'first', name: 'First echo', min: 0, max: 1, def: 0, unit: '', options: ['Left', 'Right'] },
    ...TONE, mixOf(25),
  ],
  presets: [
    { name: 'Eighths at 120', params: { time: 250 } },
    { name: 'Dotted eighths at 120', params: { time: 375, feedback: 45 } },
    { name: 'Sixteenths at 120', params: { time: 125, feedback: 60 } },
    { name: 'Far away', params: { time: 480, feedback: 70, highcut: 2400, lowcut: 250, mix: 30 } },
    { name: 'For sending to', params: { mix: 100 } },
  ],
  tail: (p) => ring(p.time, p.feedback),
  create(sr) {
    const one = new DelayLine(LONGEST * sr), two = new DelayLine(LONGEST * sr), ta = new Tap(sr), tb = new Tap(sr), tone = new Tone(sr), fb = new Smooth(sr), side = new Smooth(sr), wet = new Smooth(sr);
    return {
      process(inL, inR, outL, outR, n, p) {
        const d = samplesOf(p.time, sr);
        for (let i = 0; i < n; i++) {
          if (i % CHUNK === 0) tone.set(p);
          const a = tone.left(ta.read(one, d)), b = tone.right(tb.read(two, d)), f = fb.next(p.feedback / 100), m = wet.next(p.mix / 100);
          // 0.5: all left. -0.5: all right. In between they come together in the middle.
          const w = side.next((p.width / 200) * (p.first >= 0.5 ? -1 : 1));
          one.write((inL[i] + inR[i]) / 2 + b * f); two.write(a * f);
          outL[i] = inL[i] * (1 - m) + (a * (0.5 + w) + b * (0.5 - w)) * m; outR[i] = inR[i] * (1 - m) + (a * (0.5 - w) + b * (0.5 + w)) * m;
        }
      },
    };
  },
};

export const slapbackFx: KernelEffect = {
  id: 'slapback', name: 'Slapback', category: 'Reverb and delay', about: 'One short echo, as from an old tape machine. Good on vocals and guitar.',
  params: [
    { id: 'time', name: 'Time', min: 30, max: 250, def: 115, unit: 'ms' },
    { id: 'repeats', name: 'Repeats', min: 0, max: 60, def: 8, unit: '%' },
    { id: 'spread', name: 'Spread', min: 0, max: 30, def: 0, unit: 'ms' },
    { id: 'wobble', name: 'Wobble', min: 0, max: 100, def: 15, unit: '%' },
    { id: 'lowcut', name: 'Low cut', min: 20, max: 2000, def: 140, unit: 'Hz', scale: 'log' },
    { id: 'highcut', name: 'High cut', min: 500, max: 20000, def: 4500, unit: 'Hz', scale: 'log' },
    mixOf(28),
  ],
  presets: [
    { name: 'Rockabilly vocal', params: { time: 130, repeats: 10, mix: 32 } },
    { name: 'Tight guitar', params: { time: 80, repeats: 0, highcut: 6000, mix: 25 } },
    { name: 'Wide double', params: { time: 38, repeats: 0, spread: 14, wobble: 40, highcut: 9000, mix: 35 } },
  ],
  tail: (p) => ring(p.time + p.spread + 1, p.repeats),
  create(sr) {
    const l = new DelayLine(0.3 * sr), r = new DelayLine(0.3 * sr), tone = new Tone(sr), time = new Smooth(sr, 0.08), spread = new Smooth(sr, 0.08), fb = new Smooth(sr), wob = new Smooth(sr), wet = new Smooth(sr), slow = new Phase(sr), quick = new Phase(sr);
    return {
      process(inL, inR, outL, outR, n, p) {
        for (let i = 0; i < n; i++) {
          if (i % CHUNK === 0) tone.set(p);
          // Up to a millisecond of drift. The time itself glides, as a tape machine speeds up and slows down.
          const drift = wob.next(p.wobble / 100) * (0.8 * sine(slow.next(0.7)) + 0.12 * sine(quick.next(6.1))) * 0.001 * sr;
          const d = (time.next(p.time) / 1000) * sr - 1 + drift, s = (spread.next(p.spread) / 1000) * sr;
          const a = tone.left(l.curve(d)), b = tone.right(r.curve(d + s)), f = fb.next(p.repeats / 100), m = wet.next(p.mix / 100);
          l.write(inL[i] + a * f); r.write(inR[i] + b * f);
          outL[i] = inL[i] + (a - inL[i]) * m; outR[i] = inR[i] + (b - inR[i]) * m;
        }
      },
    };
  },
};
