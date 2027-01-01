// The song library. Each song is its own IndexedDB record, held in memory for instant reads.
//
// Three rules keep songs safe:
// 1. Every write is conditional. A record carries a revision number, and a tab may only replace the
//    revision it started from, so two tabs can never silently overwrite each other. A record this
//    version cannot read is never replaced at all.
// 2. Until a change is confirmed on disk it is also in a localStorage journal, written at once,
//    because a page that is closing (or crashing) cannot wait for IndexedDB.
// 3. Deleting moves a song to "Recently deleted". Only the user empties that.
//
// Songs from version 2 are copied, never moved: the old keys stay exactly as they were.
import { memoryDb, openDb, StorageError, type Change, type Db, type StorageProblem } from './db';
import { OLD_FORMAT, stamped } from './format';
import { LIMITS, parseProject, type Project } from './schema';
import { uid } from '../music/theory';

export type { StorageProblem } from './db';

const V2_LIBRARY = 'stagewrite2:library';
const V2_DRAFT = 'stagewrite2:draft';
const V2_CURRENT = 'stagewrite2:current';
const CURRENT = 'stagewrite3:current';
const JOURNAL = 'stagewrite3:journal';
const TAB = 'stagewrite3:tab';
const tabLock = (id: string) => `stagewrite3:tab:${id}`;

/** This page load. Not the browser tab: a reloaded page is a new writer. */
const tab = uid() + uid();

const safeGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const safeSet = (k: string, v: string) => { try { localStorage.setItem(k, v); return true; } catch { return false; } };
const safeRemove = (k: string) => { try { localStorage.removeItem(k); } catch { /* storage blocked */ } };
const sessionGet = (k: string) => { try { return sessionStorage.getItem(k); } catch { return null; } };
const sessionSet = (k: string, v: string) => { try { sessionStorage.setItem(k, v); } catch { /* storage blocked */ } };
const safeParse = (raw: string | null): unknown => { try { return raw === null ? null : JSON.parse(raw); } catch { return null; } };

// ---------- what is known ----------

type Listener = () => void;
let db: Db = memoryDb();
const songs = new Map<string, Project>();
/** Newest first. Replaced, never mutated, so it can be used as a React snapshot. */
let list: Project[] = [];
let folders: string[] = [];
let trash: TrashedSong[] = [];
/** Revision and writer of each record, as last seen on disk. */
const revs = new Map<string, number>();
const writers = new Map<string, string | undefined>();
/** Revision the editor's copy of a song started from. Only the editor's own reads and writes move it. */
const bases = new Map<string, number>();
/** Songs whose latest state is in memory but not on disk. */
const unsaved = new Map<string, Project>();
/** Ids of records this version cannot read, and how many such songs sit in version 2 storage. */
const unreadable = new Set<string>();
let unreadableV2 = 0;
/** What is known about those songs. Replaced, never mutated. */
let damaged: DamagedSong[] = [];
let writeProblem: StorageProblem | null = null;
let openId: string | null = null;
/** The song as it was handed to the editor. */
let opened: Project | undefined;
let channel: BroadcastChannel | null = null;
const listeners = new Set<Listener>();

