// Where channels land when their heads are dragged: between two rows, or in a folder.
import type { Channel } from '../band/channels';

export interface TrackDrop {
  /** The gap that is marked, counted in rows from the top, or the row of the folder they fall into. */
  line: number; onto: boolean;
  /** The folder they go into. */
  stack: string | null;
  /** The channel they go before. Null is the end of the folder, or of the song. */
  before: string | null;
}

const first = (c: Channel | undefined): string | null => (!c ? null : c.kind === 'stack' ? c.members![0] : c.id);

/**
 * `y` is counted in rows. The half of a row the pointer is over says on which side of it they go, which
 * tells the end of a folder from what follows it. A whole folder only goes between other folders and tracks.
 */
export function dropAt(rows: readonly Channel[], y: number, whole = false): TrackDrop {
  const end: TrackDrop = { line: rows.length, onto: false, stack: null, before: null };
  if (y >= rows.length || !rows.length) return end;
  const i = Math.max(0, Math.floor(y)), row = rows[i], part = y - i, stack = row.kind === 'stack' ? row.id : row.stack ?? null;
  const outside = (line: number): TrackDrop => ({ line, onto: false, stack: null, before: first(rows[line]) });
  if (whole) {
    let top = i, bottom = i + 1;
    if (stack) {
      while (top > 0 && rows[top].id !== stack) top--;
      while (rows[bottom]?.stack === stack) bottom++;
    }
    return outside(y < (top + bottom) / 2 ? top : bottom);
  }
  if (row.kind === 'stack') {
    const open = rows[i + 1]?.stack === row.id;
    if (part < 0.25) return outside(i);
    if (open) return { line: i + 1, onto: false, stack: row.id, before: rows[i + 1].id };
    return part > 0.75 ? outside(i + 1) : { line: i, onto: true, stack: row.id, before: null };
  }
  if (part < 0.5) return { line: i, onto: false, stack, before: row.id };
  if (!stack) return outside(i + 1);
  return { line: i + 1, onto: false, stack, before: rows[i + 1]?.stack === stack ? rows[i + 1].id : null };
}
