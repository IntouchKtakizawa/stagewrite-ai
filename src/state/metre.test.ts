// A song whose metre changes: 4/4, then 3/4, then 6/8, seen from every side that has to agree on where the bars are.
import { describe, expect, it } from 'vitest';
import { layoutSong, renderArrangement } from '../audio/arrange';
import { buildMidi } from '../audio/midi';
import { importMidi } from '../audio/midiImport';
import { parseMidi } from '../audio/midiParse';
import { chordChart } from '../features/io/chordChart';
import { barsOf, describeChanges } from '../features/projects/diff';
import { factsOf } from '../features/projects/facts';
import { scoreBars } from '../features/score/model';
import { barAt, barsUntil, metresFrom, nextBar, positionAt, snapToGrid, tickOfBar } from '../music/metre';
import { makeNote } from '../music/notes';
import { barTicks, COMMON_TIME, PPQ, type TimeSignature } from '../music/timing';
import { duplicateSection, emptySection, newProject, setPart, setSectionTimeSignature, setTimeSignature, type Project } from './project';
import { decodeShare, encodeShare, parseProject, sectionSig, sectionTicks } from './schema';
import { TEMPLATES } from './templates';

const THREE_FOUR: TimeSignature = { num: 3, den: 4 }, SIX_EIGHT: TimeSignature = { num: 6, den: 8 };
const BAR = barTicks(COMMON_TIME), SHORT = barTicks(THREE_FOUR);
const chord = (root: number, beats: number) => ({ id: `c${root}${beats}`, root, quality: '' as const, beats });
/** Two bars of 4/4, two of 3/4 played twice, and two of 6/8. */
function song(): Project {
  const p = newProject();
  return {
    ...p, name: 'Changes', playback: { ...p.playback, swing: 0, humanize: false },
    sections: [
      { ...emptySection('Verse', 2), chords: [chord(0, 4), chord(5, 4)] },
      { ...emptySection('Waltz', 2), repeat: 2, timeSig: THREE_FOUR, chords: [chord(7, 3), chord(0, 3)] },
      { ...emptySection('Jig', 2), timeSig: SIX_EIGHT, chords: [chord(2, 3), chord(7, 3)] },
    ],
  };
}
const AT3 = 2 * BAR, AT6 = AT3 + 4 * SHORT, END = AT6 + 2 * SHORT;

describe('where the bars are', () => {
  const { metres, segments, total } = layoutSong(song());
  it('gives each section bars of its own metre', () => {
    expect(segments.map((s) => [s.start, s.length])).toEqual([[0, 2 * BAR], [AT3, 2 * SHORT], [AT3 + 2 * SHORT, 2 * SHORT], [AT6, 2 * SHORT]]);
    expect(total).toBe(END);
    expect(metres).toEqual([{ tick: 0, ts: COMMON_TIME, bar: 0 }, { tick: AT3, ts: THREE_FOUR, bar: 2 }, { tick: AT6, ts: SIX_EIGHT, bar: 6 }]);
    expect(barsUntil(metres, total)).toBe(8);
  });
  it('counts bars and beats on through a change', () => {
    expect(positionAt(metres, AT3 - 1)).toEqual({ bar: 2, beat: 4, sixteenth: 4 });
    expect(positionAt(metres, AT3)).toEqual({ bar: 3, beat: 1, sixteenth: 1 });
    expect(positionAt(metres, AT3 + SHORT - 1)).toEqual({ bar: 3, beat: 3, sixteenth: 4 });
    expect(positionAt(metres, AT6 + SHORT + 720)).toEqual({ bar: 8, beat: 4, sixteenth: 1 });
  });
  it('finds a bar from its number and back', () => {
    for (let b = 0; b < 12; b++) expect(barAt(metres, tickOfBar(metres, b))).toMatchObject({ bar: b, start: tickOfBar(metres, b) });
    expect(nextBar(metres, AT3 - 10)).toBe(AT3);
    expect(nextBar(metres, AT3)).toBe(AT3 + SHORT);
  });
  it('snaps to the grid of the place, and never past a change', () => {
    expect(snapToGrid(metres, AT3 + 1000, 'bar')).toBe(AT3 + SHORT);
    expect(snapToGrid(metres, AT6 + 500, 'pulse')).toBe(AT6 + 720);
    const cut = metresFrom([{ start: 0, ts: COMMON_TIME }, { start: BAR + 960, ts: THREE_FOUR }], COMMON_TIME);
    // The change is a line of the grid, also when it is nearer than the bar line before it.
    expect(snapToGrid(cut, BAR + 959, 'bar')).toBe(BAR + 960);
    expect(snapToGrid(cut, BAR + 400, 'bar')).toBe(BAR);
    expect(snapToGrid(cut, BAR + 959, 'pulse')).toBe(BAR + 960);
    // The bar that was cut short still has a number.
    expect(barAt(cut, BAR + 960).bar).toBe(2);
  });
  it('writes the same bars in the score, and the signature where it changes', () => {
    const p = song(), bars = scoreBars(p.sections, p.timeSig, 0);
    expect(bars.map((b) => b.ticks)).toEqual([BAR, BAR, SHORT, SHORT, SHORT, SHORT]);
    expect(bars.map((b) => b.signed)).toEqual([true, false, true, false, true, false]);
    expect(bars[4].ts).toEqual(SIX_EIGHT);
  });
});

