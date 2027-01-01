import { describe, expect, it } from 'vitest';
import { newTrack } from '../../state/project';
import { patchOf } from '../library/assign';
import { LIBRARY } from '../library/catalogue';
import { PRESETS, SOUNDS } from './presets';
import { programOfPreset, soundOf } from './programs';

const sound = (id: string) => soundOf({ ...newTrack('piano', 'Part'), patch: SOUNDS.find((s) => s.id === id)!.patch });

describe('the sound of a track in files for other programs', () => {
  it('is known for every built-in sound', () => {
    expect(PRESETS.filter((p) => programOfPreset(p.id) === undefined).map((p) => p.id)).toEqual([]);
    // Only pianos are written as pianos.
    expect(PRESETS.filter((p) => programOfPreset(p.id) === 0 && !p.tags.includes('piano')).map((p) => p.id)).toEqual([]);
  });
  it.each([['horn', 60], ['violin', 40], ['viola', 41], ['cello', 42], ['contrabass', 43], ['flute', 73], ['oboe', 68], ['clarinet-bass', 71], ['bassoon', 70], ['trumpet', 56], ['trumpet-muted', 59], ['trombone', 57], ['tuba', 58], ['timpani', 47], ['harp', 46], ['choir-ah', 52], ['celesta', 8], ['tubular-bells', 14], ['harpsi-single', 6], ['bass-upright', 32], ['piano-felt', 0], ['pad-warm', 89], ['perc-taiko', 116]])('is the instrument itself: %s', (id, program) => {
    expect(sound(id)).toEqual({ name: SOUNDS.find((s) => s.id === id)!.name, program });
  });
  it('is that of the band where no other sound is chosen, and drums for a kit', () => {
    expect(soundOf(newTrack('strings'))).toEqual({ name: 'String ensemble', program: 48 });
    expect(sound('kit-studio')).toEqual({ name: 'Dry studio', program: null });
    expect(sound('recorded-epiano')).toEqual({ name: 'Recorded electric piano', program: 4 });
    expect(sound('recorded-guitar')).toEqual({ name: 'Recorded clean guitar', program: 27 });
    expect(sound('kit-recorded').program).toBeNull();
  });
  it('is the one that recorded instruments say themselves, and drums for what lies on the keys of a kit', () => {
    const set = (id: string) => soundOf({ ...newTrack('piano', 'Part'), patch: patchOf(id) });
    expect(set('trumpet')).toEqual({ name: 'Trumpet', program: 56 });
    expect(set('guitar-nylon').program).toBe(24);
    for (const i of LIBRARY) expect(set(i.id).program, i.id).toBe(i.family === 'drums' || i.id === 'percussion' ? null : i.gm);
  });
});
