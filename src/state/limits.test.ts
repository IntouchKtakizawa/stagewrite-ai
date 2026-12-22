import { describe, expect, it } from 'vitest';
import { renderArrangement } from '../audio/arrange';
import { newProject } from './project';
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
