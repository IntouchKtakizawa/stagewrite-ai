// Files of sound that belong to the user: imports, recordings and bounces. They live in a database of
// their own, so songs stay small and quick to save, and a problem with one cannot damage the other.
// A song refers to a file by id. The id is made from the contents, so the same file is stored once.
// Nothing here is ever deleted by itself: see `unusedAssets` in features/projects.
import { StorageError, type StorageProblem } from './db';
import { uid } from '../music/theory';

/** starter: a sound that comes with StageWrite, made by its own instruments. */
export type AssetSource = 'import' | 'recording' | 'bounce' | 'package' | 'freeze' | 'starter';
export interface AssetInfo {
  id: string;
  name: string;
  type: string;
  /** Bytes. */
  size: number;
  seconds: number;
  sampleRate: number;
  channels: number;
  source: AssetSource;
  created: number;
}
/** Loudest and quietest sample of every `per` samples, as -127..127 pairs, one list per channel. */
export interface Peaks { per: number; channels: Int8Array[]; }

/** A recording being made, so that a crash loses a second at most. */
export interface TakeInfo { id: string; name: string; sampleRate: number; channels: number; started: number; songId: string; trackId: string; start: number; /** Seconds to skip at the front. */ skip: number;
  /** Where in the song it was at which time of the audio clock, for putting it back after a crash. */
  legs?: { time: number; tick: number }[]; latency?: number; punch?: { start: number; end: number } | null }

const DB_NAME = 'stagewrite-audio';
const STORES = ['info', 'data', 'peaks', 'takes', 'chunks', 'sounds'] as const;
export type AudioStore = (typeof STORES)[number];
const OPEN_TIMEOUT_MS = 6000;

const nameOf = (e: unknown) => (e as { name?: string } | null)?.name;
const problemOf = (e: unknown): StorageProblem => (nameOf(e) === 'QuotaExceededError' ? 'full' : nameOf(e) === 'InvalidStateError' ? 'closed' : 'failed');
const done = <T,>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(new StorageError(problemOf(r.error), r.error)); });

/** Stands in when the browser has no database: everything works until the page is closed. */
const memory = new Map<AudioStore, Map<string, unknown>>(STORES.map((s) => [s, new Map()]));
let opening: Promise<IDBDatabase | null> | null = null;

/** Once there was a database, doing without it would lose what is stored from then on, and nobody would know. */
let hadOne = false;

function open(): Promise<IDBDatabase | null> {
  if (opening) return opening;
  const made = new Promise<IDBDatabase | null>((ok, no) => {
    const without = (e?: unknown) => {
      if (hadOne) no(new StorageError('failed', e)); else ok(null);
    };
    let req: IDBOpenDBRequest;
    let late = false;
    const timer = setTimeout(() => { late = true; without(); }, OPEN_TIMEOUT_MS);
    try { req = indexedDB.open(DB_NAME, 1); } catch (e) { clearTimeout(timer); without(e); return; }
    req.onupgradeneeded = () => { for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s); };
    req.onerror = () => { clearTimeout(timer); without(req.error); };
    req.onsuccess = () => {
      clearTimeout(timer);
      const db = req.result;
      if (late) { db.close(); return; }
      hadOne = true;
      db.onversionchange = () => { db.close(); opening = null; };
      db.onclose = () => { opening = null; };
      ok(db);
    };
  });
  opening = made;
  // The next one to ask tries again.
  made.catch(() => { if (opening === made) opening = null; });
  return made;
}

/** False when files are only held until the page closes. */
export const assetsPersist = async () => (await open()) !== null;

async function run<T>(stores: AudioStore[], mode: IDBTransactionMode, work: (tx: IDBTransaction) => Promise<T> | T, inMemory: () => T): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const db = await open();
    if (!db) return inMemory();
    let tx: IDBTransaction;
    try { tx = db.transaction(stores, mode, mode === 'readwrite' ? { durability: 'strict' } : undefined); } catch (e) {
      // The browser dropped the connection, or another tab upgraded it. Open it again once.
      if (attempt || nameOf(e) !== 'InvalidStateError') throw new StorageError(problemOf(e), e);
      opening = null;
      continue;
    }
    const finished = new Promise<void>((ok, no) => { tx.oncomplete = () => ok(); tx.onabort = () => no(new StorageError(problemOf(tx.error), tx.error)); });
    finished.catch(() => { /* reported below, or by `work` */ });
    const out = await work(tx);
    if (mode === 'readwrite') await finished;
    return out;
  }
}

