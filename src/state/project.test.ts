import { describe, expect, it } from 'vitest';
import {
  addSection, addTrack, channelVolume, duplicateSection, duplicateTrack, LIMITS, moveTrack, newProject, newTrack, removeSection, removeTrack, restoreTrack,
  setChannelVolume, setPart, setSectionBars, setSectionRepeat, toggleChannel, type Project,
} from './project';
import { makeNote } from '../music/notes';

const three = (): Project => {
  let p: Project = { ...newProject(), tracks: ['a', 'b', 'c'].map((id) => ({ ...newTrack('piano', id), id })) };
  p = addSection(addSection(p));
  return setPart(setPart(p, 0, 'b', [makeNote({ pitch: 60, start: 0, dur: 480, vel: 90 })]), 2, 'b', [makeNote({ pitch: 64, start: 0, dur: 480, vel: 90 })]);
};
const names = (p: Project) => p.tracks.map((t) => t.name).join('');

describe('tracks', () => {
  it('moves tracks and refuses positions that do not exist', () => {
    const p = three();
    expect(names(moveTrack(p, 0, 2))).toBe('bca');
    expect(names(moveTrack(p, 2, 0))).toBe('cab');
    expect(moveTrack(p, 0, 3)).toBe(p);
    expect(moveTrack(p, 0, -1)).toBe(p);
  });
  it('duplicates a track with its notes under fresh ids', () => {
    const p = three();
    const d = duplicateTrack(p, 'b', 'b2');
    expect(d.tracks.map((t) => t.id)).toEqual(['a', 'b', 'b2', 'c']);
    expect(d.sections[2].notes.b2[0].pitch).toBe(64);
    expect(d.sections[2].notes.b2[0].id).not.toBe(p.sections[2].notes.b[0].id);
    expect(d.sections[1].notes.b2).toBeUndefined();
  });
  it('restores a deleted track after later edits', () => {
    const p = three();
    const later = removeSection(removeTrack(p, 'b'), 0);
    const back = restoreTrack(later, p, 'b');
    expect(names(back)).toBe('abc');
    expect(back.sections).toHaveLength(2);
    expect(back.sections[1].notes.b).toHaveLength(1);
    expect(restoreTrack(back, p, 'b')).toBe(back);
  });
  it('stops at the track and section limits', () => {
    let p = three();
    for (let i = 0; i < 100; i++) p = duplicateSection(addSection(addTrack(p, newTrack('piano'))), 0);
    expect(p.tracks).toHaveLength(LIMITS.tracks);
    expect(p.sections).toHaveLength(LIMITS.sections);
    expect(duplicateTrack(p, 'a')).toBe(p);
  });
});

describe('sections', () => {
  it('keeps the open section open when another is removed', () => {
    const p = { ...three(), activeSection: 2 };
    const id = p.sections[2].id;
    const q = removeSection(p, 0);
    expect(q.sections[q.activeSection].id).toBe(id);
    expect(removeSection(p, 2).activeSection).toBe(1);
    expect(removeSection({ ...p, activeSection: 0 }, 0).activeSection).toBe(0);
  });
  it('puts an empty section in the place of the last one', () => {
    const p = newProject(), { sections } = removeSection(p, 0);
    expect(sections).toHaveLength(1);
    expect(sections[0]).toMatchObject({ chords: [], notes: {}, bars: p.sections[0].bars });
    expect(sections[0].id).not.toBe(p.sections[0].id);
  });
  it('clamps repeats and bars', () => {
    const p = three();
    expect(setSectionRepeat(p, 0, 99).sections[0].repeat).toBe(LIMITS.repeat);
    expect(setSectionBars(p, 0, 0).sections[0].bars).toBe(1);
    expect(setSectionRepeat(p, 0, 1)).toBe(p);
  });
});

describe('channels', () => {
  it('reads and writes band, click and track channels alike', () => {
    const p = three();
    for (const id of ['bass', 'click', 'b']) expect(channelVolume(setChannelVolume(p, id, 0.25), id)).toBe(0.25);
    expect(toggleChannel(p, 'drums', 'solo').playback.solo.drums).toBe(true);
    expect(toggleChannel(p, 'b', 'mute').tracks[1].mute).toBe(true);
  });
});
