import { fitOf, near, typed, wordsOf } from './words';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addTrack, emptyProject, newProject, newTrack } from '../state/project';
import { addBus, addInserts, masterReset } from '../state/mixer';
import { newInsert } from '../audio/fx/registry';
import type { Command } from './commands';
import { findCommands } from './find';
import { hiddenUse, listed, silenceIn } from './hidden';
import { EDITORS, levelOfCommand, shows, WORDS } from './levels';

const KEY = 'sw3:workspace';
let kept: Record<string, string>;
beforeEach(() => {
  kept = {};
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => { kept[k] = v; } });
  vi.resetModules();
});
const studio = async (workspace?: object) => { if (workspace) kept[KEY] = JSON.stringify(workspace); return import('./studio'); };

describe('the level of a browser', () => {
  it('is Advanced for whoever has a workspace from before', async () => { expect((await studio({ mode: 'studio', editor: 'mixer' })).getUi().level).toBe('advanced'); });
  it('is Advanced for whoever has songs but no workspace', async () => {
    const s = await studio(); s.settleLevel(true, false);
    expect(s.getUi()).toMatchObject({ level: 'advanced', mode: 'studio', fresh: 'chords' });
  });
  it('is Simple on a first visit, which begins with the first screen', async () => {
    const s = await studio(); expect(s.firstVisit()).toBe(true); s.settleLevel(false, false);
    expect(s.getUi()).toMatchObject({ level: 'simple', mode: 'start', fresh: 'empty' });
    expect(JSON.parse(kept[KEY])).toMatchObject({ level: 'simple' });
  });
  it('goes straight to a shared song', async () => { const s = await studio(); s.settleLevel(false, true); expect(s.getUi()).toMatchObject({ level: 'simple', mode: 'studio' }); });
  it('comes back as it was chosen, and nonsense does not', async () => {
    expect((await studio({ level: 'studio' })).getUi().level).toBe('studio');
    vi.resetModules();
    expect((await studio({ level: 'expert', inspectorWidth: 9999, side: 'chords', editor: 'chords' })).getUi()).toMatchObject({ level: 'advanced', inspectorWidth: 480, side: null });
  });
});

describe('what a level hides', () => {
  it('shows the nearest editor and remembers the one that was open', async () => {
    const s = await studio({ level: 'advanced', editor: 'mixer' });
    s.setUi({ level: 'simple' });
    expect(s.visibleEditor(s.getUi())).toBe('chords');
    s.setUi({ clipIds: new Set(['a']) });
    expect(s.visibleEditor(s.getUi())).toBe('audio');
    s.setUi({ level: 'studio' });
    expect(s.visibleEditor(s.getUi())).toBe('mixer');
  });
  it('comes up when it is asked for, with a way back', async () => {
    const s = await studio({ level: 'simple', editor: 'piano' }), said: { text: string; back?: () => void }[] = [];
    s.connectLevels((text, action) => { said.push({ text, back: action?.run }); });
    s.showEditor('mixer');
    expect(s.getUi()).toMatchObject({ level: 'studio', editor: 'mixer' });
    expect(said).toHaveLength(1); expect(said[0].text).toContain('Studio');
    said[0].back!();
    expect(s.getUi()).toMatchObject({ level: 'simple', editor: 'piano' });
    s.setUi({ insertId: 'x' });
    expect(s.getUi().level).toBe('studio');
  });
  it('never lowers a level, and says nothing when there is nothing to raise', async () => {
    const s = await studio({ level: 'advanced' }), tell = vi.fn(); s.connectLevels(tell);
    s.showEditor('mixer'); s.raiseLevel('studio', 'x');
    expect(s.getUi().level).toBe('advanced'); expect(tell).not.toHaveBeenCalled();
  });
});

it('two editors are never the same one', async () => {
  const s = await studio({ level: 'advanced', editor: 'chords', side: 'mixer' });
  s.setUi({ editor: 'mixer' });
  expect(s.getUi()).toMatchObject({ editor: 'mixer', side: 'chords' });
  s.setUi({ side: 'mixer' });
  expect(s.getUi().side).toBeNull();
});

describe('what a song uses out of sight', () => {
  it('is nothing in a new song', () => { expect(hiddenUse(newProject(), 'simple')).toBeNull(); expect(hiddenUse(emptyProject(), 'simple')).toBeNull(); });
  it('is named, with the level that has all of it', () => {
    const t = newTrack('piano', 'Keys'), p = addBus(addInserts(addTrack(newProject(), t), t.id, [newInsert('reverb')]), { id: 'b', name: 'Room', colour: 1, volume: 1, pan: 0, mute: false, solo: false });
    expect(hiddenUse(p, 'simple')).toEqual({ names: ['effects', 'buses'], level: 'advanced' });
    expect(hiddenUse(p, 'studio')).toEqual({ names: ['buses'], level: 'advanced' });
    expect(hiddenUse(p, 'advanced')).toBeNull();
    expect(listed(['a', 'b', 'c'])).toBe('a, b and c');
  });
});

