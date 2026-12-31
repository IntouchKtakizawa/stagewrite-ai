// More singers out of one: a doubler, which works on any sound, and a harmoniser, which needs a single voice.
import { Smooth } from '../dsp';
import type { KernelEffect } from '../types';
import { Corrector, History, hzToMidi, inScale, KEYS, listen, PitchTrack, PitchTracker, readBetween, Shifter, shifterLatency, VOICE_RANGES, type Moment } from './pitch';

/** Repeatable random numbers from -1 to 1, so that an export sounds the same every time. */
function chance(seed: number) { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 1073741823.5 - 1; }; }

/** A slow, smooth wandering between -1 and 1. */
class Wander {
  private from: number; private to: number; private at = 0; private readonly step: number; private readonly next: () => number;
  constructor(seed: number, perSecond: number) { this.next = chance(seed); this.from = this.next(); this.to = this.next(); this.step = perSecond; }
  move(seconds: number): number {
    this.at += seconds * this.step;
    if (this.at >= 1) { this.at %= 1; this.from = this.to; this.to = this.next(); }
    return this.from + (this.to - this.from) * (this.at * this.at * (3 - 2 * this.at));
  }
}

/** How far a take may slide out of its place before it is set back, in seconds. */
const SLACK = 0.007, FADE = 0.012, COMPARED = 0.006;

/**
 * Reads a sound at a slightly different speed, which changes its pitch. When it has slid too far it goes
 * back by a stretch after which the sound looks most like it does now, so the seam is not heard.
 */
class Take {
  private readonly sr: number; private readonly h: History;
  private at = -1; private old = 0; private fade = 0; private like = 1;
  constructor(sampleRate: number, h: History) { this.sr = sampleRate; this.h = h; }

  /** `now` is the newest sample, `delay` the place to stay near, both in samples; `speed` near 1. */
  next(now: number, delay: number, speed: number): number {
    const { sr, h } = this, slack = SLACK * sr;
    if (this.at < 0) this.at = delay;
    this.at += 1 - speed;
    if (this.fade > 0) this.old += 1 - speed;
    else if (Math.abs(this.at - delay) > slack) this.back(now, delay);
    const a = readBetween(h, now - this.at);
    if (this.fade <= 0) return a;
    const u = this.fade, v = 1 - u;
    this.fade -= 1 / (FADE * sr);
    // Two sounds that are alike add up to more than two that are not.
    return (a * v + readBetween(h, now - this.old) * u) / Math.sqrt(u * u + v * v + 2 * this.like * u * v);
  }

  private back(now: number, delay: number) {
    const { sr, h } = this, side = this.at > delay ? -1 : 1, x = Math.round(now - this.at), n = Math.round(COMPARED * sr), near = Math.round(SLACK * 0.6 * sr), far = Math.round(SLACK * 1.8 * sr);
    let best = -2, by = near;
    const alike = (d: number, step: number) => { let r = 0, a = 1e-9, b = 1e-9; for (let i = -2 * n; i <= 0; i += step) { const p = h.data[(x + i - 8) & h.mask], q = h.data[(x + i - 8 - side * d) & h.mask]; r += p * q; a += p * p; b += q * q; } return r / Math.sqrt(a * b); };
    for (let d = near; d <= far; d += 3) { const r = alike(d, 4); if (r > best) { best = r; by = d; } }
    const about = by; best = -2;
    for (let d = about - 3; d <= about + 3; d++) { const r = alike(d, 2); if (r > best) { best = r; by = d; } }
    this.old = this.at; this.at += side * by; this.fade = 1; this.like = Math.max(0, best);
  }
}

/** Each take: which side it sings on, how far it is off in pitch, its share of the time, and of the level. */
const TAKES = [[-1, 1, 0.8, 1], [1, -1, 1, 1], [-0.45, -1.6, 1.35, 0.8], [0.45, 1.7, 1.6, 0.8]] as const;

