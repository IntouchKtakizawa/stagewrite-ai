import { describe, expect, it } from 'vitest';
import { duplicateNotes, legatoNotes, makeNote, moveNotes, quantizeNotes, splitNotes, stepInScale } from './notes';

const n = (start: number, pitch = 60, dur = 240) => makeNote({ start, pitch, dur, vel: 90 });
const ids = (xs: { id: string }[]) => new Set(xs.map((x) => x.id));

describe('note edits', () => {
  it('stops a group at the edge without squashing it', () => {
    const a = [n(100, 2), n(400, 10)];
    expect(moveNotes(a, ids(a), -300, -5).map((x) => [x.start, x.pitch])).toEqual([[0, 0], [300, 8]]);
  });
  it('quantises fully, partly and with swing', () => {
    const a = [n(130), n(350)];
    expect(quantizeNotes(a, ids(a), { grid: 120 }).map((x) => x.start)).toEqual([120, 360]);
    expect(quantizeNotes(a, ids(a), { grid: 120, strength: 0.5 }).map((x) => x.start)).toEqual([125, 355]);
    expect(quantizeNotes([a[0]], ids(a), { grid: 120, swing: 1 })[0].start).toBe(160);
  });
  it('leaves unselected notes alone', () => {
    const a = [n(130), n(350)];
    expect(quantizeNotes(a, new Set([a[0].id]), { grid: 120 })[1]).toBe(a[1]);
  });
  it('fills gaps for legato but keeps chords together', () => {
    const a = [n(0, 60, 100), n(0, 64, 50), n(480, 67, 100)];
    expect(legatoNotes(a, ids(a)).map((x) => x.dur)).toEqual([480, 480, 100]);
  });
  it('splits and duplicates with fresh ids', () => {
    const a = [n(0, 60, 480)];
    const s = splitNotes(a, ids(a), 200);
    expect(s.map((x) => [x.start, x.dur])).toEqual([[0, 200], [200, 280]]);
    const d = duplicateNotes(s, ids(s), 480);
    expect(new Set(d.notes.map((x) => x.id)).size).toBe(4);
  });
  it('walks the scale', () => {
    expect(stepInScale(60, 1, 0, 'major')).toBe(62);
    expect(stepInScale(64, 1, 0, 'major')).toBe(65);
    expect(stepInScale(61, -1, 0, 'major')).toBe(60);
  });
});
