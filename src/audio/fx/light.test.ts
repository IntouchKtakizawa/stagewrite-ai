import { expect, it } from 'vitest';
import { ampFx } from './kernels/guitar';
import { distortionFx, fuzzFx, overdriveFx, tapeFx, tubeFx } from './kernels/saturation';
import { dB, make, rms, run, SR, tone } from './testing';

// Soft enough for the overtones to stay where both rates have room for them.
it.each([tapeFx, tubeFx, overdriveFx, distortionFx, fuzzFx, ampFx].map((f) => [f.id, f] as const))('%s sounds the same and is as late in light playback', (_, fx) => {
  const x = make(0.5, (t) => 0.1 * Math.sin(2 * Math.PI * 300 * t)), full = run(fx, {}, x).l, light = run(fx, {}, x, x, SR, fx.create(SR, true)).l;
  const off = full.map((v, i) => v - light[i]);
  expect(dB(rms(off, 0.1) / rms(full, 0.1))).toBeLessThan(-35);
});

it('light playback of distortion takes clearly less work', () => {
  const x = tone(440, 0.3, 1);
  for (const fx of [ampFx, distortionFx]) {
    // Taken in turns, and the best of several, so that a busy machine slows both alike.
    const best = [Infinity, Infinity];
    for (let k = 0; k < 8; k++) for (const light of [0, 1]) { const kernel = fx.create(SR, light === 1), at = performance.now(); run(fx, {}, x, x, SR, kernel); best[light] = Math.min(best[light], performance.now() - at); }
    expect(best[1] / best[0], fx.id).toBeLessThan(0.85);
  }
}, 30_000);
