// Algorithmic reverb: a few early reflections, then a feedback network of eight delays mixed by a
// Householder matrix. Every size keeps its decay time, because the feedback is worked out from it.
import { Biquad, CHUNK, DelayLine, flush, glide, Knob, Smooth } from '../dsp';
import type { KernelEffect } from '../types';

const LINES = [0.0297, 0.0371, 0.0411, 0.0437, 0.0533, 0.0617, 0.0683, 0.0719];
const DIFFUSE = [0.0047, 0.0036, 0.0127, 0.0093];
const EARLY = [[0.011, 0.6], [0.017, -0.45], [0.023, 0.38], [0.031, -0.3], [0.043, 0.22]];

export const reverbFx: KernelEffect = {
  id: 'reverb', name: 'Reverb', category: 'Reverb and delay', about: 'Rooms, halls and plates.',
  params: [
    { id: 'size', name: 'Size', min: 10, max: 200, def: 100, unit: '%' },
    { id: 'decay', name: 'Decay', min: 0.1, max: 15, def: 1.8, unit: 's', scale: 'log' },
    { id: 'predelay', name: 'Pre-delay', min: 0, max: 200, def: 15, unit: 'ms' },
    { id: 'damp', name: 'Damping', min: 500, max: 18000, def: 6500, unit: 'Hz', scale: 'log' },
    { id: 'lowcut', name: 'Low cut', min: 20, max: 1000, def: 120, unit: 'Hz', scale: 'log' },
    { id: 'early', name: 'Early reflections', min: 0, max: 100, def: 40, unit: '%' },
    { id: 'width', name: 'Width', min: 0, max: 100, def: 100, unit: '%' },
    { id: 'mix', name: 'Mix', min: 0, max: 100, def: 22, unit: '%' },
  ],
  presets: [
    { name: 'Small room', params: { size: 35, decay: 0.45, predelay: 3, damp: 7500, early: 80, mix: 18 } },
    { name: 'Live room', params: { size: 70, decay: 0.9, predelay: 8, damp: 7000, early: 65, mix: 20 } },
    { name: 'Hall', params: { size: 150, decay: 3.2, predelay: 28, damp: 5000, early: 25, mix: 25 } },
    { name: 'Plate', params: { size: 60, decay: 1.9, predelay: 0, damp: 11000, lowcut: 220, early: 0, mix: 24 } },
    { name: 'Endless', params: { size: 200, decay: 12, predelay: 40, damp: 4200, early: 10, mix: 45 } },
    { name: 'For sending to', params: { mix: 100 } },
  ],
  tail: (p) => p.decay + p.predelay / 1000 + 0.2,
  create(sr) {
    const pre = [new DelayLine(0.2 * sr), new DelayLine(0.2 * sr)], early = [new DelayLine(0.12 * sr), new DelayLine(0.12 * sr)];
    const diff = DIFFUSE.map((t) => [new DelayLine(t * sr * 1.1), new DelayLine(t * sr * 1.1)]);
    const lines = LINES.map((t) => new DelayLine(t * 2 * sr + 64)), low = new Float64Array(8), out = new Float64Array(8), fb = new Float64Array(8);
    const cut = new Biquad(sr), size = new Smooth(sr, 0.15), mix = new Smooth(sr), reflect = new Smooth(sr), width = new Smooth(sr), cutHz = new Knob(sr, true), lfo = new Float64Array(8).map((_, i) => i / 8);
    const lfoStep = lfo.map((_, i) => (0.31 + i * 0.073) / sr);
    return {
      process(inL, inR, outL, outR, n, p) {
        const damp = glide(1 / (2 * Math.PI * Math.min(p.damp, sr * 0.45)), sr), predelay = Math.round((p.predelay / 1000) * sr);
        const sz = p.size / 100;
        for (let k = 0; k < 8; k++) fb[k] = 10 ** ((-3 * LINES[k] * (Number.isNaN(size.value) ? sz : size.value)) / p.decay);
        for (let i = 0; i < n; i++) {
          if (i % CHUNK === 0) cut.set('highpass', cutHz.next(p.lowcut));
          const s = size.next(sz), m = mix.next(p.mix / 100), e = reflect.next(p.early / 100), w = width.next(p.width / 100);
          pre[0].write(cut.left(inL[i])); pre[1].write(cut.right(inR[i]));
          let l = pre[0].tap(predelay), r = pre[1].tap(predelay);
          early[0].write(l); early[1].write(r);
          let el = 0, er = 0;
          if (e) for (let k = 0; k < EARLY.length; k++) { const d = EARLY[k][0] * sr * Math.min(1, s); el += early[0].read(d) * EARLY[k][1]; er += early[1].read(d * 1.13) * EARLY[k][1]; }
          for (let k = 0; k < 4; k++) {
            const d = DIFFUSE[k] * sr, a = diff[k][0].read(d), b = diff[k][1].read(d * 1.07);
            const x = l - 0.6 * a, y = r - 0.6 * b;
            diff[k][0].write(x); diff[k][1].write(y);
            l = a + 0.6 * x; r = b + 0.6 * y;
          }
          let sum = 0;
          for (let k = 0; k < 8; k++) {
            lfo[k] += lfoStep[k]; if (lfo[k] >= 1) lfo[k] -= 1;
            const wob = (lfo[k] < 0.5 ? lfo[k] : 1 - lfo[k]) * 12;
            low[k] = flush(low[k] + (lines[k].read(LINES[k] * s * sr + wob) - low[k]) * damp);
            out[k] = low[k] * fb[k];
            sum += out[k];
          }
          sum *= 0.25;
          for (let k = 0; k < 8; k++) lines[k].write(out[k] - sum + (k & 1 ? r : l) * 0.35);
          const wl = out[0] - out[2] + out[4] - out[6] + el * e, wr = out[1] - out[3] + out[5] - out[7] + er * e;
          const mid = (wl + wr) / 2, side = ((wl - wr) / 2) * w;
          outL[i] = inL[i] * (1 - m) + (mid + side) * m;
          outR[i] = inR[i] * (1 - m) + (mid - side) * m;
        }
      },
    };
  },
};
