import { describe, expect, it } from 'vitest';
import { layoutSong } from '../../audio/arrange';
import { barBeat, barTicks, COMMON_TIME, PPQ, type TimeSignature } from '../../music/timing';
import { emptySection, newProject, type Project } from '../../state/project';
import {
  fitChordName, beatMarks, clampLoop, dragRegion, dropEdge, dropIndex, fitZoom, rulerMarks, sectionBlocks, segmentsOf, snapTick, snapUnit, visible, zoomScroll,
} from './layout';

const BAR = barTicks(COMMON_TIME);
const song = (parts: [number, number][], ts: TimeSignature = COMMON_TIME): Project => ({
  ...newProject(), timeSig: ts, sections: parts.map(([bars, repeat], i) => ({ ...emptySection(`S${i}`, bars), repeat })),
});

describe('zoom', () => {
  it('fits the whole song in the view', () => {
    const z = fitZoom(100 * BAR, COMMON_TIME, 1048);
    expect(z).toBe(10);
  });
  it('keeps the tick under the pointer still', () => {
    const scroll = zoomScroll(300, 200, 50, 100);
    expect((scroll + 200) / 100).toBe((300 + 200) / 50);
    expect(zoomScroll(0, 200, 100, 50)).toBe(0);
  });
});

describe('blocks', () => {
  it('joins the repeats of a section but not two sections', () => {
    const { segments } = layoutSong(song([[4, 3], [2, 1], [2, 2]]));
    const b = sectionBlocks(segments);
    expect(b.map((x) => [x.start / BAR, x.end / BAR, x.repeat])).toEqual([[0, 12, 3], [12, 14, 1], [14, 18, 2]]);
    expect(segmentsOf({ segments }, 0)).toEqual({ start: 0, end: 12 * BAR });
  });
  it('finds only what is in view, including blocks that start before it', () => {
    const { segments } = layoutSong(song(Array.from({ length: 64 }, () => [4, 1])));
    const seen = visible(segments, { start: 5 * BAR, end: 12 * BAR }, (s) => s.start + s.length);
    expect(seen.map((s) => s.sectionIndex)).toEqual([1, 2]);
  });
  it('works out where a dragged block lands', () => {
    const b = [{ start: 0, end: 10 }, { start: 10, end: 20 }, { start: 20, end: 40 }];
    expect(dropIndex(b, 0, 12)).toBe(0);
    expect(dropIndex(b, 0, 16)).toBe(1);
    expect(dropIndex(b, 0, 99)).toBe(2);
    expect(dropIndex(b, 2, 3)).toBe(0);
    expect(dropEdge(b, 0, 2)).toBe(40);
    expect(dropEdge(b, 2, 0)).toBe(0);
  });
});

describe('ruler', () => {
  it('counts bars in the song metre and thins out labels', () => {
    const seven: TimeSignature = { num: 7, den: 8 };
    const marks = rulerMarks({ start: 0, end: 3 * barTicks(seven) }, seven, 100);
    expect(marks.map((m) => m.tick)).toEqual([0, 1680, 3360, 5040]);
    expect(rulerMarks({ start: 0, end: 16 * BAR }, COMMON_TIME, 10).filter((m) => m.label).map((m) => m.bar)).toEqual([1, 5, 9, 13, 17]);
  });
  it('agrees with the position display after a section that ends inside a bar', () => {
    const p = song([[1, 1], [1, 1]]);
    p.sections[0].chords = [{ id: 'c', root: 0, quality: '', beats: 6 }];
    const { segments, total } = layoutSong(p);
    expect(segments[1].start).toBe(6 * PPQ);
    for (const m of rulerMarks({ start: 0, end: total }, COMMON_TIME, 100)) expect(barBeat(m.tick, COMMON_TIME)).toMatchObject({ bar: m.bar, beat: 1 });
  });
  it('shows beats only when they have room', () => {
    expect(beatMarks({ start: 0, end: BAR }, COMMON_TIME, 100)).toEqual([480, 960, 1440]);
    expect(beatMarks({ start: 0, end: BAR }, COMMON_TIME, 20)).toEqual([]);
    expect(beatMarks({ start: 0, end: 1440 }, { num: 6, den: 8 }, 40)).toEqual([720]);
  });
});

describe('chord names', () => {
  it('drops the extension, never half a letter, when a block is narrow', () => {
    expect(fitChordName('Fmaj7', 80)).toEqual({ text: 'Fmaj7', small: false });
    expect(fitChordName('Am', 28)).toEqual({ text: 'Am', small: true });
    expect(fitChordName('Fmaj7', 24)).toEqual({ text: 'F', small: false });
    expect(fitChordName('C#m7/G#', 34)?.text).toBe('C#m');
    expect(fitChordName('F', 80, true)).toEqual({ text: 'F', small: true });
    expect(fitChordName('Am', 9)).toBeNull();
  });
});

describe('loop', () => {
  it('snaps to bars, or to a closer section edge', () => {
    expect(snapUnit(COMMON_TIME, 30)).toBe(BAR);
    expect(snapTick(BAR * 1.4, BAR, [], 9 * BAR)).toBe(BAR);
    expect(snapTick(6.1 * PPQ, BAR, [6 * PPQ], 9 * BAR)).toBe(6 * PPQ);
    expect(snapTick(99 * BAR, BAR, [], 9 * BAR)).toBe(9 * BAR);
  });
  it('never makes an empty region', () => {
    expect(dragRegion(BAR, BAR, BAR, 4 * BAR)).toEqual({ start: BAR, end: 2 * BAR });
    expect(dragRegion(4 * BAR, 4 * BAR, BAR, 4 * BAR)).toEqual({ start: 3 * BAR, end: 4 * BAR });
    expect(dragRegion(3 * BAR, BAR, BAR, 4 * BAR)).toEqual({ start: BAR, end: 3 * BAR });
  });
  it('is cut to the song, and dropped when the song ends before it', () => {
    expect(clampLoop({ start: BAR, end: 8 * BAR }, 4 * BAR)).toEqual({ start: BAR, end: 4 * BAR });
    expect(clampLoop({ start: 4 * BAR, end: 8 * BAR }, 4 * BAR)).toBeNull();
    const kept = { start: 0, end: BAR };
    expect(clampLoop(kept, BAR)).toBe(kept);
  });
});
