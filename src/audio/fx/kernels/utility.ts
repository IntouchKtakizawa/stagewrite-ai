// Stereo tools and the loudness meter.
import { Biquad, CHUNK, glide, Knob, Smooth } from '../dsp';
import { kWeighting, STEP_SECONDS, toLufs } from '../loudness';
import type { KernelEffect } from '../types';

export const imagerFx: KernelEffect = {
  id: 'imager', name: 'Stereo imager', category: 'Utility', about: 'Makes the sound wider or narrower, and keeps the bass in the middle, where speakers and records want it.',
  params: [
    { id: 'width', name: 'Width', min: 0, max: 200, def: 100, unit: '%' },
    { id: 'highWidth', name: 'Width of highs', min: 0, max: 200, def: 100, unit: '%' },
    { id: 'highFrom', name: 'Highs from', min: 1000, max: 12000, def: 4000, unit: 'Hz', scale: 'log' },
    { id: 'bass', name: 'Bass', min: 0, max: 1, def: 1, unit: '', options: ['Stereo', 'Mono'] },
    { id: 'bassTo', name: 'Bass up to', min: 40, max: 500, def: 120, unit: 'Hz', scale: 'log' },
  ],
  presets: [
    { name: 'Open master', params: { width: 110, highWidth: 125, bassTo: 110 } },
    { name: 'Wide synth', params: { width: 150, bassTo: 180 } },
    { name: 'Narrow', params: { width: 50 } },
    { name: 'Only mono bass', params: { width: 100, bassTo: 150 } },
  ],
  meter: { name: 'Likeness of the sides', unit: '', min: -1, max: 1 },
  create(sr) {
    // Only what differs between the sides is filtered, so what they share is never touched.
    const cut = [new Biquad(sr), new Biquad(sr)], shelf = new Biquad(sr), width = new Smooth(sr), high = new Knob(sr), highFrom = new Knob(sr, true), bassTo = new Knob(sr, true), bass = new Smooth(sr), slow = glide(0.15, sr);
    let ll = 0, rr = 0, lr = 0;
    return {
      process(inL, inR, outL, outR, n, p) {
        const lift = 20 * Math.log10(Math.max(0.01, p.highWidth / 100));
        for (let i = 0; i < n; i++) {
          // Fourth-order cut, from two sections whose Q together make it flat above.
          if (i % CHUNK === 0) { const hz = bassTo.next(p.bassTo); cut[0].set('highpass', hz, 0.5412); cut[1].set('highpass', hz, 1.3066); shelf.set('highshelf', highFrom.next(p.highFrom), Math.SQRT1_2, high.next(lift)); }
          const mid = (inL[i] + inR[i]) / 2, raw = shelf.left((inL[i] - inR[i]) / 2), thin = cut[1].left(cut[0].left(raw)), side = (raw + (thin - raw) * bass.next(p.bass)) * width.next(p.width / 100);
          const l = mid + side, r = mid - side;
          ll += (l * l - ll) * slow; rr += (r * r - rr) * slow; lr += (l * r - lr) * slow;
          outL[i] = l; outR[i] = r;
        }
        if (ll < 1e-20) ll = 0; if (rr < 1e-20) rr = 0; if (Math.abs(lr) < 1e-20) lr = 0;
      },
      meter: () => (ll * rr > 1e-14 ? Math.max(-1, Math.min(1, lr / Math.sqrt(ll * rr))) : 0),
    };
  },
};

export const monoFx: KernelEffect = {
  id: 'mono', name: 'Mono', category: 'Utility', about: 'Puts one signal on both sides: the sum, one side alone, or what differs between them.',
  params: [{ id: 'source', name: 'Use', min: 0, max: 3, def: 0, unit: '', options: ['Both sides', 'Left', 'Right', 'Difference'] }],
  presets: [{ name: 'Hear what is lost in mono', params: { source: 3 } }],
  create(sr) {
    const l = new Smooth(sr), r = new Smooth(sr);
    return {
      process(inL, inR, outL, outR, n, p) {
        const s = Math.round(p.source), a = s === 1 ? 1 : s === 2 ? 0 : 0.5, b = s === 1 ? 0 : s === 2 ? 1 : s === 3 ? -0.5 : 0.5;
        for (let i = 0; i < n; i++) outL[i] = outR[i] = inL[i] * l.next(a) + inR[i] * r.next(b);
      },
    };
  },
};

