import { describe, expect, it, vi } from 'vitest';
import { Biquad } from '../dsp';
import { tunerFx } from '../tuner';
import { fillParams, type KernelEffect } from '../types';
import { shifterLatency } from './pitch';
import { centsOff, clicks, idleControls, levelAt, midiHz, noise, rmsDb, run, sing, span } from './testVoices';
import { doublerFx, harmoniserFx, harmonyNote } from './voice';

vi.setConfig({ testTimeout: 120_000 });
const SR = 48000;
const use = (fx: KernelEffect, x: Float32Array, p: Record<string, number>, sr = SR) => run(fx.create(sr), fillParams(fx.params, p), x);
const mean = (a: readonly number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const sine = (hz: number, seconds: number, level = 0.4) => Float32Array.from({ length: Math.round(SR * seconds) }, (_, i) => level * Math.sin((2 * Math.PI * hz * i) / SR));

describe('doubler', () => {
  it('sings a little high on one side and a little low on the other', () => {
    const [l, r] = use(doublerFx, sine(440, 4), { mix: 100, detune: 12, drift: 0 }), t = span(0.5, 3.8, 0.05);
    const median = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1];
    expect(median(centsOff(l, SR, 69, t))).toBeCloseTo(12, 0); expect(median(centsOff(r, SR, 69, t))).toBeCloseTo(-12, 0);
  });

  it('hides its seams', () => {
    // A tone shows every seam: its level must not dip where one stretch is joined to the next.
    for (const x of [sine(196, 6), sing(SR, { seconds: 6, vowel: 'aFemale', pitch: (t) => 60 + 3 * Math.sin(t) })]) {
      const [l] = use(doublerFx, x, { mix: 100, detune: 50, drift: 0 }), step = 480, dips: number[] = [];
      for (let i = SR; i + 2 * step < l.length; i += step) { const want = rmsDb(x, i - 960, i + 2 * step - 960); if (want > -40) dips.push(rmsDb(l, i, i + 2 * step) - want); }
      const usual = mean(dips);
      console.log(`doubler level: usual ${usual.toFixed(1)}, lowest ${(Math.min(...dips) - usual).toFixed(1)}, highest ${(Math.max(...dips) - usual).toFixed(1)} dB; above 14 kHz ${clicks(l, SR, SR).toFixed(0)}`);
      expect(Math.min(...dips) - usual).toBeGreaterThan(-3); expect(clicks(l, SR, SR)).toBeLessThan(-70);
    }
  });

  it('is wide, and survives being summed to mono', () => {
    const r = noise(11), x = Float32Array.from({ length: SR * 8 }, () => r() * 0.3), [a, b] = use(doublerFx, x, { mix: 50 });
    const mono = a.map((v, i) => (v + b[i]) / 2), side = a.map((v, i) => (v - b[i]) / 2);
    // Level in half octaves against the dry sound. The takes move, so no frequency stays cancelled.
    const bands = [140, 200, 280, 400, 560, 800, 1130, 1600, 2260, 3200, 4500, 6400, 9000].map((hz) => { const f = [0, 1].map(() => { const q = new Biquad(SR); q.set('bandpass', hz, 2.9); return q; }); return rmsDb(mono.map((v) => f[0].left(v)), SR) - rmsDb(x.map((v) => f[1].left(v)), SR); });
    console.log('doubler in mono, dB against dry:', bands.map((v) => v.toFixed(1)).join(' '), '| side/mid', (rmsDb(side, SR) - rmsDb(mono, SR)).toFixed(1));
    expect(Math.max(...bands) - Math.min(...bands)).toBeLessThan(3.5);
    expect(rmsDb(side, SR) - rmsDb(mono, SR)).toBeGreaterThan(-10);
    const [c, d] = use(doublerFx, x, { mix: 50, width: 0 }); expect(rmsDb(c.map((v, i) => v - d[i]), SR)).toBeLessThan(-18);
    const [e] = use(doublerFx, x, { mix: 0 }); expect(rmsDb(e.map((v, i) => v - x[i]))).toBeLessThan(-120);
  });

  it('has no idle control', () => { expect(idleControls(doublerFx, SR, sing(SR, { seconds: 2, pitch: (t) => 50 + t }))).toEqual([]); });
});

