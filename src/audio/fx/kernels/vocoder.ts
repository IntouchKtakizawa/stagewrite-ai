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

/** What a band keeps from sample to sample: three second-order bandpass filters after each other for the voice and for both sides of the carrier, then its levels. With two, a loud low formant would fill the valley above it. */
const KEPT = 21, LOUD = 18, TOP = 19, MEAN = 20;
/** Two samples of memory for each of three filters in a row. Gives what comes out. */
const pass = (m: Float64Array, i: number, x: number, b: number, a1: number, a2: number): number => {
  const y = b * x + m[i], z = b * y + m[i + 2], out = b * z + m[i + 4];
  m[i] = m[i + 1] - a1 * y; m[i + 1] = -b * x - a2 * y; m[i + 2] = m[i + 3] - a1 * z; m[i + 3] = -b * y - a2 * z; m[i + 4] = m[i + 5] - a1 * out; m[i + 5] = -b * z - a2 * out;
  return out;
};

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
    const memory = Array.from({ length: MOST }, () => new Float64Array(KEPT)), tilt = new Float64Array(MOST), tilts = Array.from({ length: MOST }, () => new Knob(sr));
    /** b, a1 and a2 of each band, for the voice and for the carrier, whose bands move with the formants. */
    const heard = new Float64Array(MOST * 3), played = new Float64Array(MOST * 3);
    const place = (to: Float64Array, k: number, hz: number, q: number) => { const w = 2 * Math.PI * Math.min(0.45, hz / sr), al = Math.sin(w) / (2 * q), a0 = 1 + al; to[k * 3] = al / a0; to[k * 3 + 1] = (-2 * Math.cos(w)) / a0; to[k * 3 + 2] = (1 - al) / a0; };
    const cl = new Float64Array(CHUNK), cr = new Float64Array(CHUNK), l = new Float64Array(CHUNK), r = new Float64Array(CHUNK), least = new Float64Array(CHUNK), fresh = new Float64Array(CHUNK);
    const notes = new Float64Array(NOTES), mid = new Float32Array(128), tracker = new PitchTracker(sr, 62, 1000, 256), hiss = new Noise(4711), split = [new Biquad(sr), new Biquad(sr)];
    const moved = new Knob(sr), mix = new Smooth(sr), wave = new Smooth(sr), grain = new Smooth(sr), sharp = new Smooth(sr), other = new Smooth(sr), fine = new Smooth(sr);
    const low = Array.from({ length: NOTES }, () => new Phase(sr)), high = Array.from({ length: NOTES }, (_, i) => new Phase(sr, 0.37 + i * 0.21)), pitch = Array.from({ length: NOTES }, () => new Smooth(sr, 0.02)), sounds = Array.from({ length: NOTES }, () => new Smooth(sr));
    /** Falls by 63% in 0.4 s: slower than the lowest note, faster than a phrase. */
    const ease = 1 - glide(0.4, sr), even = glide(0.05, sr), quick = glide(0.002, sr), slow = glide(0.02, sr), step = 1 / (0.006 * sr);
    let bands = -1, count = 0, ready = 0, sung = 0, ofHiss = 0, ofRest = 0, whole = 0, still = 0, known = 0, shifted = NaN;
    const lay = (p: Params, first: boolean) => {
      const ratio = (HIGHEST / LOWEST) ** (1 / (count - 1)), q = 0.51 / (Math.sqrt(ratio) - 1 / Math.sqrt(ratio)), by = 2 ** (moved.next(p.formants) / 12);
      const again = first || by !== shifted; shifted = by;
      for (let k = 0; k < count; k++) {
        const hz = LOWEST * ratio ** k;
        if (first) place(heard, k, hz, q);
        if (again) place(played, k, hz * by, q);
        // Halfway between two bands each has turned the wave the other way by 81 degrees. With every other one upside down they add up there instead of cancelling.
        tilt[k] = (k % 2 ? -1 : 1) * dbToGain(tilts[k].next(((2 * k) / (count - 1) - 1) * 0.12 * p.tone)) * LEVEL;
      }
    };
    return {
      process(inL, inR, outL, outR, n, p, keyL, keyR) {
        // A line of automation passes through what lies between two choices.
        const play = Math.round(p.play), want = Math.round(p.bands);
        listen(inL, inR, mid, n);
        if (tracker.push(mid, n) && tracker.voiced) sung = sr / tracker.period;
        // A new phrase after a long rest starts afresh and not on the last note of the one before.
        still = memory.some((m) => m[LOUD] > 0) ? 0 : still + n;
        if (still > sr) sung = 0;
        const up = glide(p.attack / 1000, sr), down = glide(p.release / 1000, sr), { steps } = PLAY[play], base = 12 * (p.octave + 1) + p.key;
        for (let v = 0; v < NOTES; v++) notes[v] = midiToHz(base + (steps[v] ?? 0));
        const own = play === 0 ? (sung || 110) * 2 ** (p.octave - 3) : 0;
        for (let from = 0; from < n; from += CHUNK) {
          const size = Math.min(CHUNK, n - from);
          // With another number of bands it goes silent for a moment and starts again.
          if (bands !== want && (bands < 0 || ready === 0)) { bands = want; count = BANDS[bands]; for (const m of memory) m.fill(0); known = 0; lay(p, true); } else lay(p, false);
          split[0].set('highpass', HISS, 0.54); split[1].set('highpass', HISS, 1.31);

          for (let j = 0; j < size; j++) {
            const i = from + j, o = other.next(keyL ? 1 : 0), w = wave.next(p.wave / 100), g = grain.next(p.noise / 100), apart = fine.next(p.detune) * 0.000289;
            let a = 0, b = 0;
            if (o < 1) for (let v = 0; v < NOTES; v++) {
              const on = sounds[v].next(v < steps.length ? 1 : 0);
              // A note that is not heard waits at the pitch of the lowest.
              const hz = Math.min(sr / 4, pitch[v].next(own || notes[v])), f = (hz * (1 - apart)) / sr, h = (hz * (1 + apart)) / sr, s = low[v].next(hz * (1 - apart)), t = high[v].next(hz * (1 + apart));
              if (on === 0) continue;
              const su = s + UP, tu = t + UP;
              a += on * (saw(s, f) - w * saw(su >= 1 ? su - 1 : su, f)); b += on * (saw(t, h) - w * saw(tu >= 1 ? tu - 1 : tu, h));
            }
            let x = (0.1875 * a + 0.0625 * b) * (1 - o), y = (0.0625 * a + 0.1875 * b) * (1 - o);
            if (keyL) { x += keyL[i] * o; y += (keyR ?? keyL)[i] * o; }
            // The hiss is as loud as what it is mixed with, so a channel that is silent stays so.
            whole = Math.max(Math.abs(x), Math.abs(y), whole * ease);
            const sh = (2 * hiss.next() - 1) * whole * g;
            cl[j] = x + (sh - x) * g; cr[j] = y + (sh - y) * g;
            // An average that has only begun is too low by a share that is known.
            known += (1 - known) * even; fresh[j] = 1 / known; least[j] = Math.max(FLOOR, whole * QUIET);
            l[j] = 0; r[j] = 0;
          }

          for (let k = 0; k < count; k++) {
            const m = memory[k], c = k * 3, vb = heard[c], v1 = heard[c + 1], v2 = heard[c + 2], b = played[c], a1 = played[c + 1], a2 = played[c + 2], t = tilt[k];
            let loud = m[LOUD], top = m[TOP], mean = m[MEAN];
            for (let j = 0; j < size; j++) {
              const v = Math.abs(pass(m, 0, mid[from + j], vb, v1, v2)), yl = pass(m, 6, cl[j], b, a1, a2), yr = pass(m, 12, cr[j], b, a1, a2), now = Math.max(Math.abs(yl), Math.abs(yr));
              loud += (v - loud) * (v > loud ? up : down); if (loud < 1e-7) loud = 0;
              top = Math.max(now, top * ease); mean += (now - mean) * even;
              const by = (loud * t) / Math.max(mean * fresh[j], top * SPIKE, least[j]);
              l[j] += yl * by; r[j] += yr * by;
            }
            m[LOUD] = loud; m[TOP] = top; m[MEAN] = mean;
            // Values too small to hear slow the processor down.
            for (let j = 0; j < KEPT; j++) if (m[j] < 1e-20 && m[j] > -1e-20) m[j] = 0;
          }

          for (let j = 0; j < size; j++) {
            const i = from + j, x = mid[i];
            ready = bands !== want ? Math.max(0, ready - step) : Math.min(1, ready + step);
            // An s has no pitch, so no carrier of notes can say it. Where hiss outweighs the rest, the voice's own is let through.
            const s = split[1].left(split[0].left(x)), sa = Math.abs(s), ra = Math.abs(x - s);
            ofHiss += (sa - ofHiss) * (sa > ofHiss ? quick : slow); ofRest += (ra - ofRest) * (ra > ofRest ? quick : slow);
            if (ofHiss < 1e-9) ofHiss = 0; if (ofRest < 1e-9) ofRest = 0;
            const part = ofHiss > 0 ? Math.min(1, Math.max(0, (ofHiss / (ofHiss + ofRest) - 0.25) * 4)) : 0, c = s * part * sharp.next(p.sibilance / 50), m = mix.next(p.mix / 100);
            outL[i] = inL[i] + ((l[j] + c) * ready - inL[i]) * m; outR[i] = inR[i] + ((r[j] + c) * ready - inR[i]) * m;
          }
        }
      },
    };
  },
};
