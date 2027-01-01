import { describe, expect, it } from 'vitest';
import { barTicks, type TimeSignature } from '../../music/timing';
import { MODES, type ModeId } from '../../music/theory';
import { emptyProject, emptySection, newProject, parseProject, type Project } from '../../state/project';
import { DRUMS, KITS } from '../instruments/kits';
import { isPreset } from '../instruments/presets';
import { isDrumLoop, isNoteLoop, isShot, STARTER, starterOf, type DrumLoop, type NoteLoop } from './starter';
import { layLoop, notesOf, patchOf, patternOf, pitchIn, type Laid } from './write';

const FOUR: TimeSignature = { num: 4, den: 4 }, METRES: TimeSignature[] = [FOUR, { num: 3, den: 4 }, { num: 6, den: 8 }, { num: 5, den: 4 }, { num: 7, den: 8 }];
const drums = STARTER.filter(isDrumLoop), lines = STARTER.filter(isNoteLoop), loops: (DrumLoop | NoteLoop)[] = [...drums, ...lines];
const song = (over: Partial<Project> = {}): Project => ({ ...emptyProject(), ...over });
const laid = (x: ReturnType<typeof layLoop>): Laid => { if (typeof x === 'string') throw new Error(x); return x; };

describe('the starter library', () => {
  it('names every sound once, with an instrument that exists', () => {
    expect(new Set(STARTER.map((l) => l.id)).size).toBe(STARTER.length);
    expect(new Set(STARTER.map((l) => l.name)).size).toBe(STARTER.length);
    for (const l of STARTER) {
      if (isDrumLoop(l)) { const patch = patchOf(l); for (const note of Object.keys(l.lanes)) expect(patch.type === 'pads' && patch.pads.some((p) => p.note === Number(note)), `${l.id} ${note}`).toBe(true); }
      else if (isShot(l)) expect('drum' in l.sound ? l.sound.drum in DRUMS && KITS.some((k) => 'drum' in l.sound && l.sound.drum.startsWith(`${k.id}-`)) : isPreset(l.sound.preset), l.id).toBe(true);
      else expect(isPreset(l.preset), l.id).toBe(true);
    }
    expect(starterOf('loop:d-pop')?.name).toBe('Straight pop beat');
    expect(starterOf('d-pop')).toBeNull();
    expect(starterOf('loop:nothing')).toBeNull();
  });
  it('has a beat, a bass, chords and a melody for every style a song can be made in', () => {
    for (const style of ['Drill', 'Trap', 'Hip-hop', 'Lo-fi', 'House', 'Techno', 'EDM', 'Synthwave', 'R&B']) for (const kind of ['Drums', 'Bass', 'Chords', 'Melody'] as const) expect(STARTER.some((l) => l.style === style && l.kind === kind), `${style} ${kind}`).toBe(true);
  });
  it('has each kind in several styles, written in whole bars', () => {
    for (const kind of ['Drums', 'Percussion', 'Bass', 'Chords', 'Melody'] as const) expect(new Set(STARTER.filter((l) => l.kind === kind).map((l) => l.style)).size, kind).toBeGreaterThanOrEqual(4);
    for (const l of drums) for (const line of Object.values(l.lanes)) { expect(line, l.id).toMatch(/^[Xxo.-]+$/); expect(l.bars * 16 % line.length, l.id).toBe(0); expect(line.length % 16, l.id).toBe(0); }
    for (const l of lines) for (const n of l.notes) { expect(n.at + n.len, l.id).toBeLessThanOrEqual(l.bars * 16); expect(n.at % 16 + n.len, l.id).toBeLessThanOrEqual(16); expect(Number.isInteger(n.degree), l.id).toBe(true); }
  });
  it('keeps every note in the key and fills whole bars, in every key and metre', () => {
    // Collected, not expected one by one: with this many notes that alone would take seconds.
    const wrong: string[] = [];
    for (const l of lines) for (const mode of Object.keys(MODES) as ModeId[]) for (let tonic = 0; tonic < 12; tonic++) for (const n of notesOf(l, { tonic, mode }, FOUR))
      if (!(MODES[mode].steps as readonly number[]).includes((((n.pitch - tonic) % 12) + 12) % 12) || n.pitch < l.low - 3 || n.pitch > l.low + 12 + 24) wrong.push(`${l.id} ${mode} ${tonic}: ${n.pitch}`);
    expect(wrong).toEqual([]);
    for (const ts of METRES) {
      for (const l of lines) expect(notesOf(l, { tonic: 0, mode: 'major' }, ts).filter((n) => !(n.dur > 0) || n.start % barTicks(ts) + n.dur > barTicks(ts) || n.start + n.dur > l.bars * barTicks(ts)), l.id).toEqual([]);
      for (const l of drums) { const x = patternOf(l, ts); expect(x.steps).toBeLessThanOrEqual(64); expect(x.steps * 120).toBe(l.bars * barTicks(ts)); }
    }
  });
  it('finds the notes of a scale', () => {
    expect([0, 2, 4, 7, -1].map((d) => pitchIn({ tonic: 9, mode: 'minor' }, 28, d))).toEqual([33, 36, 40, 45, 31]);
  });
});