describe('what is played', () => {
  it('fits the drums, the bass and the chords to the metre of the section', () => {
    const { notes } = renderArrangement(song());
    // The fill at the end of a section aside, the first bar of each section starts the pattern again.
    const kicks = notes.filter((n) => n.drum === 'kick').map((n) => n.tick), four = kicks.filter((t) => t < BAR);
    expect(kicks.filter((t) => t >= AT3 && t < AT3 + SHORT).map((t) => t - AT3)).toEqual(four.filter((t) => t < SHORT));
    expect(kicks.filter((t) => t >= AT3 + SHORT && t < AT3 + 2 * SHORT)).toContain(AT3 + SHORT);
    expect(notes.every((n) => n.tick < END)).toBe(true);
    for (const line of [0, BAR, AT3, AT3 + SHORT, AT6, AT6 + SHORT]) expect(notes.some((n) => n.channel === 'bass' && n.tick === line), `bass at ${line}`).toBe(true);
  });
  it('sounds the same for songs in one metre, whether or not a section says so', () => {
    for (const t of TEMPLATES) {
      const p = t.build(), said = { ...p, sections: p.sections.map((s) => ({ ...s, timeSig: p.timeSig })) };
      const a = renderArrangement(p), b = renderArrangement(said);
      expect(b.notes).toEqual(a.notes);
      expect(b.metres).toEqual(a.metres);
      expect(a.metres).toHaveLength(1);
    }
  });
});

describe('changing a metre', () => {
  it('refills whole-bar chords, and takes them back', () => {
    const p = song(), q = setSectionTimeSignature(p, 0, THREE_FOUR);
    expect(q.sections[0].chords.map((c) => c.beats)).toEqual([3, 3]);
    expect(sectionTicks(q.sections[0], q.timeSig)).toBe(2 * SHORT);
    const back = setSectionTimeSignature(q, 0, null);
    expect('timeSig' in back.sections[0]).toBe(false);
    expect(back.sections[0]).toEqual(p.sections[0]);
    expect(setSectionTimeSignature(p, 0, null)).toBe(p);
    expect(setSectionTimeSignature(p, 1, { num: 3, den: 4 })).toBe(p);
  });
  /** Eight bars of 4/4 with a chord on every bar and a melody whose last note is held to the end. */
  const theme = (): Project => {
    const p = song(), chords = Array.from({ length: 8 }, (_, i) => ({ ...chord(i, 4), id: `t${i}` }));
    const notes = [...chords.flatMap((_, i) => (i < 7 ? [{ start: i * BAR, dur: 1440 }, { start: i * BAR + 1440, dur: 480 }] : [])), { start: 7 * BAR, dur: BAR }].map((n) => makeNote({ vel: 90, pitch: 60, ...n }));
    return setPart({ ...p, sections: p.sections.map((s, i) => (i ? s : { ...s, bars: 8, chords })) }, 0, p.tracks[0].id, notes);
  };
  it.each([[7, 8, 10], [5, 8, 13], [3, 4, 11], [6, 8, 11], [2, 4, 16]] as const)('keeps chords and written notes together in %i/%i, and holds the last note to its end', (num, den, bars) => {
    const p = theme(), was = renderArrangement(p), track = p.tracks[0].id;
    const sounds = (a: typeof was) => a.notes.filter((n) => n.channel === track).map((n) => [n.tick, n.dur]);
    for (const q of [setSectionTimeSignature(p, 0, { num, den }), setTimeSignature(p, { num, den })]) {
      const [s] = q.sections, { timeSig: _own, ...rest } = s, length = bars * barTicks({ num, den });
      expect(rest).toEqual({ ...p.sections[0], bars });
      expect(sectionTicks(s, q.timeSig)).toBe(length);
      // Every note, also the last one, sounds when and as long as it did.
      expect(sounds(renderArrangement(q))).toEqual(sounds(was));
      expect(layoutSong(q).segments[1].start).toBe(length);
    }
    expect(setSectionTimeSignature(setSectionTimeSignature(p, 0, { num, den }), 0, null).sections).toEqual(p.sections);
  });
  it('leaves a section with its own metre alone when the song changes', () => {
    const q = setTimeSignature(song(), SIX_EIGHT);
    expect(q.sections.map((s) => sectionSig(q, s))).toEqual([SIX_EIGHT, THREE_FOUR, SIX_EIGHT]);
    expect(q.sections[1].chords.map((c) => c.beats)).toEqual([3, 3]);
  });
  it('goes along with a copy of the section', () => {
    expect(duplicateSection(song(), 1).sections[2].timeSig).toEqual(THREE_FOUR);
  });
  it('is named among the changes between two versions', () => {
    const p = song();
    expect(describeChanges(p, setSectionTimeSignature(p, 1, null))).toContain('Metre changed in "Waltz"');
  });
});

