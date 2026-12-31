import { describe, expect, it, vi } from 'vitest';
import { oversampleLatency } from '../oversample';
import { aliasLevel, click, dB, gainAt, levelAt, loudest, make, peak, rms, run, SR, tone } from '../testing';
import type { KernelEffect } from '../types';
import { bitcrusherFx, distortionFx, fuzzFx, lofiFx, overdriveFx, tapeFx, tubeFx } from './saturation';

vi.setConfig({ testTimeout: 120_000 });

const bending: KernelEffect[] = [tapeFx, tubeFx, overdriveFx, distortionFx, fuzzFx];
const BIN = 1709;
const high = make(0.8, (_, i) => 0.5 * Math.sin((2 * Math.PI * BIN * i) / 16384));
const harmonic = (x: Float32Array, hz: number, n: number) => dB(levelAt(x, hz * n, 0.5, 1) / levelAt(x, hz, 0.5, 1));

describe.each(bending.map((f) => [f.id, f] as const))('%s', (id, fx) => {
  it('is late by exactly what it declares, dry and wet', () => {
    const late = fx.latency!(SR); expect(late).toBe(oversampleLatency(4));
    const dry = run(fx, { mix: 0 }, click(0.05)).l; expect(dry[late]).toBe(1); expect(peak(dry.map((v, i) => (i === late ? 0 : v)))).toBe(0);
    // The filters turn the phase a little, so look for the place where the two fit best.
    const x = tone(1000, 0.05, 0.4).map((v, i) => v * Math.sin((Math.PI * i) / 19200)), y = run(fx, { drive: fx.params[0].min, tone: fx.params.find((p) => p.id === 'tone' && p.unit === 'Hz')?.max ?? 0, starve: 0 }, x).l;
    let best = 0, where = 0; for (let d = late - 20; d <= late + 20; d++) { let s = 0; for (let i = 5000; i < 15000; i++) s += x[i] * y[i + d]; if (s > best) { best = s; where = d; } }
    expect(Math.abs(where - late)).toBeLessThanOrEqual(3);
  });
  it('adds more overtones the harder it is driven, and holds its level', () => {
    const [d] = fx.params, x = tone(1000, 0.25, 1), sum = (drive: number) => { const y = run(fx, { drive }, x).l; return { over: [2, 3, 4, 5, 6, 7].reduce((s, n) => s + 10 ** (harmonic(y, 1000, n) / 10), 0), level: dB(rms(y, 0.5, 1) / rms(x, 0.5, 1)) }; };
    const soft = sum(d.min), hard = sum(d.max); expect(hard.over).toBeGreaterThan(soft.over * 2); expect(hard.over).toBeGreaterThan(0.01);
    expect(Math.abs(hard.level - soft.level)).toBeLessThan(6); expect(Math.abs(sum(d.def).level)).toBeLessThan(4.5);
  });
  it('keeps what folds back far below the sound', () => {
    const a = aliasLevel(run(fx, { tone: 16000, speed: 2 }, high).l, BIN, 8192), most = aliasLevel(run(fx, { drive: fx.params[0].max, tone: 16000, speed: 2 }, high).l, BIN, 8192);
    console.log(`${id}: alias of a loud 5 kHz sine ${a.toFixed(0)} dB, at full drive ${most.toFixed(0)} dB`);
    expect(a).toBeLessThan(id === 'fuzz' || id === 'distortion' ? -45 : -60); expect(most).toBeLessThan(-35);
  });
  it('leaves no constant behind', () => { const y = run(fx, { bias: 100, drive: fx.params[0].max }, tone(220, 0.5, 2)).l; let s = 0; for (let i = SR; i < 2 * SR; i++) s += y[i]; expect(Math.abs(s / SR)).toBeLessThan(2e-3); });
});

