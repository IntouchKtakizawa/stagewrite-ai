import { describe, expect, it } from 'vitest';
import { click, dB, hiss, levelAt, loudest, make, peak, rms, run, SR, tone } from '../testing';
import { denoiseFx, learnNoise, NOISE_HZ, NOISE_KEYS } from './denoise';

const LATE = 2048, S = LATE / SR;
const noise = hiss(3, 0.01, 21), taught = learnNoise(noise, noise, SR, 0, SR)!;
/** Half a second of a chord, half a second of nothing, and so on. */
const clean = make(3, (t) => (t % 1 < 0.5 ? Math.sin(Math.PI * Math.min(1, (t % 1) * 2)) * [220, 440, 660, 1760, 3520].reduce((s, hz, i) => s + (0.12 / (i + 1)) * Math.sin(2 * Math.PI * hz * t), 0) : 0));
const both = clean.map((v, i) => v + noise[i]);

describe('noise reduction', () => {
  it('passes everything until it knows the noise, late by exactly what it reports', () => {
    const out = run(denoiseFx, {}, click(0.3, 0.7)).l;
    expect(loudest(out)).toBe(denoiseFx.latency!(SR)); expect(out[LATE]).toBeCloseTo(0.7, 6);
    const same = run(denoiseFx, {}, both).l; let worst = 0;
    for (let i = LATE; i < same.length; i++) worst = Math.max(worst, Math.abs(same[i] - both[i - LATE]));
    expect(worst).toBeLessThan(1e-6);
  });
  it.each([44100, 48000, 96000])('learns the level of a noise as it is, at %i Hz', (sr) => {
    // Even noise of this size has a third of its square as power, spread evenly up to half the sample rate.
    const x = hiss(2, 0.01, 5, sr), p = learnNoise(x, x, sr)!, right = 10 * Math.log10(0.01 ** 2 / 3 / (sr / 2));
    NOISE_KEYS.forEach((k, i) => { if (NOISE_HZ[i] > 200) expect(Math.abs(p[k] - right), k).toBeLessThan(1); });
    expect(learnNoise(x, x, sr, 0, 3000)).toBeNull();
  });
  it('turns the noise in the pauses down by what is asked', () => {
    for (const reduce of [6, 12, 20]) {
      const out = run(denoiseFx, { ...taught, reduce }, both).l;
      expect(Math.abs(dB(rms(out, 1.65 + S, 1.95 + S) / rms(both, 1.65, 1.95)) + reduce), `${reduce}`).toBeLessThan(1);
    }
  });
  it('leaves the music, and brings it closer to how it was without the noise', () => {
    const out = run(denoiseFx, { ...taught, reduce: 12 }, both).l;
    for (const hz of [220, 440, 1760, 3520]) expect(Math.abs(dB(levelAt(out, hz, 1.1 + S, 1.4 + S) / levelAt(clean, hz, 1.1, 1.4))), `${hz}`).toBeLessThan(0.5);
    const off = make(0.3, (_, i) => out[Math.round(1.1 * SR) + LATE + i] - clean[Math.round(1.1 * SR) + i]);
    expect(dB(rms(off) / rms(noise, 1.1, 1.4))).toBeLessThan(-6);
  });
  it('leaves no chirping behind: what stays is as even as the noise was', () => {
    const out = run(denoiseFx, { ...taught, reduce: 20 }, noise).l, crest = (x: Float32Array, a: number, b: number) => dB(peak(x, a, b) / rms(x, a, b));
    expect(crest(out, 1, 3)).toBeLessThan(crest(noise, 1, 3) + 9);
  });
  it('lets you hear what is taken away: both together are what went in', () => {
    const kept = run(denoiseFx, { ...taught, reduce: 12 }, both).l, gone = run(denoiseFx, { ...taught, reduce: 12, hear: 1 }, both).l;
    let worst = 0; for (let i = LATE; i < kept.length; i++) worst = Math.max(worst, Math.abs(kept[i] + gone[i] - both[i - LATE]));
    expect(worst).toBeLessThan(1e-6);
    expect(rms(gone, 1.1, 1.4)).toBeLessThan(rms(clean, 1.1, 1.4) * 0.1);
  });
  it('reduces hum that it learned as well, and keeps both sides in place', () => {
    const hum = make(2, (t) => 0.01 * Math.sin(2 * Math.PI * 50 * t) + 0.004 * Math.sin(2 * Math.PI * 150 * t)), p = learnNoise(hum, hum, SR)!;
    expect(dB(rms(run(denoiseFx, { ...p, reduce: 12 }, hum).l, 1, 2) / rms(hum, 1, 2))).toBeLessThan(-11);
    const l = tone(1000, 0.3, 1), r = tone(1000, 0.1, 1), out = run(denoiseFx, { ...taught, reduce: 12 }, l, r);
    expect(dB(rms(out.l, 0.5, 1) / rms(out.r, 0.5, 1))).toBeCloseTo(dB(3), 2);
  });
});
