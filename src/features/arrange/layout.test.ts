import { describe, expect, it } from 'vitest';
import { layoutSong } from '../../audio/arrange';
import { metresFrom } from '../../music/metre';
import { barBeat, barTicks, COMMON_TIME, PPQ, type TimeSignature } from '../../music/timing';
import { emptySection, newProject, type Project } from '../../state/project';
import {
  fitChordName, beatMarks, clampLoop, dragRegion, dropEdge, dropIndex, fitZoom, gridAt, rulerMarks, sectionBlocks, segmentsOf, snapTick, visible, zoomScroll,
} from './layout';

const BAR = barTicks(COMMON_TIME);
const only = (ts: TimeSignature) => metresFrom([], ts), FOUR = only(COMMON_TIME), bars = gridAt(FOUR, 30);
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
    const marks = rulerMarks({ start: 0, end: 3 * barTicks(seven) }, only(seven), 100);
    expect(marks.map((m) => m.tick)).toEqual([0, 1680, 3360, 5040]);
    expect(rulerMarks({ start: 0, end: 16 * BAR }, FOUR, 10).filter((m) => m.label).map((m) => m.bar)).toEqual([1, 5, 9, 13, 17]);
  });
  it('agrees with the position display after a section that ends inside a bar', () => {
    const p = song([[1, 1], [1, 1]]);
    p.sections[0].chords = [{ id: 'c', root: 0, quality: '', beats: 6 }];
    const { segments, total } = layoutSong(p);
    expect(segments[1].start).toBe(6 * PPQ);
    for (const m of rulerMarks({ start: 0, end: total }, FOUR, 100)) expect(barBeat(m.tick, COMMON_TIME)).toMatchObject({ bar: m.bar, beat: 1 });
  });
  it('shows beats only when they have room', () => {
    expect(beatMarks({ start: 0, end: BAR }, FOUR, 100 / BAR)).toEqual([480, 960, 1440]);
    expect(beatMarks({ start: 0, end: BAR }, FOUR, 20 / BAR)).toEqual([]);
    expect(beatMarks({ start: 0, end: 1440 }, only({ num: 6, den: 8 }), 40 / 1440)).toEqual([720]);
  });
});

describe('a change of metre', () => {
  // Two bars of 4/4, three of 3/4 and two of 6/8.
  const three: TimeSignature = { num: 3, den: 4 }, six: TimeSignature = { num: 6, den: 8 };
  const p = song([[2, 1], [3, 1], [2, 1]]);
  p.sections[1].timeSig = three;
  p.sections[2].timeSig = six;
  const { metres, total } = layoutSong(p), at3 = 2 * BAR, at6 = at3 + 3 * 1440;
  it('draws each bar where it is, and names the metre where it changes', () => {
    const marks = rulerMarks({ start: 0, end: total }, metres, 100);
    expect(marks.map((m) => m.tick)).toEqual([0, BAR, at3, at3 + 1440, at3 + 2880, at6, at6 + 1440, total]);
    expect(marks.map((m) => m.bar)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(marks.filter((m) => m.metre).map((m) => [m.bar, m.metre])).toEqual([[1, COMMON_TIME], [3, three], [6, six]]);
  });
  it('keeps the change in view when only some bars are drawn', () => {
    const marks = rulerMarks({ start: 0, end: total }, metres, 10);
    expect(marks.filter((m) => m.metre).map((m) => m.bar)).toEqual([1, 3, 6]);
    expect(marks.map((m) => m.tick)).toEqual([...new Set(marks.map((m) => m.tick))].sort((a, b) => a - b));
  });
  it('leaves room for the metre beside its bar number', () => {
    const labels = (zoom: number) => rulerMarks({ start: 0, end: total }, metres, zoom).filter((m) => m.label).map((m) => m.bar);
    expect(labels(100)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    // Bars of 3/4 are 45 pixels wide here, less than a number and its metre need.
    expect(labels(60)).toEqual([1, 2, 3, 5, 6, 8]);
  });
  it('draws the beats of each metre', () => {
    expect(beatMarks({ start: at3, end: at3 + 1439 }, metres, 100 / BAR)).toEqual([at3 + 480, at3 + 960]);
    expect(beatMarks({ start: at6, end: at6 + 1439 }, metres, 40 / 1440)).toEqual([at6 + 720]);
  });
  it('snaps to the bar lines that are drawn', () => {
    const g = gridAt(metres, 30);
    expect([at3 + 1500, at3 + 800, at6 - 300].map(g.snap)).toEqual([at3 + 1440, at3 + 1440, at6]);
    expect([0, at3, at6].map(g.unitAt)).toEqual([BAR, 1440, 1440]);
    expect(gridAt(metres, 100).unitAt(at6)).toBe(720);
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
    expect(bars.unitAt(0)).toBe(BAR);
    expect(snapTick(BAR * 1.4, bars, [], 9 * BAR)).toBe(BAR);
    expect(snapTick(6.1 * PPQ, bars, [6 * PPQ], 9 * BAR)).toBe(6 * PPQ);
    expect(snapTick(99 * BAR, bars, [], 9 * BAR)).toBe(9 * BAR);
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
