// Where things are in the piano roll. Pure, so hit-testing and zooming can be tested without a canvas.
import { PITCH_MAX, snapNear, snapNext, type NoteEvent } from '../../music/notes';
import type { Segment } from '../../audio/arrange';

export const PITCHES = PITCH_MAX + 1;
export const ROW_MIN = 6;
export const ROW_MAX = 44;
/** Pixels per tick. The upper limit gives a 1/32 note about 100 pixels. */
export const PPT_MAX = 1.6;

export interface View {
  /** Scroll position in pixels. */
  x: number; y: number;
  /** Pixels per tick. */
  ppt: number;
  /** Pixels per semitone. */
  row: number;
  /** Size of the visible grid in pixels. */
  w: number; h: number;
}

export const tickToX = (v: View, tick: number) => tick * v.ppt - v.x;
export const xToTick = (v: View, x: number) => (x + v.x) / v.ppt;
export const pitchToY = (v: View, pitch: number) => (PITCH_MAX - pitch) * v.row - v.y;
/** A hair is added so that the very top edge of a row never rounds into the row above. */
export const yToPitch = (v: View, y: number) => Math.min(PITCH_MAX, Math.max(0, PITCH_MAX - Math.floor((y + v.y) / v.row + 1e-6)));

const clamp = (x: number, lo: number, hi: number) => Math.min(Math.max(lo, hi), Math.max(lo, x));

/** Keep zoom and scroll in range. `ticks` is the width of the content. */
export function clampView(v: View, ticks: number): View {
  const ppt = clamp(v.ppt, Math.min(PPT_MAX, Math.max(1, v.w) / Math.max(1, ticks)), PPT_MAX);
  // Rows never get so small that the keyboard no longer fills the view.
  const row = clamp(v.row, Math.max(ROW_MIN, v.h / PITCHES), ROW_MAX);
  return { ...v, ppt, row, x: clamp(v.x, 0, ticks * ppt - v.w), y: clamp(v.y, 0, PITCHES * row - v.h) };
}

/** Zoom so that the point under (px, py) stays where it is. */
export function zoomAt(v: View, fx: number, fy: number, px: number, py: number, ticks: number): View {
  const z = clampView({ ...v, ppt: v.ppt * fx, row: v.row * fy }, ticks);
  return clampView({ ...z, x: ((px + v.x) / v.ppt) * z.ppt - px, y: ((py + v.y) / v.row) * z.row - py }, ticks);
}

/** Show a span of time and pitch with a little air around it. */
export function fitView(v: View, span: { start: number; end: number; low: number; high: number }, ticks: number): View {
  const pad = 2;
  const ppt = Math.max(1, v.w - 16) / Math.max(1, span.end - span.start);
  const row = Math.min(26, v.h / (span.high - span.low + 1 + pad * 2));
  const z = clampView({ ...v, ppt, row }, ticks);
  const mid = (PITCH_MAX - (span.low + span.high) / 2 + 0.5) * z.row;
  return clampView({ ...z, x: span.start * z.ppt - 6, y: mid - v.h / 2 }, ticks);
}

// ---------- finding notes ----------

/** Notes sorted by start, with the longest length, so a time range can be found by binary search. */
export interface NoteIndex { notes: NoteEvent[]; maxDur: number }

export const indexNotes = (notes: NoteEvent[]): NoteIndex => ({ notes, maxDur: notes.reduce((m, n) => Math.max(m, n.dur), 0) });

export function lowerBound(notes: readonly NoteEvent[], tick: number): number {
  let lo = 0, hi = notes.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (notes[mid].start < tick) lo = mid + 1; else hi = mid; }
  return lo;
}

/** Index range that contains every note sounding between two ticks. It may include a few that do not. */
export const rangeOf = (ix: NoteIndex, from: number, to: number): [number, number] => [lowerBound(ix.notes, from - ix.maxDur), lowerBound(ix.notes, to)];

export type Zone = 'body' | 'start' | 'end';
export interface Hit { note: NoteEvent; zone: Zone }

/** Reach of a pointer in pixels: `edge` inside a note's ends, `slop` outside the note. A note narrower than `whole` is moved wherever it is held, and made longer from just outside it. */
export interface Reach { edge: number; slop: number; whole: number }
export const MOUSE: Reach = { edge: 7, slop: 3, whole: 10 };
export const TOUCH: Reach = { edge: 18, slop: 14, whole: 44 };

