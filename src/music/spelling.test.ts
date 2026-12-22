import { describe, expect, it } from 'vitest';
import { MODES, prefersFlats, QUALITIES, scalePitchClasses, type ModeId, type Quality } from './theory';
import { keyAccidental, keyedSymbol, keyFifths, LETTERS, pitchOf, spellPitch, spellRoot, staffStep, stepName, tonicOf } from './spelling';

const modes = Object.keys(MODES) as ModeId[];
const name = (pitch: number, fifths: number, ctx = {}) => { const s = spellPitch(pitch, fifths, ctx); return s.letter + (s.acc < 0 ? 'b'.repeat(-s.acc) : '#'.repeat(s.acc)); };

describe('key signatures', () => {
  it('knows the common keys', () => {
    expect(keyFifths(0, 'major', false)).toBe(0);
    expect(keyFifths(7, 'major', false)).toBe(1);
    expect(keyFifths(5, 'major', true)).toBe(-1);
    expect(keyFifths(9, 'minor', false)).toBe(0);
    expect(keyFifths(2, 'dorian', false)).toBe(0);
    expect(keyFifths(5, 'lydian', false)).toBe(0);
    expect(keyFifths(7, 'mixolydian', false)).toBe(0);
    expect(keyFifths(4, 'phrygian', false)).toBe(0);
    expect(keyFifths(0, 'harmonic', true)).toBe(-3);
  });

  it('lets the spelling preference choose only between equal names', () => {
    expect([keyFifths(6, 'major', true), keyFifths(6, 'major', false)]).toEqual([-6, 6]);
    expect([keyFifths(1, 'major', true), keyFifths(1, 'major', false)]).toEqual([-5, 7]);
    expect([keyFifths(11, 'major', true), keyFifths(11, 'major', false)]).toEqual([-7, 5]);
    expect([keyFifths(3, 'major', true), keyFifths(3, 'major', false)]).toEqual([-3, -3]);
  });

  it('never needs more than seven accidentals, and gives back its tonic', () => {
    for (const mode of modes) for (let t = 0; t < 12; t++) for (const flats of [true, false]) {
      const f = keyFifths(t, mode, flats);
      expect(Math.abs(f)).toBeLessThanOrEqual(7);
      expect(tonicOf(f, mode)).toBe(t);
    }
  });

  it('adds sharps and flats in the usual order', () => {
    const at = (f: number) => LETTERS.filter((l) => keyAccidental(l, f) !== 0).join('');
    expect(at(2)).toBe('CF');
    expect(at(-3)).toBe('EAB');
    expect(at(7)).toBe('CDEFGAB');
    expect(keyAccidental('F', 1)).toBe(1);
    expect(keyAccidental('B', -1)).toBe(-1);
  });
});

describe('spelling pitches', () => {
  it('writes every scale with seven different letters and no accidentals beyond the signature', () => {
    for (const mode of modes) for (let t = 0; t < 12; t++) {
      const f = keyFifths(t, mode, prefersFlats(t, mode));
      const names = scalePitchClasses(t, mode).map((pc) => spellPitch(60 + pc, f, { mode }));
      expect(new Set(names.map((n) => n.letter)).size, `${t} ${mode}`).toBe(7);
      if (mode !== 'harmonic') for (const n of names) expect(n.acc).toBe(keyAccidental(n.letter, f));
    }
  });

  it('always names the pitch it was given', () => {
    const wrong: unknown[] = [];
    for (let f = -7; f <= 7; f++) for (let p = 0; p <= 127; p++) for (const q of ['', 'dim7', '7b9', '7#9', 'aug'] as Quality[]) {
      if (pitchOf(spellPitch(p, f)) !== p || pitchOf(spellPitch(p, f, { chord: { root: (p * 5) % 12, quality: q }, next: p + 1, mode: 'minor' })) !== p) wrong.push([p, f, q]);
    }
    expect(wrong).toEqual([]);
  });

  it('puts B sharp and C flat in the right octave', () => {
    expect(spellPitch(60, 7)).toEqual({ letter: 'B', acc: 1, octave: 3 });
    expect(spellPitch(59, -7)).toEqual({ letter: 'C', acc: -1, octave: 4 });
  });

  it('sharpens the leading note of a minor key', () => {
    expect(name(68, 0, { mode: 'minor' })).toBe('G#');
    expect(name(67, 5, { mode: 'minor' })).toBe('F##');
    expect(name(71, -3, { mode: 'harmonic' })).toBe('B');
  });

  it('follows the chord for notes outside the key', () => {
    expect(name(68, 0, { chord: { root: 5, quality: 'm' } })).toBe('Ab');
    expect(name(68, 0, { chord: { root: 4, quality: '7' } })).toBe('G#');
    expect(name(63, 0, { chord: { root: 8, quality: '' } })).toBe('Eb');
    expect(name(61, 0, { chord: { root: 9, quality: '7' } })).toBe('C#');
  });

  it('otherwise follows the direction of the line', () => {
    expect(name(61, 0, { next: 62 })).toBe('C#');
    expect(name(61, 0, { next: 60 })).toBe('Db');
    expect(name(66, 0)).toBe('F#');
    expect(name(70, 0)).toBe('Bb');
    expect(name(63, 0)).toBe('Eb');
  });

  it('avoids double accidentals outside minor leading notes', () => {
    let worst = 0;
    for (let f = -7; f <= 7; f++) for (let p = 60; p < 72; p++) for (const q of Object.keys(QUALITIES) as Quality[]) {
      for (let root = 0; root < 12; root++) worst = Math.max(worst, Math.abs(spellPitch(p, f, { chord: { root, quality: q } }).acc));
    }
    expect(worst).toBeLessThanOrEqual(1);
  });

  it('turns staff steps back into names', () => {
    for (let p = 0; p < 128; p++) { const s = spellPitch(p, 0); expect(stepName(staffStep(s))).toEqual({ letter: s.letter, octave: s.octave }); }
    expect(staffStep({ letter: 'C', octave: 4 })).toBe(28);
  });
});

describe('chord symbols', () => {
  it('names roots as the key does', () => {
    expect(keyedSymbol({ root: 8, quality: 'maj7' }, 0)).toBe('Abmaj7');
    expect(keyedSymbol({ root: 11, quality: '' }, -6)).toBe('Cb');
    expect(keyedSymbol({ root: 6, quality: 'dim7' }, 0)).toBe('F#dim7');
    expect(keyedSymbol({ root: 10, quality: '' }, 1)).toBe('Bb');
    expect(keyedSymbol({ root: 9, quality: '', bass: 1 }, 0)).toBe('A/C#');
    expect(keyedSymbol({ root: 0, quality: 'm', bass: 3 }, 0)).toBe('Cm/Eb');
    expect(keyedSymbol({ root: 2, quality: '7', bass: 6 }, 0)).toBe('D7/F#');
  });
  it('never needs double accidentals', () => {
    for (let f = -7; f <= 7; f++) for (let root = 0; root < 12; root++) for (const quality of ['', 'dim'] as Quality[]) expect(Math.abs(spellRoot({ root, quality }, f).acc)).toBeLessThanOrEqual(1);
  });
});