const publish = () => {
  list = [...songs.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  listeners.forEach((l) => l());
};

export function subscribeLibrary(l: Listener) { listeners.add(l); return () => { listeners.delete(l); }; }
export const loadLibrary = (): Project[] => list;
export const getSong = (id: string): Project | undefined => songs.get(id);
export const loadFolders = (): string[] => folders;
export const loadTrash = (): TrashedSong[] => trash;
/** Records that this version cannot read. They are left on disk untouched. */
export const unreadableCount = () => unreadable.size + unreadableV2;
/** A stored song that cannot be read, by the name it had, with how many of its versions can. */
export interface DamagedSong { id: string; name: string; versions: number }
export const damagedSongs = (): DamagedSong[] => damaged;
export const storageIsPersistent = () => db.persistent;
/** Why songs are not reaching the disk, or null when they are. */
export const storageProblem = (): StorageProblem | null => db.problem ?? writeProblem;
export const isUnsaved = (id: string) => unsaved.has(id);
/** Ids that must not be given to a new song, whether or not the song can be shown. */
export const takenIds = (): Set<string> => new Set([...songs.keys(), ...unreadable, ...trash.map((t) => t.project.id)]);

export type NoticeFn = (message: string) => void;
const noticeListeners = new Set<NoticeFn>();
/** Things the library had to decide on its own, for the user to know about. */
export function onNotice(l: NoticeFn) { noticeListeners.add(l); return () => { noticeListeners.delete(l); }; }
const notice = (m: string) => noticeListeners.forEach((l) => l(m));

/** `song` is null when it was deleted. */
export type RemoteFn = (id: string, song: Project | null) => void;
const remoteListeners = new Set<RemoteFn>();
export function onRemoteChange(l: RemoteFn) { remoteListeners.add(l); return () => { remoteListeners.delete(l); }; }

// One job at a time, so that a save never collides with an earlier save from the same tab.
let tail: Promise<unknown> = Promise.resolve();
function queue<T>(job: () => Promise<T>): Promise<T> {
  const run = tail.then(job);
  tail = run.catch(() => {});
  return run;
}
const announce = (ids: string[]) => { if (ids.length) channel?.postMessage({ ids }); };
const problemOf = (e: unknown): StorageProblem => (e instanceof StorageError ? e.problem : 'failed');
const noteProblem = (p: StorageProblem | null) => { if (writeProblem !== p) { writeProblem = p; listeners.forEach((l) => l()); } };

// ---------- records ----------

type Stored = Record<string, unknown> | undefined;
const formatIn = (x: unknown) => { const v = (x as Stored)?.schemaVersion; return typeof v === 'number' ? v : 0; };
/** The newest format that an older StageWrite reads, for a record of this format. */
const readBy = (format: number) => Math.max(OLD_FORMAT, format);
export const olderLabel = (format: number) => `The last version that StageWrite ${readBy(format)} can open`;
/** Whether a version was kept because the song then needed a newer StageWrite. */
export const isOlderCopy = (label: string) => /^The last version that StageWrite \d+ can open$/.test(label);
const revOf = (x: unknown) => { const r = (x as Stored)?.rev; return typeof r === 'number' ? r : 0; };
const writerOf = (x: unknown) => { const b = (x as Stored)?.by; return typeof b === 'string' ? b : undefined; };
const record = (p: Project, rev: number) => ({ ...stamped(p), rev, by: tab });

/** True when nothing but the open section differs. Cheap: songs are immutable, so parts are compared by identity. */
export const sameWork = (a: Project, b: Project): boolean =>
  a === b || (Object.keys(a) as (keyof Project)[]).every((k) => k === 'activeSection' || k === 'updatedAt' || Object.is(a[k], b[k]));

const plain = (x: unknown) => { const p = parseProject(x); return p && JSON.stringify({ ...p, activeSection: 0, updatedAt: 0 }); };
/** True when two copies of a song hold the same music, wherever they were read from. */
export const sameSong = (a: Project, b: Project): boolean => a === b || plain(a) === plain(b);

const withSuffix = (name: string, suffix: string) => `${name.slice(0, LIMITS.name - suffix.length - 3)} (${suffix})`;
/** The same song under a new id, so that it can stand beside the original. */
export const asCopy = (p: Project, suffix: string): Project => ({ ...p, id: uid() + uid(), name: withSuffix(p.name, suffix) });

const learn = (p: Project, rev: number, by: string | undefined) => { songs.set(p.id, p); revs.set(p.id, rev); writers.set(p.id, by); };
const forget = (id: string) => { songs.delete(id); revs.delete(id); writers.delete(id); unsaved.delete(id); };

/**
 * Keep a song that did not reach the disk, with the revision its edits started from. Another tab may
 * write the song meanwhile, and only that number tells the two apart.
 */
function hold(p: Project, base: number) {
  if (!unsaved.has(p.id) && !(p.id === openId && bases.has(p.id))) bases.set(p.id, base);
  unsaved.set(p.id, p);
}
/** The revision that changes to this song started from. */
const baseOf = (id: string) => (id === openId || unsaved.has(id) ? bases.get(id) : undefined) ?? revs.get(id) ?? 0;

type Verdict = 'saved' | 'conflict' | 'deleted' | 'unreadable';

/**
 * The only way a song reaches the disk. Writes each song if the record is still the revision
 * expected (0: no record yet), or already holds the same music. The rest are left alone and reported.
 */
async function writeSongs(items: { song: Project; expected: number; viewOnly?: boolean }[], more: Change[] = []): Promise<Map<string, Verdict>> {
  const verdicts = new Map<string, Verdict>();
  const written = new Map<string, number>(), older = new Map<string, unknown>();
  await db.change([...items.map(({ song, expected, viewOnly }): Change => ({
    store: 'songs', key: song.id, decide: (cur) => {
      const rev = revOf(cur);
      const keep = (v: Verdict) => { verdicts.set(song.id, v); return undefined; };
      const put = (next: number) => { verdicts.set(song.id, 'saved'); written.set(song.id, next); if (cur !== undefined && formatIn(cur) < stamped(song).schemaVersion) older.set(song.id, cur); return record(song, next); };
      if (cur === undefined) return expected ? keep('deleted') : put(1);
      if (rev !== expected || !revs.has(song.id)) {
        const there = parseProject(cur);
        if (!there) return keep('unreadable');
        if (sameSong(there, song)) return put(rev);
        if (rev !== expected || expected === 0) return keep('conflict');
      }
      return put(viewOnly ? rev : rev + 1);
    },
  })),
  // The song as it was just before it first needed a newer format, which an older StageWrite could not open. Each
  // format has a place of its own, so that the copy for one is never written over by the copy for another.
  ...items.flatMap(({ song }) => Array.from({ length: stamped(song).schemaVersion - OLD_FORMAT }, (_, i) => OLD_FORMAT + i).map((format): Change => ({
    store: 'snapshots', key: `${song.id}:named:${'0'.repeat(15)}:format-${format}`,
    decide: () => (older.has(song.id) && readBy(formatIn(older.get(song.id))) === format ? { songId: song.id, at: Date.now(), label: olderLabel(format), kind: 'named', project: older.get(song.id) } : undefined),
  }))), ...more]);
  for (const { song } of items) {
    const rev = written.get(song.id);
    if (rev === undefined) continue;
    revs.set(song.id, rev);
    writers.set(song.id, tab);
    if ((unsaved.get(song.id)?.updatedAt ?? 0) <= song.updatedAt) unsaved.delete(song.id);
  }
  return verdicts;
}

// ---------- saving ----------

export type SaveResult = { ok: true } | { ok: false; why: 'conflict' | 'deleted' | StorageProblem };

/** The editor opened this song: from now on its saves are checked against the revision it has just read. */
export function openInEditor(id: string) {
  openId = id;
  opened = songs.get(id);
  // Edits that are still waiting started from an earlier revision than the one another tab may have written since.
  if (!unsaved.has(id) || !bases.has(id)) bases.set(id, revs.get(id) ?? 0);
  // The song that was open before may still be waiting for room on the disk.
  if (unsaved.size) retryLater();
}

/**
 * Save the song in the editor. Nothing is written when another tab has changed it since: that is
 * for the user to decide (see `resolve...` below).
 */
export function saveOpen(p: Project, viewOnly = false): Promise<SaveResult> {
  songs.set(p.id, p);
  publish();
  return queue(async () => {
    const expected = bases.get(p.id) ?? revs.get(p.id) ?? 0;
    try {
      const verdict = (await writeSongs([{ song: p, expected, viewOnly }])).get(p.id)!;
      if (verdict !== 'saved') return { ok: false, why: verdict === 'deleted' ? 'deleted' : 'conflict' };
      bases.set(p.id, revs.get(p.id)!);
    } catch (e) {
      hold(p, expected);
      noteProblem(problemOf(e));
      publish();
      retryLater();
      return { ok: false, why: problemOf(e) };
    }
    if (!db.persistent) { unsaved.set(p.id, p); return { ok: false, why: db.problem ?? 'none' }; }
    noteProblem(null);
    clearJournal(p);
    publish();
    if (!viewOnly) { announce([p.id]); void askToPersistOnce(); }
    return { ok: true };
  });
}

/** The editor may have opened this very copy while it was waiting to be written. That write is ours, not another tab's. */
function rebase(p: Project, from: number) {
  if (p.id === openId && p === opened && bases.get(p.id) === from) bases.set(p.id, revs.get(p.id)!);
}

/** Save songs that are not in the editor. Resolves false when any of them could not be written to disk. */
export function upsertSongs(ps: Project[]): Promise<boolean> {
  const before = new Map(ps.map((p) => [p.id, songs.get(p.id)]));
  for (const p of ps) songs.set(p.id, p);
  publish();
  return queue(async () => {
    const expected = new Map(ps.map((p) => [p.id, baseOf(p.id)]));
    try {
      const verdicts = await writeSongs(ps.map((song) => ({ song, expected: expected.get(song.id)! })));
      for (const p of ps) if (verdicts.get(p.id) === 'saved') rebase(p, expected.get(p.id)!);
      const refused = ps.filter((p) => verdicts.get(p.id) !== 'saved');
      // What is on disk stays the truth for a song that could not replace it.
      for (const p of refused) { const old = before.get(p.id); if (old) songs.set(p.id, old); else songs.delete(p.id); }
      if (refused.length) publish();
      announce(ps.map((p) => p.id));
      if (!db.persistent) for (const p of ps) hold(p, revs.get(p.id) ?? 0);
      return db.persistent && !refused.length;
    } catch (e) {
      // Still open to the user, and tried again, but honestly marked as not saved.
      for (const p of ps) { hold(p, expected.get(p.id)!); writeJournal(p); }
      noteProblem(problemOf(e));
      publish();
      retryLater();
      return false;
    }
  });
}
export const upsertSong = (p: Project): Promise<boolean> => upsertSongs([p]);

let retry: ReturnType<typeof setTimeout> | null = null;
/** Room may be made, or the database may come back. The editor retries its own song. */
function retryLater() {
  if (retry || !db.persistent) return;
  retry = setTimeout(() => {
    retry = null;
    void queue(async () => {
      const waiting = [...unsaved.values()].filter((p) => p.id !== openId);
      if (!waiting.length) return;
      try {
        const expected = new Map(waiting.map((p) => [p.id, baseOf(p.id)]));
        const verdicts = await writeSongs(waiting.map((song) => ({ song, expected: expected.get(song.id)! })));
        noteProblem(null);
        for (const p of waiting) {
          const v = verdicts.get(p.id)!;
          if (v !== 'saved') await keepBeside(p); else rebase(p, expected.get(p.id)!);
          clearJournal(p);
        }
        announce(waiting.map((p) => p.id));
        publish();
      } catch { retryLater(); }
    });
  }, 15_000);
  // Nothing in a test or a script should be kept waiting for this.
  (retry as { unref?: () => void }).unref?.();
}

/** Changes that lost their place: store them as a song of their own and say so. Call inside the queue. */
async function keepBeside(p: Project): Promise<Project> {
  const copy = asCopy(p, 'this tab');
  await writeSongs([{ song: copy, expected: 0 }]);
  // Only now: had that failed, the edits would still be waiting.
  unsaved.delete(p.id);
  learn(copy, 1, tab);
  await reread([p.id]);
  notice(`"${p.name}" was ${revs.has(p.id) ? 'also changed' : 'deleted'} in another tab. Your changes are kept as "${copy.name}".`);
  return copy;
}

/** The editor is moving on from a song whose changes could not replace what another tab saved. */
export const keepChangesBeside = (p: Project): Promise<Project | null> => queue(async () => {
  try {
    const copy = await keepBeside(p);
    clearJournal(p);
    announce([copy.id]);
    publish();
    return copy;
  } catch (e) {
    if (p.id !== openId) { hold(p, bases.get(p.id) ?? 0); retryLater(); }
    noteProblem(problemOf(e));
    publish();
    return null;
  }
});

/**
 * The user chose this tab's version: let the next save replace what is on disk now, once that has been
 * kept as a version. False, and nothing is allowed, when it could not be kept.
 */
export const acceptOverwrite = (id: string): Promise<boolean> => queue(async () => {
  let cur: unknown;
  try { cur = await db.get('songs', id); } catch (e) { noteProblem(problemOf(e)); return false; }
  if (cur !== undefined) {
    const theirs = parseProject(cur);
    if (!theirs || !await addSnapshot(theirs, 'From another tab, before it was replaced', 'named')) return false;
    revs.set(id, revOf(cur));
    bases.set(id, revOf(cur));
    return true;
  }
  bases.set(id, 0);
  revs.delete(id);
  // It is coming back as it is here, so the deleted copy has no further use.
  try { await db.remove('meta', TRASH + id); await readShelves(); } catch { /* it only stays in the bin as well */ }
  return true;
});
/** A song as it is on disk now, or null when it is not there. */
export const readSong = (id: string): Promise<Project | null> => queue(async () => {
  await reread([id]);
  return parseProject(await db.get('songs', id).catch(() => undefined));
});
/** The editor has taken over the version on disk. */
export const acceptRemote = (id: string) => { bases.set(id, revs.get(id) ?? 0); unsaved.delete(id); dropJournal(id); };

/** Change songs that are not in the editor, starting from what is on disk now. All of them or none. */
export function patchSongs(ids: string[], patch: (p: Project) => Project): Promise<boolean> {
  return queue(async () => {
    const next: { p: Project; rev: number; whole: boolean }[] = [];
    try {
      await db.change(ids.map((id): Change => ({
        store: 'songs', key: id, decide: (cur) => {
          // Edits still waiting for the disk go along, as long as nobody else has changed the song.
          const mine = baseOf(id) === revOf(cur) ? unsaved.get(id) : undefined;
          const p = mine ?? parseProject(cur);
          if (!p) return undefined;
          const changed = patch(p);
          next.push({ p: changed, rev: revOf(cur) + 1, whole: !!mine });
          return record(changed, revOf(cur) + 1);
        },
      })));
    } catch (e) { noteProblem(problemOf(e)); return false; }
    for (const { p, rev, whole } of next) {
      const waiting = !whole && unsaved.get(p.id);
      learn(p, rev, tab);
      if (waiting) songs.set(p.id, waiting);
      if (whole) { unsaved.delete(p.id); clearJournal(p); if (!db.persistent) hold(p, rev); }
    }
    announce(ids);
    publish();
    // Opened while this was being written: the editor still has the song as it was.
    for (const { p, rev } of next) if (p.id === openId && bases.get(p.id) === rev - 1) remoteListeners.forEach((l) => l(p.id, p));
    return db.persistent;
  });
}

// ---------- other tabs ----------

/** Read records again. Memory is only changed by an answer: a failed read proves nothing. */
async function reread(ids: string[]) {
  for (const id of ids) {
    let cur: unknown;
    try { cur = await db.get('songs', id); } catch { continue; }
    // Not on disk, but there are edits here that never got there. Those are not for another tab to throw away.
    if (cur === undefined && unsaved.has(id) && (id !== openId || !revs.has(id))) { revs.delete(id); writers.delete(id); continue; }
    if (cur === undefined) { forget(id); unreadable.delete(id); continue; }
    const p = parseProject(cur);
    if (!p) { forget(id); unreadable.add(id); continue; }
    unreadable.delete(id);
    revs.set(id, revOf(cur));
    writers.set(id, writerOf(cur));
    if (!unsaved.has(id)) songs.set(id, p);
  }
}

/** Another tab wrote these songs, or may have done while this one was asleep. */
const refresh = (ids: string[]) => queue(async () => {
  await reread(ids);
  await readShelves();
  await describeDamaged();
  publish();
  for (const id of ids) {
    if (bases.get(id) === undefined || bases.get(id) === (revs.get(id) ?? 0)) continue;
    // Hand over what is on disk, not a copy of the editor's own unsaved state.
    const p = parseProject(await db.get('songs', id).catch(() => undefined));
    if (p || !revs.has(id)) remoteListeners.forEach((l) => l(id, p));
  }
});
export const checkOpenSong = () => (openId && db.persistent ? refresh([openId]) : Promise.resolve());

/** Look at the records that cannot be read for what can still be said about them. They are only ever read. */
async function describeDamaged() {
  if (!unreadable.size && !damaged.length) return;
  const next: DamagedSong[] = [];
  for (const id of unreadable) {
    const raw = await db.get('songs', id).catch(() => undefined) as { name?: unknown } | undefined;
    const versions = await listSnapshots(id).catch(() => []);
    const name = typeof raw?.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, LIMITS.name) : versions[0]?.project.name;
    next.push({ id, name: name ?? 'A song without a name', versions: versions.length });
  }
  damaged = next.sort((a, b) => a.name.localeCompare(b.name));
}

