// The song library. Each song is its own IndexedDB record, held in memory for instant reads.
// The open song is also written synchronously to a localStorage journal, because a page that is
// closing (or crashing) cannot wait for IndexedDB. Whichever copy is newer wins on the next start.
//
// Songs from version 2 are copied, never moved: the old keys stay exactly as they were.
import { memoryDb, openDb, type Db } from './db';
import { parseProject, type Project } from './schema';
import { uid } from '../music/theory';

const V2_LIBRARY = 'stagewrite2:library';
const V2_DRAFT = 'stagewrite2:draft';
const V2_CURRENT = 'stagewrite2:current';
const CURRENT = 'stagewrite3:current';
const JOURNAL = 'stagewrite3:journal';

const safeGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const safeSet = (k: string, v: string) => { try { localStorage.setItem(k, v); return true; } catch { return false; } };
const safeParse = (raw: string | null): unknown => { try { return raw === null ? null : JSON.parse(raw); } catch { return null; } };

type Listener = () => void;
let db: Db = memoryDb();
let songs = new Map<string, Project>();
/** Newest first. Replaced, never mutated, so it can be used as a React snapshot. */
let list: Project[] = [];
let unreadable = 0;
const listeners = new Set<Listener>();
let channel: BroadcastChannel | null = null;

const publish = () => {
  list = [...songs.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  listeners.forEach((l) => l());
};

export function subscribeLibrary(l: Listener) { listeners.add(l); return () => { listeners.delete(l); }; }
export const loadLibrary = (): Project[] => list;
export const getSong = (id: string): Project | undefined => songs.get(id);
/** Records that this version cannot read. They are left on disk untouched. */
export const unreadableCount = () => unreadable;
export const storageIsPersistent = () => db.persistent;

/** Songs to copy out of version 2 storage. Exported for tests. */
export function collectV2(libraryRaw: string | null, draftRaw: string | null): Project[] {
  const lib = safeParse(libraryRaw);
  const out = new Map<string, Project>();
  if (Array.isArray(lib)) for (const x of lib) { const p = parseProject(x); if (p && !out.has(p.id)) out.set(p.id, p); }
  const draft = parseProject(safeParse(draftRaw));
  if (draft) {
    const saved = out.get(draft.id);
    const same = saved && JSON.stringify({ ...saved, updatedAt: 0 }) === JSON.stringify({ ...draft, updatedAt: 0 });
    // Version 2.0 kept unsaved edits only in the draft. When it differs from the saved song, keep both.
    if (saved && !same) {
      const kept = { ...saved, id: `${saved.id}-saved`, name: `${saved.name} (saved version)`.slice(0, 80) };
      out.set(kept.id, kept);
    }
    out.set(draft.id, draft);
  }
  return [...out.values()];
}

async function importV2() {
  const seen = new Set<string>(((await db.get('meta', 'v2-imported')) as string[] | undefined) ?? []);
  const found = collectV2(safeGet(V2_LIBRARY), safeGet(V2_DRAFT)).filter((p) => !seen.has(p.id));
  for (const p of found) {
    if (!songs.has(p.id)) { await db.put('songs', p.id, p); songs.set(p.id, p); }
    seen.add(p.id);
  }
  if (found.length) await db.put('meta', 'v2-imported', [...seen]);
  if (safeGet(CURRENT) === null) {
    const draft = parseProject(safeParse(safeGet(V2_DRAFT)));
    const id = draft?.id ?? safeGet(V2_CURRENT);
    if (id) safeSet(CURRENT, id);
  }
}

export interface StartReport { recovered: Project | null; importedV2: boolean }

/** Load everything. Must finish before the first render. Never throws. */
export async function initLibrary(): Promise<StartReport> {
  const report: StartReport = { recovered: null, importedV2: false };
  db = await openDb();
  try {
    for (const { value } of await db.all('songs')) {
      const p = parseProject(value);
      if (p) songs.set(p.id, p); else unreadable++;
    }
  } catch { db = memoryDb(); }
  const before = songs.size;
  try { await importV2(); } catch { /* the version 2 copy is still in place; it is tried again next time */ }
  report.importedV2 = songs.size > before;

  const j = safeParse(safeGet(JOURNAL)) as { project?: unknown } | null;
  const journal = parseProject(j?.project);
  if (journal) {
    const saved = songs.get(journal.id);
    // A song deleted in another tab is in neither place and must not come back from the journal.
    const deleted = !saved && ((await db.get('meta', `deleted:${journal.id}`).catch(() => undefined)) !== undefined);
    if (!deleted && (!saved || saved.updatedAt < journal.updatedAt)) {
      songs.set(journal.id, journal);
      report.recovered = journal;
      void db.put('songs', journal.id, journal).catch(() => {});
    }
  }
  if (typeof BroadcastChannel !== 'undefined' && typeof window !== 'undefined') {
    channel = new BroadcastChannel('stagewrite3');
    channel.onmessage = (e: MessageEvent<{ id: string }>) => { void refresh(e.data.id); };
  }
  publish();
  return report;
}

async function refresh(id: string) {
  const p = parseProject(await db.get('songs', id).catch(() => null));
  if (p) songs.set(p.id, p); else songs.delete(id);
  publish();
}

/** Save one song. Resolves false when it could not be written to disk. */
export async function upsertSong(p: Project): Promise<boolean> {
  songs.set(p.id, p);
  publish();
  try {
    await db.put('songs', p.id, p);
    channel?.postMessage({ id: p.id });
    return db.persistent;
  } catch { return false; }
}

export async function upsertSongs(ps: Project[]): Promise<boolean> {
  const results = await Promise.all(ps.map(upsertSong));
  return results.every(Boolean);
}

export async function removeSong(id: string): Promise<boolean> {
  songs.delete(id);
  publish();
  try {
    await db.remove('songs', id);
    await db.put('meta', `deleted:${id}`, Date.now());
    channel?.postMessage({ id });
    return true;
  } catch { return false; }
}

export const getCurrentId = (): string | null => safeGet(CURRENT);
export const setCurrentId = (id: string) => { safeSet(CURRENT, id); };

/** Synchronous copy of the open song. False when it did not fit. */
export const writeJournal = (p: Project): boolean => safeSet(JOURNAL, JSON.stringify({ project: p }));

// ---------- version history ----------

export interface Snapshot { id: string; songId: string; at: number; label: string; project: Project }
const SNAPSHOTS_PER_SONG = 20;

export async function listSnapshots(songId: string): Promise<Snapshot[]> {
  const rows = await db.all('snapshots').catch(() => []);
  return rows.flatMap(({ value }) => {
    const v = value as Snapshot;
    if (v?.songId !== songId) return [];
    const project = parseProject(v.project);
    return project ? [{ ...v, project }] : [];
  }).sort((a, b) => b.at - a.at);
}

export async function addSnapshot(project: Project, label: string): Promise<boolean> {
  try {
    const s: Snapshot = { id: uid(), songId: project.id, at: Date.now(), label, project };
    await db.put('snapshots', s.id, s);
    for (const old of (await listSnapshots(project.id)).slice(SNAPSHOTS_PER_SONG)) await db.remove('snapshots', old.id);
    return db.persistent;
  } catch { return false; }
}

/** Everything StageWrite keeps on this device, for the recovery screen's download. */
export async function rawStorageDump(): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && (k.startsWith('stagewrite') || k.startsWith('sw2:') || k.startsWith('sw3:'))) out[k] = localStorage.getItem(k);
    }
  } catch { /* storage blocked */ }
  for (const s of ['songs', 'snapshots'] as const) out[`db:${s}`] = await db.all(s).catch(() => []);
  return out;
}
