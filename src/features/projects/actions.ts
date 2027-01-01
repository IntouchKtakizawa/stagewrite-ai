// What can be done to songs in the project browser. The open song is changed through the editor, so
// its Undo knows about it; the others are changed where they are stored.
import { useMemo } from 'react';
import { setUi, useStudio, type Studio } from '../../app/studio';
import { renderArrangement } from '../../audio/arrange';
import { buildMidi } from '../../audio/midi';
import { uid } from '../../music/theory';
import { asCopy, getSong, loadTrash, patchSongs, purgeSongs, removeSongs, restoreSongs, saveFolders, takenIds, upsertSong } from '../../state/library';
import { isTouched, newProject, withPlayers, type Project } from '../../state/project';
import { assetsOf } from '../../state/daw';
import { forVersion4 } from '../../state/format';
import { packSong } from '../io/package';
import { FILE_KINDS, saveFile, saveWork, type FileKind, type SaveOutcome } from '../io/saveFile';
import { allSongs, backupJson, slug, songJson } from '../io/songFiles';
import { toMusicXml } from '../io/musicxmlBridge';
import { backupName, fullBackup, soundBackup } from './backup';
import { noteBackup } from './autoBackup';
import { storageProblem } from './storage';
import { noteOpened } from './prefs';
import { forgetSteps, noteStep, takeBack, type SongStep } from './songUndo';

export const songCount = (n: number) => `${n.toLocaleString('en-GB')} song${n === 1 ? '' : 's'}`;
const NOT_SAVED = 'That could not be saved. This browser\'s storage is full or blocked.';
const WITH_SOUND = 'Backup with sound files';
/** How a message names songs. */
const named = (songs: readonly Pick<Project, 'name'>[]) => (songs.length === 1 ? `"${songs[0].name}"` : songCount(songs.length));
export type SongFile = 'package' | 'json' | 'midi' | 'musicxml';