// ---------- deleting ----------

export interface TrashedSong { project: Project; at: number }
const TRASH = 'trash:';

const trashChanges = (id: string): Change[] => {
  let gone: unknown;
  // Edits that never reached the disk go along too.
  const mine = unsaved.get(id);
  return [
    { store: 'songs', key: id, decide: (cur) => { gone = mine ? record(mine, revOf(cur)) : cur; return cur === undefined ? undefined : null; } },
    { store: 'meta', key: TRASH + id, decide: () => (gone === undefined ? undefined : { at: Date.now(), project: gone }) },
  ];
};

/** Move songs to "Recently deleted", with their versions. */
export function removeSongs(ids: string[]): Promise<boolean> {
  return queue(async () => {
    try { await db.change(ids.flatMap(trashChanges)); } catch (e) { noteProblem(problemOf(e)); return false; }
    for (const id of ids) { forget(id); bases.delete(id); dropJournal(id); }
    await readShelves();
    announce(ids);
    publish();
    return true;
  });
}
export const removeSong = (id: string) => removeSongs([id]);

/** Bring deleted songs back. One whose id has been used again since comes back as a copy. */
export function restoreSongs(ids: string[]): Promise<Project[] | null> {
  return queue(async () => {
    const back: Project[] = [];
    try {
      const rows = new Map((await db.all('meta', TRASH)).map((r) => [r.key.slice(TRASH.length), r.value as { project?: unknown }]));
      for (const id of ids) {
        const raw = rows.get(id)?.project;
        const found = parseProject(raw);
        if (!found) continue;
        const p = songs.has(id) || unreadable.has(id) ? asCopy(found, 'restored') : found;
        const rev = revOf(raw) + 1;
        let taken = false;
        await db.change([
          { store: 'songs', key: p.id, decide: (cur) => { taken = cur !== undefined; return taken ? undefined : record(p, rev); } },
          { store: 'meta', key: TRASH + id, decide: () => (taken ? undefined : null) },
        ]);
        if (!taken) { learn(p, rev, tab); back.push(p); }
      }
    } catch (e) { noteProblem(problemOf(e)); return null; }
    await readShelves();
    announce(back.map((p) => p.id));
    publish();
    return back;
  });
}

