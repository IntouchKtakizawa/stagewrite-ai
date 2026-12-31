import { describe, expect, it } from 'vitest';
import {
  chordFunction, chordSymbol, detectCadence, detectKey, generateProgression, parseChordList, parseChordSymbol, parseRoman,
  chordNumeral, chordRole, romanNumeral, secondaryTarget, suggestReplacements, transposeChord, type Chord, type Quality,
} from './theory';
import { findShapes, pianoVoicing, shapeNotes } from './voicings';

const ch = (root: number, quality: Quality = '', extra: Partial<Chord> = {}): Chord => ({ id: `${root}${quality}`, root, quality, beats: 4, ...extra });

describe('parseChordSymbol', () => {
  it.each([
    ['C', 0, ''], ['Am', 9, 'm'], ['F#m7b5', 6, 'm7b5'], ['Bbmaj7', 10, 'maj7'], ['Ebm7', 3, 'm7'],
    ['Cm11', 0, 'm11'], ['C7#9', 0, '7#9'], ['G7#11', 7, '7#11'], ['C6/9', 0, '69'], ['Csus', 0, 'sus4'],
    ['Dadd11', 2, 'add11'], ['C-7', 0, 'm7'], ['CΔ7', 0, 'maj7'], ['Cø7', 0, 'm7b5'], ['C°7', 0, 'dim7'],
    ['am', 9, 'm'], ['Cmin7', 0, 'm7'], ['C+', 0, 'aug'], ['E7sus', 4, '7sus4'], ['A♭m', 8, 'm'],
  ])('reads %s', (input, root, quality) => {
    expect(parseChordSymbol(input)).toMatchObject({ root, quality });
  });

  it('reads slash chords, including flats on both sides', () => {
    expect(parseChordSymbol('G/B')).toEqual({ root: 7, quality: '', bass: 11 });
    expect(parseChordSymbol('B♭/A♭')).toEqual({ root: 10, quality: '', bass: 8 });
    expect(parseChordSymbol('Bb/Ab')).toEqual({ root: 10, quality: '', bass: 8 });
  });

  it('keeps 6/9 as a quality, not a slash bass', () => {
    expect(parseChordSymbol('C6/9')?.bass).toBeUndefined();
  });

  it('rejects nonsense', () => {
    expect(parseChordSymbol('H7')).toBeNull();
    expect(parseChordSymbol('Cxyz')).toBeNull();
    expect(parseChordSymbol('')).toBeNull();
  });

  it('parses several chords at once and reports the bad ones', () => {
    const r = parseChordList('Am F, C | G zz');
    expect(r.chords.map((c) => c.root)).toEqual([9, 5, 0, 7]);
    expect(r.bad).toEqual(['zz']);
  });

  it('round-trips every symbol it prints', () => {
    for (const q of ['', 'm', '7', 'maj7', 'm7b5', 'm11', '7#9', '7#11', '69', 'add11', 'mMaj7', '7b9'] as Quality[]) {
      const sym = chordSymbol(ch(2, q));
      expect(parseChordSymbol(sym), sym).toMatchObject({ root: 2, quality: q });
    }
  });
});

describe('what a chord does in the key', () => {
  it('names a temporary dominant by the chord it points to', () => {
    expect(['Dm7', 'G7', 'Cmaj7', 'E7', 'Am', 'D7', 'A7', 'C7'].map((n) => chordNumeral({ ...ch(0), ...parseChordSymbol(n)! }, 0, 'major'))).toEqual(['ii7', 'V7', 'Imaj7', 'V7/vi', 'vi', 'V7/V', 'V7/ii', 'V7/IV']);
    expect(secondaryTarget(ch(4, '7'), 0, 'major')).toMatchObject({ root: 9, quality: 'm' });
    expect(secondaryTarget(ch(7, '7'), 0, 'major')).toBeNull();
  });
  it('calls only the first chord of the key home', () => {
    expect([ch(0), ch(9, 'm'), ch(4, 'm')].map((c) => chordRole(c, 0, 'major').label)).toEqual(['Home', 'Near home', 'Near home']);
  });
});

