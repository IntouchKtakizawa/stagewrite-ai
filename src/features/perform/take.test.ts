import { describe, expect, it } from 'vitest';
import { layoutSong } from '../../audio/arrange';
import { emptyProject, emptySection, newTrack, type Project } from '../../state/project';
import { CONTROL } from '../../state/schema';
import { paint, placeMoves, placeNote, reach, setMoves, type PlayedMove, type Quantise, type Round } from './take';

const BAR = 1920;
function song(bars: number[], extra: Partial<Project> = {}): Project {
  return { ...emptyProject(), bpm: 120, tracks: [{ ...newTrack('piano'), id: 't' }], sections: bars.map((b, i) => emptySection(`S${i}`, b)), ...extra };
}
const place = (p: Project, tick: number, dur: number, round: Round = null, q: Quantise | null = null) => placeNote(p, layoutSong(p).segments, 't', { pitch: 60, vel: 90, tick, dur }, round, q);
const found = (p: Project) => p.sections.map((s) => (s.notes.t ?? []).map((n) => [n.start, n.dur]));
/** At 120 BPM one second is 960 ticks. */
const move = (control: number, tick: number, value: number, sec = tick / 960): PlayedMove => ({ control, tick, value, sec });
const moves = (p: Project, list: PlayedMove[], round: Round = null) => placeMoves(p, layoutSong(p).segments, 't', list, round);
const points = (p: Project) => p.sections.map((s) => (s.controls?.t ?? []).map((x) => [x.tick, x.value]));

describe('placeNote', () => {
  it('writes into whichever section was playing', () => {
    expect(found(place(place(song([1, 1]), 480, 240), BAR + 960, 240))).toEqual([[[480, 240]], [[960, 240]]]);
  });
  it('ends with its section, and just before the next one belongs to that', () => {
    expect(found(place(song([1, 1]), 1800, 600))).toEqual([[[1800, 120]], []]);
    expect(found(place(song([1, 1]), 1900, 260))).toEqual([[], [[0, 240]]]);
    expect(found(place(song([1]), 1900, 260))).toEqual([[[1900, 30]]]);
  });
  it('goes round a loop to where the loop begins', () => {
    expect(found(place(song([1, 1]), BAR * 2 - 20, 260, { start: BAR, end: BAR * 2 }))).toEqual([[], [[0, 240]]]);
    expect(found(place(song([2]), 1900, 260, { start: 960, end: BAR }))).toEqual([[[960, 240]]]);
  });
  it('writes every pass of a repeated section into that section', () => {
    const p = song([1]), twice = { ...p, sections: [{ ...p.sections[0], repeat: 2 }] };
    expect(found(place(twice, BAR + 480, 100))).toEqual([[[480, 100]]]);
  });
  it('quantises as it writes, and over a bar line into the next section', () => {
    const q = { grid: 480, strength: 1, swing: 0, ends: false };
    expect(found(place(song([1, 1]), 430, 200, null, q))).toEqual([[[480, 200]], []]);
    expect(found(place(song([1, 1]), 430, 200, null, { ...q, strength: 0.5 }))).toEqual([[[455, 200]], []]);
    expect(found(place(song([1, 1]), 1750, 100, null, q))).toEqual([[], [[0, 100]]]);
    expect(found(place(song([1]), 1750, 100, null, q))).toEqual([[[1750, 100]]]);
  });
  it('leaves a song alone where there is no section', () => { const p = song([1]); expect(place(p, 5000, 100)).toBe(p); });
});

describe('placeMoves', () => {
  it('holds a pedal through the sections in between', () => {
    const p = moves(song([1, 1, 1]), [move(CONTROL.sustain, 960, 1), move(CONTROL.sustain, BAR * 2 + 480, 0)]);
    expect(points(p)).toEqual([[[960, 1]], [[0, 1]], [[0, 1], [480, 0]]]);
  });
  it('holds it round a loop', () => {
    const p = moves(song([1, 1]), [move(CONTROL.sustain, 1440, 1, 0), move(CONTROL.sustain, 480, 0, 1)], { start: 0, end: BAR });
    expect(points(p)).toEqual([[[0, 1], [480, 0], [1440, 1]], []]);
  });
  it('does not write over what a jump passed by', () => {
    const p = moves(song([4, 4]), [move(CONTROL.sustain, 0, 1, 0), move(CONTROL.sustain, BAR * 6, 0, 0.5)]);
    expect(points(p)).toEqual([[[0, 1]], []]);
  });
  it('writes over the same control where it was moved, and leaves the rest', () => {
    const p = setMoves(song([1]), 0, 't', [{ tick: 100, control: CONTROL.modulation, value: 0.5 }, { tick: 500, control: CONTROL.modulation, value: 0.9 }, { tick: 900, control: CONTROL.modulation, value: 0.2 }, { tick: 500, control: CONTROL.sustain, value: 1 }]);
    const q = moves(p, [move(CONTROL.modulation, 300, 1), move(CONTROL.modulation, 700, 0)]);
    expect(q.sections[0].controls!.t.filter((x) => x.control === CONTROL.modulation).map((x) => [x.tick, x.value])).toEqual([[100, 0.5], [300, 1], [700, 0], [900, 0.2]]);
    expect(q.sections[0].controls!.t.filter((x) => x.control === CONTROL.sustain)).toHaveLength(1);
  });
  it('gives the same when it is written bit by bit as in one go', () => {
    const list = [move(CONTROL.bend, 100, 0.7), move(CONTROL.bend, 200, 0.9), move(CONTROL.bend, BAR + 50, 0.5)], p = song([1, 1]);
    expect(points(moves(moves(p, list.slice(0, 2)), list.slice(1)))).toEqual(points(moves(p, list)));
  });
  it('leaves nothing behind when the last point goes', () => {
    const p = song([1]), q = setMoves(p, 0, 't', [{ tick: 0, control: CONTROL.bend, value: 1 }]);
    const back = setMoves(q, 0, 't', []).sections[0];
    expect(back).toEqual(p.sections[0]);
    expect('controls' in back).toBe(false);
    expect(paint([{ tick: 5, control: CONTROL.bend, value: 1 }], [{ control: CONTROL.bend, from: 0, to: 10, value: 0.5 }])).toEqual([]);
  });
});

describe('reach', () => {
  it('makes the last section longer, or adds one when that repeats', () => {
    expect(reach(song([1, 2]), BAR * 4 + 1).sections.map((s) => s.bars)).toEqual([1, 4]);
    const p = song([1]), twice = reach({ ...p, sections: [{ ...p.sections[0], repeat: 2 }] }, BAR * 3);
    expect(twice.sections.map((s) => [s.bars, s.repeat])).toEqual([[1, 2], [1, 1]]);
    expect(reach(p, BAR)).toBe(p);
  });
});
