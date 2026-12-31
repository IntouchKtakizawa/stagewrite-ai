// Recordings, effects, buses, automation, patterns, tempo and markers on every path a song can take when
// something goes wrong: unsaved work, versions, deleted songs, templates, copies, and songs from version 3.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, expect, it, vi } from 'vitest';
import { newInsert } from '../audio/fx/registry';
import { emptyDaw, newClip, type DawState } from './daw';
import { newProject, newTrack } from './project';
import { parseProject, type Project } from './schema';

const STUDIO_KEYS = Object.keys(emptyDaw()) as (keyof DawState)[];
const store = new Map<string, string>();
const page = async () => { vi.resetModules(); const lib = await import('./library'); return { lib, report: await lib.initLibrary() }; };
const disk = async () => (await import('./db')).openDb();

/** A song that uses everything versions 4 and 5 added. */
const studio = (over: Partial<Project> = {}): Project => {
  const v = { ...newTrack('piano', 'Voice'), id: 'voice', kind: 'audio' as const }, k = { ...newTrack('piano', 'Keys'), id: 'keys' };
  return parseProject({
    ...newProject(), id: 'studio', name: 'Studio', createdAt: 1, updatedAt: 10, tracks: [v, k],
    clips: [newClip({ trackId: 'voice', name: 'Take', asset: 'a'.repeat(32), start: 960, offset: 0.5, length: 2, gain: -3, fadeIn: 0.1 })],
    buses: [{ id: 'verb', name: 'Reverb', colour: 1, volume: 0.7, pan: 0.1, mute: false, solo: false }],
    strips: { voice: { inserts: [newInsert('compressor', { ratio: 3 })], sends: [{ bus: 'verb', level: 0.4, pre: false }], output: 'master' }, verb: { inserts: [newInsert('reverb')], sends: [], output: 'master' } },
    automation: [{ id: 'l', channel: 'voice', target: 'volume', on: true, points: [{ id: 'p', tick: 0, value: 0.2, curve: 'linear' }, { id: 'q', tick: 960, value: 0.9, curve: 'linear' }] }],
    patterns: [{ id: 'pat', name: 'Riff', steps: 16, swing: 0, humanize: 0, lanes: [] }], blocks: [{ id: 'b', patternId: 'pat', trackId: 'keys', start: 0, length: 3840 }], freezes: { keys: { asset: 'frozen', seconds: 4 } },
    tempo: [{ id: 't', tick: 1920, bpm: 90 }], markers: [{ id: 'm', tick: 1920, name: 'Drop' }], master: { style: 'clean', volume: 0.95 },
    band: ['chords', 'bass'], order: ['voice', 'chords', 'keys', 'bass'], looks: { voice: { icon: 'mic', stack: 'f' }, keys: { hidden: true } }, stacks: [{ id: 'f', name: 'Vocals', colour: 2, closed: true }], memo: 'Louder in the end', ...over,
  })!;
};
const parts = (p: Project | undefined) => p && Object.fromEntries(STUDIO_KEYS.map((k) => [k, p[k]]));

beforeEach(() => {
  store.clear();
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('BroadcastChannel', undefined);
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); }, key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } });
  vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal('navigator', { locks: { query: async () => ({ held: [] }), request: async () => {} } });
});

it('the test song really uses all of it', () => {
  for (const [k, v] of Object.entries(parts(studio())!)) expect(Array.isArray(v) ? v.length : Object.keys(v as object).length, k).toBeGreaterThan(0);
});
it('survives being saved and read again', async () => {
  const p = studio(), { lib } = await page();
  await lib.upsertSong(p);
  expect((await page()).lib.getSong('studio')).toEqual(p);
});
it('comes back from the journal', async () => {
  const p = studio();
  await (await page()).lib.upsertSong({ ...p, clips: [], automation: [] });
  store.set('stagewrite3:journal:studio:gone', JSON.stringify({ project: { ...p, updatedAt: 20 } }));
  const { lib, report } = await page();
  expect(report.recovered).toHaveLength(1);
  expect(lib.loadLibrary().map(parts)).toContainEqual(parts(p));
});
it('is whole in a version, and as a deleted song that is brought back', async () => {
  const p = studio(), { lib } = await page();
  await lib.upsertSong(p);
  await lib.addSnapshot(p, 'Before', 'named');
  await lib.upsertSong({ ...p, clips: [], strips: {}, updatedAt: 30 });
  await lib.removeSongs(['studio']);
  const next = (await page()).lib;
  expect(parts(next.loadTrash()[0].project)!.buses).toEqual(p.buses);
  await next.restoreSongs(['studio']);
  expect(next.getSong('studio')!.automation).toEqual(p.automation);
  expect(parts((await next.listSnapshots('studio')).find((s) => s.label === 'Before')!.project)).toEqual(parts(p));
});
it('is whole in a template and in a copy', async () => {
  const p = studio(), { lib } = await page();
  await lib.putUserTemplates([{ id: 't', name: 'T', at: 1, project: p }]);
  expect(parts((await (await page()).lib.listUserTemplates())[0].project)).toEqual(parts(p));
  expect(parts(lib.asCopy(p, 'copy'))).toEqual(parts(p));
});
it('two songs that differ only in what versions 4 and 5 added are not taken for the same', async () => {
  const { lib } = await page(), p = studio();
  expect(lib.sameSong(p, structuredClone(p))).toBe(true);
  for (const k of STUDIO_KEYS) expect(lib.sameSong(p, { ...p, [k]: studio({ [k]: k === 'strips' ? {} : k === 'master' ? { style: 'classic', volume: 0.9 } : k === 'freezes' || k === 'looks' ? {} : k === 'memo' ? '' : [] })[k] }), k).toBe(false);
});

it('a song from version 3 is read, and opening it changes nothing on the disk', async () => {
  const { clips: _c, strips: _s, buses: _b, automation: _a, patterns: _p, blocks: _k, tempo: _t, markers: _m, master: _r, ...rest } = studio();
  const v3 = { ...rest, id: 'three', schemaVersion: 3, notes: 'words', tracks: rest.tracks.map((t) => Object.fromEntries(Object.entries(t).filter(([k]) => k !== 'kind'))), sections: [{ ...rest.sections[0], chords: [{ id: 'c', root: 2, quality: 'm7', beats: 4 }], notes: { keys: [{ id: 'n', pitch: 64, start: 0, dur: 480, vel: 80 }] } }] };
  await page();
  const db = await disk();
  await db.put('songs', 'three', v3);
  const { lib } = await page(), p = lib.getSong('three')!;
  expect(await db.get('songs', 'three')).toEqual(v3);
  // Everything it had is there, with nothing added that can be heard.
  expect(p).toMatchObject({ name: v3.name, notes: 'words', bpm: v3.bpm, sections: v3.sections.map((s) => ({ name: s.name, notes: s.notes, chords: s.chords })), tracks: v3.tracks });
  expect([p.clips, p.buses, p.strips, p.master.style]).toEqual([[], [], {}, 'classic']);
  lib.openInEditor('three');
  expect(await lib.saveOpen({ ...p, bpm: 99, updatedAt: p.updatedAt + 5 })).toMatchObject({ ok: true });
  expect((await page()).lib.getSong('three')).toMatchObject({ bpm: 99, notes: 'words', sections: p.sections, tracks: p.tracks });
});