export const polarityFx: KernelEffect = {
  id: 'polarity', name: 'Polarity', category: 'Utility', about: 'Turns one side upside down, or swaps the sides. For microphones that work against each other.',
  params: [
    { id: 'left', name: 'Left', min: 0, max: 1, def: 0, unit: '', options: ['Normal', 'Inverted'] },
    { id: 'right', name: 'Right', min: 0, max: 1, def: 0, unit: '', options: ['Normal', 'Inverted'] },
    { id: 'swap', name: 'Sides', min: 0, max: 1, def: 0, unit: '', options: ['As they are', 'Swapped'] },
  ],
  presets: [{ name: 'Flip the right side', params: { right: 1 } }, { name: 'Swap left and right', params: { swap: 1 } }],
  create(sr) {
    const l = new Smooth(sr), r = new Smooth(sr), s = new Smooth(sr);
    return {
      process(inL, inR, outL, outR, n, p) {
        const a = p.left >= 0.5 ? -1 : 1, b = p.right >= 0.5 ? -1 : 1, c = p.swap >= 0.5 ? 1 : 0;
        for (let i = 0; i < n; i++) { const x = s.next(c); outL[i] = (inL[i] + (inR[i] - inL[i]) * x) * l.next(a); outR[i] = (inR[i] + (inL[i] - inR[i]) * x) * r.next(b); }
      },
    };
  },
};

/** Readings from -70 LUFS up in tenths, so the whole song can be judged without keeping it. */
const BINS = 900, FLOOR = -70;
export const loudnessFx: KernelEffect = {
  id: 'loudness', name: 'Loudness meter', category: 'Metering', about: 'Shows how loud the sound is to the ear, in LUFS. The sound itself passes unchanged. Choosing the whole song starts a new measurement.',
  params: [{ id: 'show', name: 'Measure', min: 0, max: 2, def: 1, unit: '', options: ['Now (0.4 s)', 'Short (3 s)', 'Whole song'] }],
  meter: { name: 'Loudness (LUFS)', unit: '', min: -60, max: 0 },
  create(sr) {
    const [shelf, cut] = kWeighting(sr), step = Math.round(STEP_SECONDS * sr), ring = new Float64Array(30), powers = new Float64Array(BINS), counts = new Float64Array(BINS);
    let sum = 0, filled = 0, k = 0, heard = 0, show = -1;
    const over = (n: number) => { let s = 0; const m = Math.min(n, heard); for (let i = 1; i <= m; i++) s += ring[(k + 30 - i) % 30]; return m ? s / m : 0; };
    const clear = () => { powers.fill(0); counts.fill(0); };
    return {
      process(inL, inR, outL, outR, n, p) {
        const want = Math.round(p.show);
        if (want !== show) { show = want; clear(); }
        for (let i = 0; i < n; i++) {
          const l = cut.left(shelf.left(inL[i])), r = cut.right(shelf.right(inR[i]));
          outL[i] = inL[i]; outR[i] = inR[i];
          sum += l * l + r * r;
          if (++filled < step) continue;
          ring[k] = sum / step; k = (k + 1) % 30; heard++; sum = 0; filled = 0;
          const moment = over(4), at = Math.floor((toLufs(moment) - FLOOR) * 10);
          if (heard >= 4 && at >= 0) { const b = Math.min(BINS - 1, at); powers[b] += moment; counts[b]++; }
        }
      },
      meter() {
        if (show === 0) return Math.max(FLOOR, toLufs(over(4)));
        if (show === 1) return Math.max(FLOOR, toLufs(over(30)));
        const mean = (from: number) => { let s = 0, c = 0; for (let b = from; b < BINS; b++) { s += powers[b]; c += counts[b]; } return c ? s / c : 0; };
        const first = mean(0);
        return first ? toLufs(mean(Math.max(0, Math.round((toLufs(first) - 10 - FLOOR) * 10)))) : FLOOR;
      },
    };
  },
};
