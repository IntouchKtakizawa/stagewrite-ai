import { describe, expect, it } from 'vitest';
import { laneValue } from '../audio/automation';
import { addSample, clearStretch, copyStretch, EASE_IN, GLIDE, NEAR, pasteStretch, scalePoints, thin, writeStroke, type Sample } from './automate';
import type { AutoPoint } from './daw';
import { addLane, addPoint, laneOf, setCurve } from './mixer';
import { newProject, parseProject, type Project } from './project';

const height = (v: number) => v ** 0.4, value = (h: number) => h ** 2.5, plain = (v: number) => v;
const drawn = (...points: [number, number][]): Project => points.reduce((p, [tick, v]) => addPoint(p, laneOf(p, 'bass', 'volume')!.id, tick, v), addLane(newProject(), 'bass', 'volume'));
const line = (p: Project, target = 'volume') => laneOf(p, 'bass', target)!;
const at = (p: Project, tick: number, target = 'volume') => laneValue(line(p, target), tick);
const inOrder = (points: readonly AutoPoint[]) => points.every((q, i) => !i || q.tick > points[i - 1].tick);
/** A hand on a fader: samples as they come from a pointer, about every 16 ticks. */
const hand = (from: number, to: number, f: (tick: number) => number, every = 16) => { const s: Sample[] = []; for (let t = from; t <= to; t += every) addSample(s, t, f(t)); return s; };

describe('collecting moves', () => {
  it('remembers that a control stood still between two moves', () => {
    const s: Sample[] = [];
    addSample(s, 100, 0.5); addSample(s, 1000, 0.2);
    expect(s).toEqual([{ tick: 100, value: 0.5 }, { tick: 1000 - EASE_IN, value: 0.5 }, { tick: 1000, value: 0.2 }]);
    addSample(s, 1000, 0.3); addSample(s, 990, 0.4);
    expect(s.at(-1)).toEqual({ tick: 1000, value: 0.4 });
  });
  it('thins a smooth ride to few points, and is nowhere further off than it may be', () => {
    const f = (t: number) => 0.45 + 0.35 * Math.sin(t / 700), s = hand(0, 9600, f), few = thin(s, height, NEAR);
    expect(s.length).toBe(601);
    expect(few.length).toBeLessThan(45);
    for (const x of s) expect(Math.abs(height(laneValue({ points: few.map((q) => ({ ...q, id: '', curve: 'linear' as const })) }, x.tick)) - height(x.value))).toBeLessThanOrEqual(NEAR + 1e-9);
    expect(thin(hand(0, 4800, () => 0.5), height, NEAR)).toHaveLength(2);
  });
  it('is quick with an hour of moves', () => {
    const s = hand(0, 16 * 60000, (t) => 0.5 + 0.4 * Math.sin(t / 97) * Math.sin(t / 5000)), begun = performance.now();
    thin(s, height, NEAR);
    expect(performance.now() - begun).toBeLessThan(2000);
  });
});

