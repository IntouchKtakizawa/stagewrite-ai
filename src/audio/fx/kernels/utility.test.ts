import { describe, expect, it, vi } from 'vitest';
import { measureLoudness } from '../loudness';
import { dB, hiss, levelAt, make, rms, run, SR, tone } from '../testing';
import { imagerFx, loudnessFx, monoFx, polarityFx } from './utility';

vi.setConfig({ testTimeout: 120_000 });

const side = (l: Float32Array, r: Float32Array) => l.map((v, i) => (v - r[i]) / 2), mid = (l: Float32Array, r: Float32Array) => l.map((v, i) => (v + r[i]) / 2);

describe('imager', () => {
  it('sets the width, and never touches what the sides share', () => {
    const l = hiss(1, 0.3, 1), r = hiss(1, 0.3, 2), base = { bass: 0 };
    for (const width of [0, 50, 150]) { const o = run(imagerFx, { ...base, width }, l, r); expect(rms(side(o.l, o.r), 0.2) / rms(side(l, r), 0.2)).toBeCloseTo(width / 100, 2); const m = mid(o.l, o.r), was = mid(l, r); expect(Math.max(...m.map((v, i) => Math.abs(v - was[i])))).toBeLessThan(1e-6); }
  });
  it('makes only the bass mono', () => {
    const left = make(1, (t) => 0.4 * Math.sin(2 * Math.PI * 50 * t) + 0.4 * Math.sin(2 * Math.PI * 1000 * t)), o = run(imagerFx, { bassTo: 150 }, left, new Float32Array(SR)), s = side(o.l, o.r);
    expect(dB(levelAt(s, 50, 0.5, 1) / 0.2)).toBeLessThan(-35); expect(dB(levelAt(s, 1000, 0.5, 1) / 0.2)).toBeCloseTo(0, 1);
  });
  it('widens only the highs', () => { const x = make(1, (t) => 0.3 * Math.sin(2 * Math.PI * 300 * t) + 0.3 * Math.sin(2 * Math.PI * 15000 * t)), o = run(imagerFx, { bass: 0, highWidth: 200 }, x, new Float32Array(SR)), s = side(o.l, o.r); expect(dB(levelAt(s, 15000, 0.5, 1) / 0.15)).toBeCloseTo(6, 0); expect(dB(levelAt(s, 300, 0.5, 1) / 0.15)).toBeCloseTo(0, 1); });
  it('shows how alike the sides are', () => { const x = hiss(1, 0.3); const like = (r: Float32Array) => run(imagerFx, { bass: 0 }, x, r).kernel.meter!(); expect(like(x)).toBeCloseTo(1, 3); expect(like(x.map((v) => -v))).toBeCloseTo(-1, 3); expect(Math.abs(like(hiss(1, 0.3, 99)))).toBeLessThan(0.1); });
});

it('mono uses the signal it is told to', () => {
  const l = tone(200, 0.4, 0.3), r = tone(900, 0.2, 0.3);
  [(a: number, b: number) => (a + b) / 2, (a: number) => a, (_: number, b: number) => b, (a: number, b: number) => (a - b) / 2].forEach((f, source) => { const o = run(monoFx, { source }, l, r); expect(o.l).toEqual(o.r); for (let i = 100; i < l.length; i += 371) expect(o.l[i]).toBeCloseTo(f(l[i], r[i]), 6); });
});
it('polarity flips and swaps', () => {
  const l = tone(200, 0.4, 0.2), r = tone(900, 0.2, 0.2);
  expect(run(polarityFx, {}, l, r).l).toEqual(l);
  const f = run(polarityFx, { right: 1 }, l, r); expect(f.l).toEqual(l); expect(f.r).toEqual(r.map((v) => -v));
  const s = run(polarityFx, { swap: 1 }, l, r); for (let i = 0; i < l.length; i += 97) { expect(s.l[i]).toBeCloseTo(r[i], 6); expect(s.r[i]).toBeCloseTo(l[i], 6); }
});

describe('loudness meter', () => {
  it('passes the sound untouched and agrees with the measurement of the finished sound', () => {
    const l = make(24, (t) => (t < 8 ? 0.05 : t < 16 ? 0.3 : 0.001) * Math.sin(2 * Math.PI * 500 * t)), r = l.map((v) => v * 0.7);
    const whole = run(loudnessFx, { show: 2 }, l, r); expect(whole.l).toEqual(l); expect(whole.r).toEqual(r);
    const m = measureLoudness([l, r], SR);
    expect(whole.kernel.meter!()).toBeCloseTo(m.integrated, 1);
    const upTo = l.subarray(0, SR * 14), rr = r.subarray(0, SR * 14), short = measureLoudness([upTo, rr], SR);
    expect(run(loudnessFx, { show: 1 }, upTo, rr).kernel.meter!()).toBeCloseTo(short.shortTerm.at(-1)!, 1); expect(run(loudnessFx, { show: 0 }, upTo, rr).kernel.meter!()).toBeCloseTo(short.momentary.at(-1)!, 1);
  });
  it('starts again when the whole song is chosen anew', () => { const kernel = loudnessFx.create(SR), loud = tone(1000, 0.5, 2), soft = tone(1000, 0.05, 2); run(loudnessFx, { show: 2 }, loud, loud, SR, kernel); run(loudnessFx, { show: 0 }, soft, soft, SR, kernel); run(loudnessFx, { show: 2 }, soft, soft, SR, kernel); expect(kernel.meter!()).toBeCloseTo(-26, 0); });
});