/** Delete for good: the song and all its versions. Only ever called after the user has confirmed it. */
export function purgeSongs(ids: string[]): Promise<boolean> {
  return queue(async () => {
    try {
      const versions = (await Promise.all(ids.map((id) => db.keys('snapshots', `${id}:`)))).flat();
      await db.change([
        ...ids.flatMap((id): Change[] => [
          { store: 'meta', key: TRASH + id, decide: () => null },
          // So that a journal left by a tab that crashed cannot bring it back.
          { store: 'meta', key: `deleted:${id}`, decide: () => Date.now() },
        ]),
        ...versions.map((key): Change => ({ store: 'snapshots', key, decide: () => null })),
      ]);
    } catch (e) { noteProblem(problemOf(e)); return false; }
    await readShelves();
    announce(ids);
    publish();
    return true;
  });
}

// ---------- folders and templates ----------

/** Folders and deleted songs, which are few enough to read together. */
async function readShelves() {
  try {
    const stored = await db.get('meta', 'folders');
    folders = Array.isArray(stored) ? stored.filter((f): f is string => typeof f === 'string') : [];
    trash = (await db.all('meta', TRASH)).flatMap(({ value }) => {
      const v = value as { at?: number; project?: unknown };
      const project = parseProject(v?.project);
      return project ? [{ project, at: Number(v.at) || 0 }] : [];
    }).sort((a, b) => b.at - a.at);
  } catch { /* keep what is known */ }
}

