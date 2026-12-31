import { describe, expect, it } from 'vitest';
import { metresFrom } from '../../music/metre';
import { COMMON_TIME, PPQ } from '../../music/timing';
import { gridAt } from './layout';
import { fineMarks, gridFor, landing } from './snap';

const BAR = 4 * PPQ, four = metresFrom([{ start: 0, ts: COMMON_TIME }], COMMON_TIME), seven = metresFrom([{ start: 0, ts: { num: 7, den: 8 } }], COMMON_TIME);

describe('what things stick to', () => {
  it('is the grid of the zoom until something is chosen, and finer when zoomed in far', () => {
    for (const z of [50, 120, 250]) for (const t of [100, 700, 1500]) expect(gridFor(four, z, 'smart').snap(t)).toBe(gridAt(four, z).snap(t));
    expect(gridFor(four, 620, 'smart').snap(130)).toBe(120);
  });
  it('is the chosen length at any zoom', () => {
    expect(gridFor(four, 20, '1/16').snap(130)).toBe(120); expect(gridFor(four, 20, '1/8T').snap(170)).toBe(160);
    expect(gridFor(four, 620, 'bar').snap(1000)).toBe(BAR); expect(gridFor(four, 20, 'beat').snap(700)).toBe(480);
  });
  it('counts triplets from every bar, so they do not drift in 7/8', () => {
    const g = gridFor(seven, 100, '1/4T'), bar = 7 * 240;
    expect(g.snap(bar + 5)).toBe(bar); expect(g.snap(bar + 330)).toBe(bar + 320); expect(g.snap(bar - 20)).toBe(bar);
  });
  it('is nothing when it is off, but keys still have a step', () => { const g = gridFor(four, 100, 'off'); expect(g.snap(333.4)).toBe(333); expect(g.unitAt(0)).toBe(120); });
});

it('a region lands on the grid, or keeps its distance from it', () => {
  const g = gridFor(four, 100, 'beat');
  expect(landing(470, 500, g, [], false)).toBe(960); expect(landing(470, 500, g, [], true)).toBe(950);
  expect(landing(0, 730, g, [740], false)).toBe(740);
});
it('draws lines for a grid that is finer than the beat, when there is room', () => {
  expect(fineMarks({ start: 0, end: 960 }, four, 200, 0.1, '1/8')).toEqual([240, 720]);
  expect(fineMarks({ start: 0, end: 960 }, four, 20, 0.01, '1/8')).toEqual([]);
  expect(fineMarks({ start: 0, end: 960 }, four, 200, 0.1, 'beat')).toEqual([]);
});
