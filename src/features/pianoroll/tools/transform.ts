// Tools that turn the chosen notes into others. Each starts from the notes as they were when it was opened, so its
// settings can be tried in any order without wearing the notes away.
import { arpeggiate } from '../../../audio/arpeggio';
import { clampVel, humanizeTiming, humanizeVelocity, MIN_NOTE_TICKS, placeNotes, snapNext, sortNotes, type NoteEvent } from '../../../music/notes';
import { uid } from '../../../music/theory';
import type { Arp } from '../../../state/schema';

export interface Changed { notes: NoteEvent[]; /** What to select afterwards. */ ids: ReadonlySet<string> }
type Ids = ReadonlySet<string>;

/** Notes that start this close together were meant as one chord. */
const TOGETHER = 30;

function swap(notes: NoteEvent[], ids: Ids, fn: (chosen: NoteEvent[]) => NoteEvent[]): Changed {
  const chosen = notes.filter((n) => ids.has(n.id));
  if (!chosen.length) return { notes, ids };
  const made = fn(chosen);
  return { notes: placeNotes(notes.filter((n) => !ids.has(n.id)), made), ids: new Set(made.map((n) => n.id)) };
}

export function chordGroups(notes: readonly NoteEvent[]): NoteEvent[][] {
  const out: NoteEvent[][] = [];
  for (const n of sortNotes([...notes])) {
    const last = out.at(-1);
    if (last && n.start - last[0].start <= TOGETHER) last.push(n); else out.push([n]);
  }
  return out;
}

export type StrumWay = 'up' | 'down' | 'both';
export interface Strum { /** Ticks from one string to the next. */ gap: number; way: StrumWay; /** Percent by which the last note is louder or softer than the first. */ tilt: number }

/** Spread the notes of each chord. They still end where they did. */
export function strum(notes: NoteEvent[], ids: Ids, { gap, way, tilt }: Strum): Changed {
  return swap(notes, ids, (chosen) => {
    let nth = 0;
    return chordGroups(chosen).flatMap((chord) => {
      if (chord.length < 2) return chord;
      const down = way === 'down' || (way === 'both' && nth % 2 === 1), order = [...chord].sort((a, b) => (down ? b.pitch - a.pitch : a.pitch - b.pitch)), from = chord[0].start;
      nth++;
      // The last string must still have time to sound.
      const room = Math.min(...order.map((n) => n.start + n.dur)) - from - MIN_NOTE_TICKS, each = Math.max(0, Math.min(gap, room / (order.length - 1)));
      return order.map((n, i) => {
        const start = Math.round(from + i * each);
        return { ...n, start, dur: Math.max(MIN_NOTE_TICKS, n.start + n.dur - start), vel: clampVel(n.vel * (1 + (tilt / 100) * (i / (order.length - 1)))) };
      });
    });
  });
}

export interface Chop { step: number; bar: number; /** Percent of its time that each piece sounds. */ gate: number; /** Percent by which the last piece is louder or softer than the first. */ tilt: number }

/** Cut each note at the lines of the grid. */
export function chop(notes: NoteEvent[], ids: Ids, { step, bar, gate, tilt }: Chop): Changed {
  return swap(notes, ids, (chosen) => chosen.flatMap((n) => {
    const end = n.start + n.dur, cuts = [n.start];
    for (let t = snapNext(n.start, step, bar); t < end; t = snapNext(t, step, bar)) if (t - cuts.at(-1)! >= MIN_NOTE_TICKS && end - t >= MIN_NOTE_TICKS) cuts.push(t);
    return cuts.map((start, i) => {
      const long = (cuts[i + 1] ?? end) - start;
      return {
        ...n, id: i ? uid() : n.id, start, dur: Math.max(Math.min(long, MIN_NOTE_TICKS), Math.round((long * gate) / 100)),
        vel: cuts.length < 2 ? n.vel : clampVel(n.vel * (1 + (tilt / 100) * (i / (cuts.length - 1)))),
      };
    });
  }));
}

/** Write out what an arpeggiator would play. */
export const arpeggio = (notes: NoteEvent[], ids: Ids, arp: Arp, length: number): Changed =>
  swap(notes, ids, (chosen) => arpeggiate(chosen, arp, length).map((n) => ({ ...n, id: uid(), dur: Math.max(MIN_NOTE_TICKS, n.dur) })));

export interface Flam { /** Ticks between the strokes. */ gap: number; strokes: number; /** Percent of the velocity of the note. */ soft: number }

/** Put one or more soft strokes just before each note. A note with no room before it stays as it is. */
export function flam(notes: NoteEvent[], ids: Ids, { gap, strokes, soft }: Flam): Changed {
  return swap(notes, ids, (chosen) => chosen.flatMap((n) => [
    ...Array.from({ length: strokes }, (_, i) => Math.round(n.start - gap * (strokes - i))).filter((start) => start >= 0)
      .map((start) => ({ ...n, id: uid(), start, dur: Math.max(MIN_NOTE_TICKS, Math.round(gap)), vel: clampVel((n.vel * soft) / 100) })),
    n,
  ]));
}

/** Random numbers that come out the same for the same seed, so a setting can be changed without throwing the dice again. */
export function dice(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Loose { /** Ticks that a note moves at most. */ time: number; velocity: number; seed: number; length: number }

export const loosen = (notes: NoteEvent[], ids: Ids, { time, velocity, seed, length }: Loose): Changed =>
  ({ notes: humanizeVelocity(humanizeTiming(notes, ids, time, length, dice(seed)), ids, velocity, dice(seed + 1)), ids });
