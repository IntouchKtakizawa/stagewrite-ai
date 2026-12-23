import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { newProject } from './project';
import type { Project } from './schema';

/** A song exactly as version 2.0 and 2.1 stored it. */
const v2 = (id: string, name: string, updatedAt = 1000) => ({
  id, name, tonic: 2, mode: 'major', genre: 'rock', mood: 'happy', complexity: 'standard', length: 4, bpm: 131,
  sections: [{ id: 's', name: 'Verse', repeat: 2, chords: [{ id: 'c', root: 2, quality: 'm7', beats: 8, locked: true }] }],
  activeSection: 0, notes: 'words', createdAt: 1, updatedAt,
  playback: { instrument: 'piano', comp: 'arp', bass: 'walk', drumsOn: false, drumPreset: 'pop', drums: {}, swing: 0.2, humanize: true, metronome: false, countIn: false, loop: true, mix: { chords: 0.5, bass: 0.5, drums: 0.5, click: 0.5 } },
});

const fakeStorage = (map: Map<string, string>) => ({
  getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); }, removeItem: (k: string) => { map.delete(k); },
  key: (i: number) => [...map.keys()][i] ?? null, get length() { return map.size; },
});
const store = new Map<string, string>();
/** Tabs that are open, by lock name. */
let live: string[] = [];

/** Each fresh copy of the module is another page: its own memory and writer id, the same disk. */
const page = async () => { vi.resetModules(); return import('./library'); };
const started = async () => { vi.stubGlobal('sessionStorage', fakeStorage(new Map())); const lib = await page(); return { lib, report: await lib.initLibrary() }; };
const disk = async () => (await import('./db')).openDb();
const songAt = (over: Partial<Project> = {}): Project => ({ ...newProject(), createdAt: 1, updatedAt: 10, ...over });

beforeEach(() => {
  vi.restoreAllMocks();
  store.clear();
  live = [];
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('BroadcastChannel', undefined);
  vi.stubGlobal('localStorage', fakeStorage(store));
  vi.stubGlobal('sessionStorage', fakeStorage(new Map()));
  vi.stubGlobal('navigator', { locks: { query: async () => ({ held: live.map((name) => ({ name })) }), request: async () => {} } });
});

describe('version 2 songs', () => {
  it('are copied, and the originals stay exactly as they were', async () => {
    store.set('stagewrite2:library', JSON.stringify([v2('a', 'One'), v2('b', 'Two')]));
    store.set('stagewrite2:draft', JSON.stringify(v2('d', 'Draft', 5000)));
    const before = new Map(store);
    const { lib, report } = await started();
    expect(report.importedV2).toBe(3);
    expect(lib.loadLibrary().map((p) => p.name).sort()).toEqual(['Draft', 'One', 'Two']);
    const one = lib.getSong('a')!;
    expect([one.bpm, one.notes, one.sections[0].repeat, one.sections[0].chords[0].beats, one.playback.comp]).toEqual([131, 'words', 2, 8, 'arp']);
    expect(lib.getCurrentId()).toBe('d');
    for (const [k, v] of before) expect(store.get(k)).toBe(v);
    expect((await started()).report.importedV2).toBe(0);
  });
  it('keeps both copies when the 2.0 draft differs from the saved song', async () => {
    store.set('stagewrite2:library', JSON.stringify([v2('a', 'Saved')]));
    store.set('stagewrite2:draft', JSON.stringify({ ...v2('a', 'Edited'), bpm: 90 }));
    const { lib } = await started();
    expect(lib.getSong('a')!.name).toBe('Edited');
    expect(lib.loadLibrary().map((p) => p.name).sort()).toEqual(['Edited', 'Saved (saved version)']);
  });
  it('do not come back after they were deleted', async () => {
    store.set('stagewrite2:library', JSON.stringify([v2('a', 'One')]));
    await (await started()).lib.removeSong('a');
    expect((await started()).lib.loadLibrary()).toEqual([]);
  });
  it('are counted and can be exported when they cannot be read', async () => {
    store.set('stagewrite2:library', JSON.stringify([v2('a', 'One'), { id: 'x', name: 'Broken' }]));
    const { lib } = await started();
    expect(lib.unreadableCount()).toBe(1);
    expect((await lib.unreadableDump()).version2).toEqual([{ id: 'x', name: 'Broken' }]);
  });
  it('are shown even when there is no room to copy them', async () => {
    store.set('stagewrite2:library', JSON.stringify([v2('a', 'One')]));
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => { throw new DOMException('', 'QuotaExceededError'); });
    const { lib } = await started();
    put.mockRestore();
    expect(lib.getSong('a')?.name).toBe('One');
    expect(lib.isUnsaved('a')).toBe(true);
  });
});

