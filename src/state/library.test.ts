import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { newProject } from './project';

/** A song exactly as version 2.0 and 2.1 stored it. */
const v2 = (id: string, name: string, updatedAt = 1000) => ({
  id, name, tonic: 2, mode: 'major', genre: 'rock', mood: 'happy', complexity: 'standard', length: 4, bpm: 131,
  sections: [{ id: 's', name: 'Verse', repeat: 2, chords: [{ id: 'c', root: 2, quality: 'm7', beats: 8, locked: true }] }],
  activeSection: 0, notes: 'words', createdAt: 1, updatedAt,
  playback: { instrument: 'piano', comp: 'arp', bass: 'walk', drumsOn: false, drumPreset: 'pop', drums: {}, swing: 0.2, humanize: true, metronome: false, countIn: false, loop: true, mix: { chords: 0.5, bass: 0.5, drums: 0.5, click: 0.5 } },
});

const store = new Map<string, string>();
const fresh = async () => { vi.resetModules(); return import('./library'); };
beforeEach(() => {
  store.clear();
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('BroadcastChannel', undefined);
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); },
    key: (i: number) => [...store.keys()][i], get length() { return store.size; },
  });
});

describe('song library', () => {
  it('copies version 2 songs and leaves the originals exactly as they were', async () => {
    store.set('stagewrite2:library', JSON.stringify([v2('a', 'One'), v2('b', 'Two')]));
    store.set('stagewrite2:draft', JSON.stringify(v2('d', 'Draft', 5000)));
    const before = new Map(store);
    const lib = await fresh();
    expect((await lib.initLibrary()).importedV2).toBe(true);
    expect(lib.loadLibrary().map((p) => p.name).sort()).toEqual(['Draft', 'One', 'Two']);
    const one = lib.getSong('a')!;
    expect([one.bpm, one.notes, one.sections[0].repeat, one.sections[0].chords[0].beats, one.playback.comp]).toEqual([131, 'words', 2, 8, 'arp']);
    expect(lib.getCurrentId()).toBe('d');
    for (const [k, v] of before) expect(store.get(k)).toBe(v);
  });
  it('keeps both copies when the 2.0 draft differs from the saved song', async () => {
    store.set('stagewrite2:library', JSON.stringify([v2('a', 'Saved')]));
    store.set('stagewrite2:draft', JSON.stringify({ ...v2('a', 'Edited'), bpm: 90 }));
    const lib = await fresh();
    await lib.initLibrary();
    expect(lib.getSong('a')!.name).toBe('Edited');
    expect(lib.loadLibrary().map((p) => p.name).sort()).toEqual(['Edited', 'Saved (saved version)']);
  });
  it('does not bring back an imported song that was deleted', async () => {
    store.set('stagewrite2:library', JSON.stringify([v2('a', 'One')]));
    let lib = await fresh();
    await lib.initLibrary();
    await lib.removeSong('a');
    lib = await fresh();
    await lib.initLibrary();
    expect(lib.loadLibrary()).toEqual([]);
  });
  it('recovers the journal when it is newer than the saved song', async () => {
    let lib = await fresh();
    await lib.initLibrary();
    const p = { ...newProject(), name: 'Old', updatedAt: 10 };
    expect(await lib.upsertSong(p)).toBe(true);
    lib.writeJournal({ ...p, name: 'Newer', updatedAt: 20 });
    lib = await fresh();
    expect((await lib.initLibrary()).recovered?.name).toBe('Newer');
    lib = await fresh();
    expect((await lib.initLibrary()).recovered).toBeNull();
    expect(lib.getSong(p.id)!.name).toBe('Newer');
  });
  it('leaves songs from a newer version on disk', async () => {
    const { openDb } = await import('./db');
    const db = await openDb();
    await db.put('songs', 'future', { ...newProject(), id: 'future', schemaVersion: 99 });
    const lib = await fresh();
    await lib.initLibrary();
    expect(lib.unreadableCount()).toBe(1);
    await lib.upsertSong(newProject());
    expect(await db.get('songs', 'future')).toBeTruthy();
  });
  it('keeps restorable versions', async () => {
    const lib = await fresh();
    await lib.initLibrary();
    const p = newProject();
    for (let i = 0; i < 23; i++) await lib.addSnapshot({ ...p, name: `v${i}` }, 'Manual');
    expect(await lib.listSnapshots(p.id)).toHaveLength(20);
  });
});
