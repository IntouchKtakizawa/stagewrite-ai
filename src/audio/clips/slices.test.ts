import { describe, expect, it } from 'vitest';
import { addNoise, drumLoop, PATTERNS, silence } from '../analysis/testSounds';
import type { Leg } from './buffers';
import { sliceSound } from './slices';

const SR = 48000, { x, onsets } = drumLoop(104, 2, PATTERNS.breakbeat, { rate: SR, loose: 0.03, lead: 0.1 });
const db = (y: Float32Array, a: number, b: number) => { let s = 0; for (let i = a; i < b; i++) s += y[i] ** 2; return 10 * Math.log10(s / (b - a) + 1e-12); };
/** Cells from one hit to the next, with every hit moved by what `by` says. */
const cells = (by: (i: number) => number, long = x.length): Leg[] => {
  const src = [0, ...onsets, long], dst = [0, ...onsets.map((o, i) => o + by(i)), long];
  return src.slice(1).map((to, i) => ({ from: src[i] / SR, to: to / SR, at: dst[i] / SR, end: dst[i + 1] / SR }));
};
const by = (i: number) => ((i * 37) % 11) * 96 - 480;

describe('laying out slices', () => {
  it('gives back the very samples when nothing moves', () => expect(sliceSound([x], SR, cells(() => 0))[0]).toEqual(x));
  it('keeps every hit as it was, to the sample, at its new place', () => {
    const y = sliceSound([x], SR, cells(by))[0];
    expect(y).toHaveLength(x.length);
    onsets.forEach((o, i) => {
      // Up to where the next piece begins to come in.
      const next = i + 1 < onsets.length ? Math.min(onsets[i + 1] - o, onsets[i + 1] + by(i + 1) - o - by(i)) - 300 : 2000;
      for (let k = 0; k < Math.min(2000, next); k++) if (y[o + by(i) + k] !== x[o + k]) throw new Error(`hit ${i} differs ${k} samples in`);
    });
  });
  it('strikes nothing twice and leaves no hole where hits move apart', () => {
    const slow = cells(() => 0).map((c) => ({ ...c, at: c.at * 1.5, end: c.end * 1.5 })), y = sliceSound([x], SR, slow)[0];
    let worst = -99;
    onsets.slice(0, -1).forEach((o, i) => { const next = onsets[i + 1]; worst = Math.max(worst, db(y, Math.round(next * 1.5) - 1500, Math.round(next * 1.5) - 200) - db(x, next - 1500, next - 200)); expect(o).toBeLessThan(next); });
    // What fills the gap is never louder than the tail it comes from.
    expect(worst).toBeLessThan(1);
    const hum = addNoise(silence(1, SR), 0.2), z = sliceSound([hum], SR, [{ from: 0, to: 0.5, at: 0, end: 0.7 }, { from: 0.5, to: 1, at: 0.7, end: 1.2 }])[0];
    expect(Math.abs(db(z, 0.6 * SR, 0.69 * SR) - db(hum, 0, 0.4 * SR))).toBeLessThan(1.5);
  });
  it('moves two microphones alike', () => {
    const far = new Float32Array(x.length); far.set(x.subarray(0, x.length - 200), 200);
    const a = sliceSound([x], SR, cells(by))[0], b = sliceSound([far], SR, cells(by))[0];
    // Still 200 samples apart right after each hit.
    onsets.slice(0, -1).forEach((o, i) => { const at = o + by(i) + 200; for (let k = 0; k < 400; k++) if (Math.abs(b[at + k] - a[at + k - 200]) > 1e-9) throw new Error(`hit ${i}`); });
  });
  it('backwards is the same thing turned round', () => {
    const forward = cells(by), long = x.length / SR, mirrored = forward.map((c) => ({ from: long - c.to, to: long - c.from, at: long - c.end, end: long - c.at })).reverse();
    expect(sliceSound([x.slice().reverse()], SR, mirrored, true)[0]).toEqual(sliceSound([x], SR, forward)[0].reverse());
  });
});