describe('writing moves into a line', () => {
  it('touch replaces what it passed over and leaves the rest as it was', () => {
    const p = drawn([0, 0.8], [1000, 0.2], [3000, 0.6], [6000, 0.1]), q = writeStroke(p, { channel: 'bass', target: 'volume', samples: hand(2000, 4000, (t) => 0.9 - (t - 2000) / 8000), back: true }, height);
    expect(inOrder(line(q).points)).toBe(true);
    for (const t of [0, 500, 1000, 1500, 2000 - EASE_IN - 2, 4000 + GLIDE, 5000, 6000, 9000]) expect(at(q, t)).toBeCloseTo(at(p, t), 6);
    expect(at(q, 2000)).toBeCloseTo(0.9, 6); expect(at(q, 3000)).toBeCloseTo(0.775, 2); expect(at(q, 4000)).toBeCloseTo(0.65, 6);
  });
  it('cuts through a bend without changing what is left of it', () => {
    let p = drawn([0, 0.1], [4000, 0.9]);
    for (const curve of ['smooth', 'slow', 'fast'] as const) {
      p = setCurve(p, line(p).id, new Set([line(p).points[0].id]), curve);
      const q = writeStroke(p, { channel: 'bass', target: 'volume', samples: hand(1500, 2000, () => 0.5), back: true }, height);
      for (let t = 0; t < 1480; t += 111) expect(at(q, t)).toBeCloseTo(at(p, t), 2);
      for (let t = 2000 + GLIDE; t < 4000; t += 111) expect(at(q, t)).toBeCloseTo(at(p, t), 2);
    }
  });
  it('starts a line, goes back to the fader after a touch, and stays after a latch', () => {
    const p = newProject(), was = p.playback.mix.bass, stroke = { channel: 'bass', target: 'volume', samples: hand(960, 1920, () => 0.3) };
    const touch = writeStroke(p, { ...stroke, back: true }, height), latch = writeStroke(p, { ...stroke, back: false }, height);
    for (const q of [touch, latch]) { expect(at(q, 900)).toBeCloseTo(was, 6); expect(at(q, 1500)).toBeCloseTo(0.3, 6); expect(q.playback.mix.bass).toBe(was); }
    expect(at(touch, 1920 + GLIDE)).toBeCloseTo(was, 6); expect(at(latch, 9999)).toBeCloseTo(0.3, 6);
  });
  it('a latch goes back to a line that goes on after it', () => {
    const p = drawn([0, 0.8], [8000, 0.2]), q = writeStroke(p, { channel: 'bass', target: 'volume', samples: hand(100, 2000, () => 0.5), back: false }, height);
    expect(at(q, 2000 + GLIDE)).toBeCloseTo(at(p, 2000 + GLIDE), 6);
  });
  it('steps from name to name when a control has names', () => {
    const p = newProject(), q = writeStroke(p, { channel: 'bass', target: 'pan', samples: [{ tick: 480, value: 0 }, { tick: 950, value: 0 }, { tick: 960, value: 1 }, { tick: 1920, value: 1 }], back: true, jumps: true }, plain);
    expect([400, 479, 480, 959, 960, 1920, 1921].map((t) => at(q, t, 'pan'))).toEqual([0.5, 0.5, 0, 0, 1, 1, 0.5]);
  });
  it('never has more points than a line may have', () => {
    let seed = 3; const s = hand(0, 16 * 9000, () => (seed = (seed * 16807) % 2147483647) / 2147483647), q = writeStroke(newProject(), { channel: 'bass', target: 'volume', samples: s, back: true }, height);
    expect(line(q).points.length).toBeGreaterThan(1); expect(line(q).points.length).toBeLessThanOrEqual(5000);
  });
  it('is kept in the file of a song', () => {
    const q = writeStroke(newProject(), { channel: 'bass', target: 'volume', samples: hand(0, 4800, (t) => 0.5 + t / 20000), back: true }, height);
    expect(parseProject(JSON.parse(JSON.stringify(q)))!.automation).toEqual(q.automation);
  });
});

describe('a stretch of a line', () => {
  it('is copied and pasted, also onto another control', () => {
    const p = drawn([0, 0.2], [1000, 0.9], [2000, 0.4], [6000, 0.4]), s = copyStretch(line(p), 500, 1500, height)!;
    expect(s.length).toBe(1000);
    const q = pasteStretch(p, 'bass', 'volume', 3000, s, value);
    for (const t of [0, 250, 500, 1000]) expect(at(q, 3000 + t)).toBeCloseTo(at(p, 500 + t), 4);
    for (const t of [0, 1000, 2900, 4000 + EASE_IN, 7000]) expect(at(q, t)).toBeCloseTo(at(p, t), 6);
    const pan = pasteStretch(p, 'bass', 'pan', 0, s, plain);
    expect(at(pan, 500, 'pan')).toBeCloseTo(height(0.9), 6);
    expect(at(pan, 5000, 'pan')).toBeCloseTo(0.5, 6);
  });
  it('is cleared, and the rest stays', () => {
    const p = drawn([0, 0.2], [1000, 0.9], [2000, 0.4], [6000, 0.8]), q = clearStretch(p, line(p).id, 500, 3000);
    for (const t of [0, 300, 500, 3000, 4500, 6000]) expect(at(q, t)).toBeCloseTo(at(p, t), 4);
    expect(at(q, 1750)).toBeCloseTo((at(p, 500) + at(p, 3000)) / 2, 4);
    expect(clearStretch(p, line(p).id, 2500, 3000)).toBe(p);
  });
  it('has its moves made smaller around their middle', () => {
    const p = drawn([0, 0.2], [1000, 0.6], [2000, 0.4]), ids = new Set(line(p).points.map((q) => q.id)), q = scalePoints(p, line(p).id, ids, 0.5, plain, plain);
    expect(line(q).points.map((x) => Number(x.value.toFixed(6)))).toEqual([0.3, 0.5, 0.4]);
    expect(scalePoints(p, line(p).id, new Set([line(p).points[0].id]), 0.5, plain, plain)).toBe(p);
  });
});