describe('putting a loop into a song', () => {
  const beat = drums[0], bass = STARTER.find((l) => l.id === 'b-pop') as NoteLoop;
  it('places drums as a pattern at the bar, uses the track again, and does not store the pattern twice', () => {
    const a = laid(layLoop(song(), beat, 1920 + 500));
    expect(a.project.tracks.map((t) => [t.kind, t.name])).toEqual([['drum', beat.name]]);
    expect(a.project.blocks).toMatchObject([{ start: 1920, length: 3840 }]);
    const b = laid(layLoop(a.project, beat, 1920 * 3));
    expect([b.project.tracks.length, b.project.patterns.length, b.project.blocks.length]).toEqual([1, 1, 2]);
    // Where that track is taken, nothing is replaced.
    const c = laid(layLoop(b.project, beat, 1920));
    expect([c.project.tracks.length, c.project.blocks.length]).toEqual([2, 3]);
  });
  it('writes notes in the key of the section they land in', () => {
    const p = song({ sections: [{ ...emptySection('A', 4) }, { ...emptySection('B', 4), key: { tonic: 2, mode: 'minor' }, repeat: 2 }] }), r = laid(layLoop(p, bass, 1920 * 4));
    expect(r).toMatchObject({ cut: 0, repeat: 2 });
    expect(r.project.sections[0].notes[r.trackId] ?? []).toEqual([]);
    expect(r.project.sections[1].notes[r.trackId][0]).toMatchObject({ start: 0, pitch: 38 });
    // The second pass is the same section: the bar counts from where that pass begins.
    const second = laid(layLoop(p, bass, 1920 * 9));
    expect(second.project.sections[1].notes[second.trackId][0].start).toBe(1920);
  });
  it('leaves out what is past the end of the section, and does not touch notes that are there', () => {
    const p = song({ sections: [emptySection('A', 3)] }), a = laid(layLoop(p, bass, 1920));
    expect(a.cut).toBeGreaterThan(0);
    expect(a.project.sections[0].bars).toBe(3);
    for (const n of a.project.sections[0].notes[a.trackId]) expect(n.start + n.dur).toBeLessThanOrEqual(1920 * 3);
    const b = laid(layLoop(a.project, bass, 1920));
    expect(b.trackId).not.toBe(a.trackId);
    expect(b.project.sections[0].notes[a.trackId]).toEqual(a.project.sections[0].notes[a.trackId]);
  });
  it('says when there is no section or no room', () => {
    expect(layLoop(song({ sections: [emptySection('A', 2)] }), bass, 1920 * 5)).toBe('outside');
    let p = newProject();
    while (p.tracks.length < 64) p = { ...p, tracks: [...p.tracks, { ...p.tracks[0], id: `t${p.tracks.length}` }] };
    expect(layLoop(p, beat, 0)).toBe('full');
    expect(layLoop(p, bass, 0)).toBe('full');
  });
  it('reads back as it was written', () => {
    for (const l of loops) { const { project, trackId } = laid(layLoop(song(), l, 0)), back = parseProject(JSON.parse(JSON.stringify(project)))!; expect(back.tracks.find((t) => t.id === trackId)?.patch).toEqual(project.tracks[0].patch); expect(back.patterns).toEqual(project.patterns); expect(back.sections[0].notes[trackId]?.length ?? 0).toBe(project.sections[0].notes[trackId]?.length ?? 0); }
  });
});
