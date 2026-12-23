import { describe, expect, it } from 'vitest';
import { displayNotes } from '../../music/measures';
import type { NoteEvent } from '../../music/notes';
import { COMMON_TIME } from '../../music/timing';
import { enterNote, enterRest, entryTicks, nearestStep, pitchAtStep, setDuration, shiftNotes, tieNotes, toggleDot, valueOf } from './edits';

const n = (id: string, pitch: number, start: number, dur: number): NoteEvent => ({ id, pitch, start, dur, vel: 90 });
const w = (notes: NoteEvent[]) => displayNotes(notes, 3840, COMMON_TIME);
const shape = (notes: NoteEvent[]) => notes.map((x) => [x.pitch, x.start, x.dur]);
const line = [n('a', 60, 0, 480), n('b', 62, 480, 480), n('c', 64, 960, 960)];

describe('entering notes', () => {
  it('replaces what was there and keeps what sounds on', () => {
    const r = enterNote(line, w(line), { tick: 240, dur: 960, pitch: 70, vel: 90, chord: false });
    expect(shape(r.notes)).toEqual([[60, 0, 240], [70, 240, 960], [64, 1200, 720]]);
  });
  it('adds to a chord with the length the chord has', () => {
    const r = enterNote(line, w(line), { tick: 960, dur: 120, pitch: 67, vel: 90, chord: true });
    expect(shape(r.notes)).toContainEqual([67, 960, 960]);
    expect(r.notes).toHaveLength(4);
  });
  it('writes a new length for a note entered on itself', () => {
    const r = enterNote(line, w(line), { tick: 480, dur: 240, pitch: 62, vel: 90, chord: true });
    expect(r.id).toBe('b');
    expect(shape(r.notes)).toEqual([[60, 0, 480], [62, 480, 240], [64, 960, 960]]);
  });
  it('leaves the second voice alone', () => {
    const two = [n('m', 76, 0, 480), n('m2', 77, 480, 480), n('p', 48, 0, 1920)];
    const r = enterNote(two, w(two), { tick: 0, dur: 960, pitch: 79, vel: 90, chord: false });
    expect(shape(r.notes)).toEqual([[48, 0, 1920], [79, 0, 960]]);
  });
  it('writes rests', () => {
    expect(shape(enterRest(line, w(line), 480, 480))).toEqual([[60, 0, 480], [64, 960, 960]]);
  });
});

describe('durations', () => {
  it('writes over what follows, but not over other selected notes', () => {
    expect(shape(setDuration(line, w(line), new Set(['a']), 960))).toEqual([[60, 0, 960], [64, 960, 960]]);
    expect(shape(setDuration(line, w(line), new Set(['a', 'b']), 960))).toEqual([[60, 0, 480], [62, 480, 960], [64, 1440, 480]]);
  });
  it('ties to the same pitch, or holds for longer', () => {
    const same = [n('a', 60, 0, 480), n('b', 60, 480, 480), n('c', 64, 960, 480)];
    expect(shape(tieNotes(same, w(same), new Set(['a']), 240, 3840))).toEqual([[60, 0, 960], [64, 960, 480]]);
    expect(shape(tieNotes(same, w(same), new Set(['a', 'b']), 240, 3840))).toEqual([[60, 0, 1200], [64, 1200, 240]]);
    expect(shape(tieNotes(same, w(same), new Set(['c']), 960, 3840))).toEqual([[60, 0, 480], [60, 480, 480], [64, 960, 1440]]);
  });
  it('knows single values and toggles dots', () => {
    expect(valueOf(480)).toEqual({ base: 4, dot: false, triplet: false });
    expect(valueOf(160)).toEqual({ base: 8, dot: false, triplet: true });
    expect(valueOf(600)).toBeNull();
    expect([toggleDot(480), toggleDot(720), toggleDot(160)]).toEqual([720, 480, 160]);
    expect(entryTicks({ base: 4, dot: false, triplet: true })).toBe(320);
  });
});

describe('pitches', () => {
  it('follows the signature unless an accidental is chosen', () => {
    expect(pitchAtStep(28, 0, null)).toBe(60);
    expect(pitchAtStep(31, 1, null)).toBe(66);
    expect(pitchAtStep(31, 1, 0)).toBe(65);
    expect(pitchAtStep(34, 0, -1)).toBe(70);
  });
  it('types letters in the nearest octave', () => {
    expect(nearestStep('G', 28)).toBe(25);
    expect(nearestStep('C', 34)).toBe(35);
  });
  it('stops a whole selection at the edge of the range', () => {
    const high = [n('x', 126, 0, 480), n('y', 100, 0, 480)];
    expect(shiftNotes(high, new Set(['x', 'y']), 12)).toEqual(high);
  });
});
