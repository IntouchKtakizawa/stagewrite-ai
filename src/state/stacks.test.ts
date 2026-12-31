// Folders and edits of several channels: one change each, nothing lost, and no other sound unless a bus is asked for.
import { describe, expect, it } from 'vitest';
import { mixLevels } from '../audio/mix';
import { busOf, newBus, removeBus, setOutput, stripOf } from './mixer';
import { channelOrder, channelVolume, newProject, newTrack, parseProject, setChannelVolume, setLook, type Project } from './project';
import {
  canStep, dissolve, duplicateMany, giveBus, hiddenIn, linkedWith, linkStack, makeStack, membersOf, moveTogether, newStack, ownBusOf, placeChannels, removeMany, restoreMany, setFader, setHidden, setMany, setVolumes, shownOrder, stackBus, stackOf, stepChannels, takeBus, updateStack,
} from './stacks';

const song = (): Project => ({ ...newProject(), tracks: ['a', 'b', 'c', 'd'].map((id) => ({ ...newTrack('piano', id), id })) });
const F = { id: 'f', name: 'Voices', colour: 2, closed: false };
const folder = (ids = ['b', 'd']) => makeStack(song(), ids, F);
const bus = (id = 'g') => ({ ...newBus(song(), 'Folder'), id });
const read = (p: Project) => parseProject(JSON.parse(JSON.stringify(p)))!;
const order = (p: Project) => shownOrder(p).join(' ');

describe('a folder', () => {
  it('gathers its tracks where the first of them is, without touching the sound, and is kept in the file', () => {
    const p = folder();
    expect(order(p)).toBe('chords bass drums a b d c');
    expect(channelOrder(p)).toEqual(shownOrder(p));
    expect(p.tracks.map((t) => t.id)).toEqual(['a', 'b', 'd', 'c']);
    expect(mixLevels(p)).toEqual(mixLevels(song()));
    expect(read(p).stacks).toEqual([F]);
    expect(membersOf(read(p), 'f')).toEqual(['b', 'd']);
  });
  it('takes in channels of the band, and tracks out of another folder', () => {
    const p = makeStack(folder(), ['drums', 'd'], { ...F, id: 'h' });
    expect(membersOf(p, 'h')).toEqual(['drums', 'd']);
    expect(membersOf(p, 'f')).toEqual(['b']);
    // An empty folder is gone.
    expect(makeStack(p, ['b'], { ...F, id: 'i' }).stacks.map((s) => s.id)).toEqual(['h', 'i']);
  });
  it('shows tracks together even when the order in the file does not have them so', () => {
    const p = setLook({ ...song(), stacks: [F] }, 'a', { stack: 'f' });
    expect(order(setLook(p, 'c', { stack: 'f' }))).toBe('chords bass drums a c b d');
  });
  it('sends its tracks through a bus when it has one, and gives them back where they went', () => {
    const p = makeStack(song(), ['b', 'd'], F, bus());
    expect(stackBus(p, p.stacks[0])?.id).toBe('g');
    expect(['a', 'b', 'c', 'd'].map((id) => stripOf(p, id).output)).toEqual(['master', 'g', 'master', 'g']);
    const more = placeChannels(p, ['a'], 'f', 'd');
    expect(order(more)).toBe('chords bass drums b a d c');
    expect(stripOf(more, 'a').output).toBe('g');
    const less = placeChannels(more, ['b'], null, null);
    expect(order(less)).toBe('chords bass drums a d c b');
    expect(stripOf(less, 'b').output).toBe('master');
    // The bus of the folder may go through another one.
    const deep = setOutput({ ...less, buses: [...less.buses, bus('top')] }, 'g', 'top');
    expect(stripOf(placeChannels(deep, ['a'], null, null), 'a').output).toBe('top');
    expect(stripOf(takeBus(deep, 'f'), 'd').output).toBe('top');
    expect(takeBus(deep, 'f').stacks[0]).not.toHaveProperty('bus');
    expect(busOf(takeBus(deep, 'f'), 'g')).toBeUndefined();
  });
  it('leaves another output alone when a track goes out of it', () => {
    const p = setOutput({ ...makeStack(song(), ['b', 'd'], F, bus()), buses: [bus(), bus('own')] }, 'b', 'own');
    expect(stripOf(placeChannels(p, ['b'], null, null), 'b').output).toBe('own');
  });
  it('gets a bus later, which takes its name and colour and follows them', () => {
    const p = giveBus(folder(), 'f', bus());
    expect(busOf(p, 'g')).toMatchObject({ name: 'Voices', colour: 2 });
    expect(busOf(updateStack(p, 'f', { name: 'Choir', colour: 5 }), 'g')).toMatchObject({ name: 'Choir', colour: 5 });
    // A bus that was removed in the mixer is not named any more once the song is read.
    expect(read(removeBus(p, 'g')).stacks).toEqual([F]);
  });
  it('comes apart without moving or rerouting anything', () => {
    const p = makeStack(song(), ['b', 'd'], F, bus()), q = dissolve(p, 'f');
    expect(q.stacks).toEqual([]);
    expect(order(q)).toBe(order(p));
    expect(q.strips).toBe(p.strips);
    expect(q.buses).toBe(p.buses);
    expect(stackOf(q, 'b')).toBeUndefined();
  });
});

