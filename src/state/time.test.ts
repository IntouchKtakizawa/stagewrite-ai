import { describe, expect, it } from 'vitest';
import { renderArrangement } from '../audio/arrange';
import { barTicks, COMMON_TIME, PPQ } from '../music/timing';
import { newClip } from './daw';
import { emptyProject, emptySection, newTrack, type Project, type Section } from './project';
import { sectionTicks } from './schema';
import { cutSong, insertSong, type Timed } from './time';

const BAR = barTicks(COMMON_TIME);
const chord = (id: string, beats = 4) => ({ id, root: 0, quality: '' as const, beats });
const note = (id: string, start: number, dur = PPQ) => ({ id, pitch: 60, vel: 90, start, dur });
const section = (id: string, over: Partial<Section> = {}): Section => ({ ...emptySection(id, 4), id, chords: [1, 2, 3, 4].map((n) => chord(`${id}${n}`)), notes: { t: [0, 1, 2, 3].map((b) => note(`${id}n${b}`, b * BAR)) }, ...over });
const song = (over: Partial<Project> = {}): Project => ({ ...emptyProject(), bpm: 120, tracks: [{ ...newTrack('piano', 'T'), id: 't' }, { ...newTrack('piano', 'V'), id: 'v', kind: 'audio' }], sections: [section('A'), section('B')], ...over });
const done = (r: Timed) => { if ('why' in r) throw new Error(r.why); return r.project; };
const total = (p: Project) => p.sections.reduce((n, s) => n + sectionTicks(s, p.timeSig) * s.repeat, 0) / BAR;
const names = (p: Project) => p.sections.map((s) => [s.id.length > 1 ? '*' : s.id, sectionTicks(s, p.timeSig) / BAR, s.repeat]);
const heard = (p: Project) => renderArrangement(p).notes.filter((n) => n.channel === 't').map((n) => n.tick / BAR);

describe('cutting time', () => {
  it('takes bars out of the middle of a section with their chords, notes and recordings', () => {
    const p = song({ clips: [newClip({ id: 'c', trackId: 'v', name: 'c', asset: 'x', start: 5 * BAR, length: 1 })] }), q = done(cutSong(p, BAR, 3 * BAR));
    expect(names(q)).toEqual([['A', 2, 1], ['B', 4, 1]]);
    expect(q.sections[0].chords.map((c) => c.id)).toEqual(['A1', 'A4']);
    expect(q.sections[0].notes.t.map((n) => [n.id, n.start / BAR])).toEqual([['An0', 0], ['An3', 1]]);
    expect(q.clips[0].start / BAR).toBe(3);
    expect(p.sections[0].chords).toHaveLength(4);
  });
  it('reaches over two sections, and drops one that is gone', () => {
    expect(names(done(cutSong(song(), 3 * BAR, 5 * BAR)))).toEqual([['A', 3, 1], ['B', 3, 1]]);
    expect(names(done(cutSong(song(), 0, 4 * BAR)))).toEqual([['B', 4, 1]]);
    expect(total(done(cutSong(song(), 0, 8 * BAR)))).toBe(1);
  });
  it('takes one round out of a repeat, or a part of one round only', () => {
    const p = song({ sections: [section('A', { repeat: 3 })] });
    expect(names(done(cutSong(p, 4 * BAR, 8 * BAR)))).toEqual([['A', 4, 2]]);
    const q = done(cutSong(p, 5 * BAR, 6 * BAR));
    expect(names(q)).toEqual([['A', 4, 1], ['*', 3, 1], ['*', 4, 1]]);
    expect(new Set(q.sections.map((s) => s.id)).size).toBe(3);
    expect(heard(q)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });
  it('mends a chord and a note that were held over the cut', () => {
    const p = song({ sections: [section('A', { chords: [chord('long', 16)], notes: { t: [note('held', 0, 4 * BAR)] } })] }), [s] = done(cutSong(p, BAR, 2 * BAR)).sections;
    expect(s.chords).toEqual([chord('long', 12)]); expect(s.notes.t).toEqual([note('held', 0, 3 * BAR)]);
  });
  it('cuts beats when the bars after them still come out whole, and otherwise says what to do', () => {
    expect(total(done(cutSong(song(), 2 * PPQ, 2 * PPQ + BAR)))).toBe(7);
    expect(cutSong(song(), 0, PPQ * 1.1)).toHaveProperty('why');
    expect(cutSong(song({ sections: [section('A', { chords: [] })] }), 0, PPQ)).toHaveProperty('why');
  });
  it('is free to cut anywhere when the sections hold nothing', () => {
    const p = song({ sections: [emptySection('A', 8)], clips: [newClip({ id: 'c', trackId: 'v', name: 'c', asset: 'x', start: 2 * BAR, length: 1 })] });
    expect(done(cutSong(p, 0, 100)).clips[0].start).toBe(2 * BAR - 100);
  });
});

describe('inserting time', () => {
  it('puts an empty section where it was asked for, and plays on after it', () => {
    const q = done(insertSong(song(), 2 * BAR, BAR));
    expect(names(q)).toEqual([['A', 2, 1], ['*', 1, 1], ['*', 2, 1], ['B', 4, 1]]);
    expect(q.sections[1].chords).toEqual([]);
    expect(heard(q)).toEqual([0, 1, 3, 4, 5, 6, 7, 8]);
  });
  it('does not cut a section when it goes between two', () => expect(names(done(insertSong(song(), 4 * BAR, 2 * BAR))).map((x) => x[1])).toEqual([4, 2, 4]));
  it('gives back the same song when it is cut out again', () => {
    const p = song(), q = done(cutSong(done(insertSong(p, 4 * BAR, 2 * BAR)), 4 * BAR, 6 * BAR));
    expect(q.sections).toEqual(p.sections);
  });
  it('asks for whole bars when there are chords', () => expect(insertSong(song(), BAR, 100)).toHaveProperty('why'));
});
