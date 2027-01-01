import { describe, expect, it } from 'vitest';
import { tidyTake } from './tidy';

const RATE = 48000;
/** Quiet noise with a tone in it from `from` to `to` seconds. */
const take = (seconds: number, from: number, to: number, level: number, noise = 0.0005) => Float32Array.from({ length: seconds * RATE }, (_, i) => {
  const t = i / RATE;
  return noise * Math.sin(i * 12.9898) + (t >= from && t < to ? level * Math.sin(2 * Math.PI * 440 * t) : 0);
});
const peak = (x: Float32Array) => x.reduce((a, b) => Math.max(a, Math.abs(b)), 0);

describe('tidying a take of the microphone', () => {
  it('cuts the silence before and after, and keeps the first sound', () => {
    const [out] = tidyTake([take(3, 1, 1.5, 0.2)], RATE)!;
    expect(out.length / RATE).toBeGreaterThan(0.5);
    expect(out.length / RATE).toBeLessThan(0.61);
    // The tone begins within a hundredth of a second.
    expect(out.slice(0, 0.012 * RATE).some((x) => Math.abs(x) > 0.4)).toBe(true);
  });
  it('brings the peak to 1 dB below full scale, down as well as up', () => {
    for (const level of [0.05, 0.99]) expect(20 * Math.log10(peak(tidyTake([take(1, 0.2, 0.8, level)], RATE)![0]))).toBeCloseTo(-1, 1);
  });
  it('raises both sides by the same amount', () => {
    const [l, r] = tidyTake([take(1, 0.2, 0.8, 0.4), take(1, 0.2, 0.8, 0.1)], RATE)!;
    expect(l.length).toBe(r.length);
    expect(peak(l) / peak(r)).toBeCloseTo(4, 1);
  });
  it('does not turn the noise of an idle input into a sound', () => {
    expect(tidyTake([take(1, 0, 0, 0)], RATE)).toBeNull();
    expect(tidyTake([new Float32Array(0)], RATE)).toBeNull();
    expect(tidyTake([], RATE)).toBeNull();
  });
  it('begins and ends at nothing, so it cannot click', () => {
    const [out] = tidyTake([take(1, 0, 1, 0.5)], RATE)!;
    expect(out[0]).toBe(0);
    expect(Math.abs(out[out.length - 1])).toBe(0);
  });
});