describe('saving', () => {
  it('refuses to replace what another tab has saved since', async () => {
    const p = songAt({ name: 'First' });
    const { lib: a } = await started();
    a.openInEditor(p.id);
    expect(await a.saveOpen(p)).toEqual({ ok: true });
    const { lib: b } = await started();
    b.openInEditor(p.id);
    expect(await b.saveOpen({ ...p, name: 'From B' })).toEqual({ ok: true });
    expect(await a.saveOpen({ ...p, name: 'From A' })).toEqual({ ok: false, why: 'conflict' });
    expect((await a.readSong(p.id))!.name).toBe('From B');
  });
  it('does not mistake its own save of a new song for another tab', async () => {
    const { lib } = await started();
    const p = songAt();
    // As a shared link does: opened before the first write has finished.
    const kept = lib.upsertSong(p);
    lib.openInEditor(p.id);
    expect(await lib.saveOpen({ ...p, bpm: 99, updatedAt: 20 })).toEqual({ ok: true });
    expect(await kept).toBe(true);
    expect((await lib.readSong(p.id))!.bpm).toBe(99);
  });
  it('still protects a song that another tab changed while it was being opened', async () => {
    const a = (await started()).lib;
    const p = songAt();
    await a.upsertSong(p);
    const b = (await started()).lib;
    b.openInEditor(p.id);
    await b.saveOpen({ ...p, name: 'From B', updatedAt: 20 });
    a.openInEditor(p.id);
    expect(await a.saveOpen({ ...p, name: 'From A', updatedAt: 30 })).toEqual({ ok: false, why: 'conflict' });
  });
  it('does not collide with its own earlier saves', async () => {
    const p = songAt();
    const { lib } = await started();
    lib.openInEditor(p.id);
    const all = await Promise.all([1, 2, 3, 4].map((bpm) => lib.saveOpen({ ...p, bpm: 100 + bpm, updatedAt: 10 + bpm })));
    expect(all.every((r) => r.ok)).toBe(true);
    expect((await lib.readSong(p.id))!.bpm).toBe(104);
  });
  it('sees no conflict when both tabs hold the same music, or one only looked at another section', async () => {
    const p = songAt();
    const { lib: a } = await started();
    a.openInEditor(p.id);
    await a.saveOpen(p);
    const { lib: b } = await started();
    b.openInEditor(p.id);
    await b.saveOpen({ ...p, bpm: 99 });
    expect((await a.saveOpen({ ...p, bpm: 99, updatedAt: 50 })).ok).toBe(true);
    await b.saveOpen({ ...p, bpm: 99, activeSection: 0 }, true);
    expect((await a.saveOpen({ ...p, bpm: 98 })).ok).toBe(true);
  });
  it('keeps the changes beside the other version when asked to', async () => {
    const p = songAt({ name: 'Song' });
    const { lib: a } = await started();
    a.openInEditor(p.id);
    await a.saveOpen(p);
    const { lib: b } = await started();
    b.openInEditor(p.id);
    await b.saveOpen({ ...p, bpm: 60 });
    await a.saveOpen({ ...p, bpm: 200 });
    const copy = await a.keepChangesBeside({ ...p, bpm: 200 });
    expect(copy!.name).toBe('Song (this tab)');
    const { lib: later } = await started();
    expect(later.loadLibrary().map((x) => x.bpm).sort()).toEqual([200, 60]);
  });
  it('lets the user replace the other version', async () => {
    const p = songAt();
    const { lib: a } = await started();
    a.openInEditor(p.id);
    await a.saveOpen(p);
    const { lib: b } = await started();
    b.openInEditor(p.id);
    await b.saveOpen({ ...p, bpm: 60 });
    expect(await a.acceptOverwrite(p.id)).toBe(true);
    expect((await a.saveOpen({ ...p, bpm: 200 })).ok).toBe(true);
    // The version that lost is kept, whatever happens next.
    expect((await a.listSnapshots(p.id)).filter((v) => v.kind === 'named').map((v) => v.project.bpm)).toEqual([60]);
    expect((await b.saveOpen({ ...p, bpm: 61 })).ok).toBe(false);
  });
  it('replaces nothing when the other version cannot be kept first', async () => {
    const p = songAt();
    const { lib: a } = await started();
    a.openInEditor(p.id);
    await a.saveOpen(p);
    const { lib: b } = await started();
    b.openInEditor(p.id);
    await b.saveOpen({ ...p, bpm: 60 });
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
    expect(await a.acceptOverwrite(p.id)).toBe(false);
    put.mockRestore();
    expect(await a.saveOpen({ ...p, bpm: 200 })).toEqual({ ok: false, why: 'conflict' });
    expect((await started()).lib.getSong(p.id)!.bpm).toBe(60);
  });
  it('notices that the song was deleted in another tab', async () => {
    const p = songAt();
    const { lib: a } = await started();
    a.openInEditor(p.id);
    await a.saveOpen(p);
    const { lib: b } = await started();
    await b.removeSong(p.id);
    expect(await a.saveOpen({ ...p, bpm: 99 })).toEqual({ ok: false, why: 'deleted' });
    await a.acceptOverwrite(p.id);
    expect((await a.saveOpen({ ...p, bpm: 99 })).ok).toBe(true);
    expect((await started()).lib.loadTrash()).toEqual([]);
  });
  it('reports a full disk, keeps the edit and saves it once there is room', async () => {
    const p = songAt();
    const { lib } = await started();
    lib.openInEditor(p.id);
    await lib.saveOpen(p);
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => { throw new DOMException('', 'QuotaExceededError'); });
    expect(await lib.saveOpen({ ...p, bpm: 99 })).toMatchObject({ ok: false });
    expect([lib.getSong(p.id)!.bpm, lib.isUnsaved(p.id), (await lib.readSong(p.id))!.bpm]).toEqual([99, true, p.bpm]);
    put.mockRestore();
    expect((await lib.saveOpen({ ...p, bpm: 99 })).ok).toBe(true);
    expect([lib.isUnsaved(p.id), lib.storageProblem()]).toEqual([false, null]);
  });
  it('changes many songs from what is on disk, not from memory', async () => {
    const [p, q] = [songAt(), songAt()];
    const { lib: a } = await started();
    await a.upsertSongs([p, q]);
    const { lib: b } = await started();
    b.openInEditor(p.id);
    await b.saveOpen({ ...p, bpm: 77 });
    expect(await a.patchSongs([p.id, q.id], (x) => ({ ...x, folder: 'Album' }))).toBe(true);
    const { lib } = await started();
    expect([lib.getSong(p.id)!.bpm, lib.getSong(p.id)!.folder, lib.getSong(q.id)!.folder]).toEqual([77, 'Album', 'Album']);
  });
});

