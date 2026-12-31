import { describe, expect, it, vi } from 'vitest';
import { click, dB, firstAbove, gainAt, hiss, levelAt, make, rms, run, SR, tone } from '../testing';
import { compressorFx } from './basics';
import { deesserFx, expanderFx, gateFx, multibandFx, transientFx } from './dynamics';

vi.setConfig({ testTimeout: 120_000 });

const ms = SR / 1000;
/** A tone that is quiet, then loud, then quiet again, half a second each. */
const burst = (quiet: number, loud: number, hz = 1000) => make(1.5, (t) => (t >= 0.5 && t < 1 ? loud : quiet) * Math.sin(2 * Math.PI * hz * t));
/** Gain over time, read at the peaks of a 1 kHz tone, one per half millisecond. */
const gains = (y: Float32Array, x: Float32Array) => Array.from({ length: Math.floor(x.length / 24) }, (_, i) => { const k = i * 24 + 12; return Math.abs(x[k]) > 1e-9 ? Math.abs(y[k] / x[k]) : NaN; });

describe('gate', () => {
  const p = { threshold: -30, hysteresis: 6, range: 40, attack: 5, hold: 50, release: 100 };
  it('turns down by its range below the threshold and not at all above it', () => {
    for (const [level, want] of [[-50, -40], [-33, -40], [-27, 0], [-10, 0]]) { const r = run(gateFx, p, tone(1000, 10 ** (level / 20), 1)); expect(dB(rms(r.l, 0.6, 1)) - level + 3.01).toBeCloseTo(want, 0); }
  });
  it('opens, holds and closes in the times it says', () => {
    const x = burst(0.003, 0.5), g = gains(run(gateFx, p, x).l, x), at = (from: number, test: (v: number) => boolean) => g.findIndex((v, i) => i >= from && test(v)) / 2;
    // 63% of the way after the attack.
    expect(Math.abs(at(1000, (v) => v > 0.636) - 505)).toBeLessThan(1);
    const falls = at(2000, (v) => v < 0.95), done = at(2000, (v) => v < 0.374);
    // The level itself takes a while to be seen falling: 15 ms for each factor of e, from -6 to -36 dB.
    expect(Math.abs(falls - (1000 + 51.8 + 50 + 5))).toBeLessThan(4);
    expect(Math.abs(done - (1000 + 51.8 + 50 + 100))).toBeLessThan(4);
  });
  it('does not flutter between the two thresholds', () => {
    const x = make(2, (t) => 10 ** ((-33 + 2.5 * Math.sin(2 * Math.PI * 9 * t) + (t < 0.2 ? 12 : 0)) / 20) * Math.sin(2 * Math.PI * 1000 * t)), g = gains(run(gateFx, p, x).l, x).slice(1000);
    expect(Math.min(...g)).toBeGreaterThan(0.99);
  });
  it('listens only to the range it is told to', () => {
    const x = tone(100, 0.3, 1);
    expect(dB(rms(run(gateFx, { ...p, lowcut: 1000 }, x).l, 0.6, 1) / rms(x, 0.6, 1))).toBeLessThan(-35);
    expect(dB(rms(run(gateFx, p, x).l, 0.6, 1) / rms(x, 0.6, 1))).toBeCloseTo(0, 1);
  });
});

describe('expander', () => {
  it('follows its ratio, down to its range', () => {
    for (const [level, want] of [[-20, 0], [-50, -10], [-55, -15], [-70, -24]]) { const r = run(expanderFx, { threshold: -40, ratio: 2, range: 24, knee: 0 }, tone(1000, 10 ** (level / 20), 1.5)); expect(Math.abs(dB(rms(r.l, 1, 1.5)) + 3.01 - level - want), `${level}`).toBeLessThan(0.4); }
  });
});

describe('compressor', () => {
  it('follows its ratio and its times', () => {
    const p = { threshold: -20, ratio: 4, attack: 10, release: 100, knee: 0 }, x = burst(0.01, 1), r = run(compressorFx, p, x);
    // It follows the wave itself, so a sine settles somewhat above the curve for its peak.
    const steady = -dB(rms(r.l, 0.9, 1) / rms(x, 0.9, 1));
    expect(steady).toBeGreaterThan(12); expect(steady).toBeLessThan(15.1);
    expect(run(compressorFx, p, make(1, () => 1)).kernel.meter!()).toBeCloseTo(15, 1);
    const on = run(compressorFx, p, make(1, (t) => (t < 0.5 ? 0.01 : 1))).meter, i = on.findIndex((v) => v > 15 * 0.632);
    expect(Math.abs((i * 128) / ms - 510)).toBeLessThan(4);
  });
});

