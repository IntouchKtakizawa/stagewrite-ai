import { describe, expect, it } from 'vitest';
import { keyedSymbol, keyFifths } from './spelling';
import { chordSymbol, MODES, prefersFlats, type ModeId, type Quality } from './theory';

const name = (root: number, quality: Quality, tonic: number, mode: ModeId = 'major') => chordSymbol({ root, quality }, prefersFlats(tonic, mode), { tonic, mode });

describe('chord names', () => {
  it('follows the key, lowers borrowed roots and raises diminished ones', () => {
    expect(name(10, '', 0)).toBe('Bb');
    expect(name(11, '', 5)).toBe('B');
    expect(name(6, 'dim', 3)).toBe('F#dim');
    expect(name(11, '', 6)).toBe('Cb');
    expect(name(11, 'm', 9)).toBe('Bm');
    expect(name(11, '', 3, 'minor')).toBe('Cb');
  });
  it('is the same in the score as everywhere else, in every key', () => {
    const differ: string[] = [];
    for (const mode of (Object.keys(MODES) as ModeId[]).filter((m) => m !== 'harmonic')) for (let tonic = 0; tonic < 12; tonic++) {
      const fifths = keyFifths(tonic, mode, prefersFlats(tonic, mode));
      for (let root = 0; root < 12; root++) for (const q of ['', 'm', '7', 'dim', 'm7b5'] as Quality[]) {
        const app = name(root, q, tonic, mode), score = keyedSymbol({ root, quality: q }, fifths);
        if (app !== score) differ.push(`${tonic} ${mode}: ${app} / ${score}`);
      }
    }
    expect(differ).toEqual([]);
  });
});
