import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { newProject } from './project';
import { newClip } from './daw';
import type { Project } from './schema';

const store = new Map<string, string>();
const fakeStorage = (map: Map<string, string>) => ({
  getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); }, removeItem: (k: string) => { map.delete(k); },
  key: (i: number) => [...map.keys()][i] ?? null, get length() { return map.size; },
});
beforeEach(() => {
  vi.restoreAllMocks();
  store.clear();
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('BroadcastChannel', undefined);
  vi.stubGlobal('localStorage', fakeStorage(store));
  vi.stubGlobal('sessionStorage', fakeStorage(new Map()));
  vi.stubGlobal('navigator', { locks: { query: async () => ({ held: [] }), request: async () => {} } });
});

const id = (n: number) => String(n).padStart(32, 'a');
/** A song that uses a sound through a clip, a pad, or an effect. */
const song = (name: string, asset: string, how: 'clip' | 'pads' = 'clip'): Project => {
  const p = { ...newProject(), id: `song-${name}`, name };
  if (how === 'clip') return { ...p, clips: [newClip({ trackId: p.tracks[0].id, asset, name: 'x', start: 0, length: 1 })] };
  return { ...p, tracks: p.tracks.map((t, i) => (i ? t : { ...t, patch: { type: 'pads', name: 'Kit', pads: [{ note: 36, name: 'a', sound: `asset:${asset}`, start: 0, end: 1, gain: 1, pan: 0, pitch: 0, reverse: false, attack: 0, release: 0, mute: false, solo: false, oneShot: true, choke: 0, tone: 20000 }] } })) };
};
const start = async () => { vi.resetModules(); const lib = await import('./library'); await lib.initLibrary(); return { lib, assets: await import('./assets'), usage: await import('./usage'), db: await import('./db') }; };

describe('where a sound is used', () => {
  it('finds it in songs, versions, deleted songs, templates, unsaved work and instruments', async () => {
    const { lib, assets, usage } = await start();
    await lib.upsertSongs([song('One', id(1)), song('Pads', id(2), 'pads'), song('Gone', id(3)), song('Now plain', id(9))]);
    await lib.addSnapshot(song('Now plain', id(4)), 'Before', 'named');
    await lib.removeSong('song-Gone');
    await lib.putUserTemplates([{ id: 't', name: 'My start', at: 1, project: song('Inside', id(5)) }]);
    store.set('stagewrite3:journal:song-x:tab', JSON.stringify({ project: song('Crashed', id(6)), tab: 'tab', base: 1 }));
    await assets.writeAudio([['sounds', 'preset:p', { id: 'p', name: 'Lead', category: 'User', created: 1, patch: { type: 'sampler', name: 'Lead', sound: `asset:${id(7)}`, params: {} } }]]);
    const { uses, complete } = await usage.findUsage([1, 2, 3, 4, 5, 6, 7, 8].map(id));
    expect(complete).toBe(true);
    const places = (n: number) => (uses.get(id(n)) ?? []).map((u) => `${u.place}: ${u.name}`);
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(places)).toEqual([['song: One'], ['song: Pads'], ['trash: Gone'], ['version: Now plain'], ['template: My start'], ['unsaved: Crashed'], ['instrument: Lead'], []]);
    expect(usage.describeUses(uses.get(id(3))!)).toEqual(['“Gone”, in Recently deleted']);
  });
  it('counts the open song before it is saved, and says each song once', async () => {
    const { lib, usage } = await start(), p = song('Open', id(1));
    await lib.upsertSongs([p]);
    store.set('stagewrite3:journal:x:tab', JSON.stringify({ project: p }));
    expect((await usage.findUsage([id(1), id(2)], [song('Open', id(2)), p])).uses).toEqual(new Map([[id(2), [{ place: 'song', name: 'Open' }]], [id(1), [{ place: 'song', name: 'Open' }]]]));
  });
  it('counts what Undo can bring back', async () => {
    const { usage: { findUsage, describeUses } } = await start(), id = 'f'.repeat(32), state = { name: 'Undone', clips: [], strips: {}, tracks: [{ patch: { type: 'sampler', sound: `asset:${id}` } as never }] };
    const { uses } = await findUsage([id], [], [state]);
    expect(uses.get(id)).toEqual([{ place: 'undo', name: 'Undone' }]);
    expect(describeUses(uses.get(id)!)).toEqual(['What Undo can bring back in “Undone”']);
  });
  it('finds it in records this version cannot read, even half written', async () => {
    const { usage, db } = await start();
    await (await db.openDb()).put('songs', 'future', { format: 99, stuff: { deep: [{ ref: `asset:${id(1)}` }], byId: { [id(2)]: 1 } } });
    store.set('stagewrite3:journal:y:tab', `{"project":{"clips":[{"asset":"${id(3)}"`);
    const { uses } = await usage.findUsage([1, 2, 3].map(id));
    expect([...uses.keys()].sort()).toEqual([1, 2, 3].map(id));
  });
  it('says so when a place could not be searched', async () => {
    const { usage } = await start();
    expect((await usage.findUsage([id(1)])).complete).toBe(true);
    const all = vi.spyOn(IDBObjectStore.prototype, 'openCursor').mockImplementation(() => { throw new DOMException('', 'UnknownError'); });
    const more = vi.spyOn(IDBObjectStore.prototype, 'getAll').mockImplementation(() => { throw new DOMException('', 'UnknownError'); });
    expect((await usage.findUsage([id(1)])).complete).toBe(false);
    all.mockRestore(); more.mockRestore();
    expect((await usage.findUsage([id(1)])).complete).toBe(true);
  });
  it('says so when there is no database', async () => {
    vi.stubGlobal('indexedDB', undefined);
    const { usage } = await start();
    expect((await usage.findUsage([id(1)])).complete).toBe(false);
    // An empty answer would make every recording look unused, and "Delete all" would take them.
    await expect((await import('./library')).storedTexts()).rejects.toThrow(/cannot be opened/);
  });
});