export const doublerFx: KernelEffect = {
  id: 'doubler', name: 'Doubler', category: 'Pitch and voice', about: 'Sounds as if the part had been sung or played two or four more times: takes a little out of tune and out of time, spread to the sides.',
  params: [
    { id: 'voices', name: 'Takes', min: 0, max: 1, def: 0, unit: '', options: ['Two', 'Four'] },
    { id: 'detune', name: 'Detune (cents)', min: 0, max: 50, def: 9, unit: '' },
    { id: 'drift', name: 'Drift', min: 0, max: 100, def: 40, unit: '%' },
    { id: 'time', name: 'Time', min: 10, max: 60, def: 20, unit: 'ms' },
    { id: 'width', name: 'Width', min: 0, max: 100, def: 100, unit: '%' },
    { id: 'mix', name: 'Mix', min: 0, max: 100, def: 35, unit: '%' },
  ],
  presets: [
    { name: 'Wide double', params: { mix: 45, detune: 11 } },
    { name: 'Four backing takes', params: { voices: 1, detune: 14, drift: 70, time: 26, mix: 60 } },
    { name: 'Thicken', params: { detune: 5, time: 12, width: 40, mix: 30 } },
  ],
  tail: () => 0.12,
  create(sr) {
    const size = Math.ceil(sr * (0.06 * 1.6 + SLACK * 4)) + 512, l = new History(size), r = new History(size);
    const takes = TAKES.map(([side], i) => ({ take: new Take(sr, side < 0 ? l : r), wander: new Wander(41 + i * 97, 0.9 + i * 0.23), speed: 1, pan: new Smooth(sr) }));
    const dry = new Smooth(sr), wet = new Smooth(sr), more = new Smooth(sr, 0.03), time = new Smooth(sr, 0.2);
    let now = 0;
    return {
      process(inL, inR, outL, outR, n, p) {
        const m = p.mix / 100, four = p.voices >= 0.5 ? 1 : 0;
        for (let k = 0; k < takes.length; k++) takes[k].speed = 2 ** ((TAKES[k][1] * p.detune + takes[k].wander.move(n / sr) * p.drift * 0.15) / 1200);
        for (let i = 0; i < n; i++, now++) {
          l.data[now & l.mask] = inL[i]; r.data[now & r.mask] = inR[i];
          const d = dry.next(Math.min(1, 2 - 2 * m)), w = wet.next(Math.min(1, 2 * m)) * 0.8, extra = more.next(four), base = time.next((p.time / 1000) * sr);
          let a = 0, b = 0;
          for (let k = 0; k < (extra > 0.001 ? 4 : 2); k++) {
            const [side, , late, level] = TAKES[k], t = takes[k], x = t.pan.next(side * (p.width / 100)), y = t.take.next(now, base * late + 12, t.speed) * level * (k > 1 ? extra : 1);
            // The same power wherever it is placed.
            a += y * Math.sqrt((1 - x) / 2); b += y * Math.sqrt((1 + x) / 2);
          }
          const g = w * (1 - extra * 0.25);
          outL[i] = inL[i] * d + a * g; outR[i] = inR[i] * d + b * g;
        }
      },
    };
  },
};

/** What a harmony can be: scale steps, and semitones where the interval is to stay fixed. */
export const HARMONIES: readonly { name: string; steps: number; fixed: number }[] = [
  { name: 'Off', steps: 0, fixed: 0 }, { name: 'Third above', steps: 2, fixed: 4 }, { name: 'Fourth above', steps: 3, fixed: 5 }, { name: 'Fifth above', steps: 4, fixed: 7 }, { name: 'Octave above', steps: 7, fixed: 12 },
  { name: 'Third below', steps: -2, fixed: -3 }, { name: 'Fourth below', steps: -3, fixed: -5 }, { name: 'Fifth below', steps: -4, fixed: -7 }, { name: 'Octave below', steps: -7, fixed: -12 },
];
/** Positions in the tuner's list of scales; the first keeps every interval the same. */
const HARMONY_SCALES = [0, 1, 2, 3];

/** The note a harmony sings against `note`. */
export function harmonyNote(note: number, harmony: number, key: number, scale: number): number {
  const h = HARMONIES[Math.max(0, Math.min(HARMONIES.length - 1, Math.round(harmony)))];
  if (Math.round(scale) === 0) return note + h.fixed;
  let at = note;
  for (let left = Math.abs(h.steps); left > 0;) { at += Math.sign(h.steps); if (inScale(at, key, scale)) left--; }
  return at;
}

