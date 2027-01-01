import { describe, expect, it } from 'vitest';
import { makeNote, type NoteEvent } from '../../../music/notes';
import { PPQ } from '../../../music/timing';
import { chordsUnder, nameChord, stampPitches } from './chords';
import { applyGroove, parseGrooves, takeGroove } from './groove';
import { degreesTo, dragInScale, nearestInScale, toScale } from './scale';
import { arpeggio, chop, chordGroups, flam, loosen, strum } from './transform';

const BAR = 4 * PPQ, C = { tonic: 0, mode: 'major' } as const;
const note = (start: number, pitch: number, dur = 480, vel = 100): NoteEvent => makeNote({ start, pitch, dur, vel });
const all = (n: NoteEvent[]) => new Set(n.map((x) => x.id));
const chord = (at = 0) => [note(at, 60), note(at, 64), note(at, 67)];
const brief = (n: NoteEvent[]) => n.map((x) => [x.start, x.pitch, x.dur]);

describe('strum', () => {
  it('spreads a chord and keeps its end', () => {
    const c = chord(), up = strum(c, all(c), { gap: 20, way: 'up', tilt: -50 });
    expect(brief(up.notes)).toEqual([[0, 60, 480], [20, 64, 460], [40, 67, 440]]);
    expect(up.notes.map((n) => n.vel)).toEqual([100, 75, 50]);
    expect(strum(c, all(c), { gap: 20, way: 'down', tilt: 0 }).notes.map((n) => n.pitch)).toEqual([67, 64, 60]);
  });
  it('goes up and down in turn, and leaves single notes alone', () => {
    const c = [...chord(), note(480, 72), ...chord(960)], out = strum(c, all(c), { gap: 10, way: 'both', tilt: 0 }).notes;
    expect(out.filter((n) => n.start >= 960).map((n) => n.pitch)).toEqual([67, 64, 60]);
    expect(out.find((n) => n.pitch === 72)).toEqual(c[3]);
  });
  it('never spreads past the end of the shortest note', () => {
    const c = [note(0, 60, 60), note(0, 64), note(0, 67)], out = strum(c, all(c), { gap: 400, way: 'down', tilt: 0 }).notes;
    expect(out.every((n) => n.start + n.dur <= 480 && n.dur >= 30)).toBe(true);
    expect(out.find((n) => n.pitch === 60)).toMatchObject({ start: 30, dur: 30 });
  });
  it('touches only what is chosen', () => {
    const c = [...chord(), ...chord(960)], out = strum(c, all(c.slice(0, 3)), { gap: 20, way: 'up', tilt: 0 });
    expect(out.notes.slice(3)).toEqual(c.slice(3));
    expect(out.ids.size).toBe(3);
  });
  it('gathers a chord that was played by hand', () => expect(chordGroups([note(12, 64), note(0, 60), note(300, 67)]).map((g) => g.length)).toEqual([2, 1]));
});

describe('chop', () => {
  const opts = { step: 120, bar: BAR, gate: 100, tilt: 0 };
  it('cuts at the lines of the grid, counted from the bar', () => {
    const n = [note(60, 60, 300)];
    expect(brief(chop(n, all(n), opts).notes)).toEqual([[60, 60, 60], [120, 60, 120], [240, 60, 120]]);
    const odd = [note(1440, 60, 480)];
    // A bar of 7/8 ends after 1680, in the middle of a quarter.
    expect(brief(chop(odd, all(odd), { ...opts, step: 480, bar: 1680 }).notes)).toEqual([[1440, 60, 240], [1680, 60, 240]]);
  });
  it('shortens and shapes the pieces, and keeps one id', () => {
    const n = [note(0, 60, 480)], out = chop(n, all(n), { ...opts, gate: 50, tilt: -60 }).notes;
    expect(brief(out)).toEqual([[0, 60, 60], [120, 60, 60], [240, 60, 60], [360, 60, 60]]);
    expect(out.map((x) => x.vel)).toEqual([100, 80, 60, 40]);
    expect(out[0].id).toBe(n[0].id);
    expect(new Set(out.map((x) => x.id)).size).toBe(4);
  });
  it('leaves no sliver', () => { const n = [note(100, 60, 40)]; expect(brief(chop(n, all(n), opts).notes)).toEqual([[100, 60, 40]]); });
});

