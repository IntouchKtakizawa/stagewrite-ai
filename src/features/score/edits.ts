// Notation edits on the same notes the piano roll uses. All pure: they take the stored notes and where
// those notes are written, and return new stored notes. Writing over music follows the usual rule of
// notation programs: the new value replaces whatever its voice had there.
import { baseTicks, NOTE_BASES, type DisplayNote, type NoteBase } from '../../music/measures';
import { clampPitch, makeNote, MIN_NOTE_TICKS, sortNotes, stepInScale, type NoteEvent } from '../../music/notes';
import { keyAccidental, LETTERS, pitchOf, stepName, type Letter } from '../../music/spelling';
import type { ModeId } from '../../music/theory';

type Ids = ReadonlySet<string>;
type Written = readonly DisplayNote[];

export interface EntryValue { base: NoteBase; dot: boolean; triplet: boolean }
export const entryTicks = ({ base, dot, triplet }: EntryValue) => Math.max(MIN_NOTE_TICKS, Math.round((baseTicks(base, dot ? 1 : 0) * (triplet ? 2 : 3)) / 3));

/** The entry value that a written length stands for, if it is a single value. */
export function valueOf(ticks: number): EntryValue | null {
  for (const triplet of [false, true]) for (const dot of [false, true]) for (const base of NOTE_BASES) {
    const v = { base, dot, triplet };
    if (!(dot && triplet) && entryTicks(v) === ticks) return v;
  }
  return null;
}

/** Make room in one voice between two ticks: shorten what sounds into it, and keep what sounds out of it. */
function clear(notes: readonly NoteEvent[], written: Written, voice: number, from: number, to: number, keep: Ids): NoteEvent[] {
  const at = new Map(written.map((w) => [w.id, w]));
  return notes.flatMap((n) => {
    const w = at.get(n.id);
    if (!w || w.voice !== voice || keep.has(n.id) || w.end <= from || w.start >= to) return [n];
    if (w.start < from) return [{ ...n, start: w.start, dur: from - w.start }];
    return w.end > to ? [{ ...n, start: to, dur: w.end - to }] : [];
  });
}

/** Write a note, replacing what the first voice had there, or add it to the chord that starts at the same tick. */
export function enterNote(notes: readonly NoteEvent[], written: Written, e: { tick: number; dur: number; pitch: number; vel: number; chord: boolean }): { notes: NoteEvent[]; id: string } {
  const pitch = clampPitch(e.pitch);
  if (e.chord) {
    const stack = written.filter((w) => w.start === e.tick);
    const same = stack.find((w) => w.pitch === pitch);
    if (same) return { notes: setDuration(notes, written, new Set([same.id]), e.dur), id: same.id };
    if (stack.length) {
      // A chord shares one length, so the new note takes it from the nearest note already there.
      const near = stack.reduce((a, b) => (Math.abs(b.pitch - pitch) < Math.abs(a.pitch - pitch) ? b : a));
      const model = notes.find((n) => n.id === near.id)!;
      const note = makeNote({ pitch, start: model.start, dur: model.dur, vel: e.vel });
      return { notes: sortNotes([...notes, note]), id: note.id };
    }
  }
  const note = makeNote({ pitch, start: e.tick, dur: e.dur, vel: e.vel });
  return { notes: sortNotes([...clear(notes, written, 0, e.tick, e.tick + e.dur, new Set()), note]), id: note.id };
}

export const enterRest = (notes: readonly NoteEvent[], written: Written, tick: number, dur: number) => sortNotes(clear(notes, written, 0, tick, tick + dur, new Set()));

