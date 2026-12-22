import { describe, expect, it } from 'vitest';
import { chordSymbol, MODES, type Chord, type ModeId } from '../../music/theory';
import { beatsLabel, insertAfter, moveRoot, palette, reorder, resize, split, splitLengths } from './edit';

const c = (id: string, beats = 4): Chord => ({ id, root: 0, quality: '', beats });
const ids = (l: Chord[]) => l.map((x) => x.id).join('');

describe('chord list', () => {
  const list = [c('a'), c('b'), c('d')];
  it('reorders, inserts and resizes', () => {
    expect(ids(reorder(list, 0, 2))).toBe('bda');
    expect(reorder(list, 1, 9)).toBe(list);
    expect(ids(insertAfter(list, 'a', [c('x')]))).toBe('axbd');
    expect(ids(insertAfter(list, null, [c('x')]))).toBe('abdx');
    expect(resize(list, 'a', 4)).toBe(list);
    expect(resize(list, 'a', 1.6)[0].beats).toBe(1.5);
    expect([resize(list, 'a', 0)[0].beats, resize(list, 'a', 99)[0].beats]).toEqual([0.25, 32]);
  });
  it('splits on a beat of the metre and keeps the total', () => {
    expect(splitLengths(4, { num: 4, den: 4 })).toEqual([2, 2]);
    expect(splitLengths(3, { num: 3, den: 4 })).toEqual([2, 1]);
    expect(splitLengths(1.75, { num: 7, den: 16 })).toEqual([1, 0.75]);
    expect(splitLengths(0.25, { num: 4, den: 4 })).toBeNull();
    const done = split([c('a', 3), c('b')], 'a', 'n', { num: 6, den: 8 });
    expect([ids(done), done[0].beats + done[1].beats]).toEqual(['anb', 3]);
  });
  it('keeps the bass at the same distance when the root moves', () => expect(moveRoot({ ...c('a'), bass: 4 }, 2)).toMatchObject({ root: 2, bass: 6 }));
  it('names lengths in the metre', () => expect([beatsLabel(4, { num: 4, den: 4 }), beatsLabel(3, { num: 6, den: 8 }), beatsLabel(1.5, { num: 6, den: 8 }), beatsLabel(1, { num: 3, den: 4 })]).toEqual(['1 bar', '1 bar', '3 beats', '1 beat']));
});

describe('palette', () => {
  it('holds the chords of C major, spelled for the key', () => {
    const key = { tonic: 0, mode: 'major' as const }, names = (i: number, s: boolean) => palette(0, 'major', s)[i].chords.map((x) => chordSymbol(x, false, key));
    expect(names(0, false)).toEqual(['C', 'Dm', 'Em', 'F', 'G', 'Am', 'Bdim']);
    expect(names(0, true)[4]).toBe('G7');
    expect(names(1, false)).toEqual(['Cm', 'Eb', 'Fm', 'Gm', 'Ab', 'Bb']);
    expect(names(2, false)).toContain('D7');
  });
  it('never repeats a chord or offers none', () => {
    for (const mode of Object.keys(MODES) as ModeId[]) for (const s of [true, false]) for (const g of palette(7, mode, s)) {
      expect(g.chords.length).toBeGreaterThan(0);
      expect(new Set(g.chords.map((x) => `${x.root}${x.quality}`)).size).toBe(g.chords.length);
    }
  });
});
