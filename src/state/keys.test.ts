import { describe, expect, it } from 'vitest';
import { chordChart } from '../features/io/chordChart';
import { makeNote } from '../music/notes';
import { withDeceptiveEnding } from '../views/learn';
import { namesIn, setSectionKey, transposeSection } from './keys';
import { emptySection, newProject, setPart, transposeSong, type Project } from './project';

/** Two sections in C: the melody on one track, one hit on a drum track. */
function song(): Project {
  const p = newProject(), [melody] = p.tracks;
  const q: Project = {
    ...p, tonic: 0, mode: 'major', tracks: [melody, { ...melody, id: 'kit', name: 'Kit', kind: 'drum' }],
    sections: ['Verse', 'Chorus'].map((name) => ({ ...emptySection(name, 1), chords: [{ id: `${name}1`, root: 10, quality: '' as const, beats: 4 }] })),
  };
  return [0, 1].reduce((x, i) => setPart(setPart(x, i, melody.id, [makeNote({ pitch: 60, start: 0, dur: 480, vel: 90 })]), i, 'kit', [makeNote({ pitch: 36, start: 0, dur: 120, vel: 90 })]), q);
}
const pitch = (p: Project, i: number, t = p.tracks[0].id) => p.sections[i].notes[t][0].pitch;
const E_FLAT = { tonic: 3, mode: 'major' as const };

describe('the key of a section', () => {
  it('can be set alone, or with its music moved along, and drums never move', () => {
    const p = song(), only = setSectionKey(p, 1, E_FLAT), moved = setSectionKey(p, 1, E_FLAT, 3);
    expect(only.sections[1]).toMatchObject({ key: E_FLAT, chords: p.sections[1].chords });
    expect(pitch(only, 1)).toBe(60);
    expect(moved.sections[1]).toMatchObject({ key: E_FLAT, chords: [{ root: 1 }] });
    expect([pitch(moved, 1), pitch(moved, 1, 'kit')]).toEqual([63, 36]);
    expect([moved.sections[0], moved.tonic]).toEqual([p.sections[0], 0]);
  });
  it('goes back to that of the song, and setting what it already is changes nothing', () => {
    const p = song(), own = setSectionKey(p, 1, E_FLAT);
    expect('key' in setSectionKey(own, 1, null).sections[1]).toBe(false);
    expect(setSectionKey(own, 1, E_FLAT)).toBe(own);
    expect(setSectionKey(p, 1, null)).toBe(p);
  });
  it('moves with the song and with its section', () => {
    const own = setSectionKey(song(), 1, E_FLAT), up = transposeSong(own, 2);
    expect([up.tonic, up.sections[1].key, 'key' in up.sections[0]]).toEqual([2, { tonic: 5, mode: 'major' }, false]);
    expect([pitch(up, 0), pitch(up, 1), pitch(up, 0, 'kit')]).toEqual([62, 62, 36]);
    const one = transposeSection(own, 1, -4);
    expect([one.tonic, one.sections[1].key]).toEqual([0, { tonic: 11, mode: 'major' }]);
    expect([pitch(one, 1), pitch(one, 1, 'kit')]).toEqual([56, 36]);
  });
  it('names chords, and what is asked for in Settings holds', () => {
    const p = setSectionKey(song(), 1, { tonic: 4, mode: 'major' }), auto = { flats: false, spell: { tonic: 0, mode: 'major' as const } };
    expect(namesIn(p, p.sections[1], auto)).toEqual({ key: p.sections[1].key, flats: false, spell: p.sections[1].key });
    expect(namesIn(p, p.sections[1], { flats: true, spell: undefined })).toMatchObject({ flats: true, spell: undefined });
    expect(namesIn(p, p.sections[0], auto)).toMatchObject(auto);
  });
  it('is written in the chart where it changes, with numerals counted from it', () => {
    const text = chordChart(setSectionKey(song(), 1, E_FLAT, 0), false, { tonic: 0, mode: 'major' }).split('\n');
    const chorus = text.indexOf('[Chorus] Eb Major');
    expect(chorus).toBeGreaterThan(0);
    expect(text.slice(chorus + 1, chorus + 3).map((x) => x.trim())).toEqual([expect.stringContaining('Bb'), 'V']);
  });
  it('decides what a tip writes', () => {
    expect(withDeceptiveEnding(setSectionKey(song(), 1, E_FLAT), 1).sections[1].chords[0].root).toBe(0);
  });
});
