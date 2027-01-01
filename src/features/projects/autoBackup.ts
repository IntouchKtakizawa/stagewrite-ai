// Copies of changed songs, with their sound, in a folder the user has picked. Browsers without folders are
// reminded instead. The songs in the browser stay the ones that are worked on.
import { loadLibrary, readSetting, storageIsPersistent, subscribeLibrary, writeSetting } from '../../state/library';
import type { Project } from '../../state/schema';
import { packSong } from '../io/package';
import { safeName } from '../io/fileNames';
import { storageProblem } from './storage';

const HOUR = 3_600_000, DAY = 24 * HOUR;
/** Copies of each song that stay in the folder. */
export const COPIES = 3;
/** A song that is being worked on is copied this often. */
const EVERY = HOUR;
const REMIND_AFTER = 14 * DAY;

type Permission = 'granted' | 'denied' | 'prompt';
export interface Folder extends FileSystemDirectoryHandle {
  queryPermission(o: { mode: 'readwrite' }): Promise<Permission>;
  requestPermission(o: { mode: 'readwrite' }): Promise<Permission>;
}
type Picker = { showDirectoryPicker?: (o: { id: string; mode: 'readwrite' }) => Promise<Folder> };
export const canPickFolder = () => typeof (window as Picker).showDirectoryPicker === 'function';

/** `ask` means that the browser wants the user to agree again before anything is written. */
export type BackupStatus = { state: 'off' } | { state: 'on' | 'working' | 'ask' | 'failed'; folder: string; /** When a copy was last made, or 0. */ last: number; error?: string };
let status: BackupStatus = { state: 'off' };
const watchers = new Set<() => void>();
export const watchBackup = (fn: () => void) => { watchers.add(fn); return () => { watchers.delete(fn); }; };
export const backupStatus = () => status;
const say = (next: BackupStatus) => { status = next; watchers.forEach((fn) => fn()); };

/** Of each song: the edit that was last copied, and when that was. */
type Done = Record<string, { edit: number; at: number }>;
let folder: Folder | null = null, done: Done = {};
const last = () => Math.max(0, ...Object.values(done).map((d) => d.at));

/** Songs to copy now. One that was copied lately waits, unless everything is asked for. */
export const due = (songs: readonly Project[], copied: Done, now: number, all = false) =>
  songs.filter((p) => copied[p.id]?.edit !== p.updatedAt && (all || now - (copied[p.id]?.at ?? 0) >= EVERY));

const two = (n: number) => String(n).padStart(2, '0');
/** Names that sort by time, and hold nothing that a disk refuses. */
export const copyName = (at: Date) => `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}.${two(at.getMinutes())}.${two(at.getSeconds())}.stagewrite`;
const OURS = /^\d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\.stagewrite$/;

