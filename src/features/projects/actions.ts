// What can be done to songs in the project browser. The open song is changed through the editor, so
// its Undo knows about it; the others are changed where they are stored.
import { useMemo } from 'react';
import { setUi, useStudio, type Studio } from '../../app/studio';
import { renderArrangement } from '../../audio/arrange';
import { buildMidi } from '../../audio/midi';
import { uid } from '../../music/theory';
import { asCopy, getSong, patchSongs, purgeSongs, removeSongs, restoreSongs, saveFolders, takenIds, upsertSong } from '../../state/library';
import { isTouched, newProject, type Project } from '../../state/project';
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

export const songCount = (n: number) => `${n.toLocaleString('en-GB')} song${n === 1 ? '' : 's'}`;
const NOT_SAVED = 'That could not be saved. This browser\'s storage is full or blocked.';
const WITH_SOUND = 'Backup with sound files';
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
    /** Start a song that is not in the library yet. An empty one is only kept once something is done to it. */
    async start(p: Project) {
      if (isTouched(p)) await upsertSong(p);
      api.switchTo(p);
      noteOpened(p.id);
      setUi({ mode: 'studio' });
    },
    rename: (p: Project, name: string) => patch([p.id], (x) => ({ ...x, name, updatedAt: Math.max(Date.now(), x.createdAt + 1) })),
    favourite: (ids: string[], on: boolean) => patch(ids, (x) => (x.favourite === on ? x : { ...x, favourite: on })),
    async duplicate(p: Project): Promise<string | null> {
      const now = Date.now();
      const copy = { ...asCopy(p, 'copy'), createdAt: now, updatedAt: now + 1 };
      if (!await upsertSong(copy)) { toast(NOT_SAVED); return null; }
      toast(`Copied to "${copy.name}"`, { label: 'Open', run: () => open(getSong(copy.id) ?? copy) });
      return copy.id;
    },

    async move(songs: Project[], folder: string) {
      const before = new Map(songs.filter((p) => p.folder !== folder).map((p) => [p.id, p.folder]));
      if (!before.size) return;
      if (folder) await saveFolders((f) => [...f, folder]);
      const ids = [...before.keys()];
      if (!await patch(ids, (p) => ({ ...p, folder }))) return;
      toast(`${songCount(ids.length)} moved ${folder ? `to "${folder}"` : 'out of the folder'}`, {
        label: 'Undo', run: () => { void patch(ids, (p) => (p.folder === folder ? { ...p, folder: before.get(p.id) ?? '' } : p)); },
      });
    },
    async renameFolder(from: string, to: string, songs: Project[]) {
      await saveFolders((f) => [...f.filter((x) => x !== from), to]);
      await patch(songs.filter((p) => p.folder === from).map((p) => p.id), (p) => (p.folder === from ? { ...p, folder: to } : p));
    },
    /** The songs stay; only the folder goes. */
    async deleteFolder(name: string, songs: Project[]) {
      const ids = songs.filter((p) => p.folder === name).map((p) => p.id);
      if (ids.length && !await patch(ids, (p) => (p.folder === name ? { ...p, folder: '' } : p))) return;
      await saveFolders((f) => f.filter((x) => x !== name));
      toast(ids.length ? `Folder "${name}" deleted. Its ${songCount(ids.length)} ${ids.length === 1 ? 'is' : 'are'} in All songs.` : `Folder "${name}" deleted`, {
        label: 'Undo', run: () => { void saveFolders((f) => [...f, name]).then(() => (ids.length ? patch(ids, (p) => (p.folder ? p : { ...p, folder: name })) : undefined)); },
      });
    },

    async remove(songs: Project[]): Promise<boolean> {
      const ids = songs.map((p) => p.id);
      const wasOpen = songs.find((p) => p.id === api.current().id);
      if (wasOpen) {
        // The last edits go into the bin with the song, then the editor lets go of it.
        await api.flush();
        api.switchTo(newProject());
      }
      if (!await removeSongs(ids)) {
        if (wasOpen) api.switchTo(getSong(wasOpen.id) ?? wasOpen);
        toast('The songs could not be deleted. Nothing has changed.');
        return false;
      }
      const blank = api.current().id;
      toast(songs.length === 1 ? `"${songs[0].name}" deleted` : `${songCount(songs.length)} deleted`, {
        label: 'Undo', run: () => {
          void restoreSongs(ids).then((back) => {
            if (!back?.length) { toast('The songs could not be brought back just now. They are in Recently deleted.'); return; }
            const reopened = wasOpen && back.find((p) => p.id === wasOpen.id);
            if (reopened && api.current().id === blank) api.switchTo(reopened);
          });
        },
      });
      return true;
    },
    async restore(songs: Project[]) {
      const back = await restoreSongs(songs.map((p) => p.id));
      toast(back?.length ? (back.length === 1 ? `"${back[0].name}" is back` : `${songCount(back.length)} are back`) : NOT_SAVED);
    },
    async purge(songs: Project[]) {
      toast(await purgeSongs(songs.map((p) => p.id)) ? `${songCount(songs.length)} deleted permanently` : 'The songs could not be deleted.');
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
