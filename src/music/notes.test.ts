import { describe, expect, it } from 'vitest';
import {
  duplicateNotes, duplicateOffset, humanizeTiming, legatoNotes, makeNote, moveInScale, moveNotes, placeNotes, quantizeNotes, rampVelocity,
  resizeNotesStart, sameNotes, snapDown, snapNear, snapNext, splitNotes, stepInScale,
} from './notes';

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
  it('starts the grid again at every bar in odd metres', () => {
    const bar = 1680; // 7/8
    expect(snapNear(1500, 480, bar)).toBe(1440);
    expect(snapNear(1600, 480, bar)).toBe(1680);
    expect(snapNear(2150, 480, bar)).toBe(2160);
    expect(snapDown(1670, 480, bar)).toBe(1440);
    expect(snapNext(1450, 480, bar)).toBe(1680);
    expect(snapNear(1000, 1920, 1440)).toBe(1440); // a 1/1 grid in 3/4 means bar lines
    const a = [n(2170)];
    expect(quantizeNotes(a, ids(a), { grid: 480, bar })[0].start).toBe(2160);
  });
  it('never quantises or humanises a note past the end of the section', () => {
    const a = [n(1900)];
    expect(quantizeNotes(a, ids(a), { grid: 480, bar: 1920, limit: 1920 })[0].start).toBe(1440);
    expect(humanizeTiming(a, ids(a), 100, 1920, () => 1)[0].start).toBe(1919);
  });
  it('resizes from the left with the end fixed', () => {
    const a = [n(240, 60, 240)];
    expect(resizeNotesStart(a, ids(a), 120)[0]).toMatchObject({ start: 360, dur: 120 });
    expect(resizeNotesStart(a, ids(a), 999)[0]).toMatchObject({ start: 450, dur: 30 });
    expect(resizeNotesStart(a, ids(a), -999)[0]).toMatchObject({ start: 0, dur: 480 });
  });
  it('moves a chord through the scale, or not at all', () => {
    const a = [n(0, 60), n(0, 64)];
    expect(moveInScale(a, ids(a), 1, 0, 'major').map((x) => x.pitch)).toEqual([62, 65]);
    const top = [n(0, 60), n(0, 127)];
    expect(moveInScale(top, ids(top), 1, 0, 'major')).toBe(top);
  });
  it('draws a velocity ramp in either direction', () => {
    const a = [n(0), n(480), n(960)];
    expect(rampVelocity(a, ids(a), { tick: 960, vel: 100 }, { tick: 0, vel: 20 }).map((x) => x.vel)).toEqual([20, 60, 100]);
  });
  it('replaces exact doubles and spots unchanged lists', () => {
    const a = [n(0), n(480)], b = n(480);
    expect(placeNotes(a, [b]).map((x) => x.id)).toEqual([a[0].id, b.id]);
    expect(sameNotes(a, a.map((x) => ({ ...x })))).toBe(true);
    expect(sameNotes(a, [a[0], b])).toBe(false);
  });
  it('repeats a phrase after a musical length', () => {
    expect(duplicateOffset({ start: 0, end: 100 }, 120, 480, 1920)).toBe(120);
    expect(duplicateOffset({ start: 0, end: 1300 }, 120, 480, 1920)).toBe(1440);
    expect(duplicateOffset({ start: 0, end: 3700 }, 120, 480, 1920)).toBe(3840);
  });
});