describe('records that cannot be read', () => {
  it('are left on disk and never replaced', async () => {
    const db = await disk();
    const future = { ...newProject(), id: 'future', schemaVersion: 99 };
    await db.put('songs', 'future', future);
    const { lib } = await started();
    expect(lib.unreadableCount()).toBe(1);
    expect(lib.takenIds().has('future')).toBe(true);
    expect(await lib.upsertSong(songAt({ id: 'future' }))).toBe(false);
    expect(lib.getSong('future')).toBeUndefined();
    store.set('stagewrite3:journal', JSON.stringify({ project: songAt({ id: 'future', name: 'Mine' }) }));
    const next = await started();
    expect(next.lib.loadLibrary().map((p) => p.name)).toEqual(['Mine (unsaved changes)']);
    expect(await db.get('songs', 'future')).toEqual(future);
  });
});

describe('storage that will not open', () => {
  it('stops saving and says so after a newer version has taken over', async () => {
    const p = songAt();
    const { lib } = await started();
    lib.openInEditor(p.id);
    await lib.saveOpen(p);
    await new Promise<void>((ok, no) => { const r = indexedDB.open('stagewrite3', 9); r.onsuccess = () => { r.result.close(); ok(); }; r.onerror = () => no(r.error); });
    expect(await lib.saveOpen({ ...p, bpm: 99 })).toEqual({ ok: false, why: 'outdated' });
    const { lib: old } = await started();
    expect([old.storageProblem(), old.storageIsPersistent()]).toEqual(['outdated', false]);
  });
  it('starts without the disk when another tab will not let go', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('indexedDB', { open: () => ({}) });
    const lib = await page();
    const ready = lib.initLibrary();
    await vi.advanceTimersByTimeAsync(7000);
    await ready;
    vi.useRealTimers();
    expect(lib.storageProblem()).toBe('blocked');
  });
  it('reads songs one by one when they cannot be read together', async () => {
    const p = songAt();
    await (await started()).lib.upsertSong(p);
    const all = vi.spyOn(IDBObjectStore.prototype, 'getAll').mockImplementation(() => { throw new DOMException('', 'DataError'); });
    const { lib } = await started();
    all.mockRestore();
    expect(lib.getSong(p.id)).toBeTruthy();
  });
});

