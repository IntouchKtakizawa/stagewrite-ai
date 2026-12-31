// Look-ahead limiter. It sees every peak before it arrives and is already turned down when it does, so
// nothing passes the ceiling and nothing is clipped. Peaks between samples are estimated by reading
// the signal at four times the rate.
import { DelayLine, dbToGain, gainToDb, glide, Smooth } from '../dsp';
import type { KernelEffect } from '../types';

const LOOK_SECONDS = 0.005;
/** Half the length of the interpolation filter, in samples. */
const HALF = 6;
/** Windowed sinc at a quarter, a half and three quarters of a sample. */
const PHASES = [0.25, 0.5, 0.75].map((f) => {
  const taps = Array.from({ length: HALF * 2 }, (_, i) => { const x = i - HALF + 1 - f, w = 0.5 + 0.5 * Math.cos((Math.PI * x) / HALF); return x === 0 ? 1 : (Math.sin(Math.PI * x) / (Math.PI * x)) * w; });
  const sum = taps.reduce((a, b) => a + b, 0);
  return Float64Array.from(taps, (t) => t / sum);
});

export const limiterFx: KernelEffect = {
  id: 'limiter', name: 'Limiter', category: 'Dynamics', about: 'Raises the level without letting any peak through, including those between samples.',
  params: [
    { id: 'gain', name: 'Input gain', min: 0, max: 24, def: 0, unit: 'dB' },
    { id: 'ceiling', name: 'Ceiling', min: -12, max: 0, def: -1, unit: 'dB' },
    { id: 'release', name: 'Release', min: 5, max: 1000, def: 80, unit: 'ms', scale: 'log' },
  ],
  presets: [
    { name: 'Louder', params: { gain: 6, ceiling: -1, release: 80 } },
    { name: 'Only a safety net', params: { gain: 0, ceiling: -1, release: 150 } },
    { name: 'Loud and dense', params: { gain: 10, ceiling: -1, release: 40 } },
  ],
  meter: { name: 'Gain reduction', unit: 'dB', min: 0, max: 18 },
  latency: (sr) => Math.round(LOOK_SECONDS * sr) + HALF,
  create(sr) {
    const look = Math.round(LOOK_SECONDS * sr), late = look + HALF;
    const l = new DelayLine(late + 1), r = new DelayLine(late + 1), histL = new Float64Array(HALF * 2), histR = new Float64Array(HALF * 2);
    let h = 0;
    // Lowest gain wanted within the look-ahead (a queue that keeps only candidates), then averaged over
    // the same time: the average reaches the lowest value exactly when the peak comes out.
    const size = look + 2, at = new Int32Array(size), want = new Float64Array(size), ring = new Float64Array(look).fill(1);
    const raise = new Smooth(sr);
    let head = 0, tail = 0, clock = 0, sum = look, k = 0, env = 1, now = 1;
    return {
      process(inL, inR, outL, outR, n, p) {
        const gain = dbToGain(p.gain), ceiling = dbToGain(p.ceiling), rel = glide(p.release / 1000, sr);
        for (let i = 0; i < n; i++) {
          const g = raise.next(gain), x = inL[i] * g, y = inR[i] * g;
          l.write(x); r.write(y);
          histL[h] = x; histR[h] = y; h = (h + 1) % (HALF * 2);
          const mid = (h + HALF - 1) % (HALF * 2);
          let peak = Math.max(Math.abs(histL[mid]), Math.abs(histR[mid]));
          // Interpolating is only worth it where a peak could be hiding.
          if (peak > ceiling * 0.4) for (const taps of PHASES) {
            let a = 0, b = 0;
            for (let t = 0; t < HALF * 2; t++) { const j = (h + t) % (HALF * 2); a += histL[j] * taps[t]; b += histR[j] * taps[t]; }
            peak = Math.max(peak, Math.abs(a), Math.abs(b));
          }
          const need = peak > ceiling ? ceiling / peak : 1;
          while (tail !== head && want[(tail + size - 1) % size] >= need) tail = (tail + size - 1) % size;
          want[tail] = need; at[tail] = clock; tail = (tail + 1) % size;
          if (at[head] <= clock - look) head = (head + 1) % size;
          const lowest = want[head];
          env = lowest < env ? lowest : env + (lowest - env) * rel;
          sum += env - ring[k]; ring[k] = env; k = (k + 1) % look; clock++;
          now = Math.min(1, sum / look);
          outL[i] = l.tap(late) * now; outR[i] = r.tap(late) * now;
        }
        // Rounding would build up in a running sum.
        sum = 0; for (let j = 0; j < look; j++) sum += ring[j];
      },
      meter: () => -gainToDb(now),
    };
  },
};
