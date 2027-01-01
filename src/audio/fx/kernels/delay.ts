// Echoes: a stereo delay, ping-pong, slapback and a tape delay.
import { Biquad, CHUNK, dbToGain, DelayLine, Knob, Phase, sine, Smooth } from '../dsp';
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

/** As magnetic tape: straight while quiet, flat when loud. And the area under that curve. */
const bend = (x: number) => x / Math.sqrt(1 + x * x), areaOf = (x: number) => Math.sqrt(1 + x * x);
/** Bends the wave by its average between two samples, which keeps most of what would fold back. Quiet sound passes at the level it had, so going round can never make it grow. */
class Magnet {
  private last = 0; private area = 1;
  next(x: number, drive: number): number {
    const v = x * drive, a = areaOf(v), d = v - this.last, y = (d > 1e-4 || d < -1e-4 ? (a - this.area) / d : bend((v + this.last) / 2)) / drive;
    this.last = v; this.area = a;
    return y;
  }
}
/** Peak of a sound of usual level. The echoes of one keep half of what the saturation takes from it. */
const USUAL = 0.25;
/** The tape runs at most twice as fast, and never slower than half speed, while the time is turned. */
const FASTEST = 1, SLOWEST = 0.5;

export const tapedelayFx: KernelEffect = {
  id: 'tapedelay', name: 'Tape delay', category: 'Reverb and delay', about: 'Repeats from a loop of tape: each one is duller, thinner and rougher than the last, and the pitch wavers. Turning the time bends the pitch, as it does on the machine.',
  params: [
    { id: 'time', name: 'Time', min: 10, max: LONGEST * 1000, def: 375, unit: 'ms', scale: 'log' },
    { id: 'feedback', name: 'Feedback', min: 0, max: 98, def: 45, unit: '%' },
    { id: 'width', name: 'Ping-pong width', min: 0, max: 100, def: 0, unit: '%' },
    { id: 'drive', name: 'Saturation', min: 0, max: 24, def: 8, unit: 'dB', group: 'Tape' },
    { id: 'wow', name: 'Wow', min: 0, max: 100, def: 25, unit: '%', group: 'Tape' },
    { id: 'flutter', name: 'Flutter', min: 0, max: 100, def: 20, unit: '%', group: 'Tape' },
    { ...TONE[0], def: 140 }, { ...TONE[1], def: 4500 }, mixOf(25),
  ],
  presets: [
    { name: 'Quarter notes at 120', params: { time: 500, feedback: 40 } },
    { name: 'Dotted eighths at 120', params: { time: 375, feedback: 45 } },
    { name: 'Eighths at 120', params: { time: 250, feedback: 50 } },
    { name: 'Wide throws', params: { time: 375, feedback: 60, width: 100, lowcut: 250, highcut: 3800, mix: 30 } },
    { name: 'Worn out', params: { time: 420, feedback: 65, drive: 16, wow: 75, flutter: 60, lowcut: 260, highcut: 2400 } },
    { name: 'On the edge', params: { time: 330, feedback: 96, drive: 14, wow: 40, lowcut: 200, highcut: 3200, mix: 30 } },
    { name: 'Single slap', params: { time: 120, feedback: 0, drive: 12, highcut: 5500, mix: 28 } },
    { name: 'For sending to', params: { mix: 100 } },
  ],
  tail: (p) => ring(p.time * 1.05 + 5, p.feedback),
  create(sr) {
    const room = (LONGEST + 0.02) * sr, l = new DelayLine(room), r = new DelayLine(room), tone = new Tone(sr), ml = new Magnet(), mr = new Magnet();
    const fb = new Smooth(sr), side = new Smooth(sr, 0.05), wet = new Smooth(sr), drive = new Smooth(sr), make = new Smooth(sr), wow = new Smooth(sr, 0.05), flutter = new Smooth(sr, 0.05), slow = new Phase(sr), slower = new Phase(sr, 0.3), quick = new Phase(sr);
    // At full, wow bends the pitch by about 1.2% and flutter by about 0.5%. Every time round bends it again.
    const wide = (0.012 / (2 * Math.PI * 0.55)) * sr, fine = (0.005 / (2 * Math.PI * 7.3)) * sr, ease = 1 / (0.15 * sr);
    let d = -1;
    return {
      process(inL, inR, outL, outR, n, p) {
        const want = (p.time / 1000) * sr - 1, k = dbToGain(p.drive), back = Math.sqrt(USUAL / (bend(USUAL * k) / k));
        if (d < 0) d = want;
        for (let i = 0; i < n; i++) {
          if (i % CHUNK === 0) tone.set(p);
          const off = want - d;
          d = Math.abs(off) < 0.001 ? want : d + Math.max(-FASTEST, Math.min(SLOWEST, off * ease));
          const at = Math.max(1, d + wow.next(p.wow / 100) * wide * (0.75 * sine(slow.next(0.55)) + 0.25 * sine(slower.next(0.83))) + flutter.next(p.flutter / 100) * fine * sine(quick.next(7.3)));
          const a = tone.left(l.curve(at)), b = tone.right(r.curve(at)), f = fb.next(p.feedback / 100), m = wet.next(p.mix / 100), g = drive.next(k), w = side.next(p.width / 100), h = make.next(back);
          // From repeating in place to jumping from side to side: then everything goes in on the left, and each side feeds the other.
          const x = inL[i] + ((inR[i] - inL[i]) / 2) * w, y = inR[i] * (1 - w);
          l.write(ml.next(x + (a + (b - a) * w) * f, g)); r.write(mr.next(y + (b + (a - b) * w) * f, g));
          outL[i] = inL[i] + (a * h - inL[i]) * m; outR[i] = inR[i] + (b * h - inR[i]) * m;
        }
      },
    };
  },
};