/** Give every selected note a new length. Longer notes write over what follows in their voice, but never over another selected note. */
export function setDuration(notes: readonly NoteEvent[], written: Written, ids: Ids, dur: number | ((ticks: number) => number)): NoteEvent[] {
  const chosen = written.filter((w) => ids.has(w.id));
  const starts = [...new Set(chosen.map((w) => w.start))].sort((a, b) => a - b);
  let out = [...notes];
  const lengths = new Map<string, number>();
  for (const w of chosen) {
    const wanted = Math.max(MIN_NOTE_TICKS, Math.round(typeof dur === 'number' ? dur : dur(w.end - w.start)));
    const next = starts.find((s) => s > w.start) ?? Infinity;
    // Chords that already overlapped keep doing so; only new overlap is avoided.
    const end = Math.min(w.start + wanted, Math.max(next, Math.min(w.end, w.start + wanted)));
    lengths.set(w.id, end - w.start);
    if (end > w.end) out = clear(out, written, w.voice, w.end, end, ids);
  }
  return sortNotes(out.map((n) => { const d = lengths.get(n.id); const w = d === undefined ? undefined : chosen.find((c) => c.id === n.id)!; return w && d ? { ...n, start: w.start, dur: d } : n; }));
}

/** Dotted if plain, plain if dotted. */
export const toggleDot = (ticks: number) => { const v = valueOf(ticks); return v && !v.triplet ? entryTicks({ ...v, dot: !v.dot }) : ticks; };

/** Up or down by steps of the key. Each chord note moves by the same number of steps. */
export const stepNotes = (notes: readonly NoteEvent[], ids: Ids, steps: number, tonic: number, mode: ModeId): NoteEvent[] =>
  sortNotes(notes.map((n) => (ids.has(n.id) ? { ...n, pitch: stepInScale(n.pitch, steps, tonic, mode) } : n)));

/** Raise or lower by semitones. The whole selection stops together at the ends of the range. */
export function shiftNotes(notes: readonly NoteEvent[], ids: Ids, semis: number): NoteEvent[] {
  const chosen = notes.filter((n) => ids.has(n.id));
  if (!chosen.length || chosen.some((n) => clampPitch(n.pitch + semis) !== n.pitch + semis)) return [...notes];
  return sortNotes(notes.map((n) => (ids.has(n.id) ? { ...n, pitch: n.pitch + semis } : n)));
}

export type Accidental = -1 | 0 | 1;
/** Sounding pitch for a staff position: the accidental if one is chosen, otherwise what the signature says. */
export function pitchAtStep(step: number, fifths: number, accidental: Accidental | null): number {
  const s = stepName(step);
  return pitchOf({ ...s, acc: accidental ?? keyAccidental(s.letter, fifths) });
}

/** The octave of a typed letter that lies closest to the note before it. */
export function nearestStep(letter: Letter, near: number): number {
  const base = LETTERS.indexOf(letter);
  const octave = Math.round((near - base) / 7);
  return octave * 7 + base;
}

/** Join each selected note to the same pitch right after it, or hold it for longer when there is none. */
export function tieNotes(notes: readonly NoteEvent[], written: Written, ids: Ids, more: number, limit: number): NoteEvent[] {
  let out = [...notes];
  const joined = new Set<string>();
  for (const w of written.filter((x) => ids.has(x.id)).sort((a, b) => b.start - a.start)) {
    if (joined.has(w.id)) continue;
    const next = written.find((x) => x.pitch === w.pitch && x.start === w.end && x.id !== w.id);
    if (next) {
      const end = next.start + (out.find((n) => n.id === next.id)?.dur ?? next.end - next.start);
      out = out.flatMap((n) => (n.id === next.id ? [] : n.id === w.id ? [{ ...n, dur: end - n.start }] : [n]));
      joined.add(next.id);
    } else if (w.end < limit) {
      out = setDuration(out, written.filter((x) => !joined.has(x.id)), new Set([w.id]), Math.min(limit, w.end + more) - w.start);
    }
  }
  return sortNotes(out);
}

/** Give notes a new pitch each, leaving alone any that would leave the range. */
export const setPitches = (notes: readonly NoteEvent[], pitches: ReadonlyMap<string, number>): NoteEvent[] =>
  sortNotes(notes.map((n) => { const to = pitches.get(n.id); return to === undefined || clampPitch(to) !== to ? n : { ...n, pitch: to }; }));
