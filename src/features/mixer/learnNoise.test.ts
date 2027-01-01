import { describe, expect, it } from 'vitest';
import { hiss, make } from '../../audio/fx/testing';
import { quietest, sounding } from './learnNoise';

const noise = hiss(6, 0.01, 3);
/** A second of nothing, then a voice that rests from 3 to 4 s, and a fade to nothing at the end. */
const take = make(6, (t, i) => (t < 1 ? 0 : (noise[i] + (t > 3 && t < 4 ? 0 : 0.3 * Math.sin(2 * Math.PI * 300 * t))) * Math.min(1, 6 - t)));

describe('the passage the noise is learned from', () => {
  it('is the rest between the words, not the gap or the fade', () => {
    const p = quietest(take, take)!;
    expect(p.from / 48000).toBeGreaterThanOrEqual(3); expect(p.to / 48000).toBeLessThanOrEqual(4.01);
    expect(10 * Math.log10(p.power)).toBeCloseTo(10 * Math.log10(0.01 ** 2 / 3), 0);
  });
  it('is none when all of it is as loud, or silent', () => {
    expect(quietest(noise, noise)).toBeNull();
    expect(quietest(new Float32Array(96000), new Float32Array(96000))).toBeNull();
  });
  it('is the longest part that sounds, in a passage somebody chose', () => {
    const p = sounding(take, take)!;
    expect(p.from / 48000).toBeCloseTo(1, 1); expect(p.to / 48000).toBeGreaterThan(5.9);
    expect(sounding(new Float32Array(96000), new Float32Array(96000))).toBeNull();
  });
});
