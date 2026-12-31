// What a drag does to the notes. Every function starts again from the notes as they were when the
// button went down, so a drag can wander, be cancelled or hit a limit without wearing the notes away.
import { uid } from '../../music/theory';
import {
  clampVel, MIN_NOTE_TICKS, moveNotes, placeNotes, resizeNotes, resizeNotesStart, scaleVelocity, setNoteVelocity, type NoteEvent,
} from '../../music/notes';
import { snapDrag, type SnapGrid } from './geometry';
import { dragInScale } from './tools/scale';
import type { SongKey } from '../../state/schema';

export interface Edit { notes: NoteEvent[]; ids: ReadonlySet<string> }

export interface MoveArgs {
  base: NoteEvent[];
  ids: ReadonlySet<string>;
  /** The note being held. */
  grab: NoteEvent;
  /** Pointer travel. */
  dTicks: number;
  dPitch: number;
  snap: SnapGrid | null;
  /** Notes must start before this tick. */
  end: number;
  /** Id for the copy of a note, when copying. Must give the same answer throughout a drag. */
  copyId?: (id: string) => string;
  /** Keep to this scale. */
  key?: SongKey | null;
}

export function dragMove({ base, ids, grab, dTicks, dPitch, snap, end, copyId, key }: MoveArgs): Edit {
  const sel = base.filter((n) => ids.has(n.id));
  if (!sel.length) return { notes: base, ids };
  const last = sel[sel.length - 1].start;
  const dt = Math.min(dTicks === 0 ? 0 : snapDrag(grab.start, grab.start + dTicks, snap) - grab.start, Math.max(0, end - MIN_NOTE_TICKS - last));
  const move = (notes: NoteEvent[], which: ReadonlySet<string>) => (key ? dragInScale(moveNotes(notes, which, dt, 0), which, grab.pitch, dPitch, key) : moveNotes(notes, which, dt, dPitch));
  if (!copyId) return { notes: move(base, ids), ids };
  const copies = move(sel.map((n) => ({ ...n, id: copyId(n.id) })), new Set(sel.map((n) => copyId(n.id))));
  return { notes: [...base, ...copies].sort((a, b) => a.start - b.start || a.pitch - b.pitch), ids: new Set(copies.map((n) => n.id)) };
}

/** Ids for copies, made once per drag. */
export function copyIds(): (id: string) => string {
  const made = new Map<string, string>();
  return (id) => { let c = made.get(id); if (!c) made.set(id, c = uid()); return c; };
}

export interface ResizeArgs { base: NoteEvent[]; ids: ReadonlySet<string>; grab: NoteEvent; edge: 'start' | 'end'; dTicks: number; snap: SnapGrid | null; end: number }

export function dragResize({ base, ids, grab, edge, dTicks, snap, end }: ResizeArgs): Edit {
  if (dTicks === 0) return { notes: base, ids };
  const from = edge === 'start' ? grab.start : grab.start + grab.dur;
  let to = snapDrag(from, from + dTicks, snap);
  if (edge === 'end') to = Math.min(to, Math.max(from, end));
  return { notes: edge === 'start' ? resizeNotesStart(base, ids, to - from) : resizeNotes(base, ids, to - from), ids };
}

/** Drop a finished drag: a moved note that lands exactly on another one replaces it. */
export function settle(edit: Edit): NoteEvent[] {
  return placeNotes(edit.notes.filter((n) => !edit.ids.has(n.id)), edit.notes.filter((n) => edit.ids.has(n.id)));
}

/** One note takes the value under the pointer. A group keeps its differences. */
export function dragVelocity(base: NoteEvent[], ids: ReadonlySet<string>, grab: NoteEvent, vel: number): NoteEvent[] {
  const v = clampVel(vel);
  return ids.size <= 1 ? setNoteVelocity(base, new Set([grab.id]), v) : scaleVelocity(base, ids, v - grab.vel);
}

/** Points along a line at most `step` apart, so a fast erase cannot jump over a note. */
export function along(a: { x: number; y: number }, b: { x: number; y: number }, step: number): { x: number; y: number }[] {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
  return Array.from({ length: n }, (_, i) => ({ x: a.x + ((b.x - a.x) * (i + 1)) / n, y: a.y + ((b.y - a.y) * (i + 1)) / n }));
}

export interface Paste { notes: NoteEvent[]; ids: Set<string>; /** Notes left out because they would start after the end. */ dropped: number }

/** Put copies of `clip` at a tick. Notes that would start at or after `end` are left out, never squeezed in. */
export function pasteNotes(notes: NoteEvent[], clip: readonly NoteEvent[], at: number, end: number): Paste {
  const added = clip.map((n) => ({ ...n, id: uid(), start: n.start + at })).filter((n) => n.start >= 0 && n.start < end);
  return { notes: added.length ? placeNotes(notes, added) : notes, ids: new Set(added.map((n) => n.id)), dropped: clip.length - added.length };
}
