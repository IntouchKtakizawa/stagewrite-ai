import { describe, expect, it, vi } from 'vitest';
import { click, dB, gainAt, levelAt, loudest, make, run, SR, step, tone } from '../testing';
import type { Params } from '../types';
import { eq8Fx, eq8Response, filterFx } from './eq';

vi.setConfig({ testTimeout: 120_000 });

const answer = (fx: typeof eq8Fx, p: Record<string, number>, sr = SR) => run(fx, p, click(1, 1, sr), undefined, sr).l;
const flat = Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((n) => [`on${n}`, 0]));

describe('eight-band EQ', () => {
  it('does nothing until it is asked to', () => {
    const x = tone(440, 0.5, 0.2), out = run(eq8Fx, {}, x);
    expect(out.l).toEqual(x);
    expect(eq8Response({}, 1000, SR)).toBe(0);
  });
  it('gives each type its shape', () => {
    const band = (t: number, f: number, g = 0, q = Math.SQRT1_2) => answer(eq8Fx, { ...flat, on4: 1, t4: t, f4: f, g4: g, q4: q });
    const bell = band(2, 1000, 9, 2);
    expect(gainAt(bell, 1000)).toBeCloseTo(9, 1); expect(Math.abs(gainAt(bell, 100))).toBeLessThan(0.2);
    // Q of 2 is a width of half its frequency between the points of half the gain.
    expect(gainAt(bell, 1000 * 1.2808)).toBeCloseTo(4.5, 0);
    const low = band(1, 200, -12);
    expect(gainAt(low, 20)).toBeCloseTo(-12, 0); expect(gainAt(low, 200)).toBeCloseTo(-6, 1); expect(Math.abs(gainAt(low, 5000))).toBeLessThan(0.1);
    const high = band(4, 5000, 6);
    expect(gainAt(high, 5000)).toBeCloseTo(3, 1); expect(gainAt(high, 20000)).toBeCloseTo(6, 0); expect(Math.abs(gainAt(high, 200))).toBeLessThan(0.1);
    expect(gainAt(band(3, 1000, 0, 4), 1000)).toBeLessThan(-60); expect(Math.abs(gainAt(band(3, 1000, 0, 4), 300))).toBeLessThan(0.3);
    const cut = band(0, 1000), roof = band(5, 1000);
    expect(gainAt(cut, 1000)).toBeCloseTo(-3, 1); expect(gainAt(cut, 125) - gainAt(cut, 250)).toBeLessThan(-11.8);
    expect(gainAt(roof, 1000)).toBeCloseTo(-3, 1); expect(gainAt(roof, 4000) - gainAt(roof, 2000)).toBeLessThan(-11.8);
  });
  it('draws the curve that is heard', () => {
    for (const sr of [44100, 48000, 96000]) for (const p of [...eq8Fx.presets!.map((s) => s.params), { on1: 1, f1: 60, q1: 3, t3: 3, f3: 700, g5: -18, q5: 9, g7: 12, on8: 1, out: -4 }]) {
      const ir = answer(eq8Fx, p, sr);
      for (const hz of [45, 180, 700, 1500, 5200, 14000]) { const drawn = eq8Response(p, hz, sr); if (drawn > -50) expect(Math.abs(gainAt(ir, hz, sr) - drawn), `${JSON.stringify(p)} at ${hz}`).toBeLessThan(0.1); }
    }
  });
  it('switches bands and types without a click', () => {
    const x = tone(100, 0.25, 1), own = step(x);
    for (const [a, b] of [[{ on1: 0 }, { on1: 1, f1: 400 }], [{ t4: 2, g4: 12, f4: 200 }, { t4: 0, g4: 12, f4: 200 }], [{ g2: 12 }, { on2: 0, g2: 12 }]] as [Params, Params][]) expect(step(run(eq8Fx, (k) => (k < 100 || k > 200 ? a : b), x).l) / own).toBeLessThan(4.5);
  });
});

describe('filter', () => {
  it('has the slopes and the resonance it shows', () => {
    const f = (o: object) => answer(filterFx, { cutoff: 1000, res: 0, ...o });
    const lp12 = f({ slope: 0 }), lp24 = f({}), hp24 = f({ type: 1 }), bp = f({ type: 2, slope: 0 }), notch = f({ type: 3, slope: 0 });
    expect(gainAt(lp12, 1000)).toBeCloseTo(-3, 1); expect(gainAt(lp24, 1000)).toBeCloseTo(-3, 1);
    expect(Math.abs(gainAt(lp24, 100))).toBeLessThan(0.05);
    expect(gainAt(lp12, 8000) - gainAt(lp12, 4000)).toBeLessThan(-11.8); expect(gainAt(lp24, 8000) - gainAt(lp24, 4000)).toBeLessThan(-23.5);
    expect(gainAt(hp24, 125) - gainAt(hp24, 250)).toBeLessThan(-23.5);
    expect(gainAt(bp, 1000)).toBeCloseTo(0, 1); expect(gainAt(bp, 100)).toBeLessThan(-15); expect(gainAt(notch, 1000)).toBeLessThan(-50);
    expect(gainAt(f({ slope: 0, res: 50 }), 1000)).toBeCloseTo(dB(Math.sqrt(16 * Math.SQRT1_2)), 0);
  });
  it('follows the level of the sound', () => {
    const p = { type: 0, slope: 0, cutoff: 300, res: 0, env: 48, attack: 2, release: 50 };
    const at = (amp: number) => { const r = run(filterFx, p, make(0.5, (t) => amp * Math.sin(2 * Math.PI * 2000 * t))); return { db: dB(levelAt(r.l, 2000, 0.2, 0.5) / amp), hz: r.kernel.meter!() }; };
    const quiet = at(0.003), loud = at(0.7);
    expect(quiet.hz).toBeCloseTo(300, 0); expect(loud.hz).toBeGreaterThan(3000); expect(loud.db - quiet.db).toBeGreaterThan(20);
  });
  it('sweeps at the rate it says', () => {
    const r = run(filterFx, { cutoff: 1000, lfo: 24, rate: 2 }, tone(500, 0.2, 2)), per = SR / 128;
    const top = loudest(r.meter, 0, Math.round(per * 0.4)), next = loudest(r.meter, Math.round(per * 0.4), Math.round(per * 0.9));
    expect((next - top) / per).toBeCloseTo(0.5, 1); expect(r.meter[top] / 1000).toBeCloseTo(4, 0);
    expect(Math.min(...r.meter)).toBeLessThan(270);
  });
  it('stays calm while it is swept hard with full resonance', () => {
    const r = run(filterFx, (b) => ({ cutoff: b % 2 ? 40 : 18000, res: 100, lfo: 48, rate: 20 }), tone(220, 0.5, 2));
    expect(Math.max(...r.l)).toBeLessThan(20);
  });
});
