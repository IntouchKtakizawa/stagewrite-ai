import { describe, expect, it, vi } from 'vitest';
import { click, dB, finite, gainAt, hiss, loudest, peak, run, SR, step, tone } from '../testing';
import { delayFx, pingpongFx, slapbackFx } from './delay';

vi.setConfig({ testTimeout: 120_000 });

const open = { lowcut: 20, highcut: 20000, mix: 100 };
const at = (ms: number) => Math.round((ms / 1000) * SR);
/** Loudness of one echo at 1 kHz, because the filters spread it over a few samples. */
const echo = (x: Float32Array, ms: number) => 10 ** (gainAt(x.subarray(at(ms) - 100, at(ms) + 1000), 1000) / 20);

describe('stereo delay', () => {
  it('puts the echoes on their sample', () => {
    const r = run(delayFx, { ...open, left: 100, right: 150, feedback: 50 }, click(1));
    expect(loudest(r.l, 0, at(130))).toBe(4800); expect(Math.abs(loudest(r.l, at(130), at(230)) - 9600)).toBeLessThanOrEqual(1); expect(loudest(r.r, 0, at(200))).toBe(7200);
    expect(echo(r.l, 200) / echo(r.l, 100)).toBeCloseTo(0.5, 1); expect(echo(r.l, 300) / echo(r.l, 200)).toBeCloseTo(0.5, 1);
    expect(peak(r.l, 0, 0.099)).toBe(0);
    const shortest = run(delayFx, { ...open, left: 1, right: 1, feedback: 0 }, click(0.1)); expect(loudest(shortest.l)).toBe(48);
  });
  it('keeps the dry sound where it was', () => { const x = tone(300, 0.4, 0.3); expect(run(delayFx, { mix: 0 }, x).l).toEqual(x); expect(loudest(run(delayFx, { mix: 40 }, click(0.5)).l)).toBe(0); });
  it('crosses the sides over', () => {
    const silent = new Float32Array(SR), r = run(delayFx, { ...open, left: 100, right: 100, feedback: 50, cross: 100 }, click(1), silent);
    expect(echo(r.l, 100)).toBeGreaterThan(0.5); expect(echo(r.r, 100)).toBeLessThan(1e-6);
    expect(echo(r.r, 200)).toBeGreaterThan(0.2); expect(echo(r.l, 200)).toBeLessThan(0.1);
  });
  it('darkens each repeat', () => { const r = run(delayFx, { left: 200, right: 200, feedback: 90, highcut: 2000, mix: 100 }, click(1)), part = (ms: number) => { const p = r.l.subarray(at(ms) - 10, at(ms) + 4000); return gainAt(p, 5000) - gainAt(p, 800); }; expect(part(400) - part(200)).toBeLessThan(-12); });
  it('dies away even with the most feedback and noise going in', () => { const x = hiss(20, 0.5); x.fill(0, SR * 5); const r = run(delayFx, { left: 50, right: 60, feedback: 95, cross: 50, lowcut: 20, highcut: 20000, mix: 100 }, x); expect(finite(r.l)).toBe(true); expect(peak(r.l)).toBeLessThan(12); expect(dB(peak(r.l, 19))).toBeLessThan(-60); });
  it('changes its time without a click or a slide', () => { const x = tone(100, 0.3, 2), r = run(delayFx, (b) => ({ ...open, left: b < 300 ? 333 : 512, right: 400, feedback: 0 }), x); expect(step(r.l, 0.6, 2)).toBeLessThan(step(x) * 1.6); });
});

it('ping-pong jumps from side to side', () => {
  for (const first of [0, 1]) {
    const o = run(pingpongFx, { ...open, time: 100, feedback: 50, first }, click(1)), [a, b] = first ? [o.r, o.l] : [o.l, o.r];
    expect(loudest(a, 0, at(150))).toBe(4800); expect(Math.abs(loudest(b) - 9600)).toBeLessThanOrEqual(1);
    expect(echo(a, 100)).toBeCloseTo(1, 1); expect(echo(b, 100)).toBeLessThan(1e-4); expect(echo(b, 200)).toBeCloseTo(0.5, 1); expect(echo(a, 200)).toBeLessThan(1e-4); expect(echo(a, 300)).toBeCloseTo(0.25, 1);
  }
});

it('slapback answers once, where it says, and drifts by no more than a millisecond', () => {
  const still = run(slapbackFx, { ...open, time: 120, repeats: 0, wobble: 0, spread: 10 }, click(0.5));
  expect(loudest(still.l)).toBe(at(120)); expect(loudest(still.r)).toBe(at(130)); expect(peak(still.l, 0.2)).toBeLessThan(1e-3);
  const clicks = new Float32Array(SR * 4); for (let i = 0; i < clicks.length; i += SR / 4) clicks[i] = 1;
  const moving = run(slapbackFx, { ...open, time: 120, repeats: 0, wobble: 100 }, clicks), off: number[] = [];
  for (let i = 0; i < 15; i++) off.push(loudest(moving.l, (i * SR) / 4 + at(110), (i * SR) / 4 + at(130)) - (i * SR) / 4 - at(120));
  expect(Math.max(...off) - Math.min(...off)).toBeGreaterThan(30); expect(Math.max(...off.map(Math.abs))).toBeLessThanOrEqual(48);
});
