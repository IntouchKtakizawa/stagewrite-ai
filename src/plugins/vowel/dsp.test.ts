import { describe, expect, it } from 'vitest';
import { VowelFilter } from './dsp';

const RATE = 48000, N = RATE / 2;
const flat = (v: number) => new Float32Array(N).fill(v);
/** How much of a tone comes out, against what goes in. */
function gain(hz: number, vowel: number, size = 100, edge = 100, mix = 100): number {
  const x = Float32Array.from({ length: N }, (_, i) => Math.sin((2 * Math.PI * hz * i) / RATE)), y = [new Float32Array(N), new Float32Array(N)];
  new VowelFilter(RATE).process([x], y, 0, N, flat(vowel), flat(size), flat(edge), flat(mix));
  expect(y[1]).toEqual(y[0]);
  return Math.max(...y[0].subarray(N / 2).map(Math.abs));
}

describe('the vowel filter', () => {
  it('lets through what the vowel has and holds back the rest', () => {
    expect(gain(730, 0)).toBeGreaterThan(4 * gain(270, 0));
    expect(gain(270, 2)).toBeGreaterThan(4 * gain(730, 2));
    expect(gain(2290, 2)).toBeGreaterThan(3 * gain(1000, 2));
  });
  it('sounds deeper with a longer throat', () => expect(gain(270 / 1.5, 2, 150)).toBeGreaterThan(2 * gain(270, 2, 150)));
  it('leaves the sound alone when nothing is mixed in', () => expect(gain(500, 3, 100, 50, 0)).toBeCloseTo(1, 3));
  it('is stable when the vowel is thrown about', () => {
    const x = Float32Array.from({ length: N }, (_, i) => (i % 97 < 48 ? 1 : -1)), y = [new Float32Array(N)], jump = Float32Array.from({ length: N }, (_, i) => (i % 64 < 32 ? 0 : 4));
    new VowelFilter(RATE).process([x], y, 0, N, jump, flat(60), flat(100), flat(100));
    expect(Math.max(...y[0].map(Math.abs))).toBeLessThan(6);
  });
});