describe('journal', () => {
  /** A page that journalled an edit and then disappeared. */
  const crash = async (p: Project, edit: Partial<Project>, closing = false) => {
    const { lib } = await started();
    lib.openInEditor(p.id);
    await lib.saveOpen(p);
    lib.writeJournal({ ...p, updatedAt: p.updatedAt + 10, ...edit }, closing);
  };
  it('brings back work that never reached the disk, once', async () => {
    const p = songAt({ name: 'Old' });
    await crash(p, { name: 'Newer' });
    const first = await started();
    expect(first.report.recovered).toMatchObject([{ name: 'Newer', how: 'restored', closing: false }]);
    const second = await started();
    expect(second.report.recovered).toEqual([]);
    expect(second.lib.getSong(p.id)!.name).toBe('Newer');
    expect([...store.keys()].filter((k) => k.includes('journal'))).toEqual([]);
  });
  it('is removed once the same edit is on disk', async () => {
    const p = songAt();
    const { lib } = await started();
    lib.openInEditor(p.id);
    lib.writeJournal(p);
    await lib.saveOpen(p);
    expect([...store.keys()].some((k) => k.includes('journal'))).toBe(false);
    lib.writeJournal({ ...p, bpm: 99, updatedAt: 99 });
    await lib.saveOpen({ ...p, bpm: 98, updatedAt: 98 });
    expect([...store.keys()].some((k) => k.includes('journal'))).toBe(true);
  });
  it('becomes a separate song when the saved one has moved on', async () => {
    const p = songAt({ name: 'Song' });
    await crash(p, { bpm: 200 });
    live = [...store.keys()].filter((k) => k.startsWith('stagewrite3:journal:')).map((k) => `stagewrite3:tab:${k.split(':').pop()}`);
    const { lib: b, report } = await started();
    expect(report.recovered).toEqual([]);
    b.openInEditor(p.id);
    await b.saveOpen({ ...p, bpm: 60, updatedAt: 500 });
    live = [];
    const later = await started();
    expect(later.report.recovered).toMatchObject([{ how: 'copy' }]);
    expect(later.lib.loadLibrary().map((x) => `${x.name} ${x.bpm}`).sort()).toEqual(['Song (unsaved changes) 200', 'Song 60']);
  });
  it('loses nothing when an open tab saves the song while it is being recovered', async () => {
    const p = songAt({ name: 'Song' });
    const { lib: open } = await started();
    open.openInEditor(p.id);
    await open.saveOpen(p);
    store.set(`stagewrite3:journal:${p.id}:gone`, JSON.stringify({ project: { ...p, bpm: 200, updatedAt: 99 }, tab: 'gone', base: 1 }));
    // Asking which tabs are alive comes after the songs are read and before anything is written.
    vi.stubGlobal('navigator', { locks: { request: async () => {}, query: async () => { await open.saveOpen({ ...p, bpm: 60, updatedAt: 500 }); return { held: [] }; } } });
    const { lib, report } = await started();
    expect(report.recovered).toMatchObject([{ how: 'copy' }]);
    const all = (l: typeof lib) => l.loadLibrary().map((x) => `${x.name} ${x.bpm}`).sort();
    expect(all(lib)).toEqual(['Song (unsaved changes) 200', 'Song 60']);
    expect(all((await started()).lib)).toEqual(['Song (unsaved changes) 200', 'Song 60']);
  });
  it('keeps one entry for each page, so tabs do not erase each other', async () => {
    const [p, q] = [songAt({ name: 'P' }), songAt({ name: 'Q' })];
    await crash(p, { bpm: 111 });
    live = [...store.keys()].filter((k) => k.startsWith('stagewrite3:journal:')).map((k) => `stagewrite3:tab:${k.split(':').pop()}`);
    await crash(q, { bpm: 122 });
    live = [];
    const { lib } = await started();
    expect([lib.getSong(p.id)!.bpm, lib.getSong(q.id)!.bpm]).toEqual([111, 122]);
  });
  it('from an earlier build is still read', async () => {
    const p = songAt({ name: 'Old' });
    await (await started()).lib.upsertSong(p);
    store.set('stagewrite3:journal', JSON.stringify({ project: { ...p, name: 'Newer', updatedAt: 20 } }));
    expect((await started()).report.recovered).toMatchObject([{ name: 'Newer' }]);
  });
  it('does not bring back a deleted song, but keeps its unsaved changes as a version', async () => {
    const p = songAt();
    await crash(p, { bpm: 200 });
    const [key, raw] = [...store].find(([k]) => k.includes('journal'))!;
    live = [`stagewrite3:tab:${key.split(':').pop()}`];
    await (await started()).lib.removeSong(p.id);
    live = [];
    const { lib, report } = await started();
    expect(report.recovered).toMatchObject([{ how: 'version' }]);
    expect(lib.loadLibrary()).toEqual([]);
    expect((await lib.listSnapshots(p.id)).map((s) => s.project.bpm)).toEqual([200]);
    await lib.purgeSongs([p.id]);
    store.set(key, raw);
    expect((await started()).lib.loadLibrary()).toEqual([]);
  });
});