describe('moving', () => {
  it('goes one step inside a folder, and one step over a whole folder', () => {
    const p = folder();
    expect(order(stepChannels(p, ['b'], 1))).toBe('chords bass drums a d b c');
    expect(canStep(p, ['b'], -1)).toBe(false);
    expect(canStep(p, ['d'], 1)).toBe(false);
    expect(order(stepChannels(p, ['a'], 1))).toBe('chords bass drums b d a c');
    expect(order(stepChannels(p, ['c'], -1))).toBe('chords bass drums a c b d');
    expect(stackOf(stepChannels(p, ['c'], -1), 'c')).toBeUndefined();
    const up = stepChannels(p, ['b', 'd'], -1, true);
    expect(order(up)).toBe('chords bass drums b d a c');
    expect(membersOf(up, 'f')).toEqual(['b', 'd']);
  });
  it('moves several together and passes over hidden ones', () => {
    const p = setHidden(song(), ['b'], true);
    expect(order(stepChannels(p, ['a'], 1))).toBe('chords bass drums b c a d');
    expect(order(placeChannels(song(), ['chords', 'c'], null, 'b'))).toBe('bass drums a chords c b d');
    expect(order(placeChannels(song(), ['b', 'c'], null, 'b'))).toBe('chords bass drums a b c d');
  });
  it('is no change when it leads nowhere', () => {
    const p = folder(), s = song();
    expect(placeChannels(p, ['b'], 'f', 'd')).toBe(p);
    expect(placeChannels(s, ['a'], null, 'b')).toBe(s);
    expect(stepChannels(s, ['chords'], -1)).toBe(s);
  });
});

