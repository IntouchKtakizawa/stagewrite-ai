// Moves the pitch of any sound, chords and whole mixes included. The voice shifter in pitch.ts cuts a
// voice into single periods, which a chord does not have, and Signalsmith Stretch, which the app uses for
// recordings, starts late and takes its settings by message, so neither can sit in a channel.
//
// The sound is cut into overlapping pieces and each piece into frequencies. Around every peak lies what
// belongs to one partial. Each of these groups is moved as a whole to where the partial should be, and
// turned in phase by what the new frequency gains on the old one since the last piece (J. Laroche and
// M. Dolson, 1999). Inside a group everything keeps its place, so partials stay whole.
import { DelayLine, Smooth } from '../dsp';
import { Fourier } from '../fourier';
import type { KernelEffect, Params } from '../types';
import { listen, PitchTracker } from './pitch';

/** Samples in a piece, about 90 ms: notes a third apart in the octave below middle C are still told apart. */
const sizeOf = (sampleRate: number) => (sampleRate > 64000 ? 8192 : 4096);
const TAU = 2 * Math.PI;
/** A raised cosine before and after. What both together do to a partial that lies between two bins, by how far it is off. */
const loss = (off: number) => { const s = (x: number) => (Math.abs(x) < 1e-9 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x)); return s(off) + (2 / 3) * (s(off - 1) + s(off + 1)) + (1 / 6) * (s(off - 2) + s(off + 2)); };
const LOSS = Float64Array.from({ length: 65 }, (_, i) => 1 / loss(i / 128));
/** How far the formants may be pushed up or down in one place, as a factor of power: 30 dB. */
const MOST = 1000;
/** A piece in which a stretch is this many times as loud as what was before it holds an attack. */
const ATTACK = 8, PARTS = 32;
/** Width over which the formants are taken together when there is no single pitch to go by, in hertz. */
const WIDE = 260;

