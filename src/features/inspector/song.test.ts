import { describe, expect, it } from 'vitest';
import { newProject } from '../../state/project';
import { formatLength, formatPlace, nearestShift, parseLength, parsePitch, parsePlace, setGenre, setMode, transposeSection } from './song';

describe('typed values', () => {
  it('reads pitches', () => {
    expect(['C4', 'f#3', 'Bb-1', 'C♯5', '60', 'B#3'].map(parsePitch)).toEqual([60, 54, 10, 73, 60, 60]);
    expect(['H4', 'C', '128', 'C12', ''].map(parsePitch)).toEqual([null, null, null, null, null]);
  });
  it('places and lengths survive being shown and typed back', () => {
    for (const ts of [{ num: 4, den: 4 }, { num: 6, den: 8 }, { num: 7, den: 16 }] as const) for (const t of [0, 120, 470, 481, 1920, 3333]) expect(parsePlace(formatPlace(t, ts), ts)).toBe(t);
    for (const d of [30, 60, 80, 120, 180, 240, 320, 480, 720, 1200, 1920]) expect(parseLength(formatLength(d))).toBe(d);
    expect(parsePlace('2', { num: 3, den: 4 })).toBe(1440);
    expect(parsePlace('1.4', { num: 3, den: 4 })).toBeNull();
    expect([parseLength('1/8.'), parseLength('1.5'), parseLength('0'), parseLength('x'), parseLength('1/0')]).toEqual([360, 720, null, null, null]);
  });
});

describe('song settings', () => {
  it('changes key the short way round', () => expect([nearestShift(0, 7), nearestShift(0, 5), nearestShift(11, 0), nearestShift(2, 2)]).toEqual([-5, 5, 1, 0]));
  it('keeps a tempo that was set by hand when the genre changes', () => {
    const p = newProject();
    expect(setGenre({ ...p, bpm: 77 }, 'jazz').bpm).toBe(77);
    expect(setGenre(p, 'jazz').bpm).not.toBe(p.bpm);
  });
  it('keeps a band sound that was set by hand when the genre changes', () => {
    const p = newProject(), own = { ...p, playback: { ...p.playback, swing: 0.31 } };
    expect(setGenre(own, 'jazz').playback).toBe(own.playback);
  });
  it('changing the mode leaves the notes and chords alone', () => { const p = newProject(); expect(setMode(p, 'dorian').sections).toBe(p.sections); });
  it('transposes one section and keeps the key', () => {
    const p = newProject(), s = { ...p.sections[0], chords: [{ id: 'a', root: 0, quality: '' as const, beats: 4 }], notes: { x: [{ id: 'n', pitch: 60, start: 0, dur: 10, vel: 80 }] } };
    const q = transposeSection({ ...p, sections: [s] }, 0, -2);
    expect([q.sections[0].chords[0].root, q.sections[0].notes.x[0].pitch, q.tonic]).toEqual([10, 58, p.tonic]);
  });
});
