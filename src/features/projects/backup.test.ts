import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Project } from '../../state/schema';

const fakeStorage = (map = new Map<string, string>()) => ({
  getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v); }, removeItem: (k: string) => { map.delete(k); },
  key: (i: number) => [...map.keys()][i] ?? null, get length() { return map.size; },
});

/** A device with nothing on it. */
const device = async () => {
  vi.resetModules();
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('BroadcastChannel', undefined);
  vi.stubGlobal('localStorage', fakeStorage());
  vi.stubGlobal('sessionStorage', fakeStorage());
  vi.stubGlobal('navigator', { locks: { query: async () => ({ held: [] }), request: async () => {} } });
  const lib = await import('../../state/library');
  await lib.initLibrary();
  const { newProject } = await import('../../state/project');
  const song = (id: string, over: Partial<Project> = {}): Project => ({ ...newProject(), id, name: id, createdAt: 1000 + id.charCodeAt(0), updatedAt: 9000, ...over });
  return { lib, song, open: newProject(), ...(await import('./backup')) };
};
type Device = Awaited<ReturnType<typeof device>>;
const names = (d: Device) => d.lib.loadLibrary().map((p) => p.name).sort();

let a: Device, file: string;
beforeEach(async () => {
  a = await device();
  await a.lib.upsertSongs([a.song('a', { folder: 'Album' }), a.song('b', { bpm: 77 })]);
  await a.lib.saveFolders(() => ['Album', 'Empty']);
  await a.lib.putUserTemplates([{ id: 't', name: 'My form', at: 5, project: a.song('t') }]);
  file = (await a.fullBackup(a.open)).json;
});

it('puts everything on an empty device', async () => {
  const b = await device();
  const plan = await b.planRestore(file, b.open);
  expect([plan.missing.length, plan.different.length, plan.same, plan.templates.length]).toEqual([2, 0, 0, 1]);
  expect(await b.runRestore(plan)).toBe(true);
  expect(names(b)).toEqual(['a', 'b']);
  expect(b.lib.getSong('b')!.bpm).toBe(77);
  expect([...b.lib.loadFolders()].sort()).toEqual(['Album', 'Empty']);
  expect((await b.lib.listUserTemplates()).map((t) => t.name)).toEqual(['My form']);
});

it('adds nothing when everything is already there', async () => {
  const plan = await a.planRestore(file, a.open);
  expect([plan.missing.length, plan.different.length, plan.same, plan.templates.length, plan.folders.length]).toEqual([0, 0, 2, 0, 0]);
});

it('keeps a song that has changed since, and adds the old version once however often it is restored', async () => {
  await a.lib.upsertSongs([{ ...a.lib.getSong('b')!, bpm: 140, updatedAt: 9999 }]);
  const plan = await a.planRestore(file, a.open);
  expect(plan.different.map((p) => p.name)).toEqual(['b']);
  await a.runRestore(plan);
  expect(names(a)).toEqual(['a', 'b', 'b (from backup)']);
  expect(a.lib.getSong('b')!.bpm).toBe(140);
  const again = await a.planRestore(file, a.open);
  expect([again.missing.length, again.different.length, again.same]).toEqual([0, 0, 2]);
});

it('compares with unsaved edits in the open song, not with its last save', async () => {
  const plan = await a.planRestore(file, { ...a.lib.getSong('b')!, bpm: 150 });
  expect(plan.different.map((p) => p.id)).toEqual(['b']);
});

it('refuses a file that is not a backup and changes nothing', async () => {
  await expect(a.planRestore('not json', a.open)).rejects.toThrow();
  expect(names(a)).toEqual(['a', 'b']);
});
