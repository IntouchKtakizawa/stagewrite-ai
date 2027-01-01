// StageWrite's own files: one song, or a backup of all of them. Also decides ids and dates for
// anything that comes in from outside.
import { uid } from '../../music/theory';
import { withoutFreezes } from '../../state/freeze';
import { getSong, loadLibrary, takenIds } from '../../state/library';
import { stamped } from '../../state/format';
import { isTouched, parseProject, SCHEMA_VERSION, type Project } from '../../state/project';

export const slug = (s: string) => s.normalize('NFKC').trim().replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60).toLowerCase() || 'song';

export const songJson = (p: Project): string => JSON.stringify({ app: 'stagewrite', version: SCHEMA_VERSION, projects: [stamped(withoutFreezes(p))] }, null, 1);
export const backupJson = (songs: readonly Project[]): string => JSON.stringify({ app: 'stagewrite', version: SCHEMA_VERSION, projects: songs.map((p) => stamped(withoutFreezes(p))) });

/** Every saved song, with the open one in its latest state. */
export function allSongs(open: Project): Project[] {
  const rest = loadLibrary().filter((x) => x.id !== open.id);
  return isTouched(open) || getSong(open.id) ? [open, ...rest] : rest;
}

export interface ReadSongs { songs: Project[]; warnings: string[] }

/** Read a song file or a backup of any version. Throws an Error with a message for the user. A backup of everything may hold no songs at all. */
export function readSongsJson(text: string, mayBeEmpty = false): ReadSongs {
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new Error('This file is damaged or is not a StageWrite file.'); }
  const wrapped = (data as { projects?: unknown } | null)?.projects;
  const items: unknown[] = Array.isArray(wrapped) ? wrapped : Array.isArray(data) ? data : [data];
  const newer = items.filter((x) => Number((x as { schemaVersion?: unknown } | null)?.schemaVersion) > SCHEMA_VERSION).length;
  const songs = items.map(parseProject).filter((x): x is Project => x !== null);
  const damaged = items.length - songs.length - newer;
  if (!songs.length && !(mayBeEmpty && !items.length)) {
    if (newer) throw new Error('This was saved by a newer StageWrite. Reload the page to update, then try again.');
    throw new Error(items.length ? 'No song could be read from this file.' : 'This backup is empty.');
  }
  const warnings: string[] = [];
  if (newer) warnings.push(`${newer} song${newer === 1 ? ' was' : 's were'} saved by a newer StageWrite and cannot be read here.`);
  if (damaged) warnings.push(`${damaged} damaged song${damaged === 1 ? '' : 's'} cannot be read.`);
  return { songs, warnings };
}

/** Give songs a new id wherever theirs is taken, so that importing never replaces anything. */
export function withFreshIds(songs: readonly Project[], open?: Project): Project[] {
  const taken = takenIds();
  if (open) taken.add(open.id);
  return songs.map((s) => {
    const song = taken.has(s.id) ? { ...s, id: uid() } : s;
    taken.add(song.id);
    return song;
  });
}