describe('deleted songs', () => {
  it('can be brought back with their versions, until they are deleted for good', async () => {
    const p = songAt({ name: 'Keep' });
    const { lib } = await started();
    await lib.upsertSong(p);
    await lib.addSnapshot(p, 'Take one', 'named');
    await lib.removeSong(p.id);
    const { lib: b } = await started();
    expect([b.loadLibrary().length, b.loadTrash().length]).toEqual([0, 1]);
    expect((await b.restoreSongs([p.id]))!.map((x) => x.id)).toEqual([p.id]);
    expect([b.loadLibrary().length, b.loadTrash().length, (await b.listSnapshots(p.id)).length]).toEqual([1, 0, 1]);
    await b.removeSong(p.id);
    await b.purgeSongs([p.id]);
    expect([b.loadTrash().length, (await b.listSnapshots(p.id)).length]).toEqual([0, 0]);
  });
  it('come back as a copy when their place has been taken', async () => {
    const p = songAt({ name: 'Keep' });
    const { lib } = await started();
    await lib.upsertSong(p);
    await lib.removeSong(p.id);
    await lib.upsertSong({ ...p, name: 'Other' });
    expect((await lib.restoreSongs([p.id]))![0].name).toBe('Keep (restored)');
    expect(lib.loadLibrary()).toHaveLength(2);
  });
});