describe('files', () => {
  it('survives saving and share links', () => {
    const p = song();
    expect(parseProject(JSON.parse(JSON.stringify(p)))!.sections.map((s) => s.timeSig)).toEqual([undefined, THREE_FOUR, SIX_EIGHT]);
    const shared = decodeShare(encodeShare(p))!;
    expect(shared.sections.map((s) => s.timeSig)).toEqual([undefined, THREE_FOUR, SIX_EIGHT]);
    expect(layoutSong(shared).metres).toEqual(layoutSong(p).metres);
  });
  it('drops a metre it cannot use, so the section has that of the song', () => {
    for (const bad of [null, 'x', 7, {}, { num: 0, den: 4 }, { num: 3, den: 5 }, { num: 99, den: 4 }]) {
      const p = song(), q = parseProject({ ...p, sections: [{ ...p.sections[0], timeSig: bad }] })!;
      expect('timeSig' in q.sections[0], JSON.stringify(bad)).toBe(false);
      expect(sectionTicks(q.sections[0], q.timeSig)).toBe(2 * BAR);
    }
  });
  it('is written to MIDI at each change and read back as sections', () => {
    let p = song();
    const t = p.tracks[0].id;
    p = p.sections.reduce((q, _, i) => setPart(q, i, t, [makeNote({ vel: 90, pitch: 60 + i, start: 0, dur: 480 }), makeNote({ vel: 90, pitch: 64 + i, start: 960, dur: 480 })]), p);
    const bytes = buildMidi(renderArrangement(p), p);
    expect(parseMidi(bytes).timeSigs).toEqual([{ tick: 0, num: 4, den: 4 }, { tick: AT3, num: 3, den: 4 }, { tick: AT6, num: 6, den: 8 }]);
    const { project: q, warnings } = importMidi(bytes);
    expect(layoutSong(q).metres).toEqual(layoutSong(p).metres);
    expect(layoutSong(q).total).toBe(END);
    const line = q.tracks.find((x) => x.name === p.tracks[0].name)!.id;
    expect(q.sections.map((s) => [s.name, s.bars, (s.notes[line] ?? []).map((n) => [n.pitch, n.start])])).toEqual([
      ['Verse', 2, [[60, 0], [64, 960]]], ['Waltz', 2, [[61, 0], [65, 960]]], ['Waltz', 2, [[61, 0], [65, 960]]], ['Jig', 2, [[62, 0], [66, 960]]],
    ]);
    expect(warnings.join()).not.toMatch(/time signature changes/);
  });
  it('divides a note that is held into a new metre', () => {
    const p = { ...song(), playback: { ...song().playback, drumsOn: false } }, t = p.tracks[0].id;
    const plain = setPart({ ...p, sections: p.sections.map((s) => ({ ...s, chords: [] })) }, 0, t, [makeNote({ vel: 90, pitch: 60, start: BAR, dur: BAR })]), arr = renderArrangement(plain);
    const { project: q, warnings } = importMidi(buildMidi({ ...arr, notes: arr.notes.map((n) => ({ ...n, dur: BAR + 480 })) }, plain));
    expect(q.sections.map((s) => Object.values(s.notes).flat().map((n) => [n.start, n.dur])).filter((n) => n.length)).toEqual([[[BAR, BAR]], [[0, 480]]]);
    expect(warnings.join()).toMatch(/1 note held across a change of metre was divided/);
  });
  it('is named in the chord chart and the list of songs', () => {
    const p = song(), chart = chordChart(p, false);
    expect(chart).toContain('[Verse]\n');
    expect(chart).toContain('[Waltz] x2 3/4\n');
    expect(chart).toContain('[Jig] 6/8\n');
    expect([factsOf(p).metre, factsOf(p).bars, barsOf(p)]).toEqual(['4/4, 3/4, 6/8', 8, 8]);
  });
  it('counts whole bars of the last metre after the sections', () => {
    const p = song(), five: TimeSignature = { num: 5, den: 4 };
    p.sections[2].timeSig = five;
    const pattern = { id: 'p', name: 'Beat', steps: 16, swing: 0, humanize: 0, lanes: {} };
    const { total } = layoutSong({ ...p, patterns: [pattern as never], blocks: [{ id: 'b', trackId: p.tracks[0].id, patternId: 'p', start: AT6 + 2 * barTicks(five), length: PPQ }] });
    expect(total).toBe(AT6 + 3 * barTicks(five));
  });
});
