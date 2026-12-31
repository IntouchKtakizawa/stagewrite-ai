// The rows of takes under a track. They are shown for one song at a time and are not part of it.
import { useSyncExternalStore } from 'react';
import type { AudioClip } from '../../state/daw';
import type { Project } from '../../state/project';
import { lanesOf, takeNumber } from '../../state/takes';
import type { Channel } from '../band/channels';
import { dropAt, type TrackDrop } from '../arrange/trackDrop';

let open: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();
export const useOpenTakes = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => open);
export function showTakes(trackId: string, on = !open.has(trackId)) {
  if (on === open.has(trackId)) return;
  const next = new Set(open);
  if (on) next.add(trackId); else next.delete(trackId);
  open = next;
  listeners.forEach((l) => l());
}

export const passagesOf = (p: Pick<Project, 'clips'>, trackId: string) => [...new Set(p.clips.flatMap((c) => (c.trackId === trackId && c.takes ? [c.takes] : [])))].map((takes) => ({ takes, lanes: lanesOf(p, takes) })).filter((g) => g.lanes.length > 1);
/** The takes with this number, one from each passage that has as many. */
export const takesIn = (p: Pick<Project, 'clips'>, trackId: string, number: number): AudioClip[] => passagesOf(p, trackId).flatMap((g) => g.lanes.filter((c) => takeNumber(g.lanes, c) === number));

/** The rows with those of the open takes under their tracks. */
export function withTakeRows(p: Project, rows: Channel[], shown: ReadonlySet<string>): Channel[] {
  if (!shown.size) return rows;
  return rows.flatMap((c) => {
    if (c.kind !== 'audio' || !shown.has(c.id)) return [c];
    const numbers = [...new Set(passagesOf(p, c.id).flatMap((g) => g.lanes.map((l) => takeNumber(g.lanes, l))))].sort((a, b) => a - b);
    return [c, ...numbers.map((number): Channel => ({ ...c, id: `take:${c.id}:${number}`, name: `Take ${number}`, sound: c.name, kind: 'take', take: { track: c.id, number } }))];
  });
}
/** The rows with a take counted as the track it is of, for what is dropped on them. */
export const owners = (rows: readonly Channel[]): Channel[] => rows.map((c) => (c.take ? rows.find((x) => x.id === c.take!.track)! : c));

/** `dropAt` for rows with takes among them: a track keeps its takes under it. */
export function dropPast(rows: readonly Channel[], y: number, whole = false): TrackDrop {
  const tracks = rows.filter((c) => c.kind !== 'take'), i = Math.floor(y), row = rows[i];
  const at = !row ? y - (rows.length - tracks.length) : row.take ? tracks.findIndex((c) => c.id === row.take!.track) + 0.99 : tracks.indexOf(row) + y - i;
  const d = dropAt(tracks, at, whole);
  return { ...d, line: d.line >= tracks.length ? rows.length : rows.indexOf(tracks[d.line]) };
}