/** Folders the user has made. They are kept even while they hold no songs. */
export function saveFolders(change: (names: string[]) => string[]): Promise<boolean> {
  return queue(async () => {
    let next = folders;
    try {
      await db.change([{ store: 'meta', key: 'folders', decide: (cur) => (next = [...new Set(change(Array.isArray(cur) ? (cur as string[]) : []))]) }]);
    } catch (e) { noteProblem(problemOf(e)); return false; }
    folders = next;
    channel?.postMessage({ ids: [] });
    publish();
    return db.persistent;
  });
}

export interface UserTemplate { id: string; name: string; at: number; project: Project }
const TEMPLATE = 'template:';

export async function listUserTemplates(): Promise<UserTemplate[]> {
  return (await db.all('meta', TEMPLATE)).flatMap(({ key, value }) => {
    const v = value as Partial<UserTemplate> | null;
    const project = parseProject(v?.project);
    return project ? [{ id: key.slice(TEMPLATE.length), name: String(v?.name || project.name), at: Number(v?.at) || 0, project }] : [];
  }).sort((a, b) => a.name.localeCompare(b.name));
}
export async function putUserTemplates(items: UserTemplate[]): Promise<boolean> {
  try { await db.change(items.map((t): Change => ({ store: 'meta', key: TEMPLATE + t.id, decide: () => ({ ...t, project: stamped(t.project) }) }))); return db.persistent; } catch (e) { noteProblem(problemOf(e)); return false; }
}
export async function removeUserTemplate(id: string): Promise<boolean> {
  try { await db.remove('meta', TEMPLATE + id); return true; } catch { return false; }
}

// ---------- journal ----------

interface Journal { project: Project; tab?: string; base?: number; /** Written while the page was being hidden or closed, not in the middle of work. */ closing?: boolean }
const journalKey = (id: string) => `${JOURNAL}:${id}:${tab}`;
const journaled = new Map<string, Project>();

/** Revisions counted without the database mean nothing to the real one, so they must never match it. */
const NO_BASE = -1;

/** Synchronous copy of unsaved work. False when it did not fit. */
export function writeJournal(p: Project, closing = false): boolean {
  const j: Journal = { project: stamped(p), tab, base: db.persistent ? bases.get(p.id) ?? revs.get(p.id) ?? 0 : NO_BASE, closing };
  const ok = safeSet(journalKey(p.id), JSON.stringify(j));
  if (ok) journaled.set(p.id, p);
  return ok;
}
/** The last chance before the page goes: copy the waiting songs that are not in the editor. False when one did not fit. */
export function journalWaiting(): boolean {
  let ok = true;
  for (const p of unsaved.values()) {
    const j = journaled.get(p.id);
    if (p.id !== openId && !(j && sameWork(j, p)) && !writeJournal(p, true)) ok = false;
  }
  return ok;
}
/** A song other than the open one with edits that are not on disk. */
export function waitingSong(): Project | null {
  if (db.persistent) for (const p of unsaved.values()) if (p.id !== openId) return p;
  return null;
}
/** `p` is on disk, so its journal has done its job, unless it already holds something newer. */
function clearJournal(p: Project) {
  const j = journaled.get(p.id);
  if (j && (j === p || j.updatedAt < p.updatedAt || sameWork(j, p))) dropJournal(p.id);
}
function dropJournal(id: string) { if (journaled.delete(id)) safeRemove(journalKey(id)); }

