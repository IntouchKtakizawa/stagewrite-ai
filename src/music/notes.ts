// Pure edits on lists of notes. Shared by the piano roll, the score, the inspector and the composer.
import type { NoteTouch } from '../state/performance';
import { MODES, uid, type ModeId } from './theory';

/** Besides its place and pitch, a note may say how it is to be played: see `NoteTouch`. */
export interface NoteEvent extends NoteTouch {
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
  /** Bar length. The grid then starts again at every bar, which matters in metres such as 7/8. */
  bar?: number;
  /** Notes that start before this tick stay before it, so quantising never makes a section longer. */
  limit?: number;
}

/** The nearest grid line, counting from the start of the bar. A bar line is always a grid line. */
export function snapNear(tick: number, grid: number, bar: number): number {
  const from = Math.floor(tick / bar) * bar;
  const line = from + Math.min(bar, Math.round((tick - from) / grid) * grid);
  return from + bar - tick < Math.abs(line - tick) ? from + bar : line;
}
export function snapDown(tick: number, grid: number, bar: number): number {
  const from = Math.floor(tick / bar) * bar;
  return from + Math.floor((tick - from) / grid) * grid;
}
/** The first grid line after `tick`. */
export function snapNext(tick: number, grid: number, bar: number): number {
  const from = Math.floor(tick / bar) * bar;
  return Math.min(from + bar, snapDown(tick, grid, bar) + grid);
}

export function quantizeNotes(notes: NoteEvent[], ids: Ids, { grid, strength = 1, swing = 0, ends = false, bar, limit = Infinity }: QuantizeOptions): NoteEvent[] {
  const target = (tick: number) => {
    const from = bar ? Math.floor(tick / bar) * bar : 0;
    const t = tick - from;
    // With swing the nearest line has to be looked for among moved lines, not rounded.
    const k = Math.round(t / grid);
    let best = 0, dist = Infinity;
    for (const i of [k - 1, k, k + 1]) {
      if (i < 0) continue;
      const line = Math.min(bar ?? Infinity, i * grid + (i % 2 ? (swing * grid) / 3 : 0));
      if (Math.abs(line - t) < dist) { best = line; dist = Math.abs(line - t); }
    }
    return from + best;
  };
  return mapSel(notes, ids, (n) => {
    let start = Math.max(0, Math.round(n.start + (target(n.start) - n.start) * strength));
    if (n.start < limit && start >= limit) start = bar ? snapDown(limit - 1, grid, bar) : snapDown(limit - 1, grid, limit);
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

/** Move the start of each note and keep its end where it is. */
export const resizeNotesStart = (notes: NoteEvent[], ids: Ids, dTicks: number) => mapSel(notes, ids, (n) => {
  const start = Math.max(0, Math.min(n.start + n.dur - MIN_NOTE_TICKS, n.start + dTicks));
  return start === n.start ? n : { ...n, start, dur: n.start + n.dur - start };
});

/** Move the selection by scale degrees. Nothing moves if any note would run out of range. */
export function moveInScale(notes: NoteEvent[], ids: Ids, degrees: number, tonic: number, mode: ModeId): NoteEvent[] {
  const next = notes.map((n) => (ids.has(n.id) ? { ...n, pitch: stepInScale(n.pitch, degrees, tonic, mode) } : n));
  return next.some((n, i) => ids.has(n.id) && (n.pitch === notes[i].pitch || !inScale(n.pitch, tonic, mode))) ? notes : sortNotes(next);
}

/** Shift each note by up to `amount` ticks either way. Notes stay inside 0..limit. */
export const humanizeTiming = (notes: NoteEvent[], ids: Ids, amount: number, limit: number, random = Math.random) =>
  mapSel(notes, ids, (n) => ({ ...n, start: Math.max(0, Math.min(Math.max(n.start, limit - 1), n.start + Math.round((random() * 2 - 1) * amount))) }));

export const humanizeVelocity = (notes: NoteEvent[], ids: Ids, amount: number, random = Math.random) =>
  mapSel(notes, ids, (n) => ({ ...n, vel: clampVel(n.vel + (random() * 2 - 1) * amount) }));

/** Set velocities along a straight line between two points in time. */
export function rampVelocity(notes: NoteEvent[], ids: Ids, a: { tick: number; vel: number }, b: { tick: number; vel: number }): NoteEvent[] {
  const [from, to] = a.tick <= b.tick ? [a, b] : [b, a];
  return notes.map((n) => {
    if (!ids.has(n.id) || n.start < from.tick || n.start > to.tick) return n;
    const k = to.tick === from.tick ? 1 : (n.start - from.tick) / (to.tick - from.tick);
    return { ...n, vel: clampVel(from.vel + (to.vel - from.vel) * k) };
  });
}

/** Add notes. One that lands exactly on an existing note replaces it, so doubles never pile up unseen. */
export function placeNotes(notes: NoteEvent[], added: NoteEvent[]): NoteEvent[] {
  const at = (n: NoteEvent) => n.start * 128 + n.pitch;
  const taken = new Set(added.map(at));
  return sortNotes([...notes.filter((n) => !taken.has(at(n))), ...added]);
}

/** True when two lists hold the same notes, so an edit that changed nothing is not an undo step. */
export const sameNotes = (a: NoteEvent[], b: NoteEvent[]) => a === b || (a.length === b.length && a.every((n, i) => {
  const m = b[i];
  return n === m || (n.id === m.id && n.pitch === m.pitch && n.start === m.start && n.dur === m.dur && n.vel === m.vel && n.art === m.art && n.string === m.string && n.stroke === m.stroke && n.human === m.human);
}));

/** How far to move a copy so it follows the original: whole bars for long phrases, whole beats or grid steps for short ones. */
export function duplicateOffset(span: { start: number; end: number }, grid: number, beat: number, bar: number): number {
  const len = span.end - span.start;
  const unit = len <= Math.max(beat, grid) ? grid : len <= bar ? beat : bar;
  return Math.max(1, Math.ceil(len / unit)) * unit;
}
