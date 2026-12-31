// Gain and balance, the three-band equaliser and the compressor.
import { Biquad, CHUNK, dbToGain, flush, gainToDb, glide, Knob, Smooth } from '../dsp';
import type { KernelEffect } from '../types';

export const gainFx: KernelEffect = {
  id: 'gain', name: 'Gain', category: 'Utility', about: 'Level, balance, polarity and stereo width.',
  params: [
    { id: 'gain', name: 'Gain', min: -36, max: 24, def: 0, unit: 'dB' },
    { id: 'balance', name: 'Balance', min: -100, max: 100, def: 0, unit: '%' },
    { id: 'width', name: 'Width', min: 0, max: 200, def: 100, unit: '%' },
    { id: 'invert', name: 'Polarity', min: 0, max: 1, def: 0, unit: '', options: ['Normal', 'Inverted'] },
  ],
  presets: [{ name: 'Mono', params: { width: 0 } }],
  create(sr) {
    const g = new Smooth(sr), b = new Smooth(sr), w = new Smooth(sr);
    return {
      process(inL, inR, outL, outR, n, p) {
        const target = dbToGain(p.gain) * (p.invert >= 0.5 ? -1 : 1);
        for (let i = 0; i < n; i++) {
          const gain = g.next(target), bal = b.next(p.balance / 100), wide = w.next(p.width / 100);
          const mid = (inL[i] + inR[i]) / 2, side = ((inL[i] - inR[i]) / 2) * wide;
          outL[i] = (mid + side) * gain * (bal > 0 ? 1 - bal : 1);
          outR[i] = (mid - side) * gain * (bal < 0 ? 1 + bal : 1);
        }
      },
    };
  },
};

export const eq3Fx: KernelEffect = {
  id: 'eq3', name: 'Three-band EQ', category: 'EQ and filters', about: 'Quick tone control with low, middle and high.',
  params: [
    { id: 'low', name: 'Low', min: -18, max: 18, def: 0, unit: 'dB' },
    { id: 'mid', name: 'Mid', min: -18, max: 18, def: 0, unit: 'dB' },
    { id: 'high', name: 'High', min: -18, max: 18, def: 0, unit: 'dB' },
    { id: 'lowHz', name: 'Low frequency', min: 40, max: 500, def: 120, unit: 'Hz', scale: 'log' },
    { id: 'midHz', name: 'Mid frequency', min: 200, max: 6000, def: 1000, unit: 'Hz', scale: 'log' },
    { id: 'highHz', name: 'High frequency', min: 2000, max: 16000, def: 8000, unit: 'Hz', scale: 'log' },
  ],
  presets: [
    { name: 'Warm', params: { low: 3, mid: -1.5, high: -3 } },
    { name: 'Clear', params: { low: -3, mid: 1, high: 4, midHz: 2500 } },
    { name: 'Less box', params: { mid: -5, midHz: 450 } },
  ],
  create(sr) {
    const low = new Biquad(sr), mid = new Biquad(sr), high = new Biquad(sr), gains = [0, 1, 2].map(() => new Knob(sr)), hz = [0, 1, 2].map(() => new Knob(sr, true));
    return {
      process(inL, inR, outL, outR, n, p) {
        for (let i = 0; i < n; i++) {
          if (i % CHUNK === 0) { low.set('lowshelf', hz[0].next(p.lowHz), Math.SQRT1_2, gains[0].next(p.low)); mid.set('peak', hz[1].next(p.midHz), 0.8, gains[1].next(p.mid)); high.set('highshelf', hz[2].next(p.highHz), Math.SQRT1_2, gains[2].next(p.high)); }
          outL[i] = high.left(mid.left(low.left(inL[i]))); outR[i] = high.right(mid.right(low.right(inR[i])));
        }
      },
    };
  },
};

export const compressorFx: KernelEffect = {
  id: 'compressor', name: 'Compressor', category: 'Dynamics', about: 'Evens out loud and quiet. Both sides are turned down together, so the image stays put.',
  params: [
    { id: 'threshold', name: 'Threshold', min: -60, max: 0, def: -18, unit: 'dB' },
    { id: 'ratio', name: 'Ratio', min: 1, max: 20, def: 3, unit: ':1', scale: 'log' },
    { id: 'attack', name: 'Attack', min: 0.1, max: 200, def: 10, unit: 'ms', scale: 'log' },
    { id: 'release', name: 'Release', min: 5, max: 2000, def: 120, unit: 'ms', scale: 'log' },
    { id: 'knee', name: 'Knee', min: 0, max: 24, def: 6, unit: 'dB' },
    { id: 'makeup', name: 'Make-up', min: 0, max: 24, def: 0, unit: 'dB' },
    { id: 'mix', name: 'Mix', min: 0, max: 100, def: 100, unit: '%' },
    // Lets the kick of a whole kit move it, and not the snare and the cymbals.
    { id: 'highcut', name: 'Ignore above', min: 40, max: 20000, def: 20000, unit: 'Hz', scale: 'log' },
  ],
  presets: [
    { name: 'Gentle vocal', params: { threshold: -22, ratio: 2.5, attack: 12, release: 150, makeup: 3 } },
    { name: 'Firm vocal', params: { threshold: -26, ratio: 4, attack: 5, release: 90, makeup: 6 } },
    { name: 'Drum punch', params: { threshold: -18, ratio: 4, attack: 30, release: 80, makeup: 4 } },
    { name: 'Parallel', params: { threshold: -36, ratio: 10, attack: 2, release: 100, makeup: 12, mix: 35 } },
  ],
  meter: { name: 'Gain reduction', unit: 'dB', min: 0, max: 24 }, sidechain: true,
  create(sr) {
    // Reduction in dB, smoothed after the curve, so attack and release are the times printed on them.
    const wet = new Smooth(sr), make = new Smooth(sr), hi = new Biquad(sr), steep = new Biquad(sr);
    let gr = 0;
    return {
      process(inL, inR, outL, outR, n, p, keyL = inL, keyR = inR) {
        const at = glide(p.attack / 1000, sr), rel = glide(p.release / 1000, sr), slope = 1 - 1 / p.ratio, half = p.knee / 2, makeup = dbToGain(p.makeup), low = p.highcut < 20000, top = Math.min(p.highcut, sr * 0.45);
        if (low) { hi.set('lowpass', top); steep.set('lowpass', top); }
        for (let i = 0; i < n; i++) {
          const l = low ? steep.left(hi.left(keyL[i])) : keyL[i], r = low ? steep.right(hi.right(keyR[i])) : keyR[i];
          const over = gainToDb(Math.max(Math.abs(l), Math.abs(r))) - p.threshold;
          const want = over <= -half ? 0 : over >= half ? over * slope : (slope * (over + half) ** 2) / (2 * p.knee);
          gr = flush(gr + (want - gr) * (want > gr ? at : rel));
          const m = wet.next(p.mix / 100), g = dbToGain(-gr) * make.next(makeup) * m + 1 - m;
          outL[i] = inL[i] * g; outR[i] = inR[i] * g;
        }
      },
      meter: () => gr,
    };
  },
};
