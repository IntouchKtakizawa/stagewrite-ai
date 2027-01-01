import { describe, expect, it } from 'vitest';
import { renderArrangement } from '../audio/arrange';
import { soundsOf } from '../audio/library/assign';
import { asPlayed } from '../audio/performance/played';
import { tempoOf } from '../music/tempo';
import type { NoteEvent } from '../music/notes';
import { newPerformance } from './performance';
import { newProject, newTrack, withPlayers } from './project';
import type { Project } from './schema';
import { addPlayers, changeStyle, chooseSet, chosenSet, choosePreset, newTake, setPlayParam, setSectionTouch, withoutPlayers, writePerformance } from './playing';

const SET = 'grand-salamander';
const note = (i: number, x: Partial<NoteEvent> = {}): NoteEvent => ({ id: `n${i}`, pitch: 60 + (i % 5) * 2, start: i * 120, dur: 110, vel: 90, ...x });
function song(change: (p: Project) => Project = (p) => p): Project {
  const p = newProject(), t = { ...newTrack('piano', 'Keys'), id: 'keys' };
  return change({ ...p, performance: newPerformance(77), tracks: [t], timeSig: { num: 4, den: 4 }, playback: { ...p.playback, swing: 0, humanize: true }, sections: [{ ...p.sections[0], id: 'a', repeat: 2, notes: { keys: Array.from({ length: 24 }, (_, i) => note(i)) } }] });
}
const heard = (p: Project, pass = 0) => {
  const arr = asPlayed(renderArrangement(p), tempoOf(p)), seg = arr.segments.filter((s) => s.pass === pass);
  return arr.notes.filter((n) => n.channel === 'keys' && seg.some((s) => n.written >= s.start && n.written < s.start + s.length)).sort((a, b) => a.written - b.written || a.pitch - b.pitch);
};
const write = (p: Project) => { const w = writePerformance(p, 'keys'); if ('reason' in w) throw new Error(w.reason); return w.project; };

describe('writing the performance into the notes', () => {
  const cases: [string, Project][] = [
    ['plain', song()],
    ['swing', song((p) => ({ ...p, playback: { ...p.playback, swing: 0.6 } }))],
    ['behind the beat, with extra swing', song((p) => setPlayParam(setPlayParam(p, 'keys', 'push', 20), 'keys', 'swing', 50))],
    ['the style of the song', song((p) => choosePreset(p, null, 'live'))],
    ['a tempo change', song((p) => ({ ...p, tempo: [{ id: 't', tick: 960, bpm: 70 }] }))],
  ];
  for (const [name, p] of cases) it(`sounds the same afterwards: ${name}`, () => {
    const was = heard(p), now = heard(write(p));
    expect(now.length).toBe(was.length);
    was.forEach((n, i) => {
      // A note before the first beat of the section has nowhere to go but the beat.
      const start = Math.max(0, n.tick);
      expect(Math.abs(now[i].tick - start)).toBeLessThanOrEqual(2);
      expect(Math.abs(now[i].dur - n.dur)).toBeLessThanOrEqual(2);
      expect(Math.abs(now[i].vel - n.vel)).toBeLessThanOrEqual(0.005);
      expect(now[i].pitch).toBe(n.pitch);
    });
    expect(was.some((n) => Math.abs(n.tick - n.written) > 1)).toBe(true);
  });
  it('writes an arpeggiator out and takes it away', () => {
    const p = song((x) => ({ ...x, tracks: [{ ...x.tracks[0], arp: { pattern: 'up', rate: '1/16', octaves: 2, gate: 0.8, hold: false } as never }], sections: [{ ...x.sections[0], notes: { keys: [note(0, { dur: 960, pitch: 60 }), note(1, { start: 0, dur: 960, pitch: 64 })] } }] }));
    const next = write(p);
    expect(next.tracks[0].arp).toBeUndefined();
    expect(next.sections[0].notes.keys.length).toBe(heard(p).length);
  });
  it('keeps what a note says about its string and its way of playing, and not its amount', () => {
    const next = write(song((p) => ({ ...p, sections: [{ ...p.sections[0], notes: { keys: [note(4, { art: 'staccato', string: 2, stroke: 'up', human: 2 })] } }] })));
    expect(next.sections[0].notes.keys[0]).toMatchObject({ art: 'staccato', string: 2, stroke: 'up' });
    expect(next.sections[0].notes.keys[0].human).toBeUndefined();
  });
  it('says why when there is nothing to write', () => {
    expect(writePerformance(withoutPlayers(song()), 'keys')).toHaveProperty('reason');
    expect(writePerformance(song(), 'nobody')).toHaveProperty('reason');
  });
});

describe('choosing how a song is played', () => {
  it('adds players to an older song and takes them away again', () => {
    const old = withoutPlayers(song()), up = addPlayers(old);
    expect(up.performance).toBeDefined();
    expect(up.sections).toBe(old.sections);
    expect('performance' in withoutPlayers(up)).toBe(false);
  });
  it('changes only the channel that is chosen in an older song', () => {
    const old = withoutPlayers(song()), next = chooseSet(old, 'chords', SET);
    expect(Object.keys(soundsOf(next))).toEqual(['chords']);
    expect(chosenSet(next, 'bass')).toBe('old');
    const before = renderArrangement(old).notes.filter((n) => n.channel === 'keys'), after = asPlayed(renderArrangement(next), tempoOf(next)).notes.filter((n) => n.channel === 'keys');
    expect(after.map((n) => [n.tick, n.dur, n.pitch])).toEqual(before.map((n) => [n.tick, n.dur, n.pitch]));
  });
  it('puts recordings on a track as its sound, and takes them off', () => {
    const p = withPlayers(song()), on = chooseSet(p, 'keys', SET);
    expect(on.tracks[0].patch).toMatchObject({ type: 'samples', set: SET });
    expect(chosenSet(on, 'keys')).toBe(SET);
    const off = chooseSet(on, 'keys', 'old');
    expect(off.tracks[0].patch).toBeNull();
    expect(soundsOf(off).keys).toBeUndefined();
    expect(chosenSet(chooseSet(off, 'keys', undefined), 'keys')).toBeUndefined();
  });
  it('drops hand-made settings with the style they belonged to, and keeps the recordings', () => {
    const p = chooseSet(setPlayParam(song(), 'chords', 'push', 10), 'chords', 'old'), next = choosePreset(p, 'chords', 'tight');
    expect(next.performance!.channels.chords).toEqual({ preset: 'tight', set: 'old' });
    expect(setPlayParam(setPlayParam(song(), 'keys', 'push', 4), 'keys', 'push', undefined).performance!.channels).toEqual({});
  });
  it('keeps the amount of a section only when it differs, and always takes another number for a new take', () => {
    const p = setSectionTouch(song(), 'a', 0.5);
    expect(p.performance!.sections).toEqual({ a: 0.5 });
    expect(setSectionTouch(p, 'a', 1).performance!.sections).toEqual({});
    expect(newTake(p).performance!.seed).not.toBe(77);
    expect(changeStyle(withoutPlayers(p), null, () => ({ preset: 'live' }))).toEqual(withoutPlayers(p));
  });
});
