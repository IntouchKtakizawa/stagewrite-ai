import { describe, expect, it, vi } from 'vitest';
import { click, dB, finite, gainAt, hiss, levelAt, loudest, make, peak, rms, run, SR, step, tone } from '../testing';
import { delayFx, pingpongFx, slapbackFx, tapedelayFx } from './delay';
import { idleControls } from './testVoices';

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

describe('tape delay', () => {
  const still = { ...open, wow: 0, flutter: 0, drive: 0 };
  it('repeats on the beat, quieter by what the feedback says', () => {
    const r = run(tapedelayFx, { ...still, time: 250, feedback: 50 }, click(1.2, 0.1));
    // The filters of the tape hold every repeat back by less than a sample.
    for (const k of [1, 2, 3, 4]) expect(Math.abs(loudest(r.l, at(250 * k - 20), at(250 * k + 20)) - at(250 * k))).toBeLessThanOrEqual(k);
    for (const k of [2, 3]) expect(echo(r.l, 250 * k) / echo(r.l, 250 * (k - 1))).toBeCloseTo(0.5, 1);
    expect(peak(r.l, 0, 0.245)).toBeLessThan(1e-4);
  });
  it('loses highs and lows with every repeat', () => {
    const r = run(tapedelayFx, { ...still, time: 200, feedback: 80, lowcut: 200, highcut: 3000 }, click(1.1, 0.1)), part = (k: number, hz: number) => gainAt(r.l.subarray(at(200 * k) - 40, at(200 * k) + 6000), hz);
    for (const hz of [6000, 80]) for (const k of [2, 3]) { const lost = part(k, hz) - part(k, 800) - (part(k - 1, hz) - part(k - 1, 800)); expect(lost, `${hz} Hz, repeat ${k}`).toBeLessThan(-9); }
  });
  it('saturates: loud echoes get overtones and lose level, quiet ones stay clean', () => {
    const third = (amp: number, drive: number) => { const y = run(tapedelayFx, { ...still, drive, time: 100, feedback: 0 }, tone(500, amp, 1)).l; return dB(levelAt(y, 1500, 0.3, 0.9) / levelAt(y, 500, 0.3, 0.9)); };
    const said = [third(0.5, 18), third(0.5, 0), third(0.005, 18)]; console.log('third overtone, loud and driven, loud, quiet and driven:', said.map((v) => v.toFixed(0)).join(' '));
    expect(said[0]).toBeGreaterThan(-20); expect(said[2]).toBeLessThan(-45); expect(said[0]).toBeGreaterThan(said[1] + 6);
  });
  it('wavers in pitch by about as much as it says', () => {
    const x = tone(1000, 0.1, 5), swing = (p: object) => {
      const y = run(tapedelayFx, { ...still, time: 300, feedback: 0, ...p }, x).l, periods: number[] = [];
      let last = -1; for (let i = SR; i < y.length; i++) if (y[i - 1] < 0 && y[i] >= 0) { const t = i - y[i] / (y[i] - y[i - 1]); if (last > 0) periods.push(t - last); last = t; }
      // Eight periods together, or the rounding to samples would count.
      const hz = Array.from({ length: Math.floor(periods.length / 8) }, (_, k) => (8 * SR) / periods.slice(k * 8, k * 8 + 8).reduce((a, b) => a + b, 0)); return (Math.max(...hz) - Math.min(...hz)) / 2000;
    };
    const all = [swing({}), swing({ wow: 100 }), swing({ flutter: 100 })]; console.log('swing of the pitch', all.map((v) => `${(v * 100).toFixed(2)}%`).join(' '));
    expect(all[0]).toBeLessThan(1e-4); expect(all[1]).toBeGreaterThan(0.007); expect(all[1]).toBeLessThan(0.014); expect(all[2]).toBeGreaterThan(0.003); expect(all[2]).toBeLessThan(0.007);
  });
  it('jumps from side to side at full width, and stays where it was at none', () => {
    const silent = new Float32Array(SR), wide = run(tapedelayFx, { ...still, time: 100, feedback: 60, width: 100 }, click(1, 0.1)), none = run(tapedelayFx, { ...still, time: 100, feedback: 60 }, click(1, 0.1), silent);
    for (const [k, a, b] of [[1, wide.l, wide.r], [2, wide.r, wide.l], [3, wide.l, wide.r]] as const) expect(echo(a, 100 * k)).toBeGreaterThan(1000 * echo(b, 100 * k));
    expect(peak(none.r)).toBe(0); expect(echo(none.l, 300)).toBeGreaterThan(0.02);
  });
  it('comes close to going on by itself, and never does', () => {
    const edge = { ...still, feedback: 98, time: 60 }, x = make(40, (t) => (t < 2 ? 0.9 * Math.sin(2 * Math.PI * 700 * t) : 0));
    const report: string[] = [];
    for (const p of [edge, { ...edge, drive: 24 }, { ...edge, width: 100, drive: 12 }, { ...edge, wow: 100, flutter: 100, drive: 6 }]) {
      const r = run(tapedelayFx, p, x), late = [2, 6, 20, 39].map((t) => dB(rms(r.l, t, t + 0.9) + rms(r.r, t, t + 0.9)));
      report.push(`peak ${Math.max(peak(r.l), peak(r.r)).toFixed(1)}, then ${late.map((v) => v.toFixed(0)).join(' ')} dB`);
      expect(finite(r.l)).toBe(true); expect(Math.max(peak(r.l), peak(r.r)), report.at(-1)).toBeLessThan(6);
      for (let k = 1; k < late.length; k++) expect(late[k], report.at(-1)).toBeLessThan(late[k - 1]);
    }
    // Four seconds after the sound, 66 repeats later, the steady machine is still heard.
    console.log(report.join('\n')); expect(Number(/then \S+ (\S+)/.exec(report[0])![1])).toBeGreaterThan(-30);
    const noise = hiss(10, 1), loud = run(tapedelayFx, { ...edge, lowcut: 20, highcut: 20000, time: 10 }, noise); expect(peak(loud.l)).toBeLessThan(12);
  });
  it('bends the pitch instead of clicking when the time is turned', () => {
    const x = tone(100, 0.3, 5), r = run(tapedelayFx, (b) => ({ ...still, time: b < 300 ? 60 : b < 1100 ? 900 : 30, feedback: 0 }), x);
    expect(step(r.l, 0.2)).toBeLessThan(step(x) * 2.2);
  });
  it('has no control that does nothing', () => { expect(idleControls(tapedelayFx, SR, make(1.5, (t, i) => 0.3 * Math.sin(2 * Math.PI * 300 * t) * Math.exp(-(t % 0.3) * 9) + (i % 24000 ? 0 : 0.5)), {}, { time: 150, feedback: 60, mix: 60 })).toEqual([]); });
});
