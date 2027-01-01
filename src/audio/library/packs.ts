// Recorded instruments kept on this device, to be played without a connection. They lie in the cache from which the
// service worker answers (public/sw.js), where whatever a song has played is kept too. So an instrument may be here
// in part without having been asked for. Nothing is ever fetched from here unless the user says so.
import { useSyncExternalStore } from 'react';
import { infoOf, LIBRARY } from './catalogue';
import { folderOf } from './load';
import type { LibraryFile, LibraryInfo } from './types';

/** Must match the cache name used for samples in public/sw.js. */
export const SAMPLE_CACHE = 'stagewrite-samples-v1';
const LIST = 'zones.json', AT_ONCE = 4;

export type PackState = 'none' | 'part' | 'here' | 'busy';
export interface Pack { state: PackState; /** Files that are here, of how many. */ files: number; of: number; /** Bytes that have arrived, while it is being saved. */ bytes?: number; problem?: 'offline' | 'full' }
type Packs = Readonly<Record<string, Pack>>;

const href = (path: string) => new URL(path, location.href).href;
/** All recordings of an instrument, whatever version of it: an older one is of no use any more. */
const anyOf = (id: string) => href(`${import.meta.env.BASE_URL}samples/lib/${id}@`);
/** Files of each instrument, by its folder. Two recordings may share one, so only its list can say. */
const counts = new Map<string, number>();
const filesOf = (i: LibraryInfo) => counts.get(folderOf(i.id)) ?? i.recordings;
async function count(i: LibraryInfo, cache: Cache): Promise<void> {
  const folder = folderOf(i.id), kept = counts.has(folder) ? undefined : await cache.match(href(folder + LIST));
  if (kept) try { counts.set(folder, Object.keys((await kept.json() as LibraryFile).bytes).length); } catch { /* not a list: it is fetched again when the instrument is saved */ }
}

/** What is here of an instrument, from the addresses in the cache. */
export function packOf(info: LibraryInfo, urls: readonly string[]): Pack {
  const folder = href(folderOf(info.id)), mine = urls.filter((u) => u.startsWith(folder)), files = mine.filter((u) => !u.endsWith(`/${LIST}`)).length, of = filesOf(info);
  return { state: files >= of && mine.length > files ? 'here' : files ? 'part' : 'none', files: Math.min(files, of), of };
}

let packs: Packs | null = null;
const listeners = new Set<() => void>(), jobs = new Map<string, AbortController>();
const put = (next: Packs) => { packs = next; listeners.forEach((l) => l()); };
const set = (id: string, p: Pack) => put({ ...packs, [id]: p });
export const canKeep = () => typeof window !== 'undefined' && 'caches' in window;

/** Look again at what is here. Asks nothing of the network. */
export async function lookAtPacks(): Promise<void> {
  if (!canKeep()) return;
  try {
    const cache = await caches.open(SAMPLE_CACHE), all = (await cache.keys()).map((r) => r.url), old = new Set(LIBRARY.flatMap((i) => { const now = href(folderOf(i.id)), any = anyOf(i.id); return all.filter((u) => u.startsWith(any) && !u.startsWith(now)); })), urls = all.filter((u) => !old.has(u));
    // Nothing plays an older version of an instrument any more, and it would take up room that nobody could free.
    await Promise.all([...old].map((u) => cache.delete(u)));
    await Promise.all(LIBRARY.map((i) => (urls.includes(href(folderOf(i.id) + LIST)) ? count(i, cache) : undefined)));
    put(Object.fromEntries(LIBRARY.map((i) => [i.id, jobs.has(i.id) && packs?.[i.id] ? packs[i.id] : { ...packOf(i, urls), ...(packs?.[i.id]?.problem ? { problem: packs[i.id].problem } : {}) }])));
  } catch { put(packs ?? {}); }
}
/** Null until the first look is over. */
export const usePacks = (): Packs | null => useSyncExternalStore((l) => { listeners.add(l); if (listeners.size === 1) void lookAtPacks(); return () => { listeners.delete(l); }; }, () => packs);

/** Save an instrument whole, with every recording an export uses. False when it could not all be saved, or was stopped. */
export async function savePack(id: string): Promise<boolean> {
  const info = infoOf(id);
  if (!info || !canKeep() || jobs.has(id)) return false;
  const job = new AbortController(), { signal } = job;
  let of = filesOf(info);
  jobs.set(id, job);
  set(id, { state: 'busy', files: 0, of, bytes: 0 });
  let files = 0, bytes = 0, problem: Pack['problem'];
  try {
    const cache = await caches.open(SAMPLE_CACHE), folder = href(folderOf(id));
    const fetchTo = async (file: string): Promise<Response> => {
      const url = folder + file, kept = await cache.match(url);
      if (kept) return kept;
      const res = await fetch(url, { signal });
      // A page that stands in for a missing file is not a recording.
      if (!res.ok || res.headers.get('content-type')?.includes('text/html')) throw new TypeError(file);
      await cache.put(url, res.clone());
      return res;
    };
    const list = await (await fetchTo(LIST)).json() as LibraryFile, queue = Object.entries(list.bytes);
    counts.set(folderOf(id), of = queue.length);
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      for (let next = queue.shift(); next && !signal.aborted && !problem; next = queue.shift()) {
        await fetchTo(next[0]);
        files++; bytes += next[1];
        if (!signal.aborted && !problem) set(id, { state: 'busy', files, of, bytes });
      }
    }));
  } catch (e) { if (!signal.aborted) problem = (e as Error).name === 'QuotaExceededError' ? 'full' : 'offline'; job.abort(); }
  jobs.delete(id);
  const { problem: _old, ...was } = packs?.[id] ?? { state: 'none', files, of };
  set(id, { ...was, state: files >= of ? 'here' : 'part', ...(problem ? { problem } : {}) });
  await lookAtPacks();
  return !problem && packs?.[id]?.state === 'here';
}
/** Stop saving. What has arrived stays, and the rest can be fetched later. */
export const stopPack = (id: string) => jobs.get(id)?.abort();

/** Take an instrument off this device. Songs that use it fetch what they play again. */
export async function dropPack(id: string): Promise<void> {
  stopPack(id);
  const cache = await caches.open(SAMPLE_CACHE), from = anyOf(id);
  await Promise.all((await cache.keys()).filter((r) => r.url.startsWith(from)).map((r) => cache.delete(r)));
  if (packs?.[id]) { const { problem: _gone, ...rest } = packs[id]; put({ ...packs, [id]: rest }); }
  await lookAtPacks();
}
