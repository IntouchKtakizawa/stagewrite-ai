import { describe, expect, it, vi } from 'vitest';
import { Biquad } from '../dsp';
import { roomResponse, ROOMS, fitResponse } from '../rooms';
import { click, dB, finite, hiss, make, peak, rms, run, SR, tone } from '../testing';
import { reverbFx } from './reverb';

vi.setConfig({ testTimeout: 120_000 });

/** Seconds to fall by 60 dB, from the slope between -5 and -35 dB of the energy still to come (Schroeder). */
function decay(ir: Float32Array, hz = 0, sr = SR): number {
  let x: ArrayLike<number> = ir;
  if (hz) { const a = new Biquad(sr), b = new Biquad(sr); a.set('bandpass', hz, 1.4); b.set('bandpass', hz, 1.4); x = ir.map((v) => b.left(a.left(v))); }
  const left = new Float64Array(x.length + 1); for (let i = x.length - 1; i >= 0; i--) left[i] = left[i + 1] + x[i] * x[i];
  const at = (db: number) => { const e = left[0] * 10 ** (db / 10); return left.findIndex((v) => v < e) / sr; };
  return 2 * (at(-35) - at(-5));
}
const plain = { damp: 18000, lowcut: 20, early: 0, predelay: 0, mix: 100 };

describe('reverb', () => {
  it('fades in the time it says, at every size', () => {
    const report: string[] = [];
    for (const size of [10, 35, 100, 200]) for (const want of [0.3, 1, 1.8, 6]) for (const sr of want === 1 ? [44100, SR] : [SR]) {
      const got = decay(run(reverbFx, { ...plain, size, decay: want }, click(want * 1.3 + 0.3, 1, sr), undefined, sr).l, 500, sr);
      if (sr === SR) report.push(`${size}%/${want}s: ${got.toFixed(2)}`);
      expect.soft(Math.abs(got / want - 1), `size ${size}, decay ${want}, got ${got}`).toBeLessThan(0.15);
    }
    console.log(`MEAS reverb ${report.join(', ')}`);
  });
  it('is dense soon and has no tone of its own', () => {
    const ir = run(reverbFx, { ...plain, decay: 3 }, click(2)).l;
    // Noise is above its own standard deviation 32% of the time. A sparse echo is far less often.
    for (const from of [0.15, 0.3, 0.6]) { const part = ir.subarray(from * SR, (from + 0.05) * SR), s = rms(part), n = part.filter((v) => Math.abs(v) > s).length / part.length; expect(n, `${from}`).toBeGreaterThan(0.24); }
    let worst = 0, sum = 0, count = 0;
    for (let hz = 200; hz < 4000; hz *= 1.003) { let re = 0, im = 0; for (let i = SR; i < 1.5 * SR; i++) { const w = (2 * Math.PI * hz * i) / SR, h = Math.sin((Math.PI * (i - SR)) / (SR / 2)) ** 2; re += ir[i] * h * Math.cos(w); im += ir[i] * h * Math.sin(w); } const e = re * re + im * im; worst = Math.max(worst, e); sum += e; count++; }
    // Random noise measured this way has a highest place about 9 dB above the average.
    const over = dB(Math.sqrt(worst / (sum / count))); console.log(`MEAS loudest mode ${over.toFixed(1)} dB over the average`); expect(over).toBeLessThan(13);
  });
  it('never builds up, whatever goes in', () => {
    for (const size of [10, 200]) for (const x of [hiss(12, 0.5), make(12, () => 0.5), tone(500, 0.5, 12)]) { const r = run(reverbFx, { ...plain, size, decay: 5 }, x); expect(finite(r.l)).toBe(true); expect(peak(r.l, 11) / (peak(r.l, 6, 11) + 1e-9)).toBeLessThan(1.3); expect(peak(r.l)).toBeLessThan(20); }
  });
  it('holds at its longest', () => { const r = run(reverbFx, { ...plain, size: 10, decay: 15 }, hiss(3, 0.5)); expect(peak(r.l, 0)).toBeLessThan(20); expect(finite(r.l)).toBe(true); });
  it('comes back at about the level that went in', () => { const x = hiss(6, 0.3), r = run(reverbFx, { mix: 100 }, x); console.log(`MEAS reverb wet level ${dB(rms(r.l, 4, 6) / rms(x, 4, 6)).toFixed(1)} dB`); expect(Math.abs(dB(rms(r.l, 4, 6) / rms(x, 4, 6)))).toBeLessThan(12); });
});

describe('the rooms of the convolution reverb', () => {
  it.each(ROOMS.map((r, i) => [r.name, i] as const))('%s fades as it was designed to', (_, i) => {
    const [ir] = roomResponse(i, SR), [low, mid, high] = ROOMS[i].decay;
    expect(finite(ir)).toBe(true); expect(Math.abs(decay(ir, 1200) / mid - 1)).toBeLessThan(0.2); expect(Math.abs(decay(ir, 9000) / high - 1)).toBeLessThan(0.25); expect(Math.abs(decay(ir, 130) / low - 1)).toBeLessThan(0.35);
  });
  it('is the same room every time and at any rate, with sides that differ', () => {
    const a = roomResponse(2, SR), b = roomResponse(2, 44100); expect(Math.abs(b[0].length / 44100 - a[0].length / SR)).toBeLessThan(0.001);
    let same = 0; for (let i = 0; i < a[0].length; i++) same += a[0][i] * a[3][i]; expect(Math.abs(same / a[0].length / rms(a[0]) / rms(a[3]))).toBeLessThan(0.1);
  });
  it('cuts and levels any file', () => {
    const file = hiss(4, 0.01), out = fitResponse([file], SR, 2); expect(out[0].length).toBe(2 * SR); expect(rms(out[0]) * Math.sqrt(2 * SR)).toBeCloseTo(0.6, 3); expect(Math.abs(out[0].at(-1)!)).toBeLessThan(1e-6);
    expect(fitResponse([file, file, file], SR, 9)).toHaveLength(2); expect(fitResponse([file], SR, 9)[0].length).toBe(4 * SR); expect(peak(fitResponse([new Float32Array(100)], SR, 1)[0])).toBe(0);
  });
});