/** Pages that are open now. Their journals are their own business. */
async function liveTabs(): Promise<Set<string>> {
  try {
    const { held = [] } = await navigator.locks.query();
    const live = new Set(held.map((l) => l.name ?? ''));
    // This page before it was reloaded: gone, even if the browser has not let go of its lock yet.
    const before = sessionGet(TAB);
    if (before) live.delete(tabLock(before));
    return live;
  } catch { return new Set(); }
}

export interface Recovered { name: string; at: number; how: 'restored' | 'copy' | 'version'; closing: boolean }

/** Put back work that never reached the disk. Whatever cannot safely go back in place is kept as a song of its own. */
async function recoverJournals(): Promise<Recovered[]> {
  const live = await liveTabs();
  const found: { key: string; j: Journal; project: Project }[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || (key !== JOURNAL && !key.startsWith(`${JOURNAL}:`))) continue;
      const j = safeParse(safeGet(key)) as Journal | null;
      // Not readable here, perhaps from a newer version: leave it alone.
      const project = parseProject(j?.project);
      if (j && project && !(j.tab && live.has(tabLock(j.tab)))) found.push({ key, j, project });
    }
  } catch { return []; }
  found.sort((a, b) => a.project.updatedAt - b.project.updatedAt);

  const out: Recovered[] = [];
  for (const { key, j, project: p } of found) {
    const report = (how: Recovered['how']) => out.push({ name: p.name, at: p.updatedAt, how, closing: j.closing === true });
    const saved = songs.get(p.id);
    const rev = revs.get(p.id) ?? 0;
    const sameWriter = !!saved && !!j.tab && writers.get(p.id) === j.tab;
    let song: Project = p;
    try {
      if (saved) {
        if (sameSong(saved, p)) { safeRemove(key); continue; }
        // Journals from before revisions existed can only go by the clock.
        const newer = !j.tab || sameWriter ? p.updatedAt >= saved.updatedAt : j.base === rev;
        if (!newer && (!j.tab || sameWriter)) { safeRemove(key); continue; }
        if (!newer) song = asCopy(p, 'unsaved changes');
      } else if (unreadable.has(p.id)) song = asCopy(p, 'unsaved changes');
      else {
        const binned = trash.find((t) => t.project.id === p.id);
        if (binned) {
          if (!sameSong(binned.project, p) && await addSnapshot(p, 'Changes not saved before it was deleted')) report('version');
          safeRemove(key);
          continue;
        }
        if ((await db.get('meta', `deleted:${p.id}`)) !== undefined) { safeRemove(key); continue; }
      }
      let kept = (await writeSongs([{ song, expected: song === p ? rev : 0 }])).get(song.id) === 'saved';
      if (!kept && song === p) {
        // A tab that is still open changed the song since it was read a moment ago. Keep both.
        await reread([p.id]);
        song = asCopy(p, 'unsaved changes');
        kept = (await writeSongs([{ song, expected: 0 }])).get(song.id) === 'saved';
      }
      // Refused altogether: the journal stays for the next start.
      if (!kept) continue;
      songs.set(song.id, song);
      if (db.persistent) { safeRemove(key); announce([song.id]); } else hold(song, revs.get(song.id) ?? 0);
    } catch (e) {
      // It is in memory and its journal is still there for the next start.
      songs.set(song.id, song);
      hold(song, revs.get(song.id) ?? 0);
      noteProblem(problemOf(e));
    }
    if (song !== p && getCurrentId() === p.id) setCurrentId(song.id);
    report(song === p ? 'restored' : 'copy');
  }
  return out;
}

// ---------- start ----------

/** Songs to copy out of version 2 storage. Exported for tests. */
export function collectV2(libraryRaw: string | null, draftRaw: string | null, skip: (p: Project, raw: unknown) => boolean = () => false): Project[] {
  const lib = safeParse(libraryRaw);
  const out = new Map<string, Project>(), raws = new Map<string, unknown>();
  if (Array.isArray(lib)) for (const x of lib) { const p = parseProject(x); if (p && !out.has(p.id) && !skip(p, x)) { out.set(p.id, p); raws.set(p.id, x); } }
  const rawDraft = safeParse(draftRaw), draft = parseProject(rawDraft);
  if (draft && !skip(draft, rawDraft)) {
    const saved = out.get(draft.id);
    // Version 2.0 kept unsaved edits only in the draft. When it differs from the saved song, keep both.
    if (saved && !sameSong(saved, draft) && v2Key(raws.get(draft.id)) !== v2Key(rawDraft)) {
      const kept = { ...saved, id: `${saved.id.slice(0, 30)}-saved`, name: withSuffix(saved.name, 'saved version') };
      out.set(kept.id, kept);
    }
    out.set(draft.id, draft);
  }
  return [...out.values()];
}

/** Version 2 songs that cannot be read, exactly as they were stored. */
function damagedV2(): unknown[] {
  const out: unknown[] = [];
  const raw = safeGet(V2_LIBRARY);
  const lib = safeParse(raw);
  if (Array.isArray(lib)) out.push(...lib.filter((x) => !parseProject(x)));
  else if (raw) out.push(raw);
  const draft = safeGet(V2_DRAFT);
  if (draft && !parseProject(safeParse(draft))) out.push(draft);
  return out;
}

