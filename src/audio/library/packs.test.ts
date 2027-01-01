import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIBRARY } from './catalogue';
import { folderOf } from './load';
import { dropPack, lookAtPacks, packOf, SAMPLE_CACHE, savePack } from './packs';

vi.stubGlobal('location', { href: 'http://localhost/' });
const info = LIBRARY[0], at = (file: string) => new URL(folderOf(info.id) + file, location.href).href;
const names = Array.from({ length: info.recordings }, (_, i) => `f${i}.flac`), list = { version: 1, zones: [], bytes: Object.fromEntries(names.map((n) => [n, 10])) };
let store: Map<string, Response>, asked: string[];
beforeEach(async () => {
  store = new Map(); asked = [];
  const url = (r: string | Request) => (typeof r === 'string' ? r : r.url);
  const cache = { keys: async () => [...store.keys()].map((u) => new Request(u)), match: async (r: string) => store.get(url(r))?.clone(), put: async (r: string, x: Response) => { store.set(url(r), x); }, delete: async (r: Request) => store.delete(url(r)) };
  const kept = { open: async (name: string) => { expect(name).toBe(SAMPLE_CACHE); return cache; } };
  vi.stubGlobal('location', { href: 'http://localhost/' });
  vi.stubGlobal('window', { caches: kept });
  vi.stubGlobal('caches', kept);
  vi.stubGlobal('fetch', async (u: string) => { asked.push(u); return new Response(u.endsWith('zones.json') ? JSON.stringify(list) : 'x', { status: u.includes('f7.') && asked.includes('fail') ? 404 : 200 }); });
  await lookAtPacks();
});
afterEach(() => vi.unstubAllGlobals());

describe('instruments kept on this device', () => {
  it('asks the network for nothing by looking', async () => { await lookAtPacks(); expect(asked).toEqual([]); });
  it('tells none, part and all of an instrument apart', () => {
    expect(packOf(info, []).state).toBe('none');
    expect(packOf(info, [at('zones.json')]).state).toBe('none');
    expect(packOf(info, [at('zones.json'), at(names[0])])).toMatchObject({ state: 'part', files: 1 });
    expect(packOf(info, names.map(at)).state).toBe('part');
    expect(packOf(info, [at('zones.json'), ...names.map(at)]).state).toBe('here');
  });
  it('saves what is missing and takes everything away, older versions too', async () => {
    store.set(at(names[3]), new Response('x'));
    expect(await savePack(info.id)).toBe(true);
    expect(asked).not.toContain(at(names[3]));
    expect(store.size).toBe(info.recordings + 1);
    const older = at(names[0]).replace(`@${info.rev}/`, '@0/'), other = new URL('samples/piano/C4.mp3', location.href).href;
    store.set(older, new Response('x')); store.set(other, new Response('x'));
    await dropPack(info.id);
    expect([...store.keys()]).toEqual([other]);
  });
  it('clears away files of an older version of an instrument as soon as it looks, and nothing else', async () => {
    const older = at(names[0]).replace(`@${info.rev}/`, '@0/'), other = new URL('samples/piano/C4.mp3', location.href).href, stranger = new URL('samples/lib/somebody@1/a.flac', location.href).href;
    for (const u of [older, older.replace('f0', 'f1'), other, stranger, at(names[0])]) store.set(u, new Response('x'));
    await lookAtPacks();
    expect([...store.keys()].sort()).toEqual([at(names[0]), other, stranger].sort());
  });
  it('does not call an instrument saved when a file did not come', async () => {
    asked.push('fail');
    expect(await savePack(info.id)).toBe(false);
    expect(store.has(at('f7.flac'))).toBe(false);
  });
});
