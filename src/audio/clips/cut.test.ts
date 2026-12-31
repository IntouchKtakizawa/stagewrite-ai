import { expect, it } from 'vitest';
import { cutClip } from './cut';

const RATE = 1000, ramp = Float32Array.from({ length: 1000 }, (_, i) => i);
const sound = { sampleRate: RATE, length: 1000, numberOfChannels: 1, getChannelData: () => ramp } as unknown as AudioBuffer;
const clip = { offset: 0.2, length: 0.5, loopLength: 0, gain: 1, fadeIn: 0, fadeOut: 0 };

it('cuts the part that plays, at its level', () => {
  const [x] = cutClip(sound, { ...clip, gain: 0.5 });
  expect(x.length).toBe(500); expect(x[100]).toBeCloseTo(150); expect(x[300]).toBeCloseTo(250);
});
it('goes round a loop', () => {
  const [x] = cutClip(sound, { ...clip, loopLength: 0.1, length: 0.35 });
  expect(x.length).toBe(350); expect(x[50]).toBeCloseTo(250); expect(x[150]).toBeCloseTo(250); expect(x[250]).toBeCloseTo(250);
});
it('fades, and stops at the end of the file', () => {
  const [x] = cutClip(sound, { ...clip, offset: 0.8, length: 0.5, fadeIn: 0.1 });
  expect(x.length).toBe(200); expect(x[0]).toBe(0); expect(x[50]).toBeLessThan(850); expect(x[150]).toBeCloseTo(950);
});