it('tubes add even overtones and tape does not', () => {
  const x = tone(220, 0.25, 1), tube = run(tubeFx, { drive: 12, bias: 60 }, x).l, tape = run(tapeFx, { drive: 12 }, x).l;
  expect(harmonic(tube, 220, 2)).toBeGreaterThan(-25); expect(harmonic(tape, 220, 2)).toBeLessThan(-70); expect(harmonic(tape, 220, 3)).toBeGreaterThan(-35);
  expect(harmonic(run(tubeFx, { drive: 12, bias: 0 }, x).l, 220, 2)).toBeLessThan(-70);
});
it('tape gives in sooner to highs, and rolls off by its speed', () => {
  const squeeze = (hz: number) => { const g = (a: number) => dB(levelAt(run(tapeFx, { drive: 12, speed: 2, bump: 0 }, tone(hz, a, 0.6)).l, hz, 0.3, 0.6) / a); return g(0.5) - g(0.005); };
  expect(squeeze(9000)).toBeLessThan(squeeze(200) - 1.5);
  const ir = (speed: number) => run(tapeFx, { drive: 0, speed, bump: 6 }, click(0.5, 0.01)).l;
  expect(gainAt(ir(0), 15000)).toBeLessThan(gainAt(ir(2), 15000) - 5); expect(gainAt(ir(1), 80) - gainAt(ir(1), 1000)).toBeCloseTo(6, 0);
});
it('fuzz lets quiet notes splutter out', () => { const x = make(1, (t) => 0.02 * Math.sin(2 * Math.PI * 220 * t)); const y = (starve: number) => rms(run(fuzzFx, { drive: 20, starve }, x).l, 0.5, 1); expect(y(100)).toBeLessThan(1e-4); expect(y(0)).toBeGreaterThan(0.005); });

describe('bitcrusher', () => {
  it('leaves as many levels as the bits allow', () => { const y = run(bitcrusherFx, { bits: 3, rate: 48000 }, tone(100, 1, 0.5)).l, levels = new Set(Array.from(y.subarray(9600), (v) => v.toFixed(4))); expect(levels.size).toBe(9); });
  it('repeats samples at the rate it says', () => { const y = run(bitcrusherFx, { bits: 16, rate: 6000 }, make(0.5, (t) => t)).l; let changes = 0; for (let i = 1; i < y.length; i++) if (y[i] !== y[i - 1]) changes++; expect(changes / 0.5).toBeGreaterThan(5980); expect(changes / 0.5).toBeLessThan(6020); });
  it('is nearly transparent at 16 bits and full rate', () => { const x = tone(1000, 0.5, 0.3), y = run(bitcrusherFx, { bits: 16, rate: 48000 }, x).l; expect(dB(peak(y.map((v, i) => v - x[i])))).toBeLessThan(-90); });
});

describe('lo-fi', () => {
  const clean = { wow: 0, flutter: 0, hiss: 0, crackle: 0, lowcut: 20, highcut: 20000, mono: 0 };
  it('is late by exactly what it declares', () => { const late = lofiFx.latency!(SR); expect(late).toBe(384); expect(loudest(run(lofiFx, { ...clean, mix: 0 }, click(0.1)).l)).toBe(late); expect(Math.abs(loudest(run(lofiFx, clean, click(0.1)).l) - late)).toBeLessThanOrEqual(1); });
  it('wavers, hisses and crackles only when asked', () => {
    const x = tone(1000, 0.5, 3), silent = new Float32Array(3 * SR), spread = (p: object) => { const y = run(lofiFx, { ...clean, ...p }, x).l, at: number[] = []; for (let i = SR; i < y.length; i++) if (y[i - 1] < 0 && y[i] >= 0) at.push(i - y[i] / (y[i] - y[i - 1])); const per = at.slice(1).map((v, i) => v - at[i]); return (Math.max(...per) - Math.min(...per)) / 48; };
    expect(spread({})).toBeLessThan(1e-3); expect(spread({ wow: 100 })).toBeGreaterThan(0.018); expect(spread({ wow: 100 })).toBeLessThan(0.034); expect(spread({ flutter: 100 })).toBeGreaterThan(0.009);
    expect(peak(run(lofiFx, clean, silent).l)).toBe(0);
    const level = dB(rms(run(lofiFx, { ...clean, hiss: 100 }, silent).l)); expect(level).toBeGreaterThan(-50); expect(level).toBeLessThan(-30);
    const pops = run(lofiFx, { ...clean, crackle: 100 }, silent).l; expect(peak(pops) / rms(pops)).toBeGreaterThan(15);
  });
});
