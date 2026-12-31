// Every channel can be deleted, the ones the band plays too, and nothing brings one back by itself.
import { describe, expect, it } from 'vitest';
import { renderArrangement } from '../audio/arrange';
import { buildMidi } from '../audio/midi';
import { mixLevels } from '../audio/mix';
import { stemsOf } from '../audio/stems';
import { newInsert } from '../audio/fx/registry';
import { listChannels } from '../features/band/channels';
import { hasStrip, mixerOrder } from './mixer';
import { writeOut } from './writeOut';
import {
  addBand, addSection, channelCount, decodeShare, encodeShare, needBand, playedForYou, silentChords, updateSection, withChords, addTrack, BAND_CHANNELS, channelOrder, duplicateTrack, emptyProject, moveChannels, moveTrack, newProject, newTrack, parseProject, playbackForGenre, removeChannels, removeSection,
  restoreChannels, setLook, setTimeSignature, transposeSong, updatePlayback, type Project,
} from './project';

const song = (): Project => {
  const p = newProject(), tracks = ['a', 'b', 'c'].map((id) => ({ ...newTrack('piano', id), id }));
  return { ...p, tracks, sections: [{ ...p.sections[0], notes: { a: [{ id: 'n', pitch: 60, start: 0, dur: 480, vel: 90 }] }, controls: { a: [{ tick: 0, control: 64, value: 1 }] } }] };
};
const playing = (p: Project) => [...new Set(renderArrangement(p).notes.map((n) => n.channel))].sort();