const mem = (s: AudioStore) => memory.get(s)!;
export const readAudio = <T,>(store: AudioStore, key: string): Promise<T | undefined> => run([store], 'readonly', (tx) => done(tx.objectStore(store).get(key) as IDBRequest<T | undefined>), () => mem(store).get(key) as T | undefined);
export const writeAudio = (rows: [AudioStore, string, unknown][]): Promise<void> => run([...new Set(rows.map((r) => r[0]))], 'readwrite', (tx) => { for (const [s, k, v] of rows) tx.objectStore(s).put(v, k); }, () => { for (const [s, k, v] of rows) mem(s).set(k, v); });
export const dropAudio = (rows: [AudioStore, string][]): Promise<void> => (rows.length ? run([...new Set(rows.map((r) => r[0]))], 'readwrite', (tx) => { for (const [s, k] of rows) tx.objectStore(s).delete(k); }, () => { for (const [s, k] of rows) mem(s).delete(k); }) : Promise.resolve());
export const listAudio = <T,>(store: AudioStore, prefix = ''): Promise<T[]> => run([store], 'readonly', (tx) => done(tx.objectStore(store).getAll(prefix ? IDBKeyRange.bound(prefix, `${prefix}\uffff`) : null) as IDBRequest<T[]>), () => [...mem(store)].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([, v]) => v as T));
export const audioKeys = (store: AudioStore, prefix = ''): Promise<string[]> => run([store], 'readonly', async (tx) => (await done(tx.objectStore(store).getAllKeys(prefix ? IDBKeyRange.bound(prefix, `${prefix}\uffff`) : null))).map(String), () => [...mem(store).keys()].filter((k) => k.startsWith(prefix)).sort());

/** 32 hex digits of the SHA-256 of the contents, or a random id where the browser cannot hash. */
export async function contentId(bytes: ArrayBuffer): Promise<string> {
  if (!globalThis.crypto?.subtle) return `r${uid()}${uid()}`;
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...h.subarray(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const changed = new Set<() => void>();
/** Called when files are added, renamed or deleted. */
export const onAssets = (fn: () => void) => { changed.add(fn); return () => { changed.delete(fn); }; };
export const assetsChanged = () => changed.forEach((fn) => fn());

/** Store a file. When the same contents are already there, the stored entry is returned unchanged. */
export async function putAsset(bytes: ArrayBuffer, about: Omit<AssetInfo, 'id' | 'size' | 'created'>, peaks?: Peaks): Promise<AssetInfo> {
  const id = await contentId(bytes);
  const [known, stored] = await Promise.all([getAsset(id), assetBytes(id)]);
  // The stored bytes are looked at too: importing a file again is how a damaged one is repaired.
  if (known && stored && stored.byteLength === bytes.byteLength && (await contentId(stored)) === id) return known;
  const info: AssetInfo = known ?? { ...about, id, size: bytes.byteLength, created: Date.now() };
  await writeAudio([['info', id, info], ['data', id, bytes], ...(peaks ? [['peaks', id, peaks] as [AudioStore, string, unknown]] : [])]);
  assetsChanged();
  return info;
}

export const getAsset = (id: string) => readAudio<AssetInfo>('info', id);
export const assetBytes = (id: string) => readAudio<ArrayBuffer>('data', id);
export const listAssets = () => listAudio<AssetInfo>('info');
export async function renameAsset(id: string, name: string) { const a = await getAsset(id); if (a && name.trim()) { await writeAudio([['info', id, { ...a, name: name.trim().slice(0, 120) }]]); assetsChanged(); } }
export async function deleteAssets(ids: readonly string[]) { await dropAudio(ids.flatMap((id): [AudioStore, string][] => [['info', id], ['data', id], ['peaks', id]])); assetsChanged(); }

/** Which of these files are not on this device. */
export async function missingAssets(ids: Iterable<string>): Promise<string[]> {
  const have = new Set(await audioKeys('data'));
  return [...ids].filter((id) => !have.has(id));
}

/** Ids of files whose contents no longer match, for ids that were made from the contents. */
export async function damagedAssets(ids: Iterable<string>): Promise<string[]> {
  const bad: string[] = [];
  for (const id of ids) { const b = await assetBytes(id); if (b && !id.startsWith('r') && await contentId(b) !== id) bad.push(id); }
  return bad;
}

export interface Room { used: number; quota: number; persisted: boolean }
/** How much this site stores and may store, where the browser says. */
export async function storageRoom(): Promise<Room | null> {
  try {
    const [e, persisted] = await Promise.all([navigator.storage.estimate(), navigator.storage.persisted?.() ?? false]);
    return e.quota ? { used: e.usage ?? 0, quota: e.quota, persisted } : null;
  } catch { return null; }
}
/** Ask the browser not to clear this site's files when the disk fills up. Some ask the user, so call it after an import or a recording. */
export async function keepStorage(): Promise<boolean> { try { return await navigator.storage.persist(); } catch { return false; } }
