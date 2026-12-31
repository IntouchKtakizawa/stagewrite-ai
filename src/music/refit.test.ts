import { describe, expect, it } from 'vitest';
import { refitChords } from './refit';
import { barTicks, PPQ, TIME_SIGNATURES, tsLabel, type TimeSignature } from './timing';

const T = (num: number, den: TimeSignature['den'], groups?: number[]): TimeSignature => ({ num, den, ...(groups ? { groups } : {}) });
const chords = (...beats: number[]) => beats.map((b, i) => ({ id: `c${i}`, root: i, quality: '' as const, beats: b }));
const fit = (beats: number[], from: TimeSignature, to: TimeSignature) => refitChords(chords(...beats), from, to).map((c) => c.beats);

describe('chords in a new metre', () => {
  it('stay in their bar, on its felt beats, and fill it', () => {
    expect(fit([2, 2, 2, 2], T(4, 4), T(7, 8))).toEqual([2, 1.5, 2, 1.5]);
    expect(fit([2, 2, 2, 2], T(4, 4), T(6, 8))).toEqual([1.5, 1.5, 1.5, 1.5]);
    expect(fit([2, 2], T(4, 4), T(5, 8, [2, 3]))).toEqual([1, 1.5]);
    expect(fit([2, 2], T(4, 4), T(5, 8, [3, 2]))).toEqual([1.5, 1]);
    expect(fit([2, 1.5], T(7, 8), T(7, 8, [2, 3, 2]))).toEqual([2.5, 1]);
    expect(fit([1.5, 1.5, 3], T(6, 8), T(4, 4))).toEqual([2, 2, 4]);
  });
  it('keep whole bars whole, and one held over a bar line reaches as far as before', () => {
    expect(fit([4, 8, 4], T(4, 4), T(3, 4))).toEqual([3, 6, 3]);
    expect(fit([6, 2], T(4, 4), T(6, 8))).toEqual([4.5, 1.5]);
  });
  it('find a place each when the new bar has fewer beats', () => {
    const q = fit([1, 1, 1, 1], T(4, 4), T(3, 4));
    expect(q.reduce((a, b) => a + b, 0)).toBe(3);
    expect(q.every((b) => b >= 0.5)).toBe(true);
  });
  it('fill every bar from any metre to any other', () => {
    for (const a of TIME_SIGNATURES) for (const b of TIME_SIGNATURES) for (const parts of [1, 2]) {
      const bar = barTicks(a) / PPQ, first = Math.round((bar / 2) * 4) / 4, one = parts === 1 ? [bar] : [first, bar - first];
      const q = fit([...one, ...one, ...one], a, b), size = barTicks(b) / PPQ;
      for (let i = 0; i < 3; i++) expect(q.slice(i * parts, (i + 1) * parts).reduce((x, y) => x + y, 0), `${tsLabel(a)} to ${tsLabel(b)}`).toBe(size);
      expect(q.every((x) => x > 0 && x % 0.25 === 0)).toBe(true);
    }
  });
});
