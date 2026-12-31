import { describe, expect, it } from 'vitest';
import { oversampleLatency, Oversampler } from './oversample';
import { aliasLevel, click, dB, gainAt, loudest, make, SR, tone } from './testing';

const through = (times: 2 | 4, x: Float32Array, bend = (v: number) => v, sizes = [128]) => {
  const os = new Oversampler(times), y = new Float32Array(x.length);
  for (let i = 0, b = 0; i < x.length; b++) { const n = Math.min(sizes[b % sizes.length], x.length - i); os.raise(x.subarray(i, i + n), n); for (let k = 0; k < n * times; k++) os.data[k] = bend(os.data[k]); os.lower(y.subarray(i, i + n), n); i += n; }
  return y;
};

describe.each([2, 4] as const)('%i times oversampling', (times) => {
  it('gives the sound back unchanged, late by exactly what it says', () => {
    const x = tone(1000, 0.5, 0.1), y = through(times, x), late = oversampleLatency(times);
    let worst = 0; for (let i = 500; i < y.length; i++) worst = Math.max(worst, Math.abs(y[i] - x[i - late]));
    expect(dB(worst)).toBeLessThan(-75);
    expect(loudest(through(times, click(0.02)))).toBe(late);
  });
  it('is flat to 20 kHz at 44.1 kHz', () => {
    const ir = through(times, click(0.05));
    for (const hz of [30, 1000, 10000, 18000, 19900]) expect(Math.abs(gainAt(ir, hz, 44100))).toBeLessThan(0.02);
  });
  it('gives the same whatever the block size', () => {
    const x = make(0.05, (t) => Math.sin(5000 * t * t * 100)), a = through(times, x), b = through(times, x, undefined, [128, 1, 37, 90]);
    for (let i = 0; i < a.length; i++) expect(b[i]).toBeCloseTo(a[i], 6);
  });
  it('keeps overtones that have no room from folding back', () => {
    const bin = 1709, x = make(0.6, (_, i) => 0.5 * Math.sin((2 * Math.PI * bin * i) / 16384)), bend = (v: number) => Math.tanh(4 * v);
    const plain = aliasLevel(x.map(bend), bin, 4096), over = aliasLevel(through(times, x, bend), bin, 4096);
    console.log(`alias at ${Math.round((bin * SR) / 16384)} Hz: ${plain.toFixed(1)} dB plain, ${over.toFixed(1)} dB at ${times}x`);
    expect(over).toBeLessThan(plain - (times === 2 ? 15 : 35));
  });
});
