import { useCallback, useRef } from 'react';
import { selectNotes, type Studio } from '../../app/studio';
import { LIMITS, partNotes, setPart, type Project } from '../../state/project';
import { placeNotes, sameNotes, type NoteEvent } from '../../music/notes';

export type Commit = (fn: (notes: NoteEvent[]) => NoteEvent[], opts?: { key?: string; select?: Iterable<string> }) => boolean;

/**
 * Write to one part. The section and track are looked up by id in the newest version of the song, so
 * an edit that arrives late can never land in another part or bring back a deleted track. Edits that
 * change nothing are not recorded.
 */
export function useCommit({ api, toast }: Pick<Studio, 'api' | 'toast'>, sectionId: string, trackId: string | null) {
  const { update, current } = api;
  const write = useCallback((fn: (n: NoteEvent[]) => NoteEvent[], opts: { key?: string; record?: boolean }): Project | null => {
    let full = false;
    const before = current();
    const after = update((p) => {
      const i = p.sections.findIndex((s) => s.id === sectionId);
      if (i < 0 || !trackId || !p.tracks.some((t) => t.id === trackId)) return p;
      const was = partNotes(p.sections[i], trackId), next = fn(was);
      if (sameNotes(was, next)) return p;
      if (next.length > LIMITS.notesPerPart && next.length > was.length) { full = true; return p; }
      return setPart(p, i, trackId, next);
    }, opts);
    if (full) toast(`One section of a track holds up to ${LIMITS.notesPerPart.toLocaleString('en-GB')} notes. Continue in another section or track.`);
    return after === before ? null : after;
  }, [update, current, toast, sectionId, trackId]);

  const commit: Commit = useCallback((fn, opts = {}) => {
    const done = !!write(fn, { key: opts.key });
    if (done && opts.select) selectNotes(opts.select);
    return done;
  }, [write]);

  /** The song as the current take last left it. While it is still the newest, the take goes on in the same undo step. */
  const take = useRef<Project | null>(null);
  const record = useCallback((n: NoteEvent) => {
    const going = take.current !== null && take.current === current();
    take.current = write((list) => placeNotes(list, [n]), { record: !going }) ?? take.current;
  }, [write, current]);
  const endTake = useCallback(() => { take.current = null; }, []);
  return { commit, record, endTake };
}
