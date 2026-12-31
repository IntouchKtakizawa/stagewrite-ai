// Named places and changes of tempo along the song.
import { BPM_MAX, BPM_MIN, uid } from '../music/theory';
import { DAW_LIMITS, type Marker } from './daw';
import type { Project } from './project';

const at = (tick: number) => Math.max(0, Math.round(tick));
const order = <T extends { tick: number }>(list: T[]) => list.sort((a, b) => a.tick - b.tick);
/** Two of a kind never share a place: the one that arrives stays. */
const place = <T extends { id: string; tick: number }>(list: readonly T[], x: T) => order([...list.filter((o) => o.id !== x.id && o.tick !== x.tick), x]);

/** The first free name, such as "Marker 3". */
export function markerName(markers: readonly Marker[]): string { const names = new Set(markers.map((m) => m.name)); let n = 1; while (names.has(`Marker ${n}`)) n++; return `Marker ${n}`; }
export const placeMarker = (p: Project, tick: number, name = markerName(p.markers), id = uid() + uid()): Project => (p.markers.length >= DAW_LIMITS.markers ? p : { ...p, markers: place(p.markers, { id, tick: at(tick), name }) });
export const renameMark = (p: Project, id: string, name: string): Project => ({ ...p, markers: p.markers.map((m) => (m.id === id ? { ...m, name } : m)) });

/** From `tick` on, the song goes at `bpm`. At the very start that is the tempo of the song itself. */
export function placeTempo(p: Project, tick: number, bpm: number, id = uid() + uid()): Project {
  const v = Math.min(BPM_MAX, Math.max(BPM_MIN, bpm)), t = at(tick);
  if (!t) return { ...p, bpm: v, tempo: p.tempo.filter((x) => x.id !== id) };
  return p.tempo.length >= DAW_LIMITS.tempo && !p.tempo.some((x) => x.id === id) ? p : { ...p, tempo: place(p.tempo, { ...p.tempo.find((x) => x.id === id), id, tick: t, bpm: v }) };
}
/** Move a marker or a change of tempo. The latter cannot reach the start, where the tempo of the song stands. */
export function moveMark(p: Project, id: string, tick: number): Project {
  const m = p.markers.find((x) => x.id === id), t = p.tempo.find((x) => x.id === id);
  if (m) return m.tick === at(tick) ? p : { ...p, markers: place(p.markers, { ...m, tick: at(tick) }) };
  return !t || t.tick === Math.max(1, at(tick)) ? p : { ...p, tempo: place(p.tempo, { ...t, tick: Math.max(1, at(tick)) }) };
}
export const removeMark = (p: Project, id: string): Project => ({ ...p, markers: p.markers.filter((m) => m.id !== id), tempo: p.tempo.filter((t) => t.id !== id) });
