import { describe, expect, it } from 'vitest';
import { newPerformance, type Performance } from '../../state/performance';
import { newProject, newTrack, withPlayers, type Project } from '../../state/project';
import { renderArrangement } from '../arrange';
import { recordedFor, soundsOf } from '../library/assign';
import { deskOf } from '../mix';
import { performed, type PerformedNote } from '.';

const song = (performance?: Performance): Project => {
  const p = newProject(), t = { ...newTrack('piano', 'Keys'), id: 'keys' };
  const notes = Array.from({ length: 32 }, (_, i) => ({ id: `n${i}`, pitch: 48 + (i * 7) % 24, start: i * 120, dur: 110, vel: 80 }));
  const made = { ...p, tracks: [t], sections: p.sections.map((s) => ({ ...s, notes: { keys: notes } })) };
  return performance ? withPlayers({ ...made, performance }) : made;
};
const heard = (p: Project): readonly PerformedNote[] => performed(renderArrangement(p)).notes;

describe('how a song is performed', () => {
  it('leaves a song from before version 6 exactly as it was', () => {
    const p = song(), arr = renderArrangement(p);
    expect(arr.played).toBeUndefined();
    expect(performed(arr)).toBe(arr);
    expect(soundsOf(p)).toEqual({});
  });
  it('plays a new song with recorded instruments, and the desk knows they are in stereo', () => {
    const p = song(newPerformance(3));
    expect(soundsOf(p).keys).toMatchObject({ type: 'samples', set: 'grand-salamander' });
    expect(deskOf(p).stereo).toContain('keys');
    expect(recordedFor({ ...p.performance!, channels: { keys: { set: 'old' } } }, 'keys', 'piano')).toBeNull();
  });
  it('never touches what is written', () => {
    const p = song(newPerformance(3)), arr = renderArrangement(p), was = structuredClone(arr.notes);
    performed(arr);
    expect(arr.notes).toEqual(was);
    expect(performed(performed(arr))).toBe(performed(arr));
  });
  it('is the same every time for one seed, and another for the next', () => {
    const p = song(newPerformance(3));
    expect(heard(structuredClone(p))).toEqual(heard(p));
    expect(heard({ ...p, performance: newPerformance(4) })).not.toEqual(heard(p));
  });
  it('plays as written without the human touch, with what the song, a channel, a section or a note says', () => {
    const base = song(newPerformance(3)), on = base.sections[0].id, perf = base.performance!;
    const still = (p: Project) => heard(p).filter((n) => n.channel === 'keys' && n.tick < base.sections[0].bars! * 1920).every((n) => n.play?.shift === 0 && Math.abs(n.vel - 80 / 127) < 1e-9);
    expect(still(base)).toBe(false);
    expect(still({ ...base, playback: { ...base.playback, humanize: false } })).toBe(true);
    expect(still({ ...base, performance: { ...perf, channels: { keys: { params: { human: 0 } } } } })).toBe(true);
    expect(still({ ...base, performance: { ...perf, sections: { [on]: 0 } } })).toBe(true);
    expect(still({ ...base, sections: base.sections.map((s) => ({ ...s, notes: { keys: s.notes.keys.map((n) => ({ ...n, human: 0 })) } })) })).toBe(true);
  });
  it('keeps every written note and its pitch', () => {
    const p = song(newPerformance(9)), a = renderArrangement(p).notes.filter((n) => n.channel === 'keys'), b = heard(p).filter((n) => n.channel === 'keys' && !n.play?.noise);
    expect(b.map((n) => `${n.tick}:${n.pitch}`).sort()).toEqual(a.map((n) => `${n.tick}:${n.pitch}`).sort());
  });
  it('plays only the channel that changed again, and everything else just as it was', () => {
    const p = song(newPerformance(5)), before = heard(p), key = p.sections[0].id;
    const moved = { ...p, sections: p.sections.map((s) => (s.id === key ? { ...s, notes: { keys: s.notes.keys.map((n, i) => (i ? n : { ...n, pitch: n.pitch + 1 })) } } : s)) };
    const after = heard(moved), others = (l: readonly PerformedNote[]) => l.filter((n) => n.channel !== 'keys');
    expect(others(after).every((n, i) => n === others(before)[i])).toBe(true);
    expect(after.filter((n) => n.channel === 'keys')).not.toEqual(before.filter((n) => n.channel === 'keys'));
    expect(heard(structuredClone(p))).toEqual(before);
  });
});

describe('an older song in which one instrument was changed', () => {
  it('leaves every other channel exactly as it was written, loosened up by playback as before', () => {
    const p = song({ ...newPerformance(5), song: { set: 'old', params: { human: 0 } }, channels: { keys: { set: 'grand-salamander' } } });
    const raw = renderArrangement(p).notes, now = heard(p);
    for (const n of now) if (n.channel !== 'keys') expect(n.play).toBeUndefined();
    const plain = (l: readonly PerformedNote[]) => l.filter((n) => n.channel !== 'keys').map((n) => [n.channel, n.tick, n.pitch, n.dur, n.vel]).sort();
    expect(plain(now)).toEqual(plain(raw));
    expect(now.filter((n) => n.channel !== 'keys').length).toBeGreaterThan(0);
  });
});
