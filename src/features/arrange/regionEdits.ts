// Copying, pasting, duplicating and deleting regions, for the timeline and for the blocks below the steps of the drum editor.
import { useSyncExternalStore } from 'react';
import { getUi, setUi, useStudio } from '../../app/studio';
import { engine } from '../../audio/engine';
import type { Project } from '../../state/project';
import { copyRegions, crossOverlaps, duplicateRegions, pasteRegions, clearRegions, wholePassages, type Board } from '../../state/regions';
import { chooseRegions } from './dragSelect';
import { getArrange } from './view';

type Ids = ReadonlySet<string>;

/** What was cut or copied. It outlives the song, so regions can be taken to another one. */
let board: Board | null = null;
const listeners = new Set<() => void>();
const setBoard = (b: Board) => { board = b; listeners.forEach((l) => l()); };
const useBoard = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => board);

/** Where recordings have come to overlap they fade into each other, unless that is turned off. */
export const settled = (before: Project, after: Project) => (getArrange().cross ? crossOverlaps(before, after) : after);
export const NO_ROOM = 'The song has no room for more regions.';

export function useRegionEdits() {
  const { api, toast } = useStudio(), held = useBoard();
  /** Take a change over and choose what came of it. */
  const put = (made: { project: Project; ids: string[] }, before: Project) => {
    if (!made.ids.length) { toast(NO_ROOM); return false; }
    const after = settled(before, made.project);
    api.update(() => after); chooseRegions(after, made.ids);
    return true;
  };
  const without = (after: (p: Project) => Project) => { const before = api.current(); api.update(() => settled(before, after(before))); setUi({ clipIds: new Set() }); };
  const remove = (ids: Ids) => {
    const p = api.current(), passages = wholePassages(p, ids), first = p.clips.find((c) => ids.has(c.id) && c.takes && passages.has(c.takes));
    without((x) => clearRegions(x, ids));
    // Takes that were out of sight went too, so that is said.
    const done = api.current();
    if (first) toast(passages.size > 1 ? 'Deleted the recordings with all of their takes' : `Deleted ${first.name} with all of its takes`, { label: 'Undo', run: () => { if (!api.undoIfLatest(done)) toast('The song has changed since then. Use Undo to step back.'); } });
  };
  const copy = (ids: Ids) => { const b = copyRegions(api.current(), ids); if (b) setBoard(b); return !!b; };
  const cut = (ids: Ids) => { const b = copyRegions(api.current(), ids, true); if (b) { setBoard(b); without((p) => clearRegions(p, ids)); } };
  const paste = (inPlace = false) => {
    if (!held) return;
    const before = api.current(), at = inPlace ? held.from : Math.round(engine.tick);
    // The next one goes after it, so pasting again and again makes a row.
    if (put(pasteRegions(before, held, at, inPlace ? null : getUi().trackId), before) && !inPlace && !engine.playing) engine.seek(at + held.length);
  };
  const duplicate = (ids: Ids) => { const before = api.current(); put(duplicateRegions(before, ids), before); };
  return { held: held !== null, copy, cut, paste, duplicate, remove };
}
