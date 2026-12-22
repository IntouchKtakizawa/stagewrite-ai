import { describe, expect, it } from 'vitest';
import { makeNote } from '../music/notes';
import { barTicks, PPQ, stepsPerBar } from '../music/timing';
import { newProject, setPart, setTimeSignature, type Project } from '../state/project';
import { firstAt, layoutSong, renderArrangement } from './arrange';
import { mixLevels } from './mix';

const song = (): Project => {
  const p = newProject();
  const chord = (id: string, root: number) => ({ id, root, quality: '' as const, beats: 4 });
  return { ...p, sections: [{ ...p.sections[0], chords: [chord('a', 0), chord('b', 7)], bars: 2, repeat: 2 }] };
};

describe('renderArrangement', () => {
  it('lays out sections with repeats', () => {
    const l = layoutSong(song());
    expect(l.total).toBe(4 * 4 * PPQ);
    expect(l.segments.map((s) => [s.pass, s.start])).toEqual([[0, 0], [1, 8 * PPQ]]);
    expect(l.chords.map((c) => c.start / PPQ)).toEqual([0, 4, 8, 12]);
  });
  it('plays written notes on every pass at their exact time and length', () => {
    const p = song();
    const t = p.tracks[0].id;
    const a = renderArrangement(setPart(p, 0, t, [makeNote({ pitch: 72, start: 137, dur: 201, vel: 127 })]));
    expect(a.notes.filter((n) => n.channel === t).map((n) => [n.tick, n.dur, n.vel])).toEqual([[137, 201, 1], [137 + 8 * PPQ, 201, 1]]);
  });
  it('gives notes in time order', () => {
    const a = renderArrangement(song());
    expect(a.notes.every((n, i) => !i || n.tick >= a.notes[i - 1].tick)).toBe(true);
    expect(firstAt(a.notes, 480)).toBe(a.notes.findIndex((n) => n.tick >= 480));
  });
  it('follows the metre everywhere', () => {
    const p = setTimeSignature(song(), { num: 7, den: 8 });
    expect(p.sections[0].chords.map((c) => c.beats)).toEqual([3.5, 3.5]);
    expect(p.playback.drums.kick).toHaveLength(14);
    const a = renderArrangement(p);
    expect(a.total).toBe(4 * barTicks(p.timeSig));
    expect(stepsPerBar(p.timeSig)).toBe(14);
    expect(a.notes.every((n) => n.tick < a.total)).toBe(true);
  });
  it('comes back unchanged from a metre change and back', () => {
    const p = song();
    expect(setTimeSignature(setTimeSignature(p, { num: 6, den: 8 }), { num: 4, den: 4 }).sections).toEqual(p.sections);
  });
  it('plays a section that has a melody but no chords', () => {
    const p = song();
    const t = p.tracks[0].id;
    const q = setPart({ ...p, sections: [{ ...p.sections[0], chords: [], bars: 1 }] }, 0, t, [makeNote({ pitch: 60, start: 5 * PPQ, dur: 100, vel: 80 })]);
    expect(layoutSong(q).segments[0].length).toBe(8 * PPQ);
  });
});

describe('mixLevels', () => {
  it('lets solo silence everything else, and mute win over solo', () => {
    const p = song();
    const t = { ...p.tracks[0], solo: true };
    const m = mixLevels({ ...p, tracks: [t] });
    expect([m[t.id].gain, m.chords.gain, m.drums.gain]).toEqual([t.volume, 0, 0]);
    expect(mixLevels({ ...p, tracks: [{ ...t, mute: true }] })[t.id].gain).toBe(0);
  });
});