it('writes out an arpeggio in lengths that can be saved', () => {
  const c = chord(), out = arpeggio(c, all(c), { order: 'up', rate: 120, octaves: 1, gate: 0.1 }, BAR);
  expect(brief(out.notes)).toEqual([[0, 60, 30], [120, 64, 30], [240, 67, 30], [360, 60, 30]]);
  expect(out.ids).toEqual(all(out.notes));
});

describe('flam', () => {
  it('puts soft strokes before a note', () => {
    const n = [note(480, 38, 240)], out = flam(n, all(n), { gap: 40, strokes: 2, soft: 50 }).notes;
    expect(brief(out)).toEqual([[400, 38, 40], [440, 38, 40], [480, 38, 240]]);
    expect(out.map((x) => x.vel)).toEqual([50, 50, 100]);
  });
  it('leaves a note on the first beat as it is', () => { const n = [note(0, 38)]; expect(flam(n, all(n), { gap: 40, strokes: 1, soft: 50 }).notes).toEqual(n); });
});

it('loosens the same way for the same seed, within its limits', () => {
  const n = Array.from({ length: 40 }, (_, i) => note(i * 48, 60 + (i % 5))), opts = { time: 12, velocity: 10, seed: 7, length: BAR };
  const a = loosen(n, all(n), opts).notes, by = new Map(n.map((x) => [x.id, x]));
  expect(a).toEqual(loosen(n, all(n), opts).notes);
  expect(a).not.toEqual(loosen(n, all(n), { ...opts, seed: 8 }).notes);
  expect(a.every((x) => Math.abs(x.start - by.get(x.id)!.start) <= 12 && Math.abs(x.vel - 100) <= 10 && x.start >= 0 && x.start < BAR)).toBe(true);
  expect(a.some((x) => x.start !== by.get(x.id)!.start)).toBe(true);
});

describe('the scale', () => {
  it('finds the nearest note', () => { expect([61, 60, 66, 70].map((p) => nearestInScale(p, C))).toEqual([60, 60, 65, 69]); expect(degreesTo(60, 67, C)).toBe(4); expect(degreesTo(61, 60, C)).toBe(-1); });
  it('drags a chord by steps, so C major becomes D minor', () => {
    const c = chord();
    expect(dragInScale(c, all(c), 60, 2, C).map((n) => n.pitch)).toEqual([62, 65, 69]);
    expect(dragInScale(c, all(c), 60, 1, C)).toBe(c);
    expect(dragInScale(c, all(c), 60, -1, C).map((n) => n.pitch)).toEqual([59, 62, 65]);
  });
  it('leaves a note from outside alone until it is moved up or down', () => {
    const n = [note(0, 61)];
    expect(dragInScale(n, all(n), 61, 0, C)).toBe(n);
    expect(dragInScale(n, all(n), 61, 1, C)[0].pitch).toBe(62);
    expect(dragInScale(n, all(n), 61, -1, C)[0].pitch).toBe(60);
  });
  it('stops as a whole at the end of the keyboard', () => {
    const n = [note(0, 60), note(0, 124)];
// From E at the top only F, G are left.
    expect(dragInScale(n, all(n), 60, 12, C).map((x) => x.pitch)).toEqual([64, 127]);
  });
  it('moves wrong notes in', () => { const n = [note(0, 61), note(0, 64)]; expect(toScale(n, all(n), C).map((x) => x.pitch)).toEqual([60, 64]); });
});