describe('roman numerals', () => {
  it('names diatonic and borrowed chords in C major', () => {
    expect(romanNumeral(ch(7, '7'), 0, 'major')).toBe('V7');
    expect(romanNumeral(ch(9, 'm'), 0, 'major')).toBe('vi');
    expect(romanNumeral(ch(8), 0, 'major')).toBe('♭VI');
    expect(romanNumeral(ch(11, 'm7b5'), 0, 'major')).toBe('viiø7');
  });
  it('parses secondary dominants', () => {
    expect(parseRoman('V7/vi', 0)).toMatchObject({ root: 4, quality: '7' });
  });
});

describe('harmony analysis', () => {
  it('classifies functions', () => {
    expect(chordFunction(ch(0), 0, 'major')).toBe('tonic');
    expect(chordFunction(ch(5), 0, 'major')).toBe('subdominant');
    expect(chordFunction(ch(7, '7'), 0, 'major')).toBe('dominant');
    expect(chordFunction(ch(2, '7'), 0, 'major')).toBe('secondary');
    expect(chordFunction(ch(8), 0, 'major')).toBe('borrowed');
  });
  it('detects cadences, including the minor deceptive cadence', () => {
    expect(detectCadence([ch(7), ch(0)], 0)?.name).toBe('Authentic cadence');
    expect(detectCadence([ch(5), ch(0)], 0)?.name).toBe('Plagal cadence');
    expect(detectCadence([ch(7), ch(9, 'm')], 0)?.name).toBe('Deceptive cadence');
    expect(detectCadence([ch(7), ch(8)], 0)?.name).toBe('Deceptive cadence');
  });
  it('detects the key of a plain pop progression', () => {
    expect(detectKey([ch(7), ch(2), ch(4, 'm'), ch(0)])).toMatchObject({ tonic: 7, mode: 'major' });
  });
  it('transposes roots and slash basses', () => {
    expect(transposeChord(ch(0, '', { bass: 4 }), -2)).toMatchObject({ root: 10, bass: 2 });
  });
});

describe('generateProgression', () => {
  it('keeps locked chords in place', () => {
    const existing = [ch(3, 'm7', { locked: true, id: 'keep' }), ch(0), ch(5), ch(7)];
    for (let i = 0; i < 30; i++) {
      const out = generateProgression({ tonic: 0, mode: 'major', genre: 'pop', complexity: 'standard', length: 4, existing });
      expect(out[0]).toEqual(existing[0]);
      expect(out).toHaveLength(4);
    }
  });
  it('ends 8-chord phrases on a cadence', () => {
    for (let i = 0; i < 40; i++) {
      const out = generateProgression({ tonic: 0, mode: 'major', genre: 'rock', complexity: 'simple', length: 8 });
      expect(out).toHaveLength(8);
      const last = out[7].root;
      const prev = out[6].root;
      const ok = last === 0 || (prev === 2 && last === 7);
      expect(ok, out.map((c) => chordSymbol(c)).join(' ')).toBe(true);
    }
  });
});

describe('suggestions', () => {
  it('never suggests the current chord and returns at most 12', () => {
    const prog = [ch(0), ch(7), ch(9, 'm'), ch(5)];
    const s = suggestReplacements(prog, 1, 0, 'major');
    expect(s.length).toBeLessThanOrEqual(12);
    expect(s.some((x) => x.chord.root === 7 && x.chord.quality === '')).toBe(false);
  });
});

describe('voicings', () => {
  it('finds the open C shape on guitar first', () => {
    expect(findShapes(ch(0), 'guitar')[0].frets).toEqual([-1, 3, 2, 0, 1, 0]);
  });
  it('finds playable shapes for the new qualities', () => {
    for (const q of ['m11', '7#9', '7#11', '69', 'add11'] as Quality[]) {
      expect(findShapes(ch(9, q), 'guitar').length, q).toBeGreaterThan(0);
      expect(findShapes(ch(9, q), 'ukulele').length, q).toBeGreaterThan(0);
    }
  });
  it('plays shape notes low to high within the guitar range', () => {
    const notes = shapeNotes(findShapes(ch(7), 'guitar')[0], 'guitar');
    expect(Math.min(...notes)).toBeGreaterThanOrEqual(40);
  });
  it('keeps piano voicings in the middle register', () => {
    const v = pianoVoicing(ch(5, 'maj7'));
    expect(Math.min(...v)).toBeGreaterThanOrEqual(50);
    expect(Math.max(...v)).toBeLessThanOrEqual(79);
  });
});
