import { describe, expect, it, vi } from 'vitest';
import { click, dB, gainAt, hiss, loudest, make, peak, rms, run, SR, tone } from '../testing';
import { chorusFx, flangerFx, phaserFx, tremoloFx, vibratoFx } from './modulation';

vi.setConfig({ testTimeout: 120_000 });

/** Pitch over time from the places where the wave goes up through zero. */
function pitches(x: Float32Array): { t: number; hz: number }[] {
  const at: number[] = []; for (let i = 1; i < x.length; i++) if (x[i - 1] < 0 && x[i] >= 0) at.push(i - x[i] / (x[i] - x[i - 1]));
  return at.slice(1).map((v, i) => ({ t: v / SR, hz: SR / (v - at[i]) }));
}

describe('vibrato', () => {
  it('bends the pitch as far and as fast as it says', () => {
    for (const [depth, rate] of [[0.5, 5], [1, 1], [0.1, 12]]) {
      const p = pitches(run(vibratoFx, { depth, rate }, tone(1000, 0.5, 2.2)).l).filter((v) => v.t > 0.4), top = Math.max(...p.map((v) => v.hz)), low = Math.min(...p.map((v) => v.hz));
      expect(12 * Math.log2(top / 1000)).toBeCloseTo(depth, 1); expect(12 * Math.log2(low / 1000)).toBeCloseTo(-depth, 0);
    }
  });
  it('is late by exactly what it declares', () => { const late = vibratoFx.latency!(SR); expect(loudest(run(vibratoFx, { depth: 0 }, click(0.1)).l)).toBe(late); expect(late).toBe(504); });
  it('keeps the highs', () => { const x = tone(12000, 0.5, 1), r = run(vibratoFx, { depth: 0.05, rate: 5 }, x); expect(dB(rms(r.l, 0.2, 1) / rms(x, 0.2, 1))).toBeGreaterThan(-1.2); });
});

describe('tremolo', () => {
  it('goes down by its depth, at its rate, from full level', () => {
    const x = make(2, () => 0.5), r = run(tremoloFx, { rate: 4, depth: 60 }, x).l;
    expect(peak(r, 0.1)).toBeCloseTo(0.5, 3); expect(Math.min(...r)).toBeCloseTo(0.2, 3);
    const low = loudest(r.map((v) => 0.5 - v), 0, SR / 4), next = loudest(r.map((v) => 0.5 - v), SR / 4, SR / 2); expect(next - low).toBe(SR / 4);
    const hard = run(tremoloFx, { rate: 4, depth: 100, shape: 100 }, x).l; expect(rms(hard, 0.5, 1.5) / 0.5).toBeCloseTo(Math.SQRT1_2, 1);
  });
  it('moves the sound between the sides', () => { const r = run(tremoloFx, { rate: 2, depth: 100, pan: 100 }, make(1, () => 0.5)), i = Math.round(SR * 0.25); expect(r.l[i]).toBeLessThan(0.01); expect(r.r[i]).toBeGreaterThan(0.49); for (let k = 5000; k < SR; k += 997) expect(r.l[k] + r.r[k]).toBeCloseTo(0.5, 3); });
});

describe('chorus', () => {
  it('adds copies near its delay, different on each side, at about the same level', () => {
    const r = run(chorusFx, { voices: 1, depth: 0, delay: 10, mix: 100 }, click(0.2)); expect(loudest(r.l)).toBe(480);
    const x = hiss(4, 0.3), wide = run(chorusFx, { voices: 4, mix: 50 }, x); expect(Math.abs(dB(rms(wide.l, 0.5) / rms(x, 0.5)) + 3)).toBeLessThan(1.5);
    let differ = 0; for (let i = SR; i < x.length; i++) differ += (wide.l[i] - wide.r[i]) ** 2; expect(Math.sqrt(differ / (3 * SR))).toBeGreaterThan(0.03);
    const narrow = run(chorusFx, { width: 0 }, x); expect(narrow.l).toEqual(narrow.r);
  });
  it('bends the pitch of the copies as far as rate and depth say', () => { const p = pitches(run(chorusFx, { voices: 1, rate: 2, depth: 3, mix: 100 }, tone(1000, 0.5, 2)).l).filter((v) => v.t > 0.3); expect(Math.max(...p.map((v) => v.hz)) / 1000 - 1).toBeCloseTo(2 * Math.PI * 2 * 0.003, 2); });
});

describe('flanger', () => {
  it('cuts notches where its delay puts them', () => {
    const ir = run(flangerFx, { delay: 1, depth: 0, feedback: 0, mix: 50 }, click(0.5)).l;
    for (const hz of [500, 1500, 2500]) expect(gainAt(ir, hz)).toBeLessThan(-30);
    for (const hz of [1000, 2000, 3000]) expect(Math.abs(gainAt(ir, hz))).toBeLessThan(0.1);
  });
  it('rings with feedback either way up, without running away', () => {
    const ir = (feedback: number) => run(flangerFx, { delay: 1, depth: 0, feedback, mix: 100 }, click(1)).l;
    expect(gainAt(ir(80), 1000)).toBeCloseTo(dB(5), 0); expect(gainAt(ir(-80), 500)).toBeCloseTo(dB(5), 0);
    expect(peak(run(flangerFx, { feedback: 95, rate: 8, depth: 10 }, hiss(5, 0.3)).l)).toBeLessThan(6);
  });
  it('moves its delay between the shortest and the depth', () => {
    const clicks = make(4, (_, i) => (i % 4800 ? 0 : 1)), r = run(flangerFx, { delay: 1, depth: 4, rate: 0.5, feedback: 0, mix: 100 }, clicks).l, at = Array.from({ length: 39 }, (_, k) => loudest(r, k * 4800, k * 4800 + 480) - k * 4800);
    expect(Math.abs(Math.min(...at) - 48)).toBeLessThanOrEqual(1); expect(Math.abs(Math.max(...at) - 240)).toBeLessThanOrEqual(1);
  });
});

describe('phaser', () => {
  it('makes as many notches as it says, around its centre', () => {
    [1, 2, 3, 6].forEach((count, stages) => {
      const ir = run(phaserFx, { stages, depth: 0, feedback: 0, centre: 1000, mix: 50 }, click(1)).l;
      let notches = 0; const g = Array.from({ length: 900 }, (_, i) => gainAt(ir.subarray(0, 12000), 15 * 1.0082 ** i));
      for (let i = 1; i < g.length - 1; i++) if (g[i] < g[i - 1] && g[i] <= g[i + 1] && g[i] < -12) notches++;
      expect(notches).toBe(count);
      if (count === 1) expect(gainAt(ir, 1000)).toBeLessThan(-50);
    });
  });
  it('stays in hand with the most feedback', () => expect(peak(run(phaserFx, { feedback: 90, stages: 3, depth: 36, rate: 10 }, hiss(4, 0.3)).l)).toBeLessThan(4));
});
