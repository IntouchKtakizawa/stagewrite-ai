// A voice that makes another sound speak. Both are split into the same bands. How loud the voice is in
// each band, moment by moment, is how loud the other sound is let through there.
import { Biquad, CHUNK, dbToGain, glide, Knob, Noise, Phase, Smooth } from '../dsp';
import type { KernelEffect, Params } from '../types';
import { KEYS, listen, midiToHz, PitchTracker } from './pitch';

const BANDS = [8, 16, 24, 32], MOST = 32;
/** Middle of the lowest and the highest band, in hertz. */
const LOWEST = 95, HIGHEST = 9500;
/** Saved in songs by position: only ever add to the end. */
const PLAY: readonly { name: string; steps: readonly number[] }[] = [
  { name: 'Follows the voice', steps: [0] }, { name: 'One note', steps: [0] }, { name: 'Fifth', steps: [0, 7] }, { name: 'Major', steps: [0, 4, 7] }, { name: 'Minor', steps: [0, 3, 7] },
  { name: 'Suspended', steps: [0, 5, 7] }, { name: 'Minor seventh', steps: [0, 3, 7, 10] }, { name: 'Major seventh', steps: [0, 4, 7, 11] },
];
const NOTES = 4;
/** Every band of the carrier is brought to the same level first, so that all of the speech comes through whatever plays it. What is this much quieter than the whole is not lifted all the way, nor is anything below the floor. */
const QUIET = 0.004, FLOOR = 0.001;
/** Above this the hiss of an s or a t lies, in hertz. */
const HISS = 5200;
/** A band is measured by its average, like the voice, but one that is all spikes by no less than this share of its peak. That bounds what can come out. */
const SPIKE = 0.3;
/** Bands that overlap add up to more than the voice had. */
const LEVEL = 0.56;

/** Rounds the corners of a wave off, so that its overtones do not fold back from the top of the range. */
const corner = (t: number, step: number) => { if (t < step) { const x = t / step; return x + x - x * x - 1; } if (t > 1 - step) { const x = (t - 1) / step; return x * x + x + x + 1; } return 0; };
const saw = (t: number, step: number) => 2 * t - 1 - corner(t, step);
/** Part of the time a pulse is up: not half, which would leave every other overtone out. */
const UP = 0.3;

/** Second-order bandpass filters, three after each other for every band. With two, a loud low formant would fill the valley above it. */
class Bank {
  readonly b = new Float64Array(MOST); readonly a1 = new Float64Array(MOST); readonly a2 = new Float64Array(MOST);
  private s = new Float64Array(MOST * 6);
  set(k: number, hz: number, q: number, sr: number) { const w = 2 * Math.PI * Math.min(0.45, hz / sr), al = Math.sin(w) / (2 * q), a0 = 1 + al; this.b[k] = al / a0; this.a1[k] = (-2 * Math.cos(w)) / a0; this.a2[k] = (1 - al) / a0; }
  next(k: number, x: number): number {
    const { s } = this, i = k * 6, b = this.b[k], a1 = this.a1[k], a2 = this.a2[k], y = b * x + s[i], z = b * y + s[i + 2], out = b * z + s[i + 4];
    s[i] = s[i + 1] - a1 * y; s[i + 1] = -b * x - a2 * y; s[i + 2] = s[i + 3] - a1 * z; s[i + 3] = -b * y - a2 * z; s[i + 4] = s[i + 5] - a1 * out; s[i + 5] = -b * z - a2 * out;
    return out;
  }
  /** Values too small to hear slow the processor down. */
  rest() { const { s } = this; for (let i = 0; i < s.length; i++) if (s[i] < 1e-20 && s[i] > -1e-20) s[i] = 0; }
  clear() { this.s.fill(0); }
}

