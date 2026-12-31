import { describe, expect, it } from 'vitest';
import { renderArrangement } from '../audio/arrange';
import { DAW_LIMITS, newClip } from './daw';
import { duplicateTrack, newProject } from './project';
import { addRecording } from './recording';
import { LIMITS, MAX_SONG_TICKS, parseProject, sectionTicks } from './schema';

const raw = (over: object) => ({ ...JSON.parse(JSON.stringify(newProject())), ...over });
const track = (id: string) => ({ id, name: 'T', instrument: 'piano' });

describe('files that ask for too much', () => {
  it('ignores notes placed beyond any section', () => {
    const p = parseProject(raw({ tracks: [track('t')], sections: [{ id: 's', name: 'A', bars: 1, notes: { t: [{ pitch: 60, start: 1e9, dur: 10 }, { pitch: 60, start: 0, dur: 1e12 }] } }] }))!;
    expect(p.sections[0].notes.t).toHaveLength(1);
    expect(p.sections[0].notes.t[0].dur).toBeLessThan(MAX_SONG_TICKS);
  });
  it('drops repeats, and nothing else, from a song that would last for days', () => {
    const sections = Array.from({ length: LIMITS.sections }, (_, i) => ({ id: `s${i}`, name: 'A', bars: LIMITS.bars, repeat: 16, chords: [] }));
    const p = parseProject(raw({ sections }))!;
    expect(p.sections).toHaveLength(LIMITS.sections);
    expect(p.sections.reduce((n, s) => n + sectionTicks(s, p.timeSig) * s.repeat, 0)).toBeLessThanOrEqual(MAX_SONG_TICKS);
    const t = performance.now();
    renderArrangement(p);
    expect(performance.now() - t).toBeLessThan(5000);
  });
  it('refuses one that is still too long without repeats', () => {
    const sections = Array.from({ length: LIMITS.sections }, (_, i) => ({ id: `s${i}`, name: 'A', bars: LIMITS.bars, repeat: 16, chords: [] }));
    expect(parseProject(raw({ sections, timeSig: { num: 16, den: 2 } }))).toBeNull();
  });
  it('leaves a long but real song alone', () => {
    const sections = Array.from({ length: 40 }, (_, i) => ({ id: `s${i}`, name: 'A', bars: 32, repeat: 8, chords: [] }));
    expect(parseProject(raw({ sections }))!.sections.every((s) => s.repeat === 8)).toBe(true);
  });
  it('gives a new id to a track named like a built-in property', () => {
    for (const id of ['constructor', '__proto__', 'toString']) {
      const p = parseProject(raw({ tracks: [track(id)], sections: [{ id: 's', name: 'A', bars: 1 }] }))!;
      expect(p.tracks[0].id).not.toBe(id);
      expect(() => renderArrangement(p)).not.toThrow();
    }
  });
});

describe('edits that would go over what a song can hold', () => {
  const full = (clips: number) => parseProject(raw({ tracks: [{ ...track('t'), kind: 'audio' }], clips: Array.from({ length: clips }, (_, i) => newClip({ trackId: 't', name: 'x', asset: 'a'.repeat(32), start: i * 1000, length: 0.1 })) }))!;
  it('are left alone, because the newest work would be cut off when the song is opened next', () => {
    const p = full(DAW_LIMITS.clips / 2 + 1), whole = full(DAW_LIMITS.clips);
    expect(p.clips).toHaveLength(DAW_LIMITS.clips / 2 + 1);
    expect(duplicateTrack(p, 't')).toBe(p);
    expect(addRecording(whole, [newClip({ trackId: 't', name: 'y', asset: 'b'.repeat(32), start: 9e6, length: 1 })])).toBe(whole);
  });
});
