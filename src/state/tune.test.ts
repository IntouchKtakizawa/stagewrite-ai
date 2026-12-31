import { describe, expect, it } from 'vitest';
import { isPlain } from '../audio/clips/buffers';
import { newClip, parseClip, type TuneNote } from './daw';
import { joinNotes, moveNotes, nearestInScale, nextInScale, resetNotes, snapNotes, splitNote, untouched } from './tune';

const note = (id: string, start: number, x: Partial<TuneNote> = {}): TuneNote => ({ id, start, end: start + 0.5, shift: 0, drift: 1, vibrato: 1, ...x });
const three = [note('a', 0), note('b', 0.5), note('c', 1.2)], C = { tonic: 0, mode: 'major' as const }, ids = (...s: string[]) => new Set(s);

describe('notes of a recording', () => {
  it('snap to the scale, all the way or some of it', () => {
    const at = new Map([['a', 60.4], ['b', 61.3], ['c', 63]]), heard = (n: TuneNote) => at.get(n.id)! + n.shift;
    expect(snapNotes(three, ids('a', 'b', 'c'), heard, C, 1).map((n) => n.shift)).toEqual([-0.4, 0.7, -1]);
    expect(snapNotes(three, ids('b'), heard, C, 0.5).map((n) => n.shift)).toEqual([0, 0.35, 0]);
    expect([nearestInScale(61, C), nextInScale(60, true, C), nextInScale(60, false, C), nextInScale(60.4, false, C), nextInScale(59.99, true, C)]).toEqual([60, 62, 59, 60, 62]);
  });
  it('are cut, joined and put back', () => {
    const cut = splitNote(moveNotes(three, ids('b'), 2), 'b', 0.7);
    expect(cut.map((n) => [n.start, n.end, n.shift])).toEqual([[0, 0.5, 0], [0.5, 0.7, 2], [0.7, 1, 2], [1.2, 1.7, 0]]);
    expect(new Set(cut.map((n) => n.id)).size).toBe(4);
    expect(splitNote(three, 'a', 0.01)).toEqual(three);
    const one = joinNotes(cut, ids('b', 'c'));
    expect(one.notes.map((n) => [n.start, n.end])).toEqual([[0, 0.5], [0.5, 1.7]]); expect(one.id).toBe('b');
    expect(untouched(resetNotes(cut, new Set(cut.map((n) => n.id))))).toBe(true);
  });
  it('are read from a file with care', () => {
    const read = (tune: unknown) => parseClip({ id: 'c', trackId: 't', asset: 'a'.repeat(32), start: 0, length: 2, tune })!.tune;
    expect(read(undefined)).toEqual([]);
    expect(read([{ id: 'x', start: 1, end: 2, shift: 99, drift: -1, vibrato: 'no' }, { id: 'x', start: 0, end: 1 }, { start: 0.5, end: 1.5 }, { start: 3, end: 2 }, 'no', null, { start: NaN, end: 1 }]))
      .toEqual([{ id: expect.any(String), start: 0, end: 1, shift: 0, drift: 1, vibrato: 1 }, { id: 'x', start: 1, end: 2, shift: 24, drift: 0, vibrato: 1 }]);
  });
  it('stay with the clip when it is copied, and only moved ones change the sound', () => {
    const c = newClip({ trackId: 't', name: 'x', asset: 'a'.repeat(32), start: 0, length: 2 });
    expect(isPlain({ ...c, tune: three })).toBe(true);
    expect(isPlain({ ...c, tune: moveNotes(three, ids('a'), 1) })).toBe(false);
    expect(parseClip(JSON.parse(JSON.stringify({ ...c, tune: moveNotes(three, ids('a'), 1) })))!.tune[0].shift).toBe(1);
  });
});