describe('transient shaper', () => {
  const hits = make(2, (t) => { const u = t % 0.5; return Math.exp(-u / 0.08) * Math.sin(2 * Math.PI * 400 * t) * 0.5; });
  const parts = (x: Float32Array) => ({ start: rms(x, 1, 1.008), rest: rms(x, 1.12, 1.3) });
  it('lifts the start or the rest of a hit, not both', () => {
    const dry = parts(hits), sharp = parts(run(transientFx, { attack: 100 }, hits).l), blunt = parts(run(transientFx, { attack: -100 }, hits).l), long = parts(run(transientFx, { sustain: 100 }, hits).l), short = parts(run(transientFx, { sustain: -100 }, hits).l);
    expect(dB(sharp.start / dry.start)).toBeGreaterThan(5); expect(Math.abs(dB(sharp.rest / dry.rest))).toBeLessThan(0.5);
    expect(dB(blunt.start / dry.start)).toBeLessThan(-5);
    expect(dB(long.rest / dry.rest)).toBeGreaterThan(5); expect(Math.abs(dB(long.start / dry.start))).toBeLessThan(3);
    expect(dB(short.rest / dry.rest)).toBeLessThan(-5);
  });
  it('works the same on quiet hits, and leaves a steady tone alone', () => {
    const lift = (g: number) => { const x = hits.map((v) => v * g); return dB(parts(run(transientFx, { attack: 80 }, x).l).start / parts(x).start); };
    expect(Math.abs(lift(1) - lift(0.1))).toBeLessThan(0.8);
    const x = tone(200, 0.3, 3); expect(Math.abs(dB(rms(run(transientFx, { attack: 100, sustain: 100 }, x).l, 2, 3) / rms(x, 2, 3)))).toBeLessThan(0.7);
  });
});

describe('de-esser', () => {
  const p = { freq: 5000, threshold: -30, ratio: 8, range: 12 };
  it('is flat when nothing is sharp', () => { const ir = run(deesserFx, p, click(0.5, 0.01)).l; for (const hz of [100, 1000, 3000, 5000, 7000, 15000]) expect(Math.abs(gainAt(ir, hz) + 40)).toBeLessThan(0.05); });
  it('turns the highs down and leaves the voice, or turns all of it down', () => {
    const x = make(1, (t) => 0.3 * Math.sin(2 * Math.PI * 300 * t) + 0.3 * Math.sin(2 * Math.PI * 14000 * t)), at = (y: Float32Array, hz: number) => dB(levelAt(y, hz, 0.5, 1) / 0.3);
    const split = run(deesserFx, p, x), whole = run(deesserFx, { ...p, mode: 1 }, x);
    expect(at(split.l, 14000)).toBeCloseTo(-12, 0); expect(Math.abs(at(split.l, 300))).toBeLessThan(0.1); expect(split.kernel.meter!()).toBeCloseTo(12, 0);
    expect(at(whole.l, 300)).toBeCloseTo(-12, 0);
    const only = run(deesserFx, { ...p, listen: 1 }, x); expect(at(only.l, 300)).toBeLessThan(-60);
  });
});

describe('multiband compressor', () => {
  const idle = { lowRatio: 1, midRatio: 1, highRatio: 1 };
  it('adds up to the sound that came in', () => {
    for (const [a, b] of [[180, 3500], [1000, 1200], [40, 14000]]) for (const mix of [100, 50]) {
      const ir = run(multibandFx, { ...idle, lowCross: a, highCross: b, mix }, click(1)).l;
      for (const hz of [30, 100, 180, 400, 1000, 1200, 3500, 9000, 14000, 19000]) expect(Math.abs(gainAt(ir, hz)), `${a} ${b} ${hz}`).toBeLessThan(0.03);
    }
  });
  it('compresses each part by itself', () => {
    const x = make(1.5, (t) => 0.4 * Math.sin(2 * Math.PI * 60 * t) + 0.4 * Math.sin(2 * Math.PI * 800 * t) + 0.4 * Math.sin(2 * Math.PI * 9000 * t)), at = (y: Float32Array, hz: number) => dB(levelAt(y, hz, 1, 1.5) / 0.4);
    const r = run(multibandFx, { ...idle, midRatio: 8, midThreshold: -30, highGain: 6 }, x);
    expect(at(r.l, 60)).toBeCloseTo(0, 0); expect(at(r.l, 800)).toBeLessThan(-14); expect(at(r.l, 9000)).toBeCloseTo(6, 0);
    const solo = run(multibandFx, { ...idle, listen: 1 }, x); expect(at(solo.l, 60)).toBeCloseTo(0, 0); expect(at(solo.l, 9000)).toBeLessThan(-80);
  });
  it('splits at 24 dB an octave', () => { const low = run(multibandFx, { ...idle, listen: 1, lowCross: 500 }, click(1)).l; expect(gainAt(low, 500)).toBeCloseTo(-6, 1); expect(gainAt(low, 4000) - gainAt(low, 2000)).toBeLessThan(-23.5); });
});

it('nothing here is late', () => { for (const fx of [gateFx, expanderFx, transientFx, deesserFx, multibandFx]) { expect(fx.latency).toBeUndefined(); expect(firstAbove(run(fx, {}, click(0.1)).l, 1e-6)).toBe(0); } });
it('keeps the sides together', () => {
  const l = hiss(0.5, 0.5), r = l.map((v) => v * 0.25);
  for (const fx of [gateFx, expanderFx, transientFx, deesserFx, multibandFx]) { const out = run(fx, { attack: 80 }, l, r); let worst = 0; for (let i = 0; i < l.length; i++) worst = Math.max(worst, Math.abs(out.l[i] * 0.25 - out.r[i])); expect(worst, fx.id).toBeLessThan(1e-6); }
});