/** Never to be changed: folders that were made before are found by it. */
export const tailOf = (id: string) => `-${(id.normalize('NFKC').trim().replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60).toLowerCase() || 'song').slice(0, 8)}`;
/** The song's own folder has part of its id in its name, so that two songs of one name stay apart and a renamed one is found. */
async function placeFor(root: FileSystemDirectoryHandle, p: Project): Promise<FileSystemDirectoryHandle> {
  const tail = tailOf(p.id);
  for await (const [name, h] of (root as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) if (h.kind === 'directory' && name.endsWith(tail)) return h as FileSystemDirectoryHandle;
  return root.getDirectoryHandle(`${safeName(p.name)}${tail}`, { create: true });
}

/** Write one song, and only when that has worked let go of the oldest copies. */
export async function copySong(root: FileSystemDirectoryHandle, p: Project, now = new Date()): Promise<void> {
  const { blob } = await packSong(p), place = await placeFor(root, p), name = copyName(now);
  const file = await place.getFileHandle(name, { create: true });
  try {
    const out = await file.createWritable();
    try { await out.write(blob); await out.close(); } catch (e) { await out.abort().catch(() => { /* it is closed already */ }); throw e; }
  } catch (e) { await place.removeEntry(name).catch(() => { /* nothing was left behind */ }); throw e; }
  const copies: string[] = [];
  for await (const [n, h] of (place as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) if (h.kind === 'file' && OURS.test(n)) copies.push(n);
  for (const old of copies.sort().slice(0, -COPIES)) await place.removeEntry(old).catch(() => { /* one copy more than promised */ });
}

const why = (e: unknown) => {
  const name = (e as Error)?.name;
  if (name === 'NotFoundError') return 'The folder is not there any more. Choose it again.';
  if (name === 'QuotaExceededError') return 'The disk with the folder is full.';
  if (name === 'NotAllowedError' || name === 'NoModificationAllowedError') return 'The folder may not be written to.';
  return storageProblem(e);
};

let running: Promise<void> | null = null;
/** Copy what is due. Tabs take turns, so that no song is written twice. */
export function runBackup(all = false): Promise<void> {
  return (running ??= (async () => {
    const root = folder;
    if (!root) return;
    const about = () => ({ folder: root.name, last: last() });
    const work = async () => {
      if (await root.queryPermission({ mode: 'readwrite' }) !== 'granted') { say({ state: 'ask', ...about() }); return; }
      done = ((await readSetting('backup-done')) as Done | undefined) ?? {};
      const songs = due(loadLibrary(), done, Date.now(), all);
      if (songs.length) say({ state: 'working', ...about() });
      for (const p of songs) {
        if (folder !== root) return;
        await copySong(root, p);
        done = { ...done, [p.id]: { edit: p.updatedAt, at: Date.now() } };
        await writeSetting('backup-done', done);
      }
      if (folder === root) say({ state: 'on', ...about() });
    };
    try {
      if (navigator.locks) await navigator.locks.request('stagewrite-folder-backup', work); else await work();
    } catch (e) { if (folder === root) say({ state: 'failed', ...about(), error: why(e) }); }
  })().finally(() => { running = null; }));
}

/** Has to come from a press of a button. False when the user changed their mind. `flush` saves the last edits, which are copied too. */
export async function chooseFolder(flush: () => Promise<unknown>): Promise<boolean> {
  let picked: Folder;
  try { picked = await (window as Picker).showDirectoryPicker!({ id: 'stagewrite-backup', mode: 'readwrite' }); } catch (e) { if ((e as Error)?.name === 'AbortError') return false; throw e; }
  await Promise.all([running, flush()]);
  folder = picked; done = {};
  await writeSetting('backup-folder', picked);
  await writeSetting('backup-done', undefined);
  say({ state: 'on', folder: picked.name, last: 0 });
  await runBackup(true);
  return true;
}
/** Also from a press of a button. */
export async function allowAgain(): Promise<void> {
  if (folder && await folder.requestPermission({ mode: 'readwrite' }) === 'granted') await runBackup(true);
}
/** The copies that are in the folder stay there. */
export async function stopBackup(): Promise<void> {
  folder = null; done = {};
  say({ state: 'off' });
  await writeSetting('backup-folder', undefined);
  await writeSetting('backup-done', undefined);
}

let started = false;
/** Find the folder again, and look for something to do at the start and a while after each change. */
export function startBackups(delay = 20_000) {
  if (started) return;
  started = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const soon = (ms: number) => { if (folder && !timer) timer = setTimeout(() => { timer = null; void runBackup().then(again); }, ms); };
  /** A song that was copied within the hour comes up again when the hour is over. */
  const again = () => { if (status.state === 'on' && due(loadLibrary(), done, Date.now(), true).length) soon(5 * 60_000); };
  void readSetting('backup-folder').then((f) => {
    if (!f || typeof (f as Folder).queryPermission !== 'function' || folder) return;
    folder = f as Folder;
    say({ state: 'on', folder: folder.name, last: 0 });
    void Promise.all([readSetting('backup-done'), folder.queryPermission({ mode: 'readwrite' })]).then(([d, allowed]) => {
      done = (d as Done | undefined) ?? done;
      if (status.state === 'on') say({ ...status, state: allowed === 'granted' ? 'on' : 'ask', last: last() });
      soon(delay);
    }).catch(() => { /* the first copy will find out */ });
  });
  subscribeLibrary(() => soon(delay));
}

// ---------- the reminder ----------

const KEPT = 'sw3:backed-up';
/** When the last backup was made by hand, when a reminder was put off, or when the first song was seen here. */
export const noteBackup = (at = Date.now()) => { try { localStorage.setItem(KEPT, String(at)); } catch { /* there is nothing to remind of either */ } };
/** Is it time to say that the songs are only here? */
export function shouldRemind(now = Date.now()): boolean {
  if (status.state !== 'off' || !storageIsPersistent() || !loadLibrary().length) return false;
  let since = NaN;
  try { since = parseInt(localStorage.getItem(KEPT) ?? '', 10); } catch { return false; }
  if (!(since > 0)) { noteBackup(now); return false; }
  return now - since > REMIND_AFTER && loadLibrary().some((p) => p.updatedAt > since);
}