describe('what keeps a song from being heard', () => {
  const p = newProject(), room = { id: 'room', name: 'Room', colour: 1, volume: 1, pan: 0, mute: false, solo: false };
  const fed = (bus: object, by: 'send' | 'output') => ({ ...p, buses: [{ ...room, ...bus }], strips: { chords: { inserts: [], sends: by === 'send' ? [{ bus: 'room', level: 0.5, pre: false }] : [], output: by === 'send' ? 'master' : 'room' } } });
  it.each([['send', { mute: true }], ['output', { mute: true }], ['send', { volume: 0 }], ['output', { volume: 0 }]] as const)('a bus fed by a %s with %o', (by, bus) => {
    const song = fed(bus, by), found = silenceIn(song, 'simple')!;
    expect(found.text).toContain('Room');
    expect(found.fix(song).buses).toEqual([room]);
    expect(silenceIn(found.fix(song), 'simple')).toBeNull();
    expect(silenceIn(song, 'studio')).toBeNull();
  });
  it('says nothing of a bus that nothing goes through', () => { expect(silenceIn({ ...p, buses: [{ ...room, mute: true }] }, 'simple')).toBeNull(); });
  it('gives the master its own level back', () => { const low = { ...p, master: { ...p.master, volume: 0 } }; expect(silenceIn(low, 'simple')!.fix(low).master.volume).toBe(masterReset(low)); });
});

describe('finding commands', () => {
  const c = (id: string, label: string, more: Partial<Command> = {}): Command => ({ id, label, menu: 'View', run: () => {}, words: WORDS[id], level: levelOfCommand(id), ...more });
  const all = [c('find.effects', 'Add an effect to the track'), c('view.mixer', 'Mixer'), c('view.master', 'Mastering'), c('edit.undo', 'Undo', { enabled: false, why: 'nothing to undo' }), c('song.undoable', 'Undo everything')];
  it.each([['reverb', 'find.effects'], ['mixer', 'view.mixer'], ['lufs', 'view.master'], ['mast', 'view.master']])('%s', (q, id) => { expect(findCommands(all, q)[0].id).toBe(id); });
  it('puts what cannot be used now last, and does not leave it out', () => { expect(findCommands(all, 'undo').map((x) => x.id)).toEqual(['song.undoable', 'edit.undo']); });
  it.each([
    ['save', 'find.save'], ['tempo', 'find.tempo'], ['bpm', 'find.tempo'], ['rename track', 'song.trackrename'], ['snap', 'view.snap'], ['dark mode', 'view.theme'], ['time signature', 'song.length'],
    ['delete', 'edit.delete'], ['delete track', 'song.trackdelete'], ['tempoo', 'find.tempo'], ['mastring', 'view.master'],
  ])('%s, in Simple', (q, id) => {
    const more = [...all, c('find.save', 'Save a version (songs save by themselves)…'), c('find.tempo', 'Tempo of the song…'), c('song.tempo', 'Change tempo at the playhead…'), c('song.trackrename', 'Rename track: Drums'), c('song.trackdelete', 'Delete track: Drums'), c('song.freeze', 'Freeze track: Drums'),
      c('song.delete', 'Delete section'), c('edit.delete', 'Delete'), c('view.snap', 'Snap to the grid'), c('view.theme', 'Theme'), c('song.length', 'Length, metre and key…')];
    expect(findCommands(more, q, 'simple')[0]?.id).toBe(id);
  });
  it('leaves out what only has the letters somewhere in a word', () => {
    const some = [c('a', 'Lyrics'), c('b', 'Play'), c('d', 'Display settings')];
    expect(findCommands(some, 'play').map((x) => x.id)).toEqual(['b']);
    expect(findCommands(some, 'splay').map((x) => x.id)).toEqual(['d']);
  });
  it('reads British, American and hyphenated spelling as one, and forgives one slip', () => {
    expect([...'normalise,normalize,normaliz'.split(',')].map((w) => fitOf(typed(w)[0], wordsOf('Normalise')))).toEqual(['start', 'start', 'start']);
    expect(['colour', 'color', 'colou'].map((w) => fitOf(typed(w)[0], wordsOf('Colour of the track')))).toEqual(['start', 'start', 'start']);
    expect(['autotune', 'auto-tune', 'tune'].map((w) => fitOf(typed(w)[0], wordsOf('Auto-tune')))).toEqual(['start', 'start', 'start']);
    expect([near('reverb', 'revreb'), near('reverb', 'reverbb'), near('reverb', 'reveb'), near('reverb', 'rebound')]).toEqual([true, true, true, false]);
  });
  it('knows no words for nothing', () => { expect(findCommands(all, 'xyzzy')).toEqual([]); });
});

it('every editor has one level and one place', () => {
  expect(new Set(EDITORS.map((e) => e.id)).size).toBe(11);
  expect(EDITORS.filter((e) => shows('simple', e.level)).map((e) => e.id)).toEqual(['chords', 'piano', 'drums', 'lyrics', 'audio', 'play', 'generate']);
});