/** The note under a point. A note that contains the point always wins over one that is only near it. */
export function hitTest(ix: NoteIndex, v: View, x: number, y: number, reach: Reach): Hit | null {
  const [a, b] = rangeOf(ix, xToTick(v, x - reach.slop), xToTick(v, x + reach.slop) + 1);
  let near: Hit | null = null, best = Infinity;
  // Later notes are drawn on top, so look from the end.
  for (let i = b - 1; i >= a; i--) {
    const note = ix.notes[i];
    const left = tickToX(v, note.start), w = Math.max(3, note.dur * v.ppt), top = pitchToY(v, note.pitch);
    const dx = x < left ? left - x : Math.max(0, x - (left + w));
    const dy = y < top ? top - y : Math.max(0, y - (top + v.row - 0.01));
    if (dx > reach.slop || dy > Math.max(0, Math.min(reach.slop, 22 - v.row / 2))) continue;
    if (dx === 0 && dy === 0) {
      // Very short notes are all body, otherwise they could not be moved.
      const edge = w < reach.whole ? 0 : Math.min(reach.edge, w / 3);
      return { note, zone: x > left + w - edge ? 'end' : x < left + edge ? 'start' : 'body' };
    }
    // Being just above a note is fine for a finger, but a mouse is precise enough to mean the row it is on.
    if (dy > 0 && reach.slop < 8) continue;
    const d = dx + dy;
    if (d < best) { best = d; near = { note, zone: dx === 0 ? 'body' : x < left ? 'start' : 'end' }; }
  }
  return near;
}

/** Every note touched by a rectangle given in ticks and pitches, in any corner order. */
export function notesInRect(ix: NoteIndex, t0: number, t1: number, p0: number, p1: number): NoteEvent[] {
  const from = Math.min(t0, t1), to = Math.max(t0, t1), lo = Math.min(p0, p1), hi = Math.max(p0, p1);
  const [a, b] = rangeOf(ix, from, to);
  return ix.notes.slice(a, b).filter((n) => n.start + n.dur > from && n.pitch >= lo && n.pitch <= hi);
}

// ---------- grid ----------

export interface GridSteps {
  /** Finest line worth drawing, or 0 when only bar lines fit. */
  sub: number;
  beat: boolean;
  /** Draw every n-th bar line. */
  bars: number;
}

/** Leave out lines that would be too close together to read. */
export function gridSteps(ppt: number, grid: number, beat: number, bar: number): GridSteps {
  let sub = grid;
  while (sub * ppt < 8 && sub < bar) sub *= 2;
  let bars = 1;
  while (bar * bars * ppt < 10) bars *= 2;
  return { sub: sub < bar && sub * ppt >= 8 ? sub : 0, beat: beat * ppt >= 8, bars };
}

/** How many bars apart the bar numbers can be. */
export function labelStep(ppt: number, bar: number): number {
  let n = 1;
  while (bar * n * ppt < 34) n *= 2;
  return n;
}

export interface SnapGrid { grid: number; bar: number }

/**
 * Snap a dragged edge. It goes to the nearest grid line, or keeps its own distance from the grid,
 * whichever is closer: a note played slightly late can be moved by a beat and stay slightly late.
 */
export function snapDrag(from: number, raw: number, snap: SnapGrid | null): number {
  if (!snap) return Math.round(raw);
  const line = snapNear(Math.max(0, raw), snap.grid, snap.bar);
  const kept = from + Math.round((raw - from) / snap.grid) * snap.grid;
  return Math.abs(kept - raw) < Math.abs(line - raw) && kept >= 0 ? kept : line;
}

/** End of a note being drawn: always at least one grid step long. */
export function drawEnd(start: number, raw: number, snap: SnapGrid | null, min: number): number {
  if (!snap) return Math.max(start + min, Math.round(raw));
  return Math.max(snapNext(start, snap.grid, snap.bar), snapNear(Math.max(0, raw), snap.grid, snap.bar));
}

// ---------- song time and section time ----------

export interface Pass { seg: Segment; local: number }

/** Where a song tick falls in one section, whichever repeat it is in. Null when another section is playing. */
export function locate(segments: readonly Segment[], sectionIndex: number, tick: number): Pass | null {
  for (const seg of segments) if (seg.sectionIndex === sectionIndex && tick >= seg.start && tick < seg.start + seg.length) return { seg, local: tick - seg.start };
  return null;
}

/** The repeat that clicks on the ruler refer to: the one with the playhead in it, or the first. */
export const activePass = (segments: readonly Segment[], sectionIndex: number, tick: number): Segment | undefined =>
  locate(segments, sectionIndex, tick)?.seg ?? segments.find((s) => s.sectionIndex === sectionIndex);
