import { useCallback, useRef } from 'react';
import { selectNotes, type Studio } from '../../../app/studio';
import { sameNotes, type NoteEvent } from '../../../music/notes';
import { LIMITS, partNotes, setPart, type Project } from '../../../state/project';
import type { Changed } from './transform';

type Tool = (notes: NoteEvent[], ids: ReadonlySet<string>) => Changed;
interface Going {
  /** The part before the tool, and the notes it works on. */
  base: NoteEvent[]; ids: ReadonlySet<string>; chosen: boolean;
  /** The song and the part as the tool last left them. */
  last: Project | null; made: NoteEvent[] | null;
}

/**
 * Try a tool on the song itself, so the result is seen and heard while its settings change. However often they
 * change, it is one undo step, and it always starts from the notes as they were.
 */
export function useTry({ api, toast }: Pick<Studio, 'api' | 'toast'>, sectionId: string, trackId: string, notes: NoteEvent[], selected: ReadonlySet<string>) {
  const going = useRef<Going | null>(null);

  const apply = useCallback((tool: Tool) => {
    const before = api.current(), i = before.sections.findIndex((s) => s.id === sectionId);
    if (i < 0 || !before.tracks.some((t) => t.id === trackId)) return;
    const now = partNotes(before.sections[i], trackId), was = going.current ??= { base: notes, ids: selected, chosen: selected.size > 0, last: null, made: null };
    // Something else wrote to the part in the meantime, such as a recording: go on from there.
    if (now !== was.base && now !== was.made) { was.base = now; was.ids = new Set(now.filter((n) => was.ids.has(n.id)).map((n) => n.id)); was.chosen = was.ids.size > 0; }
    const next = tool(was.base, was.chosen ? was.ids : new Set(was.base.map((n) => n.id)));
    if (sameNotes(now, next.notes)) return;
    if (next.notes.length > LIMITS.notesPerPart && next.notes.length > now.length) { toast(`One section of a track holds up to ${LIMITS.notesPerPart.toLocaleString('en-GB')} notes.`); return; }
    was.last = api.update((p) => setPart(p, i, trackId, next.notes), { record: was.last !== before });
    was.made = partNotes(was.last.sections[i], trackId);
    selectNotes(was.chosen ? next.ids : []);
  }, [api, toast, sectionId, trackId, notes, selected]);

  /** Put the notes back as they were. */
  const revert = useCallback(() => {
    const was = going.current;
    if (!was?.last) return;
    if (!api.undoIfLatest(was.last)) api.update((p) => {
      const i = p.sections.findIndex((s) => s.id === sectionId);
      return i < 0 || partNotes(p.sections[i], trackId) !== was.made ? p : setPart(p, i, trackId, was.base);
    });
    selectNotes(was.chosen ? was.ids : []);
  }, [api, sectionId, trackId]);

  return { apply, revert };
}
