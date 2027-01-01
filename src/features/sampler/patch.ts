import { useCallback, useEffect, useRef, useState } from 'react';
import type { Studio, ToastFn } from '../../app/studio';
import { noteName } from '../../music/theory';
import type { Patch } from '../../state/daw';
import { updateTrack } from '../../state/project';
import { listenTo, useLibrary, type Imported, type MusicalKey, type Sound } from './library';

/** Whether the track is still in the open song. It may be gone after something slow. */
export const hasTrack = (studio: Studio, trackId: string) => studio.api.current().tracks.some((t) => t.id === trackId);

/** Change the patch of a track in the newest version of the song. `key` joins changes that follow each other into one step of undo. */
export function setPatch(studio: Studio, trackId: string, change: (p: Patch) => Patch, key?: string) {
  return studio.api.update((p) => { const t = p.tracks.find((x) => x.id === trackId); if (!t?.patch) return p; const next = change(t.patch); return next === t.patch ? p : updateTrack(p, trackId, { patch: next }); }, key ? { key } : undefined);
}

export const keyName = (k: MusicalKey, flats: boolean) => `${noteName(k.tonic, flats)} ${k.mode}`;

/** A sound of the library with what is known about it. Listens to it when nobody has yet. */
export function useFacts(id: string | null): { sound: Sound | null; busy: boolean } {
  const { sounds } = useLibrary(), sound = sounds.find((s) => s.info.id === id) ?? null;
  const [busy, setBusy] = useState(false), ask = !!sound && !(sound.meta.heard && sound.meta.read);
  useEffect(() => {
    if (!id || !ask) return;
    let gone = false;
    const t = setTimeout(() => setBusy(true), 0);
    void listenTo(id).catch(() => null).finally(() => { if (!gone) setBusy(false); });
    return () => { gone = true; clearTimeout(t); };
  }, [id, ask]);
  return { sound, busy: busy && ask };
}

/** Say what an import did, where it is not plain to see. */
export function sayImport(toast: ToastFn, r: Imported) {
  if (r.failed.length) toast(r.failed.length === 1 ? `“${r.failed[0].name}” was not imported. ${r.failed[0].why}` : `${r.failed.length} files were not imported. ${r.failed[0].why}`, undefined, true);
  else if (r.known.length) toast(r.known.length === 1 ? `“${r.known[0].name}” is already in your sounds, so it was not stored again.` : `${r.known.length} files are already in your sounds, so they were not stored again.`);
}

/** A value that is dragged on screen and written once it rests, so a drag does not fill the database with every step. */
export function useRested<T>(value: T, write: (v: T) => void): [T, (v: T) => void] {
  const [draft, setDraft] = useState<{ v: T; over: T } | null>(null), pending = useRef<{ v: T; timer: ReturnType<typeof setTimeout> } | null>(null), out = useRef(write);
  useEffect(() => { out.current = write; });
  const flush = useCallback(() => { const p = pending.current; if (p) { clearTimeout(p.timer); pending.current = null; out.current(p.v); } }, []);
  useEffect(() => flush, [flush]);
  const set = useCallback((v: T) => { if (pending.current) clearTimeout(pending.current.timer); pending.current = { v, timer: setTimeout(flush, 350) }; setDraft({ v, over: value }); }, [flush, value]);
  // The draft gives way as soon as the stored value moves.
  return [draft && Object.is(draft.over, value) ? draft.v : value, set];
}