describe('harmoniser', () => {
  it('knows which note belongs to which', () => {
    expect([60, 62, 64, 65].map((n) => harmonyNote(n, 1, 0, 1))).toEqual([64, 65, 67, 69]);
    expect([60, 62, 64].map((n) => harmonyNote(n, 5, 0, 1))).toEqual([57, 59, 60]);
    expect(harmonyNote(69, 1, 9, 2)).toBe(72); expect(harmonyNote(60, 4, 0, 1)).toBe(72); expect(harmonyNote(61, 3, 0, 0)).toBe(68);
  });

  it('sings the third of the key, in tune and as loud as told', () => {
    for (const [note, third] of [[60, 64], [62, 65], [64, 67]]) {
      const x = sing(SR, { seconds: 1.4, vowel: 'aFemale', breath: 0.05, pitch: () => note + 0.2 });
      const y = use(harmoniserFx, x, { lead: -36, firstLevel: 0, first: 1, human: 0, spread: 0, tune: 100 })[0].subarray(shifterLatency(SR));
      const off = mean(centsOff(y, SR, third, span(0.5, 1.1)));
      console.log(`harmony on ${note}: ${third}, ${off.toFixed(1)} cents off, level ${(rmsDb(y, 20000, 50000) - rmsDb(x, 20000, 50000)).toFixed(1)} dB`);
      expect(Math.abs(off)).toBeLessThan(6); expect(Math.abs(rmsDb(y, 20000, 50000) - rmsDb(x, 20000, 50000))).toBeLessThan(3);
    }
    const x = sing(SR, { seconds: 1, pitch: (t) => (t % 0.3 < 0.1 ? null : 52) }), [y] = use(harmoniserFx, x, { first: 1, second: 3 });
    expect(clicks(y, SR)).toBeLessThan(-62);
    // Hiss is not made three times as loud by three singers.
    const r = noise(5), hiss = Float32Array.from({ length: SR }, () => r() * 0.1), more = ([{}, { first: 1, second: 3 }] as Record<string, number>[]).map((p) => { const o = use(harmoniserFx, hiss, p); return Math.max(rmsDb(o[0], 8000), rmsDb(o[1], 8000)) - rmsDb(hiss); });
    console.log(`hiss louder by ${more.map((v) => v.toFixed(1)).join(' and ')} dB with one and two harmonies`);
    expect(Math.max(...more)).toBeLessThan(1.5);
    // Each range hears voices the others miss.
    const low = sing(SR, { seconds: 0.8, pitch: () => 38.4 }), heard = (range: number) => { const k = harmoniserFx.create(SR); run(k, fillParams(harmoniserFx.params, { range }), low); return k.meter!(); };
    expect(heard(2)).toBeCloseTo(38.4, 1); expect(Math.abs(heard(0) - 38.4)).toBeGreaterThan(5);
    // With both harmonies off only the lead is left, exactly as late as declared.
    const late = harmoniserFx.latency!(SR), [z] = use(harmoniserFx, x, { first: 0 });
    expect(rmsDb(z.slice(late).map((v, i) => v - x[i]))).toBeLessThan(-120);
  });

  it('has no idle control', () => {
    const x = sing(SR, { seconds: 0.9, breath: 0.05, pitch: (t) => 50.3 + 8 * t + 0.3 * Math.sin(35 * t) });
    expect(idleControls(harmoniserFx, SR, x, { secondLevel: { second: 3 }, scale: { key: 1 } }, { human: 0 }).filter((s) => !s.startsWith('range'))).toEqual([]);
  });
});

describe('tuner', () => {
  it('reads strings to within a cent and a half, from the low B of a bass to high frets', () => {
    const report: string[] = [];
    for (const sr of [44100, 48000]) for (const note of [23, 28, 40, 45, 50, 55, 59, 64, 76, 86]) {
      // A plucked string: harmonics that fade, the high ones first, the second as strong as the first.
      const f = midiHz(note + 0.13), x = Float32Array.from({ length: Math.round(sr * 0.9) }, (_, i) => { const t = i / sr; let y = 0; for (let k = 1; k <= 8 && k * f < 8000; k++) y += (k === 1 ? 0.6 : 1 / k) * Math.exp(-t * (1 + k * 0.6)) * Math.sin(2 * Math.PI * k * f * t); return 0.2 * y; });
      const k = tunerFx.create(sr), [y] = run(k, fillParams(tunerFx.params, {}), x), off = (k.meter!() - note - 0.13) * 100;
      if (sr === 48000) report.push(`${note}: ${off.toFixed(2)}`);
      expect(Math.abs(off)).toBeLessThan(1.5); expect(rmsDb(y.map((v, i) => v - x[i]))).toBeLessThan(-140);
    }
    console.log('tuner, cents off:', report.join(' '));
  });
  it('follows the concert pitch, shows nothing for nothing, and can be silent', () => {
    const x = sine(432, 1), k = tunerFx.create(SR), [y] = run(k, { mute: 1, a4: 432 }, x);
    expect(k.meter!()).toBeCloseTo(69, 1); expect(rmsDb(y, SR / 2)).toBeLessThan(-120);
    const q = tunerFx.create(SR); run(q, { mute: 0, a4: 440 }, new Float32Array(SR)); expect(q.meter!()).toBe(0);
    expect(levelAt(run(tunerFx.create(SR), { mute: 0, a4: 440 }, x)[0], SR, 432)).toBeCloseTo(-8, 0);
  });
});
