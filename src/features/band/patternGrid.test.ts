import { describe, expect, it } from 'vitest';
import { TempoMap } from '../../music/tempo';
import { newPattern } from '../../state/patterns';
import { barChoices, beatsOf, oneBar } from './patternGrid';
import { strikesBetween } from './repeat';

describe('beats of a pattern', () => {
  const at = (num: number, den: 2 | 4 | 8 | 16, steps: number, grid?: number, groups?: number[]) => beatsOf({ steps, grid }, { num, den, groups }).marks.map((m) => [m.at, m.label]);
  it('are the groups of the metre', () => {
    expect(at(4, 4, 16)).toEqual([[0, '1'], [4, '2'], [8, '3'], [12, '4']]);
    expect(at(6, 8, 12)).toEqual([[0, '1'], [6, '2']]);
    expect(at(12, 8, 24)).toEqual([[0, '1'], [6, '2'], [12, '3'], [18, '4']]);
    expect(at(7, 8, 14, undefined, [2, 2, 3])).toEqual([[0, '1'], [4, '2'], [8, '3']]);
    expect(at(7, 8, 14, undefined, [3, 2, 2])).toEqual([[0, '1'], [6, '2'], [10, '3']]);
  });
  it('begin again in the next bar, and fit other steps', () => {
    expect(at(3, 4, 24).map((x) => x[1])).toEqual(['1.1', '1.2', '1.3', '2.1', '2.2', '2.3']);
    expect(at(4, 4, 12, 160)).toEqual([[0, '1'], [3, '2'], [6, '3'], [9, '4']]);
  });
  it('make bars of every metre', () => {
    expect(barChoices({}, { num: 4, den: 4 }).map((x) => x.steps)).toEqual([16, 32, 64]);
    expect(barChoices({}, { num: 7, den: 8 }).map((x) => x.steps)).toEqual([14, 28, 56]);
    expect(barChoices({ grid: 160 }, { num: 6, den: 8 }).map((x) => x.steps)).toEqual([9, 18, 36]);
    expect([oneBar({ num: 5, den: 8 }), oneBar({ num: 7, den: 32 as 16 })]).toEqual([{ steps: 10 }, { steps: 7, grid: 60 }]);
  });
});

describe('note repeat', () => {
  // 120 BPM: a sixteenth is an eighth of a second. The loop of one bar goes round after two seconds.
  const tempo = new TempoMap(120), trail = [{ time: 10, tick: 1920, tempo }, { time: 12, tick: 1920, tempo }], p = newPattern('x', 16), block = { id: 'b', trackId: 't', patternId: p.id, start: 1920, length: 1920 };
  const times = (r: { skip: number; per: number }, from: number, to: number, q = p) => strikesBetween(trail, from, to, block, q, r).map((s) => [s.step, +s.time.toFixed(4)]);
  it('strikes on the steps, and on across the end of the loop', () => {
    expect(times({ skip: 1, per: 1 }, 11.7, 12.2)).toEqual([[14, 11.75], [15, 11.875], [0, 12], [1, 12.125]]);
    expect(times({ skip: 4, per: 1 }, 9.9, 11)).toEqual([[0, 10], [4, 10.5], [8, 11]]);
    expect(times({ skip: 1, per: 2 }, 10.1, 10.26)).toEqual([[1, 10.125], [1, 10.1875], [2, 10.25]]);
  });
  it('says nothing twice when time goes on in small pieces', () => {
    const all: number[] = [];
    for (let i = 0; i < 160; i++) all.push(...strikesBetween(trail, 9.99 + i * 0.025, 9.99 + (i + 1) * 0.025, block, p, { skip: 1, per: 3 }).map((s) => s.time));
    expect(all).toHaveLength(96);
    all.slice(1).forEach((t, i) => expect(t - all[i]).toBeCloseTo(1 / 24, 6));
  });
  it('swings with the pattern', () => expect(times({ skip: 1, per: 1 }, 9.9, 10.2, { ...p, swing: 0.5 })).toEqual([[0, 10], [1, 10.1662]]));
});