export function makeActions({ api, toast }: Pick<Studio, 'api' | 'toast'>) {
  /** Change some songs, wherever they are. */
  const patch = async (ids: string[], fn: (p: Project) => Project): Promise<boolean> => {
    const open = api.current().id;
    const rest = ids.filter((id) => id !== open);
    if (ids.includes(open)) api.update(fn);
    const ok = !rest.length || await patchSongs(rest, fn);
    if (!ok) toast(NOT_SAVED);
    return ok;
  };
  const sayGone = (ids: readonly string[]) => {
    if (!ids.some((id) => songOf(id) || loadTrash().some((t) => t.project.id === id))) toast(ids.length === 1 ? 'This song was deleted permanently.' : 'These songs were deleted permanently.');
  };
  /** Take away songs that were made or brought back, unless they have been worked on since. */
  const unmake = async (songs: readonly Project[]): Promise<boolean> => {
    const now = songs.flatMap((p) => songOf(p.id) ?? []);
    if (now.some((p) => p.updatedAt !== songs.find((x) => x.id === p.id)!.updatedAt)) { toast(`${named(now)} ${now.length === 1 ? 'has' : 'have'} been changed since, so nothing was undone.`); return false; }
    return now.length > 0 && !!await bin(now);
  };
  /** Remember how to take something back, and say so when that is done. Returns the Undo button for its message. */
  const step = (what: string, ids: readonly string[], back: () => Promise<boolean>) => {
    const s: SongStep = { what, ids, back: async () => { const ok = await back(); if (ok) toast(`Undone: ${what}`); return ok; } };
    noteStep(s);
    return { label: 'Undo', run: () => { void takeBack(s).then((done) => { if (done === null && ids.length) sayGone(ids); }); } };
  };
  const songOf = (id: string) => (id === api.current().id ? api.current() : getSong(id));
  /** Why songs that were in the bin did not come out of it. */
  const notBack = (ids: readonly string[], back: Project[] | null) => {
    const waiting = loadTrash().some((t) => ids.includes(t.project.id));
    if (!back || waiting) toast('That could not be brought back just now. It is in Recently deleted.');
    else sayGone(ids);
  };
  /** Move songs to the bin. Null when that failed, or else how to get them out again. */
  const bin = async (songs: readonly Project[]): Promise<(() => Promise<boolean>) | null> => {
    const ids = songs.map((p) => p.id), wasOpen = songs.find((p) => p.id === api.current().id);
    if (wasOpen) {
      // The last edits go into the bin with the song, then the editor lets go of it.
      await api.flush();
      api.switchTo(withPlayers(newProject()));
    }
    if (!await removeSongs(ids)) {
      if (wasOpen) api.switchTo(getSong(wasOpen.id) ?? wasOpen);
      toast('The songs could not be deleted. Nothing has changed.');
      return null;
    }
    const blank = api.current().id;
    return async () => {
      const back = await restoreSongs(ids);
      if (!back?.length) { notBack(ids, back); return false; }
      const reopened = wasOpen && back.find((p) => p.id === wasOpen.id);
      if (reopened && api.current().id === blank) api.switchTo(reopened);
      return true;
    };
  };
  const written = (outcome: SaveOutcome, what: string) => {
    if (outcome !== 'cancelled') toast(`${what} ${outcome === 'saved' ? 'saved' : outcome === 'shared' ? 'shared' : 'downloaded'}`);
  };
  const file = async (make: () => string | Uint8Array<ArrayBuffer> | Promise<string>, name: string, kind: FileKind, what: string) => {
    try { const outcome = await saveFile(await make(), name, kind); written(outcome, what); return outcome !== 'cancelled'; } catch (e) { toast(`The file could not be made. ${(e as Error)?.message ?? ''}`.trim()); return false; }
  };

  /** Files other than packages hold no sound, and that has to be said while there is still time to do something about it. */
  const noSound = (songs: readonly Project[]) => (songs.some((p) => assetsOf(p).size) ? ', without its sound files' : '');
  /** A package takes a while, so it says that it is being made. */
  const packed = async (name: string, what: string, make: () => Promise<{ blob: Blob; missing: string[] }>) => {
    let lacks = 0;
    try {
      const outcome = await saveWork(name, FILE_KINDS.package, async () => { toast('Collecting the sound files'); const r = await make(); lacks = r.missing.length; return r.blob; });
      written(outcome, what);
      if (outcome !== 'cancelled' && what === WITH_SOUND) noteBackup();
      if (lacks && outcome !== 'cancelled') toast(`${what} made, without ${lacks} sound file${lacks === 1 ? '' : 's'} not on this device`);
    } catch (e) { toast(`The file could not be made. ${storageProblem(e)}`); }
  };

  const open = (p: Project) => {
    if (p.id !== api.current().id) api.switchTo(p);
    noteOpened(p.id);
    setUi({ mode: 'studio' });
  };

  return {
    open,
    /** Start a song that is not in the library yet. An empty one is only kept once something is done to it. False when it could not be saved: it is open all the same. */
    async start(p: Project): Promise<boolean> {
      const kept = !isTouched(p) || await upsertSong(p).then((ok) => ok !== false, () => false);
      api.switchTo(p);
      noteOpened(p.id);
      setUi({ mode: 'studio' });
      return kept;
    },
    async rename(p: Project, name: string) {
      if (p.name === name) return;
      const call = (from: string, to: string) => patch([p.id], (x) => (x.name === from ? { ...x, name: to, updatedAt: Math.max(Date.now(), x.createdAt + 1) } : x));
      if (await call(p.name, name)) step(`rename "${p.name}"`, [p.id], () => call(name, p.name));
    },
    async favourite(ids: string[], on: boolean) {
      const changed = ids.flatMap((id) => songOf(id) ?? []).filter((p) => p.favourite !== on), set = (to: boolean) => patch(changed.map((p) => p.id), (x) => (x.favourite === to ? x : { ...x, favourite: to }));
      if (changed.length && await set(on)) step(`${on ? 'add' : 'remove'} ${named(changed)} ${on ? 'to' : 'from'} favourites`, changed.map((p) => p.id), () => set(!on));
    },
    async duplicate(p: Project): Promise<string | null> {
      const now = Date.now();
      const copy = { ...asCopy(p, 'copy'), createdAt: now, updatedAt: now + 1 };
      if (!await upsertSong(copy)) { toast(NOT_SAVED); return null; }
      step(`duplicate "${p.name}"`, [copy.id], () => unmake([copy]));
      toast(`Copied to "${copy.name}"`, { label: 'Open', run: () => open(getSong(copy.id) ?? copy) });
      return copy.id;
    },

    async move(songs: Project[], folder: string) {
      const before = new Map(songs.filter((p) => p.folder !== folder).map((p) => [p.id, p.folder]));
      if (!before.size) return;
      if (folder) await saveFolders((f) => [...f, folder]);
      const ids = [...before.keys()];
      if (!await patch(ids, (p) => ({ ...p, folder }))) return;
      toast(`${songCount(ids.length)} moved ${folder ? `to "${folder}"` : 'out of the folder'}`,
        step(`move ${named(songs.filter((p) => before.has(p.id)))}`, ids, () => patch(ids, (p) => (p.folder === folder ? { ...p, folder: before.get(p.id) ?? '' } : p))));
    },
    async renameFolder(from: string, to: string, songs: Project[]) {
      const ids = songs.filter((p) => p.folder === from).map((p) => p.id);
      const call = async (a: string, b: string) => { await saveFolders((f) => [...f.filter((x) => x !== a), b]); return !ids.length || patch(ids, (p) => (p.folder === a ? { ...p, folder: b } : p)); };
      if (await call(from, to)) step(`rename folder "${from}"`, ids, () => call(to, from));
    },
    /** The songs stay; only the folder goes. */
    async deleteFolder(name: string, songs: Project[]) {
      const ids = songs.filter((p) => p.folder === name).map((p) => p.id);
      if (ids.length && !await patch(ids, (p) => (p.folder === name ? { ...p, folder: '' } : p))) return;
      await saveFolders((f) => f.filter((x) => x !== name));
      toast(ids.length ? `Folder "${name}" deleted. Its ${songCount(ids.length)} ${ids.length === 1 ? 'is' : 'are'} in All songs.` : `Folder "${name}" deleted`,
        step(`delete folder "${name}"`, ids, async () => { await saveFolders((f) => [...f, name]); return !ids.length || patch(ids, (p) => (p.folder ? p : { ...p, folder: name })); }));
    },

    async remove(songs: Project[]): Promise<boolean> {
      const back = await bin(songs);
      if (back) toast(`${named(songs)} deleted`, step(`delete ${named(songs)}`, songs.map((p) => p.id), back));
      return !!back;
    },
    async restore(songs: Project[]) {
      const back = await restoreSongs(songs.map((p) => p.id));
      if (!back?.length) { notBack(songs.map((p) => p.id), back); return; }
      step(`restore ${named(back)}`, back.map((p) => p.id), () => unmake(back));
      toast(`${named(back)} ${back.length === 1 ? 'is' : 'are'} back`);
    },
    async purge(songs: Project[]) {
      const ids = songs.map((p) => p.id), gone = await purgeSongs(ids);
      if (gone) forgetSteps(ids);
      toast(gone ? `${songCount(songs.length)} deleted permanently` : 'The songs could not be deleted.');
    },

    exportSong(p: Project, as: SongFile) {
      const name = slug(p.name) + FILE_KINDS[as].extension;
      if (as === 'package') return packed(name, 'Package', () => packSong(p));
      if (as === 'json') return file(() => songJson(p), name, FILE_KINDS.json, `Song file${noSound([p])}`);
      if (as === 'midi') return file(() => buildMidi(renderArrangement(p), p) as Uint8Array<ArrayBuffer>, name, FILE_KINDS.midi, 'MIDI file');
      return file(() => toMusicXml(p), name, FILE_KINDS.musicxml, 'Score');
    },
    exportForVersion4: (p: Project) => packed(`${slug(p.name)}-version-4${FILE_KINDS.package.extension}`, 'Copy for version 4', () => packSong(forVersion4(p))),
    exportSongs: (songs: Project[]) => file(() => backupJson(songs), `stagewrite-${songs.length}-songs.json`, FILE_KINDS.json, `Backup of ${songCount(songs.length)}${noSound(songs) && ', without sound files'}`),
    backUpWithSound: () => packed(backupName().replace('.json', FILE_KINDS.package.extension), WITH_SOUND, () => soundBackup(api.current())),
    async backUpAll() {
      const b = await fullBackup(api.current()), lacks = noSound(allSongs(api.current())) && ', without sound files';
      const ok = await file(() => b.json, backupName(), FILE_KINDS.json, `Backup of ${songCount(b.songs)}${b.templates ? ` and ${b.templates} template${b.templates === 1 ? '' : 's'}` : ''}${lacks}`);
      // Without its sound, a song is only half kept.
      if (ok && !lacks) noteBackup();
    },
    /** Keep an older version, or a template, as a song of its own. */
    async keepAsSong(p: Project, suffix: string): Promise<Project | null> {
      const now = Date.now();
      const copy = { ...asCopy(p, suffix), createdAt: now, updatedAt: now + 1 };
      if (takenIds().has(copy.id)) copy.id = uid() + uid();
      if (!await upsertSong(copy)) { toast(NOT_SAVED); return null; }
      return copy;
    },
    patch,
  };
}

export type Actions = ReturnType<typeof makeActions>;
export function useActions(): Actions {
  const { api, toast } = useStudio();
  const { update, switchTo, flush, current } = api;
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the api object is new on every edit, its functions are not
  return useMemo(() => makeActions({ api, toast }), [update, switchTo, flush, current, toast]);
}
