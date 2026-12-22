// Pure edits on lists of notes. Shared by the piano roll, the score, the inspector and the composer.
import { MODES, uid, type ModeId } from './theory';

export interface NoteEvent {
  id: string;
  /** MIDI note number, 0..127 (60 is middle C). */
  pitch: number;
  /** Ticks from the start of the section. */
  start: number;
  /** Length in ticks. */
  dur: number;
  /** 1..127 */
  vel: number;
}

export const MIN_NOTE_TICKS = 30;
export const PITCH_MIN = 0;
export const PITCH_MAX = 127;
export const clampPitch = (p: number) => Math.min(PITCH_MAX, Math.max(PITCH_MIN, Math.round(p)));
export const clampVel = (v: number) => Math.min(127, Math.max(1, Math.round(v)));

type Ids = ReadonlySet<string>;
const byTime = (a: NoteEvent, b: NoteEvent) => a.start - b.start || a.pitch - b.pitch;
export const sortNotes = (notes: NoteEvent[]) => [...notes].sort(byTime);
const mapSel = (notes: NoteEvent[], ids: Ids, fn: (n: NoteEvent) => NoteEvent) => sortNotes(notes.map((n) => (ids.has(n.id) ? fn(n) : n)));

export const makeNote = (n: Omit<NoteEvent, 'id'>): NoteEvent => ({ id: uid(), ...n });

/** Move notes in time and pitch. The whole group stops at the edges, so its shape is never squashed. */
export function moveNotes(notes: NoteEvent[], ids: Ids, dTicks: number, dPitch: number): NoteEvent[] {
  const sel = notes.filter((n) => ids.has(n.id));
  if (!sel.length) return notes;
  const dt = Math.max(dTicks, -Math.min(...sel.map((n) => n.start)));
  const lo = Math.min(...sel.map((n) => n.pitch));
  const hi = Math.max(...sel.map((n) => n.pitch));
  const dp = Math.min(PITCH_MAX - hi, Math.max(PITCH_MIN - lo, dPitch));
  return mapSel(notes, ids, (n) => ({ ...n, start: n.start + dt, pitch: n.pitch + dp }));
}

export const resizeNotes = (notes: NoteEvent[], ids: Ids, dTicks: number) =>
  mapSel(notes, ids, (n) => ({ ...n, dur: Math.max(MIN_NOTE_TICKS, n.dur + dTicks) }));

export const setNoteVelocity = (notes: NoteEvent[], ids: Ids, vel: number) => mapSel(notes, ids, (n) => ({ ...n, vel: clampVel(vel) }));
export const scaleVelocity = (notes: NoteEvent[], ids: Ids, delta: number) => mapSel(notes, ids, (n) => ({ ...n, vel: clampVel(n.vel + delta) }));

export const deleteNotes = (notes: NoteEvent[], ids: Ids) => notes.filter((n) => !ids.has(n.id));

export interface QuantizeOptions {
  grid: number;
  /** 0..1: how far notes move towards the grid. */
  strength?: number;
  /** 0..1: how late every second grid line sits. */
  swing?: number;
  /** Also snap note ends. */
  ends?: boolean;
}

export function quantizeNotes(notes: NoteEvent[], ids: Ids, { grid, strength = 1, swing = 0, ends = false }: QuantizeOptions): NoteEvent[] {
  const target = (t: number) => {
    // With swing the nearest line has to be looked for among moved lines, not rounded.
    const k = Math.round(t / grid);
    let best = 0, dist = Infinity;
    for (const i of [k - 1, k, k + 1]) {
      if (i < 0) continue;
      const line = i * grid + (i % 2 ? (swing * grid) / 3 : 0);
      if (Math.abs(line - t) < dist) { best = line; dist = Math.abs(line - t); }
    }
    return best;
  };
  return mapSel(notes, ids, (n) => {
    const start = Math.max(0, Math.round(n.start + (target(n.start) - n.start) * strength));
    if (!ends) return { ...n, start };
    const end = n.start + n.dur;
    const qEnd = Math.round(end + (Math.max(target(n.start) + grid, target(end)) - end) * strength);
    return { ...n, start, dur: Math.max(MIN_NOTE_TICKS, qEnd - start) };
  });
}

/** Stretch each note to meet the next one, so a line has no gaps. Chords stay together. */
export function legatoNotes(notes: NoteEvent[], ids: Ids): NoteEvent[] {
  const starts = [...new Set(notes.filter((n) => ids.has(n.id)).map((n) => n.start))].sort((a, b) => a - b);
  return mapSel(notes, ids, (n) => {
    const next = starts.find((s) => s > n.start);
    return next === undefined ? n : { ...n, dur: Math.max(MIN_NOTE_TICKS, next - n.start) };
  });
}

/** Copy the selection. Returns the new list and the ids of the copies, to select them. */
export function duplicateNotes(notes: NoteEvent[], ids: Ids, offset: number): { notes: NoteEvent[]; ids: Set<string> } {
  const copies = notes.filter((n) => ids.has(n.id)).map((n) => ({ ...n, id: uid(), start: Math.max(0, n.start + offset) }));
  return { notes: sortNotes([...notes, ...copies]), ids: new Set(copies.map((n) => n.id)) };
}

/** Cut every selected note that crosses `tick` in two. */
export const splitNotes = (notes: NoteEvent[], ids: Ids, tick: number) => sortNotes(notes.flatMap((n) => {
  if (!ids.has(n.id) || tick - n.start < MIN_NOTE_TICKS || n.start + n.dur - tick < MIN_NOTE_TICKS) return [n];
  return [{ ...n, dur: tick - n.start }, { ...n, id: uid(), start: tick, dur: n.start + n.dur - tick }];
}));

/** The span covered by the selected notes, or null when nothing is selected. */
export function noteSpan(notes: NoteEvent[], ids?: Ids): { start: number; end: number; low: number; high: number } | null {
  const sel = ids ? notes.filter((n) => ids.has(n.id)) : notes;
  if (!sel.length) return null;
  let start = Infinity, end = 0, low = 127, high = 0;
  for (const n of sel) {
    start = Math.min(start, n.start); end = Math.max(end, n.start + n.dur);
    low = Math.min(low, n.pitch); high = Math.max(high, n.pitch);
  }
  return { start, end, low, high };
}

export const inScale = (pitch: number, tonic: number, mode: ModeId) => MODES[mode].steps.includes((((pitch - tonic) % 12) + 12) % 12);

/** Move a pitch by scale degrees; a note outside the scale first goes to the nearest one in the direction of travel. */
export function stepInScale(pitch: number, degrees: number, tonic: number, mode: ModeId): number {
  const dir = Math.sign(degrees);
  let p = pitch;
  for (let left = Math.abs(degrees); left > 0;) {
    if (p + dir < PITCH_MIN || p + dir > PITCH_MAX) break;
    p += dir;
    if (inScale(p, tonic, mode)) left--;
  }
  return p;
}