describe('several at once', () => {
  it('deletes tracks, band and buses, and brings them back with their folder and connections', () => {
    const p = makeStack(song(), ['drums', 'b', 'd'], F, bus()), ids = [...membersOf(p, 'f'), ...ownBusOf(p, 'f')], gone = removeMany(p, ids);
    expect(ids).toEqual(['drums', 'b', 'd', 'g']);
    expect(order(gone)).toBe('chords bass a c');
    expect([gone.stacks, gone.buses]).toEqual([[], []]);
    const back = restoreMany(gone, p, ids);
    expect(order(back)).toBe(order(p));
    expect(back.stacks).toEqual(p.stacks);
    expect(back.strips).toEqual(p.strips);
    expect(back.looks).toEqual(p.looks);
  });
  it('keeps the bus of a deleted folder when something else uses it', () => {
    expect(ownBusOf(setOutput(makeStack(song(), ['b'], F, bus()), 'a', 'g'), 'f')).toEqual([]);
  });
  it('mutes, solos and hides all of them, and copies each beside itself', () => {
    const muted = setMany(song(), ['drums', 'a'], 'mute', true);
    expect([muted.playback.mute.drums, muted.tracks[0].mute, muted.tracks[1].mute]).toEqual([true, true, false]);
    expect(setMany(muted, ['drums', 'a'], 'mute', true)).toBe(muted);
    const hidden = setHidden(song(), ['bass', 'c'], true);
    expect(hiddenIn(hidden)).toEqual(['bass', 'c']);
    expect(mixLevels(hidden)).toEqual(mixLevels(song()));
    expect(setHidden(hidden, ['bass', 'c'], false).looks).toEqual({});
    const copied = duplicateMany(folder(), new Map([['b', 'b2'], ['d', 'd2']]));
    expect(order(copied)).toBe('chords bass drums a b b2 d d2 c');
    expect(membersOf(copied, 'f')).toEqual(['b', 'b2', 'd', 'd2']);
  });
  it('moves levels by the same number of decibels', () => {
    let p = setChannelVolume(setChannelVolume(song(), 'a', 0.8), 'b', 0.2);
    p = setVolumes(p, ['a', 'b', 'c'], 'a', 0.4);
    expect(channelVolume(p, 'a')).toBeCloseTo(0.4);
    expect(channelVolume(p, 'b')).toBeCloseTo(0.1);
    expect(channelVolume(p, 'c')).toBeCloseTo(0.4);
    expect(channelVolume(p, 'd')).toBeCloseTo(0.8);
  });
  describe('with its faders tied together', () => {
    const tied = () => linkStack([['b', 0.4], ['d', 0.2]].reduce((p, [id, v]) => setChannelVolume(p, id as string, v as number), folder()), 'f', true);
    const both = (p: Project) => [channelVolume(p, 'b'), channelVolume(p, 'd')];
    it('is kept with the song, and can be undone', () => { expect(read(tied()).stacks).toEqual([{ ...F, linked: true }]); expect(linkStack(tied(), 'f', false).stacks).toEqual([F]); const p = tied(); expect(linkStack(p, 'f', true)).toBe(p); });
    it('finds what moves with a fader, and only for folders that are tied', () => { expect(linkedWith(tied(), ['d']).sort()).toEqual(['b', 'd']); expect(linkedWith(tied(), ['a'])).toEqual(['a']); expect(linkedWith(folder(), ['d'])).toEqual(['d']); });
    it('moves by the same number of decibels and leaves the rest alone', () => { const p = moveTogether(tied(), ['b', 'd'], 'd', 0.1); expect(both(p)[0]).toBeCloseTo(0.2); expect(both(p)[1]).toBeCloseTo(0.1); expect(channelVolume(p, 'a')).toBe(channelVolume(tied(), 'a')); });
    it('goes for one fader, one that is chosen with others, and not for a folder that is not tied', () => { expect(both(setFader(tied(), ['d'], 'd', 0.1))[0]).toBeCloseTo(0.2); const p = setFader(tied(), ['a', 'd'], 'a', 0.4); expect(both(p)[0]).toBeCloseTo(0.2); expect(both(p)[1]).toBeCloseTo(0.1); expect(both(setFader(linkStack(tied(), 'f', false), ['d'], 'd', 0.1))).toEqual([0.4, 0.1]); });
    it('stops all of them when the loudest is at full level', () => { const [b, d] = both(moveTogether(tied(), ['b', 'd'], 'd', 1)); expect(b).toBeCloseTo(1); expect(d).toBeCloseTo(0.5); });
    it('finds the old balance again after silence, also when the song was saved meanwhile', () => {
      const low = read(moveTogether(tied(), ['b', 'd'], 'b', 0)); expect(Math.max(...both(low))).toBeLessThan(0.001);
      const [b, d] = both(moveTogether(low, ['b', 'd'], 'b', 0.4)); expect(b).toBeCloseTo(0.4); expect(d).toBeCloseTo(0.2);
    });
    it('leaves a track that is silent as it is', () => { const p = setChannelVolume(tied(), 'd', 0); expect(both(moveTogether(p, ['b', 'd'], 'b', 0.8))).toEqual([0.8, 0]); expect(both(moveTogether(p, ['b', 'd'], 'd', 0.5))).toEqual([0.4, 0.5]); });
  });
  it('names a new folder so that it can be told apart', () => {
    expect(newStack({ stacks: [{ ...F, name: 'Folder' }] }).name).toBe('Folder 2');
  });
});
