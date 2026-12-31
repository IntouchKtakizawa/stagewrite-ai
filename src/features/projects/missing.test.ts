import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { newInsert } from '../../audio/fx/registry';
import { assetsOf, newClip } from '../../state/daw';
import { newProject, newTrack } from '../../state/project';
import { parseProject, type Project } from '../../state/schema';
import type { AssetInfo } from '../../state/assets';
import { clipsTooLong, findMissing, missingEffects, relinkAsset, usesOf } from './missing';
import { filterUnused } from './unusedAssets';

const A = 'a'.repeat(32), B = 'b'.repeat(32);
const song = (over: Record<string, unknown> = {}): Project => {
  const t = { ...newTrack('piano', 'Voice'), id: 'v', kind: 'audio' as const };
  return parseProject({ ...newProject(), tracks: [t], clips: [newClip({ trackId: 'v', name: 'Verse', asset: A, start: 0, length: 2 }), newClip({ trackId: 'v', name: 'Verse again', asset: A, start: 1920, offset: 3, length: 1 }), newClip({ trackId: 'v', name: 'Other', asset: B, start: 9600, length: 1 })], ...over })!;
};

describe('missing files', () => {
  beforeEach(() => { vi.stubGlobal('indexedDB', new IDBFactory()); });
  it('are named after their clips, with the tracks they are on', async () => {
    const p = song();
    expect(usesOf(p, A).where).toEqual(['Voice']);
    expect((await findMissing(p)).files.map((f) => f.id).sort()).toEqual([A, B]);
  });
  it('are put right everywhere at once, without touching anything else', () => {
    const p = song(), before = structuredClone(p), q = relinkAsset(p, A, B);
    expect(q.clips.map((c) => c.asset)).toEqual([B, B, B]);
    expect(p).toEqual(before);
    expect({ ...q, clips: p.clips, updatedAt: 0 }).toEqual({ ...p, updatedAt: 0 });
    expect(q.clips).toEqual(p.clips.map((c) => ({ ...c, asset: B })));
  });
  it('are found and replaced in an instrument made of several recordings', () => {
    const zone = { low: 0, high: 60, soft: 0, loud: 127, root: 50, tune: 0, gain: 1, pan: 0, loopStart: 0, loopEnd: 0 }, p = song();
    const q = parseProject({ ...p, clips: [], tracks: [{ ...p.tracks[0], kind: 'instrument', name: 'Harp', patch: { type: 'zones', name: 'My harp', params: {}, zones: [{ ...zone, sound: `asset:${A}` }, { ...zone, low: 61, high: 127, sound: `asset:${B}` }] } }] })!;
    expect(usesOf(q, B)).toEqual({ name: 'My harp', where: ['Harp'] });
    expect(usesOf(relinkAsset(q, A, B), A).where).toEqual([]);
    expect(assetsOf(relinkAsset(q, A, B))).toEqual(new Set([B]));
  });
  it('say when a replacement is too short', () => {
    expect(clipsTooLong(song(), A, 10)).toBe(0);
    expect(clipsTooLong(song(), A, 3)).toBe(1);
    expect(clipsTooLong(song(), A, 1)).toBe(2);
  });
  it('include effects this version does not have, whose settings stay', () => {
    const p = song({ strips: { v: { inserts: [newInsert('gain'), { id: 'x', type: 'vendor-echo', on: true, params: { time: 3 } }], sends: [], output: 'master' } } });
    expect(missingEffects(p)).toMatchObject([{ type: 'vendor-echo', where: ['Voice'] }]);
    expect(p.strips.v.inserts[1].params).toEqual({ time: 3 });
  });
});

describe('unused files', () => {
  const file = (id: string, over: Partial<AssetInfo> = {}): AssetInfo => ({ id, name: id, type: 'audio/wav', size: 10, seconds: 1, sampleRate: 48000, channels: 1, source: 'import', created: 0, ...over });
  const NOW = 1e9;
  it('are those that no text mentions', () => {
    const all = [file(A), file(B, { size: 99 }), file('c'.repeat(32)), file('rAnd-om_1'), file('rOther')];
    expect(filterUnused(all, [JSON.stringify({ asset: A }), 'x "rOther" y'], NOW).map((a) => a.id)).toEqual([B, 'c'.repeat(32), 'rAnd-om_1']);
  });
  it('leave alone what has only just arrived, and an id inside something longer', () => {
    expect(filterUnused([file(A, { created: NOW - 1000 })], [], NOW)).toEqual([]);
    expect(filterUnused([file(A)], [`0${A}`], NOW)).toEqual([]);
  });

  describe('on a device', () => {
    const store = new Map<string, string>();
    let held: { name: string }[] = [];
    const start = async () => {
      vi.resetModules();
      const lib = await import('../../state/library'), assets = await import('../../state/assets'), tool = await import('./unusedAssets');
      await lib.initLibrary();
      return { lib, assets, tool };
    };
    beforeEach(() => {
      store.clear(); held = [];
      vi.stubGlobal('indexedDB', new IDBFactory());
      vi.stubGlobal('BroadcastChannel', undefined);
      vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); }, key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } });
      vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
      vi.stubGlobal('navigator', { locks: { query: async () => ({ held }), request: async () => {} } });
    });

    it('are none of those in songs, versions, deleted songs, templates, unsaved work, unreadable songs, My Sounds or Undo', async () => {
      const { lib, assets, tool } = await start();
      const ids = '0123456789'.split('').map((d) => d.repeat(32));
      await assets.writeAudio(ids.flatMap((id): ['info' | 'data', string, unknown][] => [['info', id, file(id)], ['data', id, new ArrayBuffer(10)]]));
      const uses = (id: string, i: number) => ({ ...song(), id: `song${i}`, name: `Song ${i}`, createdAt: 1, updatedAt: 10, clips: [newClip({ trackId: 'v', name: 'x', asset: id, start: 0, length: 1 })] });
      await lib.upsertSongs([uses(ids[0], 0), uses(ids[1], 1)]);
      await lib.addSnapshot({ ...uses(ids[2], 0) }, 'Before', 'named');
      await lib.removeSongs(['song1']);
      await lib.putUserTemplates([{ id: 't', name: 'T', at: 1, project: uses(ids[3], 3) }]);
      store.set('stagewrite3:journal:song9:elsewhere', JSON.stringify({ project: uses(ids[4], 9) }));
      await (await import('../../state/db')).openDb().then((d) => d.put('songs', 'future', { ...uses(ids[5], 5), id: 'future', schemaVersion: 99 }));
      await assets.writeAudio([['sounds', ids[6], { name: 'Kick' }]]);
      const open = uses(ids[7], 7);
      expect((await tool.findUnused([open])).map((a) => a.id)).toEqual([ids[8], ids[9]]);

      // Something may have started to use a file since the list was shown.
      const now = [open, uses(ids[8], 7)];
      expect(await tool.deleteUnused([ids[8], ids[9], ids[0]], () => now)).toMatchObject({ deleted: [{ id: ids[9] }], kept: 2 });
      expect((await assets.listAssets()).length).toBe(9);
      held = [{ name: 'stagewrite3:tab:another' }];
      expect(await tool.deleteUnused([ids[8]], () => [open])).toHaveProperty('refused');
      expect((await assets.listAssets()).length).toBe(9);
    });
    it('are never guessed at when something cannot be read', async () => {
      const { assets, tool } = await start();
      await assets.writeAudio([['info', A, file(A)]]);
      vi.stubGlobal('localStorage', { get length() { throw new Error('blocked'); } });
      await expect(tool.findUnused([])).rejects.toThrow();
    });
  });
});