export const vocoderFx: KernelEffect = {
  id: 'vocoder', name: 'Vocoder', category: 'Pitch and voice', sidechain: true,
  about: 'Makes a synthesiser speak with this voice. It has one built in, which follows the pitch that is sung or holds a note or chord. Or choose another channel, and that one does the speaking.',
  params: [
    { id: 'bands', name: 'Bands', min: 0, max: 3, def: 2, unit: '', step: 1, options: BANDS.map(String), group: 'Voice' },
    { id: 'attack', name: 'Attack', min: 1, max: 100, def: 4, unit: 'ms', scale: 'log', group: 'Voice' },
    { id: 'release', name: 'Release', min: 10, max: 1000, def: 45, unit: 'ms', scale: 'log', group: 'Voice' },
    { id: 'formants', name: 'Formant shift', min: -12, max: 12, def: 0, unit: 'st', group: 'Voice' },
    { id: 'sibilance', name: 'Consonants', min: 0, max: 100, def: 50, unit: '%', group: 'Voice' },
    { id: 'play', name: 'Plays', min: 0, max: PLAY.length - 1, def: 0, unit: '', step: 1, options: PLAY.map((c) => c.name), group: 'Built-in synthesiser' },
    { id: 'key', name: 'Note', min: 0, max: 11, def: 0, unit: '', step: 1, options: [...KEYS], group: 'Built-in synthesiser' },
    { id: 'octave', name: 'Octave', min: 1, max: 5, def: 3, unit: '', step: 1, group: 'Built-in synthesiser' },
    { id: 'wave', name: 'Saw to pulse', min: 0, max: 100, def: 20, unit: '%', group: 'Built-in synthesiser' },
    { id: 'detune', name: 'Detune (cents)', min: 0, max: 50, def: 10, unit: '', group: 'Built-in synthesiser' },
    { id: 'noise', name: 'Noise', min: 0, max: 100, def: 8, unit: '%' },
    { id: 'tone', name: 'Tone', min: -100, max: 100, def: 0, unit: '%' },
    { id: 'mix', name: 'Mix', min: 0, max: 100, def: 100, unit: '%' },
  ],
  presets: [
    { name: 'Robot on one note', params: { play: 1, octave: 2, wave: 0, bands: 1, detune: 4 } },
    { name: 'Singing synthesiser', params: { play: 0, bands: 2, release: 60 } },
    { name: 'Minor chord', params: { play: 4, bands: 2, detune: 14, release: 70 } },
    { name: 'Major chord', params: { play: 3, bands: 2, detune: 14, release: 70 } },
    { name: 'Wide seventh', params: { play: 6, bands: 3, detune: 24, release: 140, tone: 15 } },
    { name: 'Whisper', params: { play: 1, noise: 100, bands: 3, sibilance: 30 } },
    { name: 'Old eight bands', params: { bands: 0, play: 2, wave: 80, octave: 2, release: 90 } },
    { name: 'Choir behind the voice', params: { play: 4, bands: 3, octave: 4, detune: 30, attack: 30, release: 350, mix: 35 } },
    { name: 'Another channel speaks', params: { bands: 2, noise: 4, sibilance: 60 } },
  ],
  tail: (p) => 0.1 + (p.release / 1000) * 8,
  create(sr) {
    const voice = new Bank(), left = new Bank(), right = new Bank(), loud = new Float64Array(MOST), level = new Float64Array(MOST), usual = new Float64Array(MOST), tilt = new Float64Array(MOST), tilts = Array.from({ length: MOST }, () => new Knob(sr));
    const mid = new Float32Array(128), tracker = new PitchTracker(sr, 62, 1000, 256), hiss = new Noise(4711), split = [new Biquad(sr), new Biquad(sr)];
    const moved = new Knob(sr), mix = new Smooth(sr), wave = new Smooth(sr), grain = new Smooth(sr), sharp = new Smooth(sr), other = new Smooth(sr), fine = new Smooth(sr);
    const low = Array.from({ length: NOTES }, () => new Phase(sr)), high = Array.from({ length: NOTES }, (_, i) => new Phase(sr, 0.37 + i * 0.21)), pitch = Array.from({ length: NOTES }, () => new Smooth(sr, 0.02)), sounds = Array.from({ length: NOTES }, () => new Smooth(sr));
    /** Falls by 63% in 0.4 s: slower than the lowest note, faster than a phrase. */
    const ease = 1 - glide(0.4, sr), even = glide(0.05, sr), quick = glide(0.002, sr), slow = glide(0.02, sr), step = 1 / (0.006 * sr);
    let bands = -1, count = 0, ready = 0, sung = 0, ofHiss = 0, ofRest = 0, whole = 0, still = 0, known = 0;
    const lay = (p: Params, first: boolean) => {
      const ratio = (HIGHEST / LOWEST) ** (1 / (count - 1)), q = 0.51 / (Math.sqrt(ratio) - 1 / Math.sqrt(ratio)), by = 2 ** (moved.next(p.formants) / 12);
      for (let k = 0; k < count; k++) {
        const hz = LOWEST * ratio ** k;
        if (first) voice.set(k, hz, q, sr);
        left.set(k, hz * by, q, sr); right.set(k, hz * by, q, sr);
        // Halfway between two bands each has turned the wave the other way by 81 degrees. With every other one upside down they add up there instead of cancelling.
        tilt[k] = (k % 2 ? -1 : 1) * dbToGain(tilts[k].next(((2 * k) / (count - 1) - 1) * 0.12 * p.tone)) * LEVEL;
      }
    };
    return {
      process(inL, inR, outL, outR, n, p, keyL, keyR) {
        listen(inL, inR, mid, n);
        if (tracker.push(mid, n) && tracker.voiced) sung = sr / tracker.period;
        // A new phrase after a long rest starts afresh and not on the last note of the one before.
        still = loud.some((v) => v > 0) ? 0 : still + n;
        if (still > sr) sung = 0;
        const up = glide(p.attack / 1000, sr), down = glide(p.release / 1000, sr), { steps } = PLAY[p.play], base = 12 * (p.octave + 1) + p.key;
        for (let i = 0; i < n; i++) {
          // With another number of bands it goes silent for a moment and starts again.
          if (bands !== p.bands) { ready = bands < 0 ? 0 : Math.max(0, ready - step); if (ready === 0) { bands = p.bands; count = BANDS[bands]; voice.clear(); left.clear(); right.clear(); loud.fill(0); level.fill(0); usual.fill(0); known = 0; lay(p, true); } } else if (ready < 1) ready = Math.min(1, ready + step);
          if (i % CHUNK === 0) { lay(p, false); split[0].set('highpass', HISS, 0.54); split[1].set('highpass', HISS, 1.31); }

          const x = mid[i], o = other.next(keyL ? 1 : 0), w = wave.next(p.wave / 100), g = grain.next(p.noise / 100), d = fine.next(p.detune);
          let a = 0, b = 0;
          if (o < 1) {
            const apart = d * 0.000289;
            for (let v = 0; v < NOTES; v++) {
              const on = sounds[v].next(v < steps.length ? 1 : 0);
              // A note that is not heard waits at the pitch of the lowest.
              const hz = Math.min(sr / 4, pitch[v].next(p.play === 0 ? (sung || 110) * 2 ** (p.octave - 3) : midiToHz(base + (steps[v] ?? 0)))), f = (hz * (1 - apart)) / sr, h = (hz * (1 + apart)) / sr, s = low[v].next(hz * (1 - apart)), t = high[v].next(hz * (1 + apart));
              if (on === 0) continue;
              const y = saw(s, f), z = saw(t, h), su = s + UP, tu = t + UP;
              a += on * (y - w * saw(su >= 1 ? su - 1 : su, f)); b += on * (z - w * saw(tu >= 1 ? tu - 1 : tu, h));
            }
            a *= 0.25; b *= 0.25;
          }
          let cl = (0.75 * a + 0.25 * b) * (1 - o), cr = (0.25 * a + 0.75 * b) * (1 - o);
          if (keyL) { const r = keyR ?? keyL; cl += keyL[i] * o; cr += r[i] * o; }
          // The hiss is as loud as what it is mixed with, so a channel that is silent stays so.
          whole = Math.max(Math.abs(cl), Math.abs(cr), whole * ease);
          const sh = (2 * hiss.next() - 1) * whole * g; cl += (sh - cl) * g; cr += (sh - cr) * g;

          // An average that has only begun is too low by a share that is known.
          known += (1 - known) * even;
          const least = Math.max(FLOOR, whole * QUIET);
          let l = 0, r = 0;
          for (let k = 0; k < count; k++) {
            const v = Math.abs(voice.next(k, x)), e = loud[k] + (v - loud[k]) * (v > loud[k] ? up : down), yl = left.next(k, cl), yr = right.next(k, cr);
            const now = Math.max(Math.abs(yl), Math.abs(yr)), top = Math.max(now, level[k] * ease), mean = usual[k] + (now - usual[k]) * even;
            loud[k] = e < 1e-7 ? 0 : e; level[k] = top < 1e-12 ? 0 : top; usual[k] = mean < 1e-12 ? 0 : mean;
            const by = (loud[k] * tilt[k]) / Math.max(mean / known, top * SPIKE, least);
            l += yl * by; r += yr * by;
          }
          // An s has no pitch, so no carrier of notes can say it. Where hiss outweighs the rest, the voice's own is let through.
          const s = split[1].left(split[0].left(x)), sa = Math.abs(s), ra = Math.abs(x - s);
          ofHiss += (sa - ofHiss) * (sa > ofHiss ? quick : slow); ofRest += (ra - ofRest) * (ra > ofRest ? quick : slow);
          if (ofHiss < 1e-9) ofHiss = 0; if (ofRest < 1e-9) ofRest = 0;
          const part = ofHiss > 0 ? Math.min(1, Math.max(0, (ofHiss / (ofHiss + ofRest) - 0.25) * 4)) : 0, c = s * part * sharp.next(p.sibilance / 50), m = mix.next(p.mix / 100);
          outL[i] = inL[i] + ((l + c) * ready - inL[i]) * m; outR[i] = inR[i] + ((r + c) * ready - inR[i]) * m;
        }
        voice.rest(); left.rest(); right.rest();
      },
    };
  },
};
