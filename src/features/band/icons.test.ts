import { describe, expect, it } from 'vitest';
import { TRACK_INSTRUMENT_IDS } from '../../audio/presets';
import { newAudioTrack } from '../../state/clips';
import { emptyProject, newTrack, setLook, startBand, type Project } from '../../state/project';
import { iconFor, iconOf } from './icons';

describe('the drawing of a track', () => {
  it('follows from the words in the name of its sound', () => {
    const words: Record<string, string | null> = { 'Grand piano': 'keys', 'Synth bass': 'bass', 'Bass drum': 'drums', Ukulele: 'guitar', 'String ensemble': 'strings', Vibraphone: 'mallet', 'Lead vocal': 'voice', 'Take 3': null };
    for (const [name, icon] of Object.entries(words)) expect([name, iconFor(name)]).toEqual([name, icon]);
    const of = (id: (typeof TRACK_INSTRUMENT_IDS)[number]) => iconOf({ ...emptyProject(), tracks: [{ ...newTrack(id, 'A'), id: 'a' }] }, 'a');
    expect(Object.fromEntries(TRACK_INSTRUMENT_IDS.map((id) => [id, of(id)]))).toMatchObject({ piano: 'keys', 'guitar-clean': 'guitar', 'guitar-nylon': 'guitar', ukulele: 'guitar', strings: 'strings', bass: 'bass', synthbass: 'bass', organ: 'organ', vibraphone: 'mallet', pad: 'synth', lead: 'synth' });
  });
  it('can be chosen, and one from a later version is passed over', () => {
    const p: Project = { ...emptyProject(), tracks: [{ ...newTrack('piano', 'A'), id: 'a' }, { ...newAudioTrack('Take'), id: 'b' }] };
    expect([iconOf(p, 'a'), iconOf(p, 'b')]).toEqual(['keys', 'wave']);
    expect(iconOf(setLook(p, 'a', { icon: 'voice' }), 'a')).toBe('voice');
    expect(iconOf(setLook(p, 'a', { icon: 'theremin' }), 'a')).toBe('keys');
  });
});

describe('a band that begins a song', () => {
  it('has a progression to play, and leaves chords that are there alone', () => {
    const p = startBand(emptyProject()), chords = p.sections[p.activeSection].chords;
    expect(p.band).toEqual(['chords', 'bass', 'drums']);
    expect(chords.length).toBeGreaterThan(0);
    expect(startBand(p).sections).toBe(p.sections);
  });
});
