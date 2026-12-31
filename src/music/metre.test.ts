import { describe, expect, it } from 'vitest';
import { clicksIn, countInOf, metresFrom } from './metre';
import { barTicks, type TimeSignature } from './timing';

const T = (num: number, den: TimeSignature['den'], groups?: number[]): TimeSignature => ({ num, den, ...(groups ? { groups } : {}) });
const SIGN = { bar: '1', beat: '+', small: '.' };
const text = (list: { level: keyof typeof SIGN }[]) => list.map((c) => SIGN[c.level]).join('');

describe('clicks', () => {
  it.each([
    [T(4, 4), '1+++'], [T(3, 4), '1++'], [T(6, 8), '1+'], [T(12, 8), '1+++'], [T(5, 4), '1++++'], [T(7, 8), '1.+.+..'], [T(7, 8, [3, 2, 2]), '1..+.+.'], [T(5, 8, [2, 3]), '1.+..'], [T(2, 2), '1+'],
  ])('of a bar of %o', (ts, want) => {
    expect(text(clicksIn(ts, 0, barTicks(ts)))).toBe(want);
    // Asked for in small pieces, as playing does, each comes once.
    const bits = Array.from({ length: 2 * barTicks(ts) / 60 }, (_, i) => clicksIn(ts, i * 60, (i + 1) * 60)).flat();
    expect(text(bits)).toBe(want + want);
  });
});

describe('the count-in', () => {
  const metres = metresFrom([{ start: 0, ts: T(4, 4) }, { start: 3840, ts: T(7, 8) }], T(4, 4));
  it('is a bar of the metre that comes', () => {
    expect([countInOf(metres, 0).ticks, text(countInOf(metres, 0).clicks)]).toEqual([1920, '1+++']);
    expect([countInOf(metres, 3840).ticks, text(countInOf(metres, 3840).clicks)]).toEqual([1680, '1.+.+..']);
  });
  it('also counts the beats before a place inside a bar, so that the next downbeat falls in the song', () => {
    expect([countInOf(metres, 960).ticks, text(countInOf(metres, 960).clicks)]).toEqual([1920 + 960, '1+++1+']);
    expect([countInOf(metres, 3840 + 1680 + 480).ticks, text(countInOf(metres, 3840 + 1680 + 480).clicks)]).toEqual([1680 + 480, '1.+.+..1.']);
  });
});
