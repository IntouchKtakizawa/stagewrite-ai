// A table of metres against every place that has to know where the bars are. Each song has a part in the first metre,
// one in the second that is played twice, a part whose chords stop in the middle of a bar, and one more in the same metre.
import { DOMParser } from 'linkedom';
import { beforeAll, describe, expect, it } from 'vitest';
import { layoutSong, renderArrangement } from '../audio/arrange';
import { buildMidi } from '../audio/midi';
import { importMidi } from '../audio/midiImport';
import { chartBars } from '../features/io/chordChart';
import { gridAt, rulerMarks } from '../features/arrange/layout';
import { scoreBars, slashTicks } from '../features/score/model';
import { exportMusicXml, importMusicXmlDetailed } from '../features/score/musicxml';
import { barAt, barsUntil, positionAt, snapToGrid, tickOfBar } from '../music/metre';
import { makeNote } from '../music/notes';
import { barTicks, groupsLabel, groupStarts, groupUnits, PPQ, sameTs, tsLabel, type TimeSignature } from '../music/timing';
import { emptySection, newProject, setPart, type Project } from './project';
import { sectionSig, sectionTicks } from './schema';

const T = (num: number, den: TimeSignature['den'], groups?: number[]): TimeSignature => ({ num, den, ...(groups ? { groups } : {}) });
const METRES = [T(4, 4), T(3, 4), T(6, 8), T(5, 4), T(7, 8), T(12, 8), T(7, 8, [2, 3, 2]), T(5, 8, [2, 3])];
const name = (ts: TimeSignature) => tsLabel(ts) + (ts.groups ? ` ${groupsLabel(ts.groups)}` : '');
const TABLE = METRES.flatMap((a) => METRES.map((b) => [`${name(a)} to ${name(b)}`, a, b] as const));

const chord = (id: string, ticks: number) => ({ id, root: 0, quality: '' as const, beats: ticks / PPQ });
function mixed(a: TimeSignature, b: TimeSignature): Project {
  const p = newProject(), A = barTicks(a), B = barTicks(b);
  const song: Project = {
    ...p, timeSig: a, playback: { ...p.playback, swing: 0, humanize: false },
    sections: [
      { ...emptySection('First', 2), chords: [chord('a1', A), chord('a2', A)] },
      { ...emptySection('Second', 2), repeat: 2, timeSig: b, chords: [chord('b1', B), chord('b2', B)] },
      { ...emptySection('Short', 1), timeSig: b, chords: [chord('c1', B), chord('c2', PPQ)] },
      { ...emptySection('Last', 2), timeSig: b, chords: [chord('d1', B), chord('d2', B)] },
    ],
  };
  const t = song.tracks[0].id;
  return song.sections.reduce((q, s, i) => setPart(q, i, t, [makeNote({ pitch: 60 + i, start: 0, dur: 240, vel: 90 }), makeNote({ pitch: 64, start: sectionTicks(s, a) - 240, dur: 240, vel: 90 })]), song);
}
/** Every bar line of a song, worked out here the long way. */
function lines(p: Project): number[] {
  const out: number[] = [];
  let at = 0;
  for (const s of p.sections) for (let k = 0; k < s.repeat; k++) { const len = sectionTicks(s, p.timeSig); for (let t = 0; t < len; t += barTicks(sectionSig(p, s))) out.push(at + t); at += len; }
  return out;
}

beforeAll(() => { (globalThis as { DOMParser?: unknown }).DOMParser = DOMParser; });

describe.each(TABLE)('%s', (_name, a, b) => {
  const p = mixed(a, b), { metres, total, segments } = layoutSong(p), at = lines(p);
  it('has its bar lines in one place for the counter, the ruler, the grid and the bar export', () => {
    expect(barsUntil(metres, total)).toBe(at.length);
    expect(at.map((_, i) => tickOfBar(metres, i))).toEqual(at);
    expect(at.map((t) => positionAt(metres, t))).toEqual(at.map((_, i) => ({ bar: i + 1, beat: 1, sixteenth: 1 })));
    expect(at.map((t) => barAt(metres, t + 1).start)).toEqual(at);
    const marks = rulerMarks({ start: 0, end: total - 1 }, metres, 100);
    expect(marks.map((m) => m.tick)).toEqual(at);
    expect(marks.map((m) => m.bar)).toEqual(at.map((_, i) => i + 1));
    // The metre is named where it changes, and not again at a bar line that only starts the count anew.
    expect(marks.filter((m) => m.metre).map((m) => m.tick)).toEqual(sameTs(a, b) ? [0] : [0, segments[1].start]);
    for (const t of at) for (const by of [-50, 0, 50]) expect(snapToGrid(metres, Math.max(0, t + by), 'bar'), `${t} ${by}`).toBe(t);
    for (const t of at) expect(gridAt(metres, 250).snap(t + 20)).toBe(t);
  });
  it('is written with the same bars in the score and the chart', () => {
    const bars = scoreBars(p.sections, p.timeSig, 0);
    const once = p.sections.flatMap((s) => { const len = sectionTicks(s, p.timeSig), bar = barTicks(sectionSig(p, s)); return Array.from({ length: Math.ceil(len / bar) }, (_, i) => Math.min(bar, len - i * bar)); });
    expect(bars.map((x) => x.ticks)).toEqual(once);
    expect(p.sections.reduce((n, s) => n + chartBars(s.chords, sectionTicks(s, p.timeSig), sectionSig(p, s), false).length, 0)).toBe(once.length);
  });
  it('has the same bars after a trip through MIDI', () => {
    const { project: q } = importMidi(buildMidi(renderArrangement(p), p, { band: false }));
    const back = layoutSong(q);
    expect(back.total).toBe(total);
    expect(lines(q)).toEqual(at);
  });
  it('has the same bars after a trip through MusicXML', () => {
    const { project: q, warnings } = importMusicXmlDetailed(exportMusicXml(p));
    expect(warnings).toEqual([]);
    expect(layoutSong(q).total).toBe(total);
    expect(lines(q)).toEqual(at);
    expect(q.sections.map((s) => sameTs(sectionSig(q, s), sectionSig(p, p.sections[q.sections.indexOf(s)])))).toEqual([true, true, true, true]);
  });
  it('has its slashes on the felt beats and says a new metre before it comes', () => {
    const bars = scoreBars(p.sections, p.timeSig, 0);
    for (const x of bars) expect(slashTicks(x)).toEqual(groupStarts(x.ts).filter((t) => t < x.ticks));
    const change = a.num !== b.num || a.den !== b.den;
    expect(bars.filter((x) => x.caution).map((x) => x.number)).toEqual(change ? [2] : []);
  });
  it('fills the bar with its felt beats', () => {
    for (const ts of [a, b]) {
      expect(groupUnits(ts).reduce((x, y) => x + y, 0)).toBe(ts.num);
      expect(groupStarts(ts).every((t) => t < barTicks(ts))).toBe(true);
    }
  });
});
