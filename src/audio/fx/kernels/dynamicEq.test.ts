import { describe, expect, it } from 'vitest';
import { click, dB, gainAt, levelAt, make, run, SR, step, tone } from '../testing';
import { dynamicFx, dynamicNow, dynamicReach, dynamicResponse, moveOf } from './dynamicEq';

const bell = { f3: 1000, q3: 2, d3: -10, h3: -30, a3: 5, r3: 100 };
const heard = (hz: number, amp: number, p: Record<string, number>) => { const x = tone(hz, amp, 1.2); return dB(levelAt(run(dynamicFx, p, x).l, hz, 0.8, 1.2) / amp); };

describe('dynamic EQ', () => {
  it('changes nothing while nothing is set', () => {
    const x = tone(440, 0.5, 0.2);
    expect(run(dynamicFx, {}, x).l).toEqual(x);
    expect(dynamicResponse({}, 1000, SR)).toBe(0);
  });
  it('turns its own part down when that is loud, as far as it may and no further', () => {
    expect(heard(1000, 0.5, bell)).toBeCloseTo(-10, 1);
    // 6 dB over the threshold at 3:4 is 4.5 dB.
    expect(heard(1000, 10 ** (-24 / 20), bell)).toBeCloseTo(-4.5, 0);
    expect(Math.abs(heard(1000, 0.01, bell))).toBeLessThan(0.05);
    expect(heard(1000, 0.5, { ...bell, d3: 6 })).toBeCloseTo(6, 1);
  });
  it('is not moved by loud sounds elsewhere, and leaves them alone', () => {
    // At 100 Hz the band hears 26 dB less, which is under its threshold.
    expect(Math.abs(heard(100, 0.3, bell))).toBeLessThan(0.05);
    const low = tone(100, 0.3, 1.2), soft = tone(1000, 0.005, 1.2), out = run(dynamicFx, bell, low.map((v, i) => v + soft[i])).l;
    expect(dB(levelAt(out, 1000, 0.8, 1.2) / 0.005)).toBeGreaterThan(-0.5);
  });
  it('listens to another channel when it is given one', () => {
    const x = tone(1000, 0.05, 1), kick = make(1, (t) => (t < 0.5 ? 0.5 * Math.sin(2 * Math.PI * 1000 * t) : 0)), k = dynamicFx.create(SR), out = new Float32Array(x.length), l = new Float32Array(128), r = new Float32Array(128);
    const p = Object.fromEntries(dynamicFx.params.map((d) => [d.id, (bell as Record<string, number>)[d.id] ?? d.def]));
    for (let i = 0; i + 128 <= x.length; i += 128) { k.process(x.subarray(i, i + 128), x.subarray(i, i + 128), l, r, 128, p, kick.subarray(i, i + 128), kick.subarray(i, i + 128)); out.set(l, i); }
    expect(dB(levelAt(out, 1000, 0.3, 0.5) / 0.05)).toBeCloseTo(-10, 1);
    expect(Math.abs(dB(levelAt(out, 1000, 0.9, 1) / 0.05))).toBeLessThan(0.6);
  });
  it.each([44100, 48000, 96000])('draws the curve that is heard at %i Hz', (sr) => {
    const p = { g1: 6, f1: 150, g2: -9, f2: 500, q2: 3, g3: 4, f3: 2500, g4: -6, f4: 8000, out: 2 }, ir = run(dynamicFx, p, click(1, 1, sr), undefined, sr).l;
    for (const hz of [40, 150, 500, 900, 2500, 8000, 15000]) expect(Math.abs(gainAt(ir, hz, sr) - dynamicResponse(p, hz, sr)), `${hz}`).toBeLessThan(0.1);
  });
  it('reports where each band is, so the moving curve is the true one', () => {
    const x = tone(1000, 0.5, 1), out = run(dynamicFx, bell, x), now = out.meter.at(-1)!;
    expect([0, 1, 2, 3].map((b) => moveOf(now, b)).map(Math.round)).toEqual([0, 0, 10, 0]);
    expect(dynamicNow(bell, now, 1000, SR)).toBeCloseTo(dB(levelAt(out.l, 1000, 0.7, 1) / 0.5), 1);
    expect(dynamicReach(bell, 1000, SR)).toBeCloseTo(-10, 3);
  });
  it('moves without clicks', () => {
    const x = make(1, (t) => (t < 0.5 ? 0.5 : 0.01) * Math.sin(2 * Math.PI * 200 * t)), p = { t2: 1, f2: 200, d2: -18, h2: -40, a2: 0.5, r2: 10 };
    // A turn of 18 dB in half a millisecond bends the wave, but no more than the wave bends by itself.
    expect(step(run(dynamicFx, p, x).l)).toBeLessThan(step(x) * 2.5);
  });
});
