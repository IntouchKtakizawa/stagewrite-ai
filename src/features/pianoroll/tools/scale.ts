// Staying in a key while notes are drawn and dragged.
import { inScale, PITCH_MAX, PITCH_MIN, sortNotes, stepInScale, type NoteEvent } from '../../../music/notes';
import type { SongKey } from '../../../state/schema';

/** The note of the scale nearest to a pitch, the lower one when two are as near. */
export function nearestInScale(pitch: number, { tonic, mode }: SongKey): number {
  for (let d = 0; d < 12; d++) for (const p of [pitch - d, pitch + d]) if (p >= PITCH_MIN && p <= PITCH_MAX && inScale(p, tonic, mode)) return p;
  return pitch;
}

/** Steps of the scale from one pitch to another that is in it. */
export function degreesTo(from: number, to: number, { tonic, mode }: SongKey): number {
  let n = 0;
  for (let p = from; p !== to;) { p += Math.sign(to - from); if (inScale(p, tonic, mode)) n += Math.sign(to - from); }
  return n;
}

/** A group is dragged by steps of the scale, so its chords change their quality and not their key. It stops as a whole where one note would run out. */
export function dragInScale(notes: NoteEvent[], ids: ReadonlySet<string>, from: number, dPitch: number, key: SongKey): NoteEvent[] {
  if (!dPitch) return notes;
  const to = nearestInScale(Math.min(PITCH_MAX, Math.max(PITCH_MIN, from + dPitch)), key);
  // Half a step on, the nearest note can be the one it came from, or one on the other side.
  let degrees = Math.sign(to - from) === Math.sign(dPitch) ? degreesTo(from, to, key) : 0;
  const reaches = (pitch: number) => { const p = stepInScale(pitch, degrees, key.tonic, key.mode); return inScale(p, key.tonic, key.mode) && Math.abs(degreesTo(pitch, p, key)) === Math.abs(degrees); };
  while (degrees && !notes.every((n) => !ids.has(n.id) || reaches(n.pitch))) degrees -= Math.sign(degrees);
  return degrees ? sortNotes(notes.map((n) => (ids.has(n.id) ? { ...n, pitch: stepInScale(n.pitch, degrees, key.tonic, key.mode) } : n))) : notes;
}

export const toScale = (notes: NoteEvent[], ids: ReadonlySet<string>, key: SongKey): NoteEvent[] =>
  sortNotes(notes.map((n) => (ids.has(n.id) && !inScale(n.pitch, key.tonic, key.mode) ? { ...n, pitch: nearestInScale(n.pitch, key) } : n)));