describe('versions', () => {
  it('removes old automatic ones and never a named one', async () => {
    const { lib } = await started();
    const p = newProject();
    await lib.addSnapshot({ ...p, name: 'Demo' }, 'Demo', 'named');
    for (let i = 0; i < 23; i++) await lib.addSnapshot({ ...p, name: `v${i}` }, 'Automatic');
    await lib.addSnapshot({ ...newProject(), id: `${p.id}x` }, 'Automatic');
    const found = await lib.listSnapshots(p.id);
    expect(found.filter((s) => s.kind === 'auto')).toHaveLength(20);
    expect(found.filter((s) => s.kind === 'named').map((s) => s.label)).toEqual(['Demo']);
  });
  it('skips an automatic one when nothing has changed', async () => {
    const { lib } = await started();
    const p = newProject();
    await lib.addSnapshot(p, 'Automatic');
    await lib.addSnapshot({ ...p, activeSection: 0, updatedAt: 5 }, 'Automatic');
    expect(await lib.listSnapshots(p.id)).toHaveLength(1);
  });
});

describe('edits that are still waiting for the disk', () => {
  const full = () => vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => { throw new DOMException('', 'QuotaExceededError'); });
  /** Another tab writes the song: same disk, another writer. */
  const elsewhere = async (id: string, change: (p: Project) => Project) => { const other = await started(); expect(await other.lib.patchSongs([id], change)).toBe(true); };

  it('do not replace what another tab saved meanwhile when the song is opened again', async () => {
    const { lib } = await started();
    const a = songAt({ name: 'A' }), b = songAt({ name: 'B' });
    await lib.upsertSongs([a, b]);
    lib.openInEditor(a.id);
    const put = full();
    const mine = { ...a, name: 'Mine', updatedAt: 20 };
    expect(await lib.saveOpen(mine)).toEqual({ ok: false, why: 'full' });
    put.mockRestore();
    lib.openInEditor(b.id);
    await elsewhere(a.id, (p) => ({ ...p, name: 'Theirs' }));
    await lib.readSong(a.id);
    lib.openInEditor(a.id);
    expect(await lib.saveOpen(mine)).toEqual({ ok: false, why: 'conflict' });
    expect((await lib.readSong(a.id))!.name).toBe('Theirs');
  });
  it('are kept when the song has never been on the disk, or is deleted elsewhere', async () => {
    const { lib } = await started();
    const old = songAt({ name: 'Old' });
    await lib.upsertSong(old);
    const put = full();
    const fresh = songAt({ name: 'Imported' });
    expect(await lib.upsertSong(fresh)).toBe(false);
    expect(await lib.upsertSong({ ...old, name: 'Old, edited', updatedAt: 20 })).toBe(false);
    put.mockRestore();
    lib.openInEditor(fresh.id);
    await lib.checkOpenSong();
    expect(lib.getSong(fresh.id)?.name).toBe('Imported');
    expect(lib.isUnsaved(fresh.id)).toBe(true);
    const other = await started();
    await other.lib.removeSong(old.id);
    await lib.readSong(old.id);
    expect(lib.isUnsaved(old.id)).toBe(true);
    expect(lib.getSong(old.id)?.name).toBe('Old, edited');
  });
  it('are named, and copied before the page goes, for a song that is not open', async () => {
    const { lib } = await started();
    const a = songAt({ name: 'A' }), b = songAt({ name: 'B' });
    await lib.upsertSongs([a, b]);
    lib.openInEditor(a.id);
    const put = full();
    const set = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new DOMException('', 'QuotaExceededError'); });
    await lib.saveOpen({ ...a, name: 'A2', updatedAt: 20 });
    expect(lib.waitingSong()).toBeNull();
    lib.openInEditor(b.id);
    expect(lib.waitingSong()?.name).toBe('A2');
    expect(lib.journalWaiting()).toBe(false);
    set.mockRestore();
    expect(lib.journalWaiting()).toBe(true);
    put.mockRestore();
    const next = await started();
    expect(next.report.recovered.map((r) => r.name)).toEqual(['A2']);
  });
  it('go along when the song is renamed, and are saved with it', async () => {
    const { lib } = await started();
    const fresh = songAt({ name: 'Imported', bpm: 77 });
    const put = full();
    await lib.upsertSong(fresh);
    put.mockRestore();
    expect(await lib.patchSongs([fresh.id], (p) => ({ ...p, name: 'Renamed' }))).toBe(true);
    expect(lib.isUnsaved(fresh.id)).toBe(false);
    expect(await lib.readSong(fresh.id)).toMatchObject({ name: 'Renamed', bpm: 77 });
  });
});

