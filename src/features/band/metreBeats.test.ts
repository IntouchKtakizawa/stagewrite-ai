import { describe, expect, it } from 'vitest';
import { renderArrangement } from '../../audio/arrange';
import { newProject, updateSection } from '../../state/project';
import { beatsFor, metreBeats, sameBeat } from './metreBeats';

const at = (row: boolean[]) => row.flatMap((x, i) => (x ? [i] : []));
describe('beats for other metres', () => {
  it('follow the groups', () => {
    const plain = (num: number, den: 4 | 8, groups?: number[]) => { const p = metreBeats({ num, den, groups })[0].pattern; return [at(p.kick), at(p.snare), p.hat.length]; };
    expect(plain(3, 4)).toEqual([[0], [4, 8], 12]);
    expect(plain(6, 8)).toEqual([[0], [6], 12]);
    expect(plain(12, 8)).toEqual([[0, 12], [6, 18], 24]);
    expect(plain(7, 8, [2, 2, 3])).toEqual([[0], [4, 8], 14]);
    expect(plain(7, 8, [3, 2, 2])).toEqual([[0], [6, 10], 14]);
    expect(plain(5, 8, [3, 2])).toEqual([[0], [6], 10]);
  });
  it('leave 4/4 to the beats there are', () => expect(beatsFor({ num: 4, den: 4 }).some((b) => b.own)).toBe(false));
  it('are all as long as the bar', () => { for (const b of beatsFor({ num: 7, den: 8 })) for (const row of Object.values(b.pattern)) expect(row).toHaveLength(14); });
  it('play in one section only, through every bar of its metre', () => {
    const s = newProject(), ts = { num: 7, den: 8 } as const, beat = metreBeats(ts)[0].pattern;
    const one = { ...s.sections[0], timeSig: undefined, bars: 1 }, p = updateSection({ ...s, sections: [one, { ...one, id: 'two', timeSig: ts }] }, 1, (x) => ({ ...x, drums: beat })), a = renderArrangement(p), seg = a.segments[1];
    const kicks = (from: number, to: number) => a.notes.filter((n) => n.channel === 'drums' && n.drum === 'kick' && n.tick >= from && n.tick < to).map((n) => n.tick - from);
    expect(kicks(seg.start, seg.start + 1680)).toEqual([0]);
    const before = renderArrangement({ ...p, sections: [one] }).notes.filter((n) => n.channel === 'drums' && n.tick < 1920).length;
    expect(a.notes.filter((n) => n.channel === 'drums' && n.tick < 1920).length).toBe(before);
  });
  it('are known again by what they play', () => { const [a, b] = metreBeats({ num: 3, den: 4 }); expect([sameBeat(a.pattern, { ...a.pattern }), sameBeat(a.pattern, b.pattern)]).toEqual([true, false]); });
});
