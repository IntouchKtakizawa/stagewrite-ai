// The notes of a recording and the ways to change them. Times are seconds of the file as it was recorded, so
// cutting, stretching and looping the clip leaves them right.
import { noteCentre, sungNotes, type PitchCurve } from '../audio/fx/kernels/pitch';
import { inScale } from '../music/notes';
import { uid, type ModeId } from '../music/theory';
import { updateClips } from './clips';
import { DAW_LIMITS, isNeutral, TUNE_RANGE, type TuneNote } from './daw';
import type { Project } from './project';

export type Notes = readonly TuneNote[];
type Ids = ReadonlySet<string>;
/** Shorter notes than this cannot be cut off, in seconds. */
export const SHORTEST_NOTE = 0.04;

const clamp = (v: number) => Math.max(-TUNE_RANGE, Math.min(TUNE_RANGE, Math.round(v * 1000) / 1000));
/** The notes that were sung, before anything is changed. */
export const foundNotes = (curve: PitchCurve): TuneNote[] => sungNotes(curve).filter((n) => n.end - n.start >= SHORTEST_NOTE).slice(0, DAW_LIMITS.tune)
  .map((n, i) => ({ id: `n${i}`, start: Math.max(0, n.start), end: n.end, shift: 0, drift: 1, vibrato: 1 }));
/** The pitch each note was sung at. */
export const centres = (curve: PitchCurve, notes: Notes) => new Map(notes.map((n) => [n.id, noteCentre(curve, n.start, n.end)]));

export const setTune = (p: Project, clip: string, notes: Notes): Project => updateClips(p, [clip], { tune: [...notes] });

const change = (notes: Notes, ids: Ids, f: (n: TuneNote) => Partial<TuneNote>): TuneNote[] => notes.map((n) => (ids.has(n.id) ? { ...n, ...f(n) } : n));
export const moveNotes = (notes: Notes, ids: Ids, by: number) => change(notes, ids, (n) => ({ shift: clamp(n.shift + by) }));
export const patchNotes = (notes: Notes, ids: Ids, x: Partial<Pick<TuneNote, 'shift' | 'drift' | 'vibrato'>>) => change(notes, ids, () => (x.shift === undefined ? x : { ...x, shift: clamp(x.shift) }));
export const resetNotes = (notes: Notes, ids: Ids) => patchNotes(notes, ids, { shift: 0, drift: 1, vibrato: 1 });

export interface Key { tonic: number; mode: ModeId }
/** The nearest note of the scale. Between two that are as near, the lower one. */
export function nearestInScale(pitch: number, key: Key): number {
  let best = Math.round(pitch), far = Infinity;
  for (let m = Math.floor(pitch) - 2; m <= Math.ceil(pitch) + 2; m++) if (inScale(m, key.tonic, key.mode) && Math.abs(m - pitch) < far - 1e-9) { best = m; far = Math.abs(m - pitch); }
  return best;
}
/** The next note of the scale above or below. */
export function nextInScale(pitch: number, up: boolean, key: Key): number {
  const way = up ? 1 : -1;
  for (let m = up ? Math.floor(pitch + 0.05) + 1 : Math.ceil(pitch - 0.05) - 1, n = 0; n < 12; n++, m += way) if (inScale(m, key.tonic, key.mode)) return m;
  return pitch + way;
}
/** Bring notes to the scale: all the way at strength 1. `heard` gives the pitch a note has now. */
export const snapNotes = (notes: Notes, ids: Ids, heard: (n: TuneNote) => number, key: Key, strength: number) =>
  change(notes, ids, (n) => ({ shift: clamp(n.shift + (nearestInScale(heard(n), key) - heard(n)) * strength) }));

/** Cut a note in two. Both keep what was done to it. */
export function splitNote(notes: Notes, id: string, at: number): TuneNote[] {
  if (notes.length >= DAW_LIMITS.tune) return [...notes];
  return notes.flatMap((n) => (n.id !== id || at - n.start < SHORTEST_NOTE || n.end - at < SHORTEST_NOTE ? [n] : [{ ...n, end: at }, { ...n, id: uid() + uid(), start: at }]));
}
/** Make one note of all from the first chosen one to the last. It keeps what was done to the longest. */
export function joinNotes(notes: Notes, ids: Ids): { notes: TuneNote[]; id: string | null } {
  const at = notes.flatMap((n, i) => (ids.has(n.id) ? [i] : []));
  if (at.length < 2) return { notes: [...notes], id: at.length ? notes[at[0]].id : null };
  const a = at[0], b = at[at.length - 1], all = notes.slice(a, b + 1), longest = all.reduce((x, n) => (n.end - n.start > x.end - x.start ? n : x));
  return { notes: [...notes.slice(0, a), { ...longest, id: all[0].id, start: all[0].start, end: all[all.length - 1].end }, ...notes.slice(b + 1)], id: all[0].id };
}
export const untouched = (notes: Notes) => notes.every(isNeutral);
