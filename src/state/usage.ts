// Which songs use which sound. A sound may only be deleted when nothing needs it, so this looks everywhere a song can be:
// the library, earlier versions, deleted songs, templates, work that has not been saved yet, and the user's instruments.
// The records are searched as they are stored, not as songs, so one that this version cannot read still keeps its sounds.
import { listAudio } from './assets';
import { assetsOf, type DawState, type Patch } from './daw';
import { openDb, type Db } from './db';
import { loadLibrary, loadTrash, storageProblem } from './library';

export type UsePlace = 'song' | 'version' | 'trash' | 'template' | 'unsaved' | 'instrument' | 'undo';
export interface Use { place: UsePlace; name: string }
export interface Usage {
  uses: Map<string, Use[]>;
  /** False when some place could not be searched. A sound without uses may then still be needed. */
  complete: boolean;
}

/** The ids among `wanted` that appear anywhere in a value, alone or as `asset:<id>`. */
export function idsIn(value: unknown, wanted: ReadonlySet<string>, found = new Set<string>()): Set<string> {
  if (typeof value === 'string') { const id = value.startsWith('asset:') ? value.slice(6) : value; if (wanted.has(id)) found.add(id); }
  else if (Array.isArray(value)) for (const v of value) idsIn(v, wanted, found);
  else if (value && typeof value === 'object' && !ArrayBuffer.isView(value) && !(value instanceof ArrayBuffer)) for (const [k, v] of Object.entries(value)) { if (wanted.has(k)) found.add(k); idsIn(v, wanted, found); }
  return found;
}

const nameIn = (v: unknown, fallback: string): string => {
  const r = v as { name?: unknown; project?: { name?: unknown }; song?: { name?: unknown } } | null;
  const name = r?.project?.name ?? r?.song?.name ?? r?.name;
  return typeof name === 'string' && name.trim() ? name : fallback;
};

let database: Promise<Db> | null = null;
/** The song database, opened for reading here, because the library answers with nothing when it cannot be read. */
async function songs(): Promise<Db> {
  const db = await (database ??= openDb());
  if (!db.persistent) { database = null; throw new Error('The song database cannot be opened.'); }
  return db;
}

/** `open` is the song as it is on screen, which may be newer than anything that is stored. `undo` is every state of it that Undo and Redo can bring back. */
export async function findUsage(ids: Iterable<string>, open: readonly { name: string }[] = [], undo: readonly (Pick<DawState, 'clips' | 'strips'> & { name: string; tracks: readonly { patch: Patch | null }[] })[] = []): Promise<Usage> {
  const wanted = new Set(ids), uses = new Map<string, Use[]>();
  let complete = true;
  const note = (value: unknown, place: UsePlace, name: string) => {
    for (const id of idsIn(value, wanted)) {
      const list = uses.get(id) ?? [];
      if (!list.some((u) => u.place === place && u.name === name)) list.push({ place, name });
      uses.set(id, list);
    }
  };
  open.forEach((p) => note(p, 'song', p.name));
  for (const p of undo) { const held = assetsOf(p); note([...wanted].filter((id) => held.has(id)), 'undo', p.name); }
  loadLibrary().forEach((p) => note(p, 'song', p.name));
  loadTrash().forEach((t) => note(t, 'trash', t.project.name));

  if (storageProblem()) complete = false;
  const search = async (work: () => Promise<void>) => { try { await work(); } catch { complete = false; } };
  await search(async () => { for (const r of await (await songs()).all('songs')) note(r.value, 'song', nameIn(r.value, 'A song that cannot be read')); });
  await search(async () => { for (const r of await (await songs()).all('snapshots')) note(r.value, 'version', nameIn(r.value, 'A version that cannot be read')); });
  await search(async () => {
    for (const r of await (await songs()).all('meta')) {
      const place = r.key.startsWith('trash:') ? 'trash' : r.key.startsWith('template:') ? 'template' : 'song';
      note(r.value, place, place === 'template' ? (r.value as { name?: string } | null)?.name || nameIn(r.value, 'A template') : nameIn(r.value, 'A record that cannot be read'));
    }
  });
  await search(async () => { for (const p of await listAudio<{ name?: string }>('sounds', 'preset:')) note(p, 'instrument', nameIn(p, 'An instrument')); });
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !/^(stagewrite|sw[23]:)/.test(key)) continue;
      const text = localStorage.getItem(key) ?? '';
      let value: unknown;
      // Half a record can still name a sound.
      try { value = JSON.parse(text); } catch { value = [...wanted].filter((id) => text.includes(id)); }
      note(value, 'unsaved', nameIn(value, 'Unsaved work'));
    }
  } catch { complete = false; }
  // The same song found again as unsaved work, or under its name in the library, is one song to the user.
  for (const [id, list] of uses) uses.set(id, list.filter((u) => u.place !== 'unsaved' || !list.some((v) => v.place === 'song' && v.name === u.name)));
  return { uses, complete };
}

const WORDS: Record<UsePlace, (names: string) => string> = {
  song: (n) => n, version: (n) => `an earlier version of ${n}`, trash: (n) => `${n}, in Recently deleted`, template: (n) => `the template ${n}`, unsaved: (n) => `unsaved work in ${n}`, instrument: (n) => `the instrument ${n}`, undo: (n) => `what Undo can bring back in ${n}`,
};
/** Where a sound is used, for people: one line each. */
export const describeUses = (list: readonly Use[]): string[] => [...list]
  // An earlier version or state of a song that uses the sound anyway says nothing new.
  .filter((u) => (u.place !== 'version' && u.place !== 'undo') || !list.some((v) => v.place === 'song' && v.name === u.name))
  .map((u) => WORDS[u.place](`“${u.name}”`)).map((s) => s.charAt(0).toUpperCase() + s.slice(1));
