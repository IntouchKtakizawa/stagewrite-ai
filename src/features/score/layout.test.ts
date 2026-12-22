import { describe, expect, it } from 'vitest';
import { newProject } from '../../state/project';
import { uid } from '../../music/theory';
import { breakLines, layoutScore, STAFF_H, type ScoreStaff } from './layout';
import { partBars, scoreBars, scoreKey } from './model';

describe('line breaks', () => {
  it('fills lines evenly and never overfills one that holds several bars', () => {
    expect(breakLines(Array(8).fill(100), () => 550)).toEqual([4, 8]);
    expect(breakLines(Array(4).fill(100), () => 1000)).toEqual([4]);
    expect(breakLines([700, 100, 100], () => 500)).toEqual([1, 3]);
    expect(breakLines([100], () => 50)).toEqual([1]);
  });
});

describe('layout', () => {
  const p = newProject();
  const high = Array.from({ length: 30 }, (_, i) => ({ id: uid(), pitch: i % 2 ? 100 : 36, start: i * 480, dur: 480, vel: 90 }));
  p.sections = [{ ...p.sections[0], notes: { [p.tracks[0].id]: high } }, { ...p.sections[0], id: 'b', bars: 30 }];
  const key = scoreKey(p, false);
  const bars = scoreBars(p.sections, p.timeSig, key.fifths);
  const staff = (id: string): ScoreStaff => ({ id, name: 'Melody', kind: 'notes', clef: 'treble', octave: 0, bars: p.sections.flatMap((s) => partBars(s, p.tracks[0].id, p.timeSig, key)) });
  it.each([330, 700, 1200])('places every bar once within %i units, and staves apart', (width) => {
    const systems = layoutScore(bars, [staff('a'), staff('b')], 0, p.timeSig, { width, narrow: width < 600, tempo: true });
    expect(systems.flatMap((s) => Array.from({ length: s.to - s.from }, (_, i) => s.from + i))).toEqual(bars.map((_, i) => i));
    for (const s of systems) {
      if (s.to - s.from > 1) expect(s.right).toBeLessThanOrEqual(width);
      expect(s.tops[1] - s.tops[0]).toBeGreaterThan(STAFF_H + 20);
      expect(s.height).toBeGreaterThan(s.tops[1] + STAFF_H);
      // A section always starts a line, so its name stands at the margin.
      for (let i = s.from + 1; i < s.to; i++) expect(bars[i].first).toBe(false);
    }
  });
  it('counts repeated sections once', () => {
    const twice = scoreBars([{ ...p.sections[1], repeat: 4 }], p.timeSig, 0);
    expect(twice).toHaveLength(30);
    expect(twice.at(-1)).toMatchObject({ number: 30, last: true, repeat: 4 });
  });
});