describe('deleting channels', () => {
  it.each(BAND_CHANNELS)('takes %s out of what is heard, shown and exported', (id) => {
    const p = removeChannels(song(), [id]), arr = renderArrangement(p);
    expect(playing(p)).toEqual(['a', ...BAND_CHANNELS.filter((c) => c !== id)].sort());
    expect(listChannels(p).map((c) => c.id)).not.toContain(id);
    expect(mixerOrder(p)).not.toContain(id);
    expect(hasStrip(p, id)).toBe(false);
    expect(stemsOf(p, arr, 'tracks').map((s) => s.id)).not.toContain(id);
    expect(buildMidi(arr, p).length).toBeLessThan(buildMidi(renderArrangement(song()), song()).length);
  });
  it('leaves an empty project when everything goes, and it survives being saved', () => {
    const p = removeChannels(song(), ['chords', 'bass', 'drums', 'a', 'b', 'c']);
    expect(listChannels(p)).toEqual([]);
    expect(playing(p)).toEqual([]);
    expect(p.sections[0].notes).toEqual({});
    expect(p.sections[0].controls).toBeUndefined();
    expect(channelOrder(parseProject(JSON.parse(JSON.stringify(p)))!)).toEqual([]);
  });
  it('is not undone by a new genre, metre, key or section', () => {
    let p = removeChannels(song(), BAND_CHANNELS);
    p = updatePlayback(p, playbackForGenre('jazz', p.playback));
    p = addSection(transposeSong(setTimeSignature(p, { num: 3, den: 4 }), 2));
    expect(p.band).toEqual([]);
    expect(playing(p)).toEqual(['a']);
  });
  it('takes effects, lines and freezes along, and lets go of the solo', () => {
    let p: Project = { ...song(), strips: { drums: { inserts: [newInsert('eq3')], sends: [], output: 'master' } }, freezes: { drums: { asset: 'f', seconds: 1 } }, automation: [{ id: 'l', channel: 'drums', target: 'volume', on: true, points: [] }] };
    p = setLook({ ...p, playback: { ...p.playback, solo: { ...p.playback.solo, drums: true } } }, 'drums', { name: 'Kit' });
    const gone = removeChannels(p, ['drums']);
    expect([gone.strips, gone.freezes, gone.automation, gone.looks]).toEqual([{}, {}, [], {}]);
    expect(Object.values(mixLevels(gone)).some((m) => m.silent)).toBe(false);
    const back = restoreChannels(gone, p, ['drums']);
    expect(back).toMatchObject({ band: BAND_CHANNELS, strips: p.strips, automation: p.automation, looks: p.looks });
    expect(back.playback.solo.drums).toBe(true);
  });
  it('gives back several at once with their notes, pedals and places', () => {
    const p = moveChannels(song(), new Set(['b']), 0), gone = removeChannels(p, ['a', 'chords', 'b']);
    expect(channelOrder(gone)).toEqual(['bass', 'drums', 'c']);
    const back = restoreChannels(gone, p, ['a', 'chords', 'b']);
    expect(channelOrder(back)).toEqual(channelOrder(p));
    expect(back.sections).toEqual(p.sections);
  });
  it('an effect that a deleted channel moved finds it again', () => {
    const p: Project = { ...song(), strips: { a: { inserts: [{ ...newInsert('compressor'), side: 'drums' }], sends: [], output: 'master' } } };
    const gone = removeChannels(p, ['drums']);
    expect(restoreChannels(gone, p, ['drums']).strips.a.inserts[0].side).toBe('drums');
  });
  it('adds a channel of the band only when asked, ready to be heard', () => {
    const p = emptyProject();
    expect(channelOrder(p)).toEqual([]);
    expect(p.sections[0].chords).toEqual([]);
    const q = addBand(updatePlayback(p, { drumsOn: false }), 'drums');
    expect(channelOrder(q)).toEqual(['drums']);
    expect(playing(q)).toEqual(['drums']);
  });
  it('music that needs a channel of the band brings it, but never one that the user took out', () => {
    const chord = [{ id: 'c', root: 0, quality: '' as const, beats: 4 }], write = (p: Project) => withChords(p, updateSection(p, 0, (s) => ({ ...s, chords: [...s.chords, ...chord] })));
    const p = write(emptyProject());
    expect(playing(p)).toEqual(['chords']);
    expect(silentChords(p)).toBe(false);
    const bare = (q: Project) => updateSection(q, 0, (s) => ({ ...s, chords: [] }));
    const again = (q: Project) => parseProject(JSON.parse(JSON.stringify(q)))!;
    const gone = write(again(bare(removeChannels(p, ['chords']))));
    expect(gone.band).toEqual([]);
    expect(silentChords(gone)).toBe(true);
    // Asked for, undone, or written out: each is remembered as what it is.
    expect(playing(addBand(gone, 'chords'))).toEqual(['chords']);
    expect(addBand(gone, 'chords').gone).toBeUndefined();
    expect(restoreChannels(removeChannels(p, ['chords']), p, ['chords']).gone).toBeUndefined();
    expect(write(bare(writeOut(p, 'chords')!.project)).band).toEqual([]);
    expect(needBand(emptyProject(), 'drums').band).toEqual(['drums']);
    expect(needBand(removeChannels(p, ['chords']), 'drums').band).toEqual(['drums']);
    expect(needBand(removeChannels(song(), ['drums']), 'drums').band).toEqual(['chords', 'bass']);
    expect(decodeShare(encodeShare(gone))!.gone).toEqual(['chords']);
  });
  it('chords that were silent before are not given a track by the next one', () => {
    const p: Project = { ...song(), band: ['drums'] };
    expect(withChords(p, updateSection(p, 0, (s) => ({ ...s, chords: [...s.chords, ...s.chords] }))).band).toEqual(['drums']);
  });
  it('a new section has chords only where the whole band plays along', () => {
    expect(addSection(newProject()).sections[1].chords.length).toBeGreaterThan(0);
    const own = updateSection(emptyProject(), 0, (s) => ({ ...s, chords: [{ id: 'c', root: 0, quality: '' as const, beats: 4 }] }));
    expect(addSection(withChords(emptyProject(), own)).sections.map((s) => [s.chords.length, s.bars])).toEqual([[1, 8], [0, 8]]);
  });
  it('says what plays without notes of its own', () => {
    expect(playedForYou(song())).toBe('Chords, Bass and Drums are played for you.');
    expect(playedForYou(addBand(emptyProject(), 'drums'))).toBe('Drums is played for you.');
    expect(playedForYou(emptyProject())).toBe('');
    expect(channelCount(song())).toBe(6);
  });
  it('an empty song stays empty when sections are added and taken away', () => {
    const p = addSection(emptyProject());
    expect(p.sections.map((s) => s.chords.length)).toEqual([0, 0]);
    expect(removeSection(removeSection(p, 0), 0).sections.map((s) => s.chords.length)).toEqual([0]);
  });
});

describe('the order of channels', () => {
  it('is the band and then the tracks, until something is moved between them', () => {
    const p = song();
    expect(channelOrder(p)).toEqual(['chords', 'bass', 'drums', 'a', 'b', 'c']);
    const q = moveChannels(p, new Set(['drums', 'c']), 0);
    expect(channelOrder(q)).toEqual(['drums', 'c', 'chords', 'bass', 'a', 'b']);
    expect(q.tracks.map((t) => t.id)).toEqual(['c', 'a', 'b']);
    expect(listChannels(q).map((c) => c.id)).toEqual(channelOrder(q));
    expect(moveChannels(q, new Set(['drums', 'c']), 0)).toBe(q);
  });
  it('puts a copy right after its original and new tracks at the end', () => {
    const p = moveChannels(song(), new Set(['a']), 0);
    expect(channelOrder(duplicateTrack(p, 'a', 'a2'))).toEqual(['a', 'a2', 'chords', 'bass', 'drums', 'b', 'c']);
    expect(channelOrder(addTrack(p, { ...newTrack('piano'), id: 'z' })).at(-1)).toBe('z');
    expect(channelOrder(moveTrack(p, 0, 1))).toEqual(['chords', 'bass', 'drums', 'b', 'a', 'c']);
  });
});