it('tells the editor about a change to a song that was opened before it was written', async () => {
  const { lib } = await started();
  const p = songAt({ name: 'Song' });
  await lib.upsertSong(p);
  const told: (Project | null)[] = [];
  lib.onRemoteChange((id, theirs) => { told.push(theirs); lib.acceptRemote(id); });
  const patched = lib.patchSongs([p.id], (x) => ({ ...x, favourite: true }));
  lib.openInEditor(p.id);
  await patched;
  expect(told.map((x) => x?.favourite)).toEqual([true]);
  expect(await lib.saveOpen({ ...told[0]!, name: 'Edited', updatedAt: 30 })).toEqual({ ok: true });
  expect(await lib.readSong(p.id)).toMatchObject({ name: 'Edited', favourite: true });
});

it('never takes work from a session without its database for a newer revision of the real song', async () => {
  const { lib } = await started();
  const real = songAt({ name: 'Real' });
  await lib.upsertSong(real);
  vi.stubGlobal('indexedDB', undefined);
  const blocked = await started();
  await blocked.lib.upsertSong({ ...real, name: 'Stale' });
  blocked.lib.openInEditor(real.id);
  blocked.lib.writeJournal({ ...real, name: 'Stale, edited', updatedAt: 99 });
  expect([...store.values()].some((v) => v.includes('"base":-1'))).toBe(true);
});

it('brings over what a version 2 tab changed after its songs were copied', async () => {
  store.set('stagewrite2:library', JSON.stringify([v2('a', 'One')]));
  store.set('stagewrite2:draft', JSON.stringify(v2('a', 'One')));
  expect((await started()).report.importedV2).toBe(1);
  expect((await started()).report.importedV2).toBe(0);
  store.set('stagewrite2:draft', JSON.stringify({ ...v2('a', 'One', 9000), notes: 'more words' }));
  const later = await started();
  expect(later.report.importedV2).toBe(1);
  expect(later.lib.loadLibrary().map((p) => [p.name, p.notes]).sort()).toEqual([['One (from version 2)', 'more words'], ['One', 'words']]);
  expect((await started()).report.importedV2).toBe(0);
});

it('copies a version 2 song once, also when it has no ids or is deleted here', async () => {
  const bare = { ...v2('a', 'One'), sections: [{ name: 'Verse', repeat: 1, chords: [{ root: 2, quality: 'm7', beats: 8 }] }] };
  store.set('stagewrite2:library', JSON.stringify([bare, v2('b', 'Two')]));
  store.set('stagewrite2:draft', JSON.stringify(bare));
  const first = await started();
  const names = first.lib.loadLibrary().map((p) => p.name).sort();
  expect(names).toEqual(['One', 'Two']);
  await first.lib.removeSong('b');
  const again = await started();
  expect(again.report.importedV2).toBe(0);
  expect(again.lib.loadLibrary().map((p) => p.name).sort()).toEqual(names.filter((n) => n !== 'Two'));
});