export const harmoniserFx: KernelEffect = {
  id: 'harmoniser', name: 'Harmoniser', category: 'Pitch and voice', about: 'Adds one or two more singers in harmony with a single voice, following the key. Chords confuse it.',
  params: [
    { id: 'key', name: 'Key', min: 0, max: 11, def: 0, unit: '', options: KEYS, group: 'Scale' },
    { id: 'scale', name: 'Scale', min: 0, max: HARMONY_SCALES.length - 1, def: 1, unit: '', options: ['Same interval always', 'Major', 'Minor', 'Harmonic minor'], group: 'Scale' },
    { id: 'range', name: 'Voice', min: 0, max: 2, def: 1, unit: '', options: VOICE_RANGES.map((r) => r.name), group: 'Scale' },
    { id: 'first', name: 'First harmony', min: 0, max: HARMONIES.length - 1, def: 1, unit: '', options: HARMONIES.map((h) => h.name), group: 'Harmonies' },
    { id: 'firstLevel', name: 'First level', min: -36, max: 6, def: -6, unit: 'dB', group: 'Harmonies' },
    { id: 'second', name: 'Second harmony', min: 0, max: HARMONIES.length - 1, def: 0, unit: '', options: HARMONIES.map((h) => h.name), group: 'Harmonies' },
    { id: 'secondLevel', name: 'Second level', min: -36, max: 6, def: -6, unit: 'dB', group: 'Harmonies' },
    { id: 'tune', name: 'Tighten pitch', min: 0, max: 100, def: 50, unit: '%', group: 'Harmonies' },
    { id: 'human', name: 'Looseness', min: 0, max: 100, def: 35, unit: '%', group: 'Harmonies' },
    { id: 'spread', name: 'Spread', min: 0, max: 100, def: 60, unit: '%' },
    { id: 'lead', name: 'Lead level', min: -36, max: 6, def: 0, unit: 'dB' },
  ],
  presets: [
    { name: 'Third above', params: { first: 1 } },
    { name: 'Third and fifth', params: { first: 1, second: 3, firstLevel: -7, secondLevel: -9 } },
    { name: 'Thirds around the lead', params: { first: 1, second: 5, firstLevel: -8, secondLevel: -8, spread: 90 } },
  ],
  meter: { name: 'Pitch (MIDI note, 0 for none)', unit: '', min: 0, max: 96 },
  latency: shifterLatency,
  tail: () => 0.05,
  create(sr) {
    const tracker = new PitchTracker(sr, VOICE_RANGES[1].low, VOICE_RANGES[1].high, 256, VOICE_RANGES[2].low), fix = new Corrector(tracker.hop / sr), mid = new Float32Array(128);
    const singers = [0, 1].map((k) => ({ track: new PitchTrack(tracker.hop), shifter: new Shifter(sr), l: new Float32Array(128), r: new Float32Array(128), late: new History(sr * 0.05), level: new Smooth(sr, 0.02), pan: new Smooth(sr), wander: new Wander(1009 + k * 331, 1.3 + k * 0.4), time: new Smooth(sr, 0.1) }));
    const lead = new Smooth(sr), late = shifterLatency(sr), moment: Moment = { voiced: false, period: 0, shift: 0, exact: 0 };
    const which = [0, 0];
    let range = -1, heard = 0, now = 0;
    return {
      process(inL, inR, outL, outR, n, p) {
        const v = Math.max(0, Math.min(2, Math.round(p.range)));
        if (v !== range) { range = v; tracker.setRange(VOICE_RANGES[v].low, VOICE_RANGES[v].high); }
        listen(inL, inR, mid, n);
        which[0] = p.first; which[1] = p.second;
        if (tracker.push(mid, n)) {
          let own = 0;
          if (tracker.voiced) { heard = hzToMidi(sr / tracker.period); own = fix.next(heard, p.key, p.scale, 1, 0.05, 0.4) * (p.tune / 100); } else { heard = 0; fix.rest(); }
          for (let k = 0; k < 2; k++) {
            const s = singers[k], loose = s.wander.move(tracker.hop / sr) * 0.14 * (p.human / 100);
            s.track.add(tracker.now / tracker.hop, tracker.voiced, tracker.period, tracker.voiced ? harmonyNote(fix.note, which[k], p.key, p.scale) - fix.note + own + loose : 0, false);
          }
        }
        for (let k = 0; k < 2; k++) { const s = singers[k]; s.shifter.process(inL, inR, s.l, s.r, n, tracker.smooth, s.track, tracker.lag); }
        // Consonants and breaths have no pitch, so every harmony would only make the same hiss louder.
        singers[0].track.read(tracker.now - late + tracker.lag, moment);
        const consonant = moment.voiced ? 1 : 0.3;
        for (let i = 0; i < n; i++, now++) {
          const g = lead.next(10 ** (p.lead / 20));
          let a = singers[0].shifter.dryL(i, n) * g, b = singers[0].shifter.dryR(i, n) * g;
          for (let k = 0; k < 2; k++) {
            const s = singers[k], on = Math.round(which[k]) > 0, level = s.level.next(on ? consonant * 10 ** ((k ? p.secondLevel : p.firstLevel) / 20) : 0);
            s.late.data[now & s.late.mask] = (s.l[i] + s.r[i]) / 2;
            // Another singer never comes in at the very same moment.
            const x = s.pan.next((k ? 1 : -1) * (p.spread / 100)), y = readBetween(s.late, now - 8 - s.time.next((0.011 + k * 0.009) * sr * (p.human / 100))) * level;
            a += y * Math.sqrt((1 - x) / 2) * Math.SQRT2; b += y * Math.sqrt((1 + x) / 2) * Math.SQRT2;
          }
          outL[i] = a; outR[i] = b;
        }
      },
      meter: () => heard,
    };
  },
};
