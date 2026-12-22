import { describe, expect, it } from 'vitest';
import { chordSymbol, type Chord, type Quality } from '../music/theory';
import { newProject, type Project } from '../state/project';
import { endingOf, explain, summarise, withDeceptiveEnding, withSevenths } from './learn';

const chord = (root: number, quality: Quality = '', extra: Partial<Chord> = {}): Chord => ({ id: `${root}${quality}`, root, quality, beats: 4, ...extra });
function song(chords: Chord[], patch: Partial<Project> = {}): Project {
  const p = newProject();
  return { ...p, tonic: 0, mode: 'major', sections: [{ ...p.sections[0], chords }], activeSection: 0, ...patch };
}
const names = (p: Project) => p.sections[0].chords.map((c) => chordSymbol(c));

describe('learning from a song', () => {
  it('counts the chords that are really there', () => {
    const s = summarise(song([chord(0), chord(7, '7'), chord(8), chord(0)]), false);
    expect(s.chords).toHaveLength(4);
    expect(s.unique.map(([n]) => n)).toEqual(['C', 'G7', 'G#']);
    expect(s.outside).toBe(1);
    expect(s.extended).toBe(1);
  });
  it('does not claim a key for a song without enough chords', () => {
    expect(summarise(song([]), false).detected).toBeNull();
    expect(summarise(song([chord(0), chord(0)]), false).detected).toBeNull();
    expect(summarise(song([chord(0), chord(5), chord(7), chord(0)]), false).detected).toMatchObject({ tonic: 0, mode: 'major' });
  });
  it('describes every kind of ending without a dash', () => {
    for (const [a, b] of [[7, 0], [5, 0], [0, 7], [7, 9], [10, 0], [8, 0], [2, 0], [0, 5]]) {
      const e = endingOf(song([chord(a), chord(b)]).sections[0], 0)!;
      expect(e.text).not.toMatch(/[—–]/);
      expect(e.text.length).toBeGreaterThan(20);
    }
    expect(endingOf(song([]).sections[0], 0)).toBeNull();
  });
  it('explains any chord in plain words', () => {
    for (let root = 0; root < 12; root++) for (const q of ['', 'm', '7', 'dim'] as Quality[]) expect(explain(chord(root, q), chord(0), song([]), false)).not.toMatch(/[—–]|undefined/);
  });
});

describe('changes offered by Learn', () => {
  it('adds the sevenths of the key and keeps the harmony', () => {
    expect(names(withSevenths(song([chord(0), chord(7), chord(9, 'm'), chord(5), chord(11, 'dim')]), 0))).toEqual(['Cmaj7', 'G7', 'Am7', 'Fmaj7', 'Bm7♭5']);
    expect(names(withSevenths(song([chord(9, 'm'), chord(7), chord(4)], { tonic: 9, mode: 'minor' }), 0))).toEqual(['Am7', 'G7', 'E7']);
  });
  it('leaves locked and richer chords alone', () => {
    expect(names(withSevenths(song([chord(0, '', { locked: true }), chord(2, 'sus4')]), 0))).toEqual(['C', 'Dsus4']);
  });
  it('swerves away from home at the end', () => {
    expect(names(withDeceptiveEnding(song([chord(7), chord(0)]), 0))).toEqual(['G', 'Am']);
    expect(names(withDeceptiveEnding(song([chord(4), chord(9, 'm')], { tonic: 9, mode: 'minor' }), 0))).toEqual(['E', 'F']);
  });
});