/**
 * Which song it is and what is in it: version 2 may still be open in another tab, and go on changing it.
 * Taken from what version 2 stored, not from how it is read here: that may change with any release, and
 * every old song would seem new again.
 */
function v2Key(raw: unknown): string {
  let a = 5381, b = 52711;
  const x = raw as { id?: unknown };
  for (const c of JSON.stringify({ ...x, activeSection: 0, updatedAt: 0 })) { const n = c.codePointAt(0)!; a = Math.imul(a, 33) ^ n; b = Math.imul(b, 31) ^ n; }
  return `${typeof x.id === 'string' ? x.id : ''}#${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

async function importV2(): Promise<number> {
  const known = await db.get('meta', 'v2-imported');
  const seen = new Set<string>(Array.isArray(known) ? (known as string[]) : []);
  const ids = new Set([...seen].map((k) => k.split('#')[0]));
  const keys = new Map<Project, string>();
  const found = collectV2(safeGet(V2_LIBRARY), safeGet(V2_DRAFT), (p, raw) => { const k = v2Key(raw); keys.set(p, k); return seen.has(k) || seen.has(p.id); });
  // Changed in version 2 after it was brought over: it cannot replace what was made of it here, so it stands beside it.
  // Its id follows from its contents, so that trying again after a failure does not make a second copy.
  const fresh = found.map((p) => (ids.has(p.id) ? { ...asCopy(p, 'from version 2'), id: `v2-${keys.get(p)!.split('#').pop()}` } : p)).filter((p) => !songs.has(p.id) && !unreadable.has(p.id));
  if (found.length) {
    const done: Change = { store: 'meta', key: 'v2-imported', decide: () => [...new Set([...seen, ...keys.values()])] };
    // Shown even if copying fails: the originals are still in place and it is tried again next time.
    for (const p of fresh) songs.set(p.id, p);
    try { await writeSongs(fresh.map((song) => ({ song, expected: 0 })), [done]); } catch (e) {
      for (const p of fresh) hold(p, 0);
      noteProblem(problemOf(e));
    }
  }
  if (safeGet(CURRENT) === null) {
    const id = parseProject(safeParse(safeGet(V2_DRAFT)))?.id ?? safeGet(V2_CURRENT);
    if (id) safeSet(CURRENT, id);
  }
  return fresh.length;
}

/** Read every song. If the browser cannot return them together, go one by one and keep what can be read. */
async function readSongs(): Promise<number> {
  let rows: { key: string; value: unknown }[];
  let failures = 0;
  try { rows = await db.all('songs'); } catch {
    rows = [];
    for (const key of await db.keys('songs')) {
      try { rows.push({ key, value: await db.get('songs', key) }); } catch { failures++; unreadable.add(key); }
    }
  }
  for (const { key, value } of rows) {
    const p = parseProject(value);
    if (p && p.id === key) learn(p, revOf(value), writerOf(value)); else unreadable.add(key);
  }
  return failures;
}

export interface StartReport { recovered: Recovered[]; importedV2: number }

/** Load everything. Must finish before the first render. Never throws. */
export async function initLibrary(): Promise<StartReport> {
  const report: StartReport = { recovered: [], importedV2: 0 };
  db = await openDb();
  // Open before anything is written, so that tabs already running hear about recovered songs. What they
  // say meanwhile is looked at once everything is loaded.
  const missed: string[] = [];
  let listening = false;
  if (typeof BroadcastChannel !== 'undefined' && typeof window !== 'undefined') {
    channel = new BroadcastChannel('stagewrite3');
    channel.onmessage = (e: MessageEvent<{ ids?: string[] }>) => {
      const ids = e.data?.ids;
      if (!Array.isArray(ids)) return;
      if (listening) void refresh(ids); else missed.push(...ids);
    };
  }
  try { await readSongs(); } catch { db = memoryDb('unreadable'); }
  await readShelves();
  await adoptOldSnapshots().catch(() => {});
  unreadableV2 = damagedV2().length;
  try { report.importedV2 = await importV2(); } catch { /* the version 2 songs are still in place; tried again next time */ }
  try { report.recovered = await recoverJournals(); } catch { /* the journals are still in place */ }

  sessionSet(TAB, tab);
  // Held until the page goes away, to tell other tabs that this one is alive.
  try { void navigator.locks.request(tabLock(tab), () => new Promise(() => {})).catch(() => {}); } catch { /* unsupported */ }
  listening = true;
  await describeDamaged();
  if (missed.length) await refresh(missed).catch(() => {});
  publish();
  return report;
}

/** The song to open. Each browser tab remembers its own; a new tab starts with the one used last. */
export const getCurrentId = (): string | null => {
  const last = safeGet(CURRENT);
  // The recovery screen clears the shared key to get away from a song that will not show.
  return last === null ? null : sessionGet(CURRENT) ?? last;
};
export const setCurrentId = (id: string) => { sessionSet(CURRENT, id); safeSet(CURRENT, id); };

// ---------- version history ----------

/** 'named' versions were asked for by the user and are only ever removed by the user. */
export type SnapshotKind = 'auto' | 'named';
export interface Snapshot { id: string; songId: string; at: number; label: string; kind: SnapshotKind; project: Project }
export const AUTO_RECENT = 20;
const DAY = 86_400_000;
const snapshotKey = (songId: string, kind: SnapshotKind, at: number) => `${songId}:${kind}:${String(at).padStart(15, '0')}:${uid()}`;

/** Versions kept before keys said which song they belong to. */
async function adoptOldSnapshots() {
  const old = (await db.keys('snapshots')).filter((k) => !k.includes(':'));
  for (const key of old) {
    const v = await db.get('snapshots', key) as Partial<Snapshot> | undefined;
    if (!v?.songId) continue;
    await db.change([
      { store: 'snapshots', key: snapshotKey(v.songId, 'auto', v.at ?? 0), decide: () => ({ ...v, kind: 'auto' }) },
      { store: 'snapshots', key, decide: () => null },
    ]);
  }
}

export async function listSnapshots(songId: string): Promise<Snapshot[]> {
  const rows = await db.all('snapshots', `${songId}:`);
  return rows.flatMap(({ key, value }): Snapshot[] => {
    const v = value as Snapshot;
    const project = v?.songId === songId ? parseProject(v.project) : null;
    return project ? [{ id: key, songId, at: v.at, label: String(v.label), kind: v.kind === 'named' ? 'named' : 'auto', project }] : [];
  }).sort((a, b) => b.at - a.at);
}

/**
 * The automatic versions that are let go, of a list of keys from old to new. The last few always stay. Of
 * the others, the last of each day stays for a month, and the last of each week for a year.
 */
function tooMany(keys: string[], now: number): string[] {
  const later = new Set<string>(), out: string[] = [];
  for (const [i, key] of [...keys].reverse().entries()) {
    const at = Number(key.split(':').at(-2)), age = now - at, d = new Date(at);
    const day = Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY);
    const span = age < 31 * DAY ? `day ${day}` : age < 366 * DAY ? `week ${Math.floor((day + 3) / 7)}` : null;
    if (i >= AUTO_RECENT && (!span || later.has(span))) out.push(key);
    if (span) later.add(span);
  }
  return out;
}

/** Keep a version of a song. An automatic one is skipped when nothing has changed since the last. */
export async function addSnapshot(project: Project, label: string, kind: SnapshotKind = 'auto'): Promise<boolean> {
  const { id: songId } = project;
  try {
    const autos = (await db.keys('snapshots', `${songId}:auto:`)).sort();
    if (kind === 'auto' && autos.length) {
      const last = parseProject((await db.get('snapshots', autos[autos.length - 1]) as Snapshot | undefined)?.project);
      if (last && sameSong(last, project)) return db.persistent;
    }
    const at = Date.now();
    const full = kind === 'auto' ? tooMany([...autos, snapshotKey(songId, 'auto', at)], at) : [];
    await db.change([
      { store: 'snapshots', key: snapshotKey(songId, kind, at), decide: () => ({ songId, at, label, kind, project: stamped(project) }) },
      ...full.map((key): Change => ({ store: 'snapshots', key, decide: () => null })),
    ]);
    return db.persistent;
  } catch { return false; }
}
export async function removeSnapshot(id: string): Promise<boolean> { try { await db.remove('snapshots', id); return true; } catch { return false; } }

// ---------- device storage ----------

const ASKED = 'sw3:asked-persist';
/** Whether the browser has agreed not to clear StageWrite's songs by itself. Null when it cannot say. */
export async function isPersisted(): Promise<boolean | null> { try { return await navigator.storage.persisted(); } catch { return null; } }
export async function askToPersist(): Promise<boolean | null> { safeSet(ASKED, '1'); try { return await navigator.storage.persist(); } catch { return null; } }
/** Asked once, after the first real save: by then there is something worth keeping. */
async function askToPersistOnce() { if (safeGet(ASKED) === null && !(await isPersisted())) await askToPersist(); }

/** Is StageWrite open in another tab or window? Null when this browser cannot say. */
export async function otherTabsOpen(): Promise<boolean | null> {
  try {
    const { held = [] } = await navigator.locks.query();
    return held.some((l) => l.name?.startsWith(tabLock('')) && l.name !== tabLock(tab));
  } catch { return null; }
}

/**
 * Every record as text, whether or not this version can read it, to find out if something is still
 * mentioned anywhere: songs, versions, trash, templates, unsaved work and what version 2 left behind.
 * Rejects when any of it cannot be read, because a gap would look like nothing being there.
 */
export async function storedTexts(): Promise<string[]> {
  if (!db.persistent) throw new Error('The song database cannot be opened.');
  const out: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k?.startsWith('stagewrite')) out.push(localStorage.getItem(k) ?? '');
  }
  // One record at a time: all versions of all songs as one text could be more than a string can hold.
  for (const s of ['songs', 'snapshots', 'meta'] as const) for (const row of await db.all(s)) out.push(JSON.stringify(row.value) ?? '');
  for (const p of [...songs.values(), ...unsaved.values(), ...journaled.values(), ...trash.map((t) => t.project)]) out.push(JSON.stringify(p));
  return out;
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
  for (const s of ['songs', 'snapshots', 'meta'] as const) out[`db:${s}`] = await db.all(s).catch(() => []);
  return out;
}

/** Only the songs that cannot be read here, as stored, to send to somebody who can repair them. */
export async function unreadableDump(): Promise<{ songs: unknown[]; version2: unknown[] }> {
  const found: unknown[] = [];
  for (const id of unreadable) found.push(await db.get('songs', id).catch(() => ({ id, error: 'The browser could not read this record.' })));
  return { songs: found, version2: damagedV2() };
}

// ---------- things to remember on this device ----------

const SETTING = 'setting:';
/** For what localStorage cannot hold, such as permission to use a folder. */
export const readSetting = (key: string): Promise<unknown> => db.get('meta', SETTING + key).catch(() => undefined);
export async function writeSetting(key: string, value: unknown): Promise<boolean> {
  try { if (value === undefined) await db.remove('meta', SETTING + key); else await db.change([{ store: 'meta', key: SETTING + key, decide: () => value }]); return db.persistent; } catch { return false; }
}