export const shifterFx: KernelEffect = {
  id: 'shifter', name: 'Pitch and formant shifter', category: 'Pitch and voice',
  about: 'Moves any sound up or down by as much as two octaves, chords and whole beats too. Formants, the colour that makes a voice large or small, move by themselves; on chords they are a matter of taste. For one voice alone, the transposing in the pitch correction sounds more natural.',
  params: [
    { id: 'pitch', name: 'Pitch', min: -24, max: 24, def: 0, unit: 'st', step: 1, group: 'Pitch' },
    { id: 'cents', name: 'Fine (cents)', min: -100, max: 100, def: 0, unit: '', step: 1, group: 'Pitch' },
    { id: 'keep', name: 'Keep formants', min: 0, max: 100, def: 100, unit: '%', group: 'Formants' },
    { id: 'formants', name: 'Formant shift', min: -12, max: 12, def: 0, unit: 'st', group: 'Formants' },
    { id: 'mix', name: 'Mix', min: 0, max: 100, def: 100, unit: '%' },
  ],
  presets: [
    { name: 'Octave down', params: { pitch: -12 } },
    { name: 'Octave up', params: { pitch: 12 } },
    { name: 'Deep voice', params: { pitch: -4, formants: -3 } },
    { name: 'Small voice', params: { pitch: 5, formants: 4 } },
    { name: 'Same note, other singer', params: { formants: -4 } },
    { name: 'Octave underneath', params: { pitch: -12, mix: 40 } },
    { name: 'Fifth on top', params: { pitch: 7, keep: 0, mix: 40 } },
    { name: 'Slowed-down sample', params: { pitch: -3, keep: 0 } },
  ],
  latency: sizeOf,
  tail: () => 0.1,
  create(sr) {
    const size = sizeOf(sr), hop = size / 4, half = size / 2, mask = size - 1, fft = new Fourier(size), win = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((TAU * i) / size));
    const heardL = new Float64Array(size), heardR = new Float64Array(size), readyL = new Float64Array(size), readyR = new Float64Array(size);
    const re = new Float64Array(size), im = new Float64Array(size), wasRe = new Float64Array(size), wasIm = new Float64Array(size), toRe = new Float64Array(size), toIm = new Float64Array(size);
    const power = new Float64Array(half + 1), before = new Float64Array(half + 1), turn = new Float64Array(half + 1), nextTurn = new Float64Array(half + 1), peaks = new Int32Array(half + 1);
    const env = new Float64Array(half + 1), work = new Float64Array(half + 1), queue = new Int32Array(half + 1), parts = new Float64Array(PARTS);
    const dryL = new DelayLine(size), dryR = new DelayLine(size), mix = new Smooth(sr), mid = new Float32Array(128);
    const tracker = new PitchTracker(sr, 62, 1000, 256);
    let at = 0, turned = false;

    /** Outline of the spectrum: the highest point within one harmonic to either side, then smoothed as widely. */
    const outline = () => {
      const width = tracker.voiced ? sr / tracker.period : WIDE, r = Math.max(2, Math.ceil((0.55 * width * size) / sr));
      let head = 0, tail = 0;
      for (let k = 0, next = 0; k <= half; k++) {
        for (; next <= Math.min(half, k + r); next++) { while (tail > head && power[queue[tail - 1]] <= power[next]) tail--; queue[tail++] = next; }
        while (queue[head] < k - r) head++;
        work[k] = Math.sqrt(power[queue[head]]);
      }
      let sum = 0;
      for (let k = 0; k < r; k++) sum += work[k];
      for (let k = 0, n = r; k <= half; k++) {
        if (k + r <= half) { sum += work[k + r]; n++; }
        if (k - r - 1 >= 0) { sum -= work[k - r - 1]; n--; }
        env[k] = (Math.max(0, sum) / n) ** 2;
      }
    };
    const outlineAt = (k: number) => { const x = Math.min(half, Math.max(0, k)), i = Math.min(half - 1, Math.floor(x)); return env[i] + (env[i + 1] - env[i]) * (x - i); };

    /** Where in the piece an attack is, from the middle and in samples, or NaN. */
    const attack = (): number => {
      const len = size / PARTS;
      for (let b = 0; b < PARTS; b++) { let s = 0; for (let i = b * len; i < (b + 1) * len; i++) { const k = (at + i) & mask; s += heardL[k] * heardL[k] + heardR[k] * heardR[k]; } parts[b] = s; }
      let top = ATTACK, where = NaN;
      // Only where the window lets enough of it through.
      for (let b = PARTS / 8; b < PARTS - PARTS / 8; b++) { const old = (parts[b - 1] + parts[b - 2] + parts[b - 3]) / 3, x = parts[b] / (old + 1e-7 * len); if (x > top) { top = x; where = b * len - half; } }
      return where;
    };

    /** Four pieces over each other, each through the window twice, add up to 1.5. */
    const add = (scale: number) => { for (let i = 0; i < size; i++) { const k = (at + i) & mask; readyL[k] += re[i] * win[i] * scale; readyR[k] += im[i] * win[i] * scale; } };

    const piece = (p: Params) => {
      let any = false;
      for (let i = 0; i < size; i++) { const k = (at + i) & mask; re[i] = heardL[k] * win[i]; im[i] = heardR[k] * win[i]; if (heardL[k] !== 0 || heardR[k] !== 0) any = true; }
      if (!any) { wasRe.fill(0); wasIm.fill(0); turn.fill(0); return; }
      const moved = p.pitch + p.cents / 100, ratio = 2 ** (moved / 12), formed = 2 ** ((moved * (1 - p.keep / 100) + p.formants) / 12), shape = Math.abs(ratio / formed - 1) > 1e-6;
      // With nothing to do the piece goes back as it came.
      if (moved === 0 && !shape && !turned) { wasRe.fill(0); wasIm.fill(0); add(1 / 1.5); return; }
      if (moved === 0) turn.fill(0);
      turned = moved !== 0;
      fft.run(re, im, -1);
      // Left is the real part and right the imaginary one. Both get the same treatment, so they need not be taken apart.
      for (let k = 0; k <= half; k++) { const m = (size - k) & mask; before[k] = power[k]; power[k] = (re[k] * re[k] + im[k] * im[k] + re[m] * re[m] + im[m] * im[m]) / 2; }
      if (shape) outline();
      const hit = moved === 0 ? NaN : attack();
      let count = 0;
      for (let k = 1; k < half; k++) {
        const v = power[k];
        if (v > power[k - 1] && v >= power[k + 1] && (k < 2 || v > power[k - 2]) && (k + 2 > half || v >= power[k + 2]) && v > 1e-16) peaks[count++] = k;
      }
      toRe.fill(0); toIm.fill(0);
      let was = 0, is = 0;
      for (let c = 0, from = 0; c < count; c++) {
        const k = peaks[c];
        let to = half;
        // The groups meet at the lowest point between two peaks.
        if (c + 1 < count) { to = k; let low = Infinity; for (let i = k; i < peaks[c + 1]; i++) if (power[i] < low) { low = power[i]; to = i; } }
        let phase = 0, bins = 0, gain = 1;
        if (moved !== 0) {
          // The real frequency, from how far both sides turned since the last piece.
          const m = size - k, mr = re[m], mi = im[m], wr = wasRe[m], wi = wasIm[m];
          const lr = re[k] + mr, li = im[k] - mi, rr = im[k] + mi, ri = mr - re[k], ar = wasRe[k] + wr, ai = wasIm[k] - wi, br = wasIm[k] + wi, bi = wr - wasRe[k];
          const x = lr * ar + li * ai + rr * br + ri * bi, y = li * ar - lr * ai + ri * br - rr * bi;
          let off: number;
          if (power[k] > 64 * before[k] || (x === 0 && y === 0)) {
            // It was not there before, so the shape of the peak has to do.
            const a = Math.log(power[k - 1] + 1e-30), b = Math.log(power[k] + 1e-30), d = Math.log(power[k + 1] + 1e-30), bend = a - 2 * b + d;
            off = bend < 0 ? Math.max(-0.5, Math.min(0.5, (a - d) / (2 * bend))) : 0;
          } else { off = Math.atan2(y, x) / (TAU * hop / size) - k; off -= (size / hop) * Math.round(off / (size / hop)); }
          const way = (k + Math.max(-1.5, Math.min(1.5, off))) * (ratio - 1);
          bins = Math.round(way);
          gain = LOSS[Math.min(64, Math.round(Math.abs(way - bins) * 128))];
          // At an attack everything starts together again: no partial has gained anything on another at that moment.
          phase = !Number.isNaN(hit) && power[k] > 2 * before[k] ? -(TAU * way * hit) / size : turn[k] + (TAU * way * hop) / size;
          phase -= TAU * Math.round(phase / TAU);
        }
        // Counted from the middle of the piece, a move by an odd number of bins turns the wave upside down.
        const flip = bins & 1 ? -gain : gain, cr = flip * Math.cos(phase), ci = flip * Math.sin(phase);
        for (let i = from; i <= to; i++) {
          nextTurn[i] = phase;
          const o = i + bins;
          // The two ends have no mirror image. What would go past them is above the range or below zero.
          if (o < 1 || o >= half) { if (o === i) { toRe[i] += re[i]; toIm[i] += im[i]; } continue; }
          const g = shape ? Math.sqrt(Math.min(MOST, Math.max(1 / MOST, outlineAt(o / formed) / (outlineAt(i) + 1e-20)))) : 1;
          const a = (size - i) & mask, b = (size - o) & mask, r = cr * g, s = ci * g;
          was += power[i]; is += power[i] * g * g;
          toRe[o] += re[i] * r - im[i] * s; toIm[o] += re[i] * s + im[i] * r;
          // The mirrored half turns the other way.
          toRe[b] += re[a] * r + im[a] * s; toIm[b] += im[a] * r - re[a] * s;
        }
        from = to + 1;
      }
      wasRe.set(re); wasIm.set(im); turn.set(nextTurn);
      re.set(toRe); im.set(toIm);
      fft.run(re, im, 1);
      // Formants are a colour. A bare low tone moved up would otherwise all but vanish, for want of any outline up there.
      add((shape && is > 0 ? Math.min(32, Math.sqrt(was / is)) : 1) / (1.5 * size));
    };

    return {
      process(inL, inR, outL, outR, n, p) {
        listen(inL, inR, mid, n);
        tracker.push(mid, n);
        for (let i = 0; i < n; i++) {
          const m = mix.next(p.mix / 100), l = readyL[at], r = readyR[at], x = dryL.tap(size - 1), y = dryR.tap(size - 1);
          readyL[at] = 0; readyR[at] = 0;
          outL[i] = x + (l - x) * m; outR[i] = y + (r - y) * m;
          dryL.write(inL[i]); dryR.write(inR[i]);
          heardL[at] = inL[i]; heardR[at] = inR[i];
          at = (at + 1) & mask;
          if (at % hop === 0) piece(p);
        }
      },
    };
  },
};
