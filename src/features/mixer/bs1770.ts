// Loudness after ITU-R BS.1770-4 and EBU Tech 3342, used until audio/fx/loudness.ts is part of the app.
import type { Loudness } from './loudness';

const lufs = (power: number) => (power > 0 ? -0.691 + 10 * Math.log10(power) : -Infinity);
const db = (v: number) => (v > 0 ? 20 * Math.log10(v) : -Infinity);

type Coefficients = [b0: number, b1: number, b2: number, a1: number, a2: number];
/** The two filters of the K weighting, worked out for any sample rate from their analogue form. */
function weighting(rate: number): [Coefficients, Coefficients] {
  const bend = (hz: number) => Math.tan((Math.PI * hz) / rate);
  const k = bend(1681.974450955533), q = 0.7071752369554196, high = 10 ** (3.999843853973347 / 20), mid = high ** 0.4996667741545416, a = 1 + k / q + k * k;
  const j = bend(38.13547087602444), r = 0.5003270373238773, c = 1 + j / r + j * j;
  return [
    [(high + (mid * k) / q + k * k) / a, (2 * (k * k - high)) / a, (high - (mid * k) / q + k * k) / a, (2 * (k * k - 1)) / a, (1 - k / q + k * k) / a],
    [1, -2, 1, (2 * (j * j - 1)) / c, (1 - j / r + j * j) / c],
  ];
}

const mean = (list: number[]) => (list.length ? list.reduce((s, x) => s + x, 0) / list.length : 0);
const ABSOLUTE = 10 ** ((-70 + 0.691) / 10);
const gate = (list: number[], below: number) => { const loud = list.filter((p) => p > ABSOLUTE), limit = Math.max(ABSOLUTE, mean(loud) / 10 ** (below / 10)); return loud.filter((p) => p > limit); };

const TAPS = 12;
/** Values of a windowed sinc at a quarter, a half and three quarters of the way between two samples. */
const BETWEEN = [0.25, 0.5, 0.75].map((f) => Float64Array.from({ length: TAPS * 2 }, (_, i) => { const x = i - TAPS + 1 - f; return ((Math.sin(Math.PI * x) / (Math.PI * x)) * (1 + Math.cos((Math.PI * x) / TAPS))) / 2; }));
/** Highest point of the waveform between the samples. It lies beside a sample that is higher than its neighbours, so only those are looked at, and only the loud ones. */
function truePeak(channels: readonly Float32Array[], samples: number): number {
  let top = samples;
  const least = samples * 0.6;
  for (const x of channels) for (let i = TAPS + 1; i < x.length - TAPS - 1; i++) {
    const v = Math.abs(x[i]);
    if (v < least || v < Math.abs(x[i - 1]) || v < Math.abs(x[i + 1])) continue;
    for (const from of [i - 1, i]) for (const h of BETWEEN) { let sum = 0; for (let k = 0; k < h.length; k++) sum += h[k] * x[from - TAPS + 1 + k]; if (sum > top) top = sum; else if (-sum > top) top = -sum; }
  }
  return top;
}

export function measure(channels: readonly Float32Array[], rate: number): Loudness {
  const step = Math.round(rate / 10), steps = Math.floor((channels[0]?.length ?? 0) / step), power = new Array<number>(steps).fill(0);
  let peak = 0;
  for (const x of channels) {
    const [s, h] = weighting(rate);
    let s1 = 0, s2 = 0, h1 = 0, h2 = 0;
    for (let n = 0, i = 0; n < steps; n++) {
      let sum = 0;
      for (const end = i + step; i < end; i++) {
        const v = s[0] * x[i] + s1;
        s1 = s[1] * x[i] - s[3] * v + s2; s2 = s[2] * x[i] - s[4] * v;
        const w = h[0] * v + h1;
        h1 = h[1] * v - h[3] * w + h2; h2 = h[2] * v - h[4] * w;
        sum += w * w;
      }
      power[n] += sum / step;
    }
    for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); if (v > peak) peak = v; }
  }
  const windows = (n: number) => Array.from({ length: Math.max(0, steps - n + 1) }, (_, i) => mean(power.slice(i, i + n)));
  const moments = windows(4), shorts = windows(30), spread = gate(shorts, 20).sort((a, b) => a - b), at = (share: number) => lufs(spread[Math.round((spread.length - 1) * share)]);
  return {
    integrated: lufs(mean(gate(moments, 10))), shortTermMax: lufs(Math.max(0, ...shorts)), momentaryMax: lufs(Math.max(0, ...moments)),
    range: spread.length > 1 ? at(0.95) - at(0.1) : 0, samplePeak: db(peak), truePeak: db(truePeak(channels, peak)),
  };
}