describe('chords', () => {
  it('stamps chords of the key', () => {
    expect(stampPitches('key3', 62, C, 0, undefined)).toEqual([62, 65, 69]);
    expect(stampPitches('key4', 67, C, 0, undefined)).toEqual([67, 71, 74, 77]);
    expect(stampPitches('key3', 60, C, 1, undefined)).toEqual([64, 67, 72]);
    expect(stampPitches('q:m7', 57, C, 0, undefined)).toEqual([57, 60, 64, 67]);
    expect(stampPitches('note', 61, C, 2, undefined)).toEqual([61]);
  });
  it('stamps the chord of the song near the pointer, and one of the key where there is none', () => {
    expect(stampPitches('song', 60, C, 0, { root: 7, quality: '7' })).toEqual([55, 59, 62, 65]);
    expect(stampPitches('song', 60, C, 0, undefined)).toEqual([60, 64, 67]);
  });
  it('leaves out what is above the highest note', () => expect(stampPitches('q:', 124, C, 0, undefined)).toEqual([124]));
  it('names chords by their lowest note first', () => {
    expect(nameChord([60, 64, 67])).toEqual({ root: 0, quality: '' });
    expect(nameChord([57, 60, 64, 67])).toEqual({ root: 9, quality: 'm7' });
    expect(nameChord([60, 64, 67, 69])).toEqual({ root: 0, quality: '6' });
    expect(nameChord([64, 67, 72])).toEqual({ root: 0, quality: '', bass: 4 });
    expect(nameChord([60, 64, 70])).toEqual({ root: 0, quality: '7' });
    expect(nameChord([60, 67, 72])).toEqual({ root: 0, quality: '5' });
    expect(nameChord([60, 72])).toBeNull();
    expect(nameChord([60, 61, 62, 63])).toBeNull();
  });
  it('hears the harmony of a part', () => {
    const triad = (at: number, root: number, third: number) => [note(at, root, BAR), note(at, root + third, BAR), note(at, root + 7, BAR)];
    const n = [...triad(0, 60, 4), ...triad(BAR, 57, 3), ...triad(2 * BAR, 53, 4)];
    const got = chordsUnder(n, { length: 4 * BAR, step: BAR, key: C });
    expect(got.map((c) => [c.root, c.quality, c.beats])).toEqual([[0, '', 4], [9, 'm', 4], [5, '', 8]]);
    // A broken chord with a passing note.
    const line = [note(0, 48, 480), note(480, 52, 480), note(960, 55, 480), note(1440, 53, 240), note(1680, 52, 240)];
    expect(chordsUnder(line, { length: BAR, step: BAR, key: C })).toMatchObject([{ root: 0, quality: '', beats: 4 }]);
    expect(chordsUnder([], { length: BAR, step: BAR, key: C })).toEqual([]);
    const late = chordsUnder(triad(10 * BAR, 60, 4), { length: 11 * BAR, step: BAR, key: C });
    expect(late.reduce((s, c) => s + c.beats, 0)).toBe(44);
    expect(late.every((c) => c.beats <= 32)).toBe(true);
  });
});

describe('groove', () => {
  // Every second eighth is 20 late and soft, and the first beat of the second bar comes early.
  const hits = [0, 1].flatMap((b) => Array.from({ length: 8 }, (_, i) => ({ tick: b * BAR + i * 240 + (i % 2 ? 20 : 0) - (b && !i ? 10 : 0), vel: i % 2 ? 60 : 110 })));
  const steps = takeGroove(hits, 240, BAR);
  it('reads the feel of a part', () => {
    expect(steps[1]).toEqual({ shift: 20, vel: 60 });
    expect(steps[0]).toEqual({ shift: -5, vel: 110 });
    expect(takeGroove([{ tick: 0, vel: 90 }], 240, BAR)[3]).toBeNull();
  });
  it('gives it to another', () => {
    const n = [note(230, 60, 100, 100), note(BAR - 4, 62, 100, 100), note(BAR + 480, 64, 100, 100)], opts = { bar: BAR, strength: 1, velocity: 1, limit: 2 * BAR };
    expect(applyGroove(n, all(n), { step: 240, steps }, opts).map((x) => [x.start, x.vel])).toEqual([[260, 60], [BAR - 5, 110], [BAR + 480, 110]]);
    expect(applyGroove(n, all(n), { step: 240, steps }, { ...opts, strength: 0.5, velocity: 0 }).map((x) => [x.start, x.vel])[0]).toEqual([245, 100]);
    expect(applyGroove([n[0]], new Set(), { step: 240, steps }, opts)).toEqual([n[0]]);
  });
  it('never moves a note past the end or before the start', () => {
    const n = [note(2, 60), note(2 * BAR - 3, 60)];
    const out = applyGroove(n, all(n), { step: 240, steps: [{ shift: -40, vel: 100 }] }, { bar: BAR, strength: 1, velocity: 0, limit: 2 * BAR });
    expect(out.every((x) => x.start >= 0 && x.start < 2 * BAR)).toBe(true);
  });
  it('drops what it cannot read', () => {
    expect(parseGrooves([{ id: 'a', name: 'Kit', step: 240, steps }, { id: 'b', step: 1 }, null, 'x'])).toEqual([{ id: 'a', name: 'Kit', step: 240, steps }]);
    expect(parseGrooves('no')).toEqual([]);
  });
});
